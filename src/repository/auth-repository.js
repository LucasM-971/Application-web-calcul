
const { db, quoteIdentifier, withTransaction } = require('./sql-helpers');

const PASSWORD_RESET_TABLE = 'password_reset_tokens';

async function queryFirst(sql, params) {
  try {
    const [rows] = await db.query(sql, params);
    return rows && rows.length ? rows[0] : null;
  } catch (error) {
    return null;
  }
}

async function queryRows(sql, params) {
  try {
    const [rows] = await db.query(sql, params);
    return rows || [];
  } catch (error) {
    return [];
  }
}

function accountIdentifierParams(accountSource, identifier) {
  return Array.from({ length: accountSource.identifierParamCount || 2 }, () => identifier);
}

const accountSources = [
  {
    key: 'utilisateurs_internes',
    table: 'utilisateurs_internes',
    passwordColumn: 'password',
    defaultRole: 'user',
    sql: `
      SELECT id, nom AS lastName, prenom AS firstName, email, login, password, role
      FROM utilisateurs_internes
      WHERE login = ? OR email = ?
      LIMIT 1
    `,
  },
  {
    key: 'utilisateurs_password',
    table: 'utilisateurs',
    passwordColumn: 'password',
    defaultRole: 'user',
    sql: `
      SELECT id, nom AS lastName, prenom AS firstName, email, login, password, role
      FROM utilisateurs
      WHERE login = ? OR email = ?
      LIMIT 1
    `,
  },
  {
    key: 'utilisateurs_mot_de_passe',
    table: 'utilisateurs',
    passwordColumn: 'mot_de_passe',
    defaultRole: 'user',
    sql: `
      SELECT id, nom AS lastName, prenom AS firstName, email, login, mot_de_passe AS password, role
      FROM utilisateurs
      WHERE login = ? OR email = ?
      LIMIT 1
    `,
  },
  {
    key: 'users_password',
    table: 'users',
    passwordColumn: 'password',
    defaultRole: 'user',
    sql: `
      SELECT id, name, email, login, password, role
      FROM users
      WHERE login = ? OR email = ?
      LIMIT 1
    `,
  },
  {
    key: 'users_password_hash',
    table: 'users',
    passwordColumn: 'password_hash',
    defaultRole: 'user',
    sql: `
      SELECT id, name, email, username, password_hash AS password, role
      FROM users
      WHERE username = ? OR email = ?
      LIMIT 1
    `,
  },
  {
    key: 'clients',
    table: 'clients',
    passwordColumn: 'password',
    defaultRole: 'user',
    sql: `
      SELECT id, nom AS name, email, login, password
      FROM clients
      WHERE login = ? OR email = ?
      LIMIT 1
    `,
  },
  {
    key: 'clients_mot_de_passe',
    table: 'clients',
    passwordColumn: 'mot_de_passe',
    defaultRole: 'user',
    sql: `
      SELECT id, nom AS name, email, login, mot_de_passe AS password
      FROM clients
      WHERE login = ? OR email = ?
      LIMIT 1
    `,
  },
  {
    key: 'clients_password_hash',
    table: 'clients',
    passwordColumn: 'password_hash',
    defaultRole: 'user',
    sql: `
      SELECT id, nom AS name, email, login, password_hash AS password
      FROM clients
      WHERE login = ? OR email = ?
      LIMIT 1
    `,
  },
  {
    key: 'affreteurs',
    table: 'affreteurs',
    passwordColumn: 'password',
    defaultRole: 'user',
    sql: `
      SELECT id, nom AS name, email, login, password
      FROM affreteurs
      WHERE login = ? OR email = ? OR nom = ?
      LIMIT 1
    `,
    identifierParamCount: 3,
  },
  {
    key: 'affreteurs_mot_de_passe',
    table: 'affreteurs',
    passwordColumn: 'mot_de_passe',
    defaultRole: 'user',
    sql: `
      SELECT id, nom AS name, email, login, mot_de_passe AS password
      FROM affreteurs
      WHERE login = ? OR email = ? OR nom = ?
      LIMIT 1
    `,
    identifierParamCount: 3,
  },
  {
    key: 'affreteurs_password_hash',
    table: 'affreteurs',
    passwordColumn: 'password_hash',
    defaultRole: 'user',
    sql: `
      SELECT id, nom AS name, email, login, password_hash AS password
      FROM affreteurs
      WHERE login = ? OR email = ? OR nom = ?
      LIMIT 1
    `,
    identifierParamCount: 3,
  },
];

const accountSourceByKey = new Map(accountSources.map((source) => [source.key, source]));

const tableColumnsCache = new Map();

