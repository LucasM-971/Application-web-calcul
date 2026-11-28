
const crypto = require('crypto');
const authRepository = require('./repository/auth-repository');

const PASSWORD_RESET_TOKEN_TTL_MINUTES = Number.parseInt(process.env.PASSWORD_RESET_TOKEN_TTL_MINUTES || '60', 10);
const PASSWORD_HASH_ITERATIONS = 310000;
const PASSWORD_HASH_KEY_LENGTH = 32;
const PASSWORD_HASH_DIGEST = 'sha256';
const PROFILE_PHOTO_COLUMNS = Object.freeze(['photo_profil', 'profile_photo', 'avatar', 'avatar_base64']);
const PROFILE_SIGNATURE_COLUMNS = Object.freeze(['signature_base64', 'signature']);

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.pbkdf2Sync(
    String(password),
    salt,
    PASSWORD_HASH_ITERATIONS,
    PASSWORD_HASH_KEY_LENGTH,
    PASSWORD_HASH_DIGEST,
  ).toString('hex');
  return `pbkdf2:${PASSWORD_HASH_ITERATIONS}:${salt}:${derivedKey}`;
}

function safeCompare(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));

  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function verifyPassword(inputPassword, storedPassword) {
  if (!inputPassword || !storedPassword) return false;

  const password = String(storedPassword);
  if (password.startsWith('pbkdf2:')) {
    const [, iterationsValue, salt, expectedHash] = password.split(':');
    const iterations = Number.parseInt(iterationsValue, 10);

    if (!Number.isFinite(iterations) || iterations <= 0 || !salt || !expectedHash) {
      return false;
    }

    const derivedKey = crypto.pbkdf2Sync(
      String(inputPassword),
      salt,
      iterations,
      Buffer.from(expectedHash, 'hex').length,
      PASSWORD_HASH_DIGEST,
    ).toString('hex');
    return safeCompare(derivedKey, expectedHash);
  }

  if (password.startsWith('sha256:')) {
    return safeCompare(sha256(inputPassword), password.slice('sha256:'.length));
  }

  if (password.startsWith('sha256$')) {
    return safeCompare(sha256(inputPassword), password.slice('sha256$'.length));
  }

  return safeCompare(inputPassword, password);
}

function normalizeRole(role) {
  const normalized = String(role || 'user').trim().toLowerCase();
  return normalized === 'admin' ? 'admin' : 'user';
}

function normalizeUser(row, accountSource, defaultRole = 'user') {
  const firstName = row.firstName || row.prenom || '';
  const lastName = row.lastName || row.nom || '';
  const fullName = row.name || [lastName, firstName].filter(Boolean).join(' ') || row.login || row.username;

  return {
    id: `${accountSource.table}:${row.id || row.login || row.username || row.email}`,
    accountSource: accountSource.key,
    accountId: row.id,
    name: fullName || 'Utilisateur',
    firstName,
    lastName,
    email: row.email || '',
    login: row.login || row.username || row.email || '',
    role: normalizeRole(row.role || defaultRole),
    password: row.password || row.passwordHash || row.password_hash || row.motDePasse || row.mot_de_passe || '',
  };
}

async function loadSessionProfileImages(user) {
  const tableName = String(user?.id || '').split(':')[0];
  const userId = user?.accountId || String(user?.id || '').split(':')[1];

  if (!tableName || !userId) return {};

  const [photoColumn, signatureColumn] = await Promise.all([
    authRepository.firstExistingColumn(tableName, PROFILE_PHOTO_COLUMNS),
    authRepository.firstExistingColumn(tableName, PROFILE_SIGNATURE_COLUMNS),
  ]);
  const columnAliases = [];

  if (photoColumn) columnAliases.push([photoColumn, 'photoProfile']);
  if (signatureColumn) columnAliases.push([signatureColumn, 'signatureImage']);
  if (!columnAliases.length) return {};

  const row = await authRepository.findAccountColumns(tableName, columnAliases, userId);

  return {
    photoProfile: row?.photoProfile || '',
    signatureImage: row?.signatureImage || '',
  };
}

async function findDatabaseUser(identifier) {
  const normalizedIdentifier = String(identifier || '').trim();
  if (!normalizedIdentifier) return null;

  const [match] = await authRepository.findFirstAccountPerSource(normalizedIdentifier);
  return match ? normalizeUser(match.row, match.source, match.source.defaultRole) : null;
}

async function findDatabaseUserCandidates(identifier) {
  const normalizedIdentifier = String(identifier || '').trim();
  if (!normalizedIdentifier) return [];

  const matches = await authRepository.findAccountCandidates(normalizedIdentifier);
  return matches.map(({ row, source }) => normalizeUser(row, source, source.defaultRole));
}

async function createPasswordResetToken(identifier, requestedIp = '') {
  const user = await findDatabaseUser(identifier);
  const email = String(user?.email || '').trim();

  if (!user || !user.accountSource || !user.accountId || !email) {
    return null;
  }

  await authRepository.cleanupPasswordResetTokens();

  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(token);
  const ttlMinutes = Number.isFinite(PASSWORD_RESET_TOKEN_TTL_MINUTES) && PASSWORD_RESET_TOKEN_TTL_MINUTES > 0
    ? PASSWORD_RESET_TOKEN_TTL_MINUTES
    : 60;

  await authRepository.insertPasswordResetToken({
    accountSource: user.accountSource,
    accountId: String(user.accountId),
    email,
    tokenHash,
    ttlMinutes,
    requestedIp: String(requestedIp || '').slice(0, 64),
  });

  return {
    token,
    email,
    name: user.name,
    expiresInMinutes: ttlMinutes,
  };
}

function isResetTokenFormatValid(token) {
  return /^[a-f0-9]{64}$/i.test(String(token || ''));
}

async function isPasswordResetTokenValid(token) {
  if (!isResetTokenFormatValid(token)) return false;
  return authRepository.isActivePasswordResetToken(sha256(token));
}

async function resetPasswordWithToken(token, newPassword) {
  if (!isResetTokenFormatValid(token)) return false;
  return authRepository.consumePasswordResetToken(sha256(token), hashPassword(newPassword));
}

async function authenticateUser(identifier, password) {
  const databaseUsers = await findDatabaseUserCandidates(identifier);
  for (const databaseUser of databaseUsers) {
    if (verifyPassword(password, databaseUser.password)) {
      const profileImages = await loadSessionProfileImages(databaseUser);
      const {
        password: _password,
        accountSource: _accountSource,
        accountId: _accountId,
        ...safeUser
      } = databaseUser;
      return {
        ...safeUser,
        ...profileImages,
      };
    }
  }

  return null;
}

module.exports = {
  authenticateUser,
  createPasswordResetToken,
  hashPassword,
  isPasswordResetTokenValid,
  resetPasswordWithToken,
  verifyPassword,
};
