
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SESSION_COOKIE = 'stage_session';
const DEFAULT_SESSION_MAX_AGE_DAYS = 30;
const SESSION_MAX_AGE_DAYS = toPositiveNumber(process.env.SESSION_MAX_AGE_DAYS, DEFAULT_SESSION_MAX_AGE_DAYS);
const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
const SESSION_RENEW_INTERVAL_MS = Math.min(60 * 60 * 1000, SESSION_MAX_AGE_MS / 2);
const SESSION_STORE_PATH = process.env.SESSION_STORE_PATH || defaultSessionStorePath();
const SESSION_ID_PATTERN = /^[a-f0-9]{64}$/;
const SESSION_CLEANUP_INTERVAL_MS = 60 * 1000;
const LOGIN_MAX_ATTEMPTS = toPositiveNumber(process.env.LOGIN_MAX_ATTEMPTS, 10);
const LOGIN_WINDOW_MS = toPositiveNumber(process.env.LOGIN_WINDOW_MINUTES, 15) * 60 * 1000;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
let lastCleanupAt = 0;

function toPositiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function isProductionRuntime() {
  return process.env.NODE_ENV === 'production';
}

function defaultSessionStorePath() {
  if (isProductionRuntime()) {
    return path.join('/tmp', 'stage-sessions.json');
  }

  return path.join(__dirname, '..', 'data', 'sessions.json');
}

function parseCookies(cookieHeader = '') {
  return cookieHeader.split(';').reduce((cookies, part) => {
    const [rawName, ...rawValue] = part.trim().split('=');
    if (!rawName) return cookies;
    try {
      cookies[rawName] = decodeURIComponent(rawValue.join('=') || '');
    } catch (error) {
      cookies[rawName] = rawValue.join('=') || '';
    }
    return cookies;
  }, {});
}

function cleanExpiredSessions({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - lastCleanupAt < SESSION_CLEANUP_INTERVAL_MS) return;
  lastCleanupAt = now;
  let deletedSession = false;

  for (const [sessionId, session] of sessions.entries()) {
    if (session.expiresAt <= now) {
      sessions.delete(sessionId);
      deletedSession = true;
    }
  }

  if (deletedSession) {
    saveSessions();
  }
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name || user.login || 'Utilisateur',
    firstName: user.firstName || '',
    lastName: user.lastName || '',
    email: user.email || '',
    login: user.login || '',
    role: user.role || 'user',
    photoProfile: user.photoProfile || user.photo_profil || '',
    signatureImage: user.signatureImage || user.signature_base64 || user.signature || '',
  };
}

function loadSessions() {
  try {
    const raw = fs.readFileSync(SESSION_STORE_PATH, 'utf8');
    const savedSessions = JSON.parse(raw);
    const entries = Array.isArray(savedSessions)
      ? savedSessions
      : Object.entries(savedSessions || {});
    const now = Date.now();
    const restoredSessions = new Map();

    for (const [sessionId, session] of entries) {
      if (!sessionId || !session?.user || Number(session.expiresAt) <= now) continue;

      restoredSessions.set(String(sessionId), {
        user: publicUser(session.user),
        expiresAt: Number(session.expiresAt),
      });
    }

    return restoredSessions;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Impossible de charger les sessions:', error.message);
    }
    return new Map();
  }
}

const sessions = loadSessions();

function saveSessions() {
  try {
    fs.mkdirSync(path.dirname(SESSION_STORE_PATH), { recursive: true });
    const temporaryPath = `${SESSION_STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify(Object.fromEntries(sessions), null, 2));
    fs.renameSync(temporaryPath, SESSION_STORE_PATH);
  } catch (error) {
    console.error('Impossible de sauvegarder les sessions:', error.message);
  }
}

function getSessionId(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const sessionId = cookies[SESSION_COOKIE];
  return typeof sessionId === 'string' && SESSION_ID_PATTERN.test(sessionId) ? sessionId : undefined;
}

function hasSessionCookie(req) {
  return Boolean(parseCookies(req.headers.cookie || '')[SESSION_COOKIE]);
}

function sessionCookieOptions() {
  const options = {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE_MS,
  };

  const shouldUseSecureCookie = process.env.SESSION_COOKIE_SECURE === 'true'
    || (process.env.SESSION_COOKIE_SECURE !== 'false' && isProductionRuntime());

  if (shouldUseSecureCookie) {
    options.secure = true;
  }

  return options;
}

function clearSessionCookieOptions() {
  const { maxAge, ...options } = sessionCookieOptions();
  return options;
}

function setSessionCookie(res, sessionId) {
  res.cookie(SESSION_COOKIE, sessionId, sessionCookieOptions());
}

function createSession(res, user, req) {
  cleanExpiredSessions();
  const previousSessionId = req ? getSessionId(req) : undefined;
  if (previousSessionId) sessions.delete(previousSessionId);
  const sessionId = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionId, {
    user: publicUser(user),
    expiresAt: Date.now() + SESSION_MAX_AGE_MS,
  });
  saveSessions();

  setSessionCookie(res, sessionId);
}

function updateSessionUser(req, res, user) {
  const sessionId = getSessionId(req);
  const safeUser = publicUser(user);

  if (!sessionId || !sessions.has(sessionId)) {
    createSession(res, safeUser, req);
    req.user = safeUser;
    res.locals.user = safeUser;
    return;
  }

  const session = sessions.get(sessionId);
  session.user = safeUser;
  session.expiresAt = Date.now() + SESSION_MAX_AGE_MS;
  sessions.set(sessionId, session);
  saveSessions();

  req.user = safeUser;
  res.locals.user = safeUser;
  setSessionCookie(res, sessionId);
}

function destroySession(req, res) {
  const sessionId = getSessionId(req);
  if (sessionId && sessions.delete(sessionId)) {
    saveSessions();
  }
  res.clearCookie(SESSION_COOKIE, clearSessionCookieOptions());
}

function destroyUserSessions(userId, { exceptReq } = {}) {
  const keepId = exceptReq ? getSessionId(exceptReq) : undefined;
  let count = 0;
  for (const [sessionId, session] of sessions.entries()) {
    if (String(session.user?.id) === String(userId) && sessionId !== keepId) {
      sessions.delete(sessionId);
      count += 1;
    }
  }
  if (count) saveSessions();
  return count;
}

function attachUser(req, res, next) {
  cleanExpiredSessions();
  const sessionId = getSessionId(req);
  const session = sessionId ? sessions.get(sessionId) : null;

  if (session && session.expiresAt > Date.now()) {
    if (Date.now() + SESSION_MAX_AGE_MS - session.expiresAt >= SESSION_RENEW_INTERVAL_MS) {
      session.expiresAt = Date.now() + SESSION_MAX_AGE_MS;
      saveSessions();
    }

    req.user = session.user;
    res.locals.user = session.user;
    setSessionCookie(res, sessionId);
  } else if (sessionId || hasSessionCookie(req)) {
    if (sessionId && sessions.delete(sessionId)) {
      saveSessions();
    }
    res.clearCookie(SESSION_COOKIE, clearSessionCookieOptions());
  }

  next();
}

function wantsJson(req) {
  return req.xhr || req.path.startsWith('/api/') || req.get('accept')?.includes('application/json');
}

function createHttpError(status, message) {
  const error = new Error(message);
  error.status = status;
  error.publicMessage = message;
  return error;
}

function requireAuth(req, res, next) {
  if (req.user) {
    if (typeof res.set === 'function') res.set('Cache-Control', 'no-store');
    return next();
  }

  if (wantsJson(req)) {
    return res.status(401).json({ error: 'Authentification requise' });
  }

  return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl || '/home')}`);
}

