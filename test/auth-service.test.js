const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { hashPassword, verifyPassword } = require('../src/auth-service');

test('hashPassword produit un hash pbkdf2 salé et vérifiable', () => {
  const hash = hashPassword('secret123');
  assert.match(hash, /^pbkdf2:\d+:[a-f0-9]{32}:[a-f0-9]{64}$/);
  assert.notEqual(hashPassword('secret123'), hash, 'le sel doit différer');
  assert.equal(verifyPassword('secret123', hash), true);
  assert.equal(verifyPassword('mauvais', hash), false);
});

test('verifyPassword accepte les anciens formats sha256 et texte brut', () => {
  const digest = crypto.createHash('sha256').update('abc').digest('hex');
  assert.equal(verifyPassword('abc', `sha256:${digest}`), true);
  assert.equal(verifyPassword('abc', `sha256$${digest}`), true);
  assert.equal(verifyPassword('abd', `sha256:${digest}`), false);
  assert.equal(verifyPassword('plain', 'plain'), true);
  assert.equal(verifyPassword('plain', 'plain2'), false);
});

test('verifyPassword refuse les entrées vides ou un hash pbkdf2 malformé', () => {
  assert.equal(verifyPassword('', 'x'), false);
  assert.equal(verifyPassword('x', null), false);
  assert.equal(verifyPassword('x', 'pbkdf2:abc:salt:00'), false);
  assert.equal(verifyPassword('x', 'pbkdf2:1000::'), false);
});