async function loadTableColumns(tableName) {
  if (tableColumnsCache.has(tableName)) return tableColumnsCache.get(tableName);

  const rows = await queryRows(`SHOW COLUMNS FROM ${quoteIdentifier(tableName)}`);
  const columns = new Set(rows.map((row) => row.Field).filter(Boolean));
  tableColumnsCache.set(tableName, columns);
  return columns;
}

async function firstExistingColumn(tableName, candidates) {
  const columns = await loadTableColumns(tableName);
  return candidates.find((column) => columns.has(column)) || null;
}

async function findAccountColumns(tableName, columnAliases, id) {
  const selectColumns = columnAliases.map(([column, alias]) => `${quoteIdentifier(column)} AS ${alias}`);
  return queryFirst(
    `SELECT ${selectColumns.join(', ')}
     FROM ${quoteIdentifier(tableName)}
     WHERE id = ?
     LIMIT 1`,
    [id],
  );
}

async function findFirstAccountPerSource(identifier) {
  const results = [];
  for (const accountSource of accountSources) {
    const row = await queryFirst(accountSource.sql, accountIdentifierParams(accountSource, identifier));
    if (row) return [{ source: accountSource, row }];
  }
  return results;
}

async function findAccountCandidates(identifier) {
  const results = [];
  for (const accountSource of accountSources) {
    const rows = await queryRows(accountSource.sql, accountIdentifierParams(accountSource, identifier));
    rows.forEach((row) => results.push({ source: accountSource, row }));
  }
  return results;
}

async function ensurePasswordResetTable(connection = db) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS ${quoteIdentifier(PASSWORD_RESET_TABLE)} (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_source VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      user_email VARCHAR(255) NOT NULL,
      token_hash CHAR(64) NOT NULL,
      expires_at DATETIME NOT NULL,
      used_at DATETIME NULL,
      requested_ip VARCHAR(64) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_password_reset_token_hash (token_hash),
      KEY idx_password_reset_user (user_source, user_id),
      KEY idx_password_reset_expires_at (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function cleanupPasswordResetTokens() {
  await ensurePasswordResetTable();
  await db.query(
    `DELETE FROM ${quoteIdentifier(PASSWORD_RESET_TABLE)}
     WHERE expires_at < DATE_SUB(NOW(), INTERVAL 1 DAY)
        OR used_at < DATE_SUB(NOW(), INTERVAL 1 DAY)`,
  );
}

async function insertPasswordResetToken({ accountSource, accountId, email, tokenHash, ttlMinutes, requestedIp }) {
  await db.query(
    `UPDATE ${quoteIdentifier(PASSWORD_RESET_TABLE)}
     SET used_at = NOW()
     WHERE user_source = ? AND user_id = ? AND used_at IS NULL`,
    [accountSource, accountId],
  );

  await db.query(
    `INSERT INTO ${quoteIdentifier(PASSWORD_RESET_TABLE)}
      (user_source, user_id, user_email, token_hash, expires_at, requested_ip)
     VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE), ?)`,
    [accountSource, accountId, email, tokenHash, ttlMinutes, requestedIp],
  );
}

async function isActivePasswordResetToken(tokenHash) {
  await ensurePasswordResetTable();
  const row = await queryFirst(
    `SELECT id
     FROM ${quoteIdentifier(PASSWORD_RESET_TABLE)}
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()
     LIMIT 1`,
    [tokenHash],
  );
  return Boolean(row);
}

async function consumePasswordResetToken(tokenHash, passwordHash) {
  return withTransaction(async (connection, { rollback }) => {
    const [rows] = await connection.query(
      `SELECT id, user_source, user_id
       FROM ${quoteIdentifier(PASSWORD_RESET_TABLE)}
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()
       LIMIT 1
       FOR UPDATE`,
      [tokenHash],
    );

    const resetRow = rows[0];
    const accountSource = resetRow ? accountSourceByKey.get(resetRow.user_source) : null;
    if (!resetRow || !accountSource) {
      await rollback();
      return false;
    }

    const [result] = await connection.query(
      `UPDATE ${quoteIdentifier(accountSource.table)}
       SET ${quoteIdentifier(accountSource.passwordColumn)} = ?
       WHERE id = ?`,
      [passwordHash, resetRow.user_id],
    );

    if (!result.affectedRows) {
      await rollback();
      return false;
    }

    await connection.query(
      `UPDATE ${quoteIdentifier(PASSWORD_RESET_TABLE)}
       SET used_at = NOW()
       WHERE id = ?`,
      [resetRow.id],
    );

    return true;
  }, { beforeBegin: (connection) => ensurePasswordResetTable(connection) });
}

module.exports = {
  firstExistingColumn,
  findAccountColumns,
  findFirstAccountPerSource,
  findAccountCandidates,
  cleanupPasswordResetTokens,
  insertPasswordResetToken,
  isActivePasswordResetToken,
  consumePasswordResetToken,
};
