const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-test-'));
process.env.SESSION_STORE_PATH = path.join(storeDir, 'sessions.json');

const auth = require('../middleware/auth');

function mockReq(overrides = {}) {
  return {
    headers: {},
    path: '/home',
    method: 'GET',
    originalUrl: '/home',
    xhr: false,
    get: () => undefined,
    ...overrides,
  };
}

function mockRes() {
  const res = { locals: {}, cookies: {}, cleared: [] };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  res.redirect = (url) => { res.redirected = url; return res; };
  res.cookie = (name, value) => { res.cookies[name] = value; };
  res.clearCookie = (name) => { res.cleared.push(name); };
  return res;
}

const internalUser = { id: 'utilisateurs_internes:1', name: 'Admin', role: 'admin' };
const clientUser = { id: 'clients:7', name: 'Client', role: 'user' };

test('hasAdminPageAccess distingue comptes internes et externes', () => {
  assert.equal(auth.hasAdminPageAccess(internalUser), true);
  assert.equal(auth.hasAdminPageAccess(clientUser), false);
  assert.equal(auth.hasAdminPageAccess({ id: 'affreteurs:2' }), false);
  assert.equal(auth.hasAdminPageAccess(null), false);
});

test('requireAuth redirige vers /login ou renvoie 401 en JSON', () => {
  const res = mockRes();
  auth.requireAuth(mockReq({ originalUrl: '/list?a=1' }), res, () => assert.fail('next appelé'));
  assert.equal(res.redirected, '/login?next=%2Flist%3Fa%3D1');

  const jsonRes = mockRes();
  auth.requireAuth(mockReq({ path: '/api/x' }), jsonRes, () => assert.fail('next appelé'));
  assert.equal(jsonRes.statusCode, 401);

  let called = false;
  auth.requireAuth(mockReq({ user: internalUser }), mockRes(), () => { called = true; });
  assert.equal(called, true);
});

test('requireRole autorise le bon rôle et refuse les autres', () => {
  const middleware = auth.requireRole('admin');
  let called = false;
  middleware(mockReq({ user: internalUser }), mockRes(), () => { called = true; });
  assert.equal(called, true);

  let error;
  middleware(mockReq({ user: { ...internalUser, role: 'user' } }), mockRes(), (err) => { error = err; });
  assert.equal(error.status, 403);

  const res = mockRes();
  middleware(mockReq({ user: { ...internalUser, role: 'user' }, xhr: true }), res, () => assert.fail('next appelé'));
  assert.equal(res.statusCode, 403);
});

test('requireMeasureListOnly limite les comptes externes à /list', () => {
  const res = mockRes();
  auth.requireMeasureListOnly(mockReq({ user: clientUser }), res, () => assert.fail('next appelé'));
  assert.equal(res.redirected, '/list');

  let called = false;
  auth.requireMeasureListOnly(mockReq({ user: clientUser, path: '/list' }), mockRes(), () => { called = true; });
  assert.equal(called, true);

  let error;
  auth.requireMeasureListOnly(mockReq({ user: clientUser, method: 'POST', path: '/x' }), mockRes(), (err) => { error = err; });
  assert.equal(error.status, 403);
});

test('redirectIfAuthenticated envoie vers la bonne page', () => {
  const res = mockRes();
  auth.redirectIfAuthenticated(mockReq({ user: internalUser }), res, () => assert.fail('next appelé'));
  assert.equal(res.redirected, '/home');

  const res2 = mockRes();
  auth.redirectIfAuthenticated(mockReq({ user: clientUser }), res2, () => assert.fail('next appelé'));
  assert.equal(res2.redirected, '/list');
});

test('cycle de session : création, rattachement, destruction', () => {
  const res = mockRes();
  auth.createSession(res, { ...internalUser, password: 'ne-doit-pas-fuiter' });
  const sessionId = res.cookies.stage_session;
  assert.match(sessionId, /^[a-f0-9]{64}$/);

  const req = mockReq({ headers: { cookie: `stage_session=${sessionId}` } });
  const res2 = mockRes();
  auth.attachUser(req, res2, () => {});
  assert.equal(req.user.name, 'Admin');
  assert.equal(req.user.password, undefined);
  assert.equal(res2.locals.user, req.user);

  auth.destroySession(req, mockRes());
  const req2 = mockReq({ headers: { cookie: `stage_session=${sessionId}` } });
  const res3 = mockRes();
  auth.attachUser(req2, res3, () => {});
  assert.equal(req2.user, undefined);
  assert.deepEqual(res3.cleared, ['stage_session']);
});

test('requireSameOrigin bloque un POST venant d\'une autre origine', () => {
  const headers = { origin: 'https://evil.example', host: 'app.local' };
  const req = mockReq({ method: 'POST', get: (h) => headers[h.toLowerCase()] });
  let err;
  auth.requireSameOrigin(req, mockRes(), (e) => { err = e; });
  assert.equal(err?.status, 403);

  const okHeaders = { origin: 'http://app.local', host: 'app.local' };
  let called = false;
  auth.requireSameOrigin(mockReq({ method: 'POST', get: (h) => okHeaders[h.toLowerCase()] }), mockRes(), (e) => { called = !e; });
  assert.equal(called, true);
});

test('loginRateLimiter renvoie 429 après trop de tentatives', () => {
  const req = mockReq({ method: 'POST', ip: '10.0.0.9', body: { username: 'bob' } });
  let lastErr;
  for (let i = 0; i < 11; i += 1) auth.loginRateLimiter(req, mockRes(), (e) => { lastErr = e; });
  assert.equal(lastErr?.status, 429);
});

test('destroyUserSessions invalide les sessions de l\'utilisateur', () => {
  const res = mockRes();
  auth.createSession(res, internalUser);
  const sid = res.cookies.stage_session;
  assert.equal(auth.destroyUserSessions(internalUser.id) >= 1, true);
  const req = mockReq({ headers: { cookie: `stage_session=${sid}` } });
  auth.attachUser(req, mockRes(), () => {});
  assert.equal(req.user, undefined);
});
