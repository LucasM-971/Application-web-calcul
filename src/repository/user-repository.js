
const { db, quoteIdentifier, queryRows, queryOptional } = require('./sql-helpers');

async function findInternalUserRole(id) {
  const rows = await queryRows(
    'SELECT id, role FROM utilisateurs_internes WHERE id = ? LIMIT 1',
    [id],
  );
  return rows[0] || null;
}

async function findInternalUsers(passwordColumn = null) {
  const passwordSelect = passwordColumn ? `, ${quoteIdentifier(passwordColumn)} AS storedPassword` : '';
  return queryRows(`
    SELECT id, nom, prenom, email, login${passwordSelect}, role
    FROM utilisateurs_internes
    ORDER BY nom ASC, prenom ASC
  `);
}

async function insertInternalUser(user) {
  await db.query(
    'INSERT INTO utilisateurs_internes (nom, prenom, email, login, password, role) VALUES (?, ?, ?, ?, ?, ?)',
    [user.lastName, user.firstName, user.email, user.login, user.passwordHash, user.role],
  );
}

async function updateInternalUser(id, user) {
  const assignments = ['nom = ?', 'prenom = ?', 'email = ?', 'login = ?', 'role = ?'];
  const values = [user.lastName, user.firstName, user.email, user.login, user.role];

  if (user.passwordHash) {
    assignments.push('password = ?');
    values.push(user.passwordHash);
  }

  await db.query(
    `UPDATE utilisateurs_internes SET ${assignments.join(', ')} WHERE id = ?`,
    [...values, id],
  );
}

async function deleteInternalUser(id) {
  await db.query('DELETE FROM utilisateurs_internes WHERE id = ?', [id]);
}

async function findAccountById(tableName, columnAliases, id, connection = db) {
  const selectColumns = [quoteIdentifier('id')]
    .concat(columnAliases.map(([column, alias]) => `${quoteIdentifier(column)} AS ${quoteIdentifier(alias)}`));

  const [rows] = await connection.query(
    `SELECT ${selectColumns.join(', ')}
     FROM ${quoteIdentifier(tableName)}
     WHERE id = ?
     LIMIT 1`,
    [id],
  );

  return rows[0] || null;
}

async function updateAccountById(tableName, fields, id, connection = db) {
  if (!fields.length) return;

  await connection.query(
    `UPDATE ${quoteIdentifier(tableName)}
     SET ${fields.map(([column]) => `${quoteIdentifier(column)} = ?`).join(', ')}
     WHERE id = ?`,
    [...fields.map(([, value]) => value), id],
  );
}

async function findAuthorAccounts(tableName, source, columnAliases, orderColumns = []) {
  const selectColumns = [quoteIdentifier('id')]
    .concat(columnAliases.map(([column, alias]) => `${quoteIdentifier(column)} AS ${quoteIdentifier(alias)}`));
  const orderClause = orderColumns.length
    ? ` ORDER BY ${orderColumns.map(quoteIdentifier).join(', ')}`
    : '';

  return queryOptional(
    `SELECT ${selectColumns.join(', ')}, ? AS source FROM ${quoteIdentifier(tableName)}${orderClause}`,
    [source],
  );
}

module.exports = {
  findInternalUserRole,
  findInternalUsers,
  insertInternalUser,
  updateInternalUser,
  deleteInternalUser,
  findAccountById,
  updateAccountById,
  findAuthorAccounts,
};