function userSource(user) {
  return String(user?.id || '').split(':')[0];
}

function isExternalMeasureAccount(user) {
  return ['clients', 'affreteurs'].includes(userSource(user));
}

function hasAdminPageAccess(user) {
  return Boolean(user && !isExternalMeasureAccount(user));
}

function requireRole(...roles) {
  const allowedRoles = roles.map((role) => String(role).toLowerCase());

  return (req, res, next) => {
    if (!req.user) {
      return requireAuth(req, res, next);
    }

    if (allowedRoles.includes(String(req.user.role).toLowerCase())) {
      return next();
    }

    if (wantsJson(req)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    return next(createHttpError(403, 'Accès refusé'));
  };
}

function requireAdminPageAccess(req, res, next) {
  if (!req.user) {
    return requireAuth(req, res, next);
  }

  if (hasAdminPageAccess(req.user)) {
    return next();
  }

  if (wantsJson(req)) {
    return res.status(403).json({ error: 'Accès refusé' });
  }

  return next(createHttpError(403, 'Accès refusé'));
}

function redirectIfAuthenticated(req, res, next) {
  if (req.user) {
    return res.redirect(hasAdminPageAccess(req.user) ? '/home' : '/list');
  }
  return next();
}

function requireMeasureListOnly(req, res, next) {
  if (!req.user || hasAdminPageAccess(req.user)) {
    return next();
  }

  if (req.path === '/list') {
    return next();
  }

  if (wantsJson(req)) {
    return res.status(403).json({ error: 'Accès réservé à la liste des mesures' });
  }

  if (req.method !== 'GET') {
    return next(createHttpError(403, 'Accès réservé à la liste des mesures'));
  }

  return res.redirect('/list');
}

function requireSameOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get('origin') || req.get('referer');
  if (!origin) return next();

  let originHost;
  try {
    originHost = new URL(origin).host;
  } catch (error) {
    originHost = null;
  }

  if (originHost && originHost === req.get('host')) return next();

  if (wantsJson(req)) {
    return res.status(403).json({ error: 'Origine de la requête refusée' });
  }
  return next(createHttpError(403, 'Origine de la requête refusée'));
}

const loginAttempts = new Map();

function loginAttemptKey(req) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const username = String(req.body?.username || '').trim().toLowerCase();
  return `${ip}|${username}`;
}

function loginRateLimiter(req, res, next) {
  const now = Date.now();
  for (const [key, entry] of loginAttempts.entries()) {
    if (entry.resetAt <= now) loginAttempts.delete(key);
  }

  const key = loginAttemptKey(req);
  const entry = loginAttempts.get(key) || { count: 0, resetAt: now + LOGIN_WINDOW_MS };

  if (entry.count >= LOGIN_MAX_ATTEMPTS) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    if (typeof res.set === 'function') res.set('Retry-After', String(retryAfter));
    const message = 'Trop de tentatives de connexion. Réessayez plus tard.';
    if (wantsJson(req)) return res.status(429).json({ error: message });
    return next(createHttpError(429, message));
  }

  entry.count += 1;
  loginAttempts.set(key, entry);
  res.on?.('finish', () => {
    if (res.statusCode >= 300 && res.statusCode < 400) loginAttempts.delete(key);
  });
  return next();
}

module.exports = {
  destroyUserSessions,
  loginRateLimiter,
  requireSameOrigin,
  attachUser,
  createSession,
  destroySession,
  updateSessionUser,
  hasAdminPageAccess,
  requireAuth,
  requireAdminPageAccess,
  requireMeasureListOnly,
  requireRole,
  redirectIfAuthenticated,
};
