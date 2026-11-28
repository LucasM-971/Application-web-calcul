
const { db, quoteIdentifier, placeholders, queryRows, queryOptional } = require('./sql-helpers');

async function findAllAffreteurs() {
  return queryRows(
    'SELECT id, nom AS name, email, mail1, mail2, mail3, mail4, mail5, login, password AS storedPassword FROM affreteurs ORDER BY nom ASC',
  );
}

async function findAffreteurOptions() {
  return queryOptional('SELECT id, nom AS name FROM affreteurs ORDER BY nom ASC');
}

async function insertAffreteur(columns, values) {
  await db.query(
    `INSERT INTO affreteurs (${columns.map(quoteIdentifier).join(', ')}) VALUES (${placeholders(columns)})`,
    values,
  );
}

async function updateAffreteur(id, columns, values) {
  await db.query(
    `UPDATE affreteurs SET ${columns.map((column) => `${quoteIdentifier(column)} = ?`).join(', ')} WHERE id = ?`,
    [...values, id],
  );
}

async function deleteAffreteur(id) {
  await db.query('DELETE FROM affreteurs WHERE id = ?', [id]);
}

module.exports = {
  findAllAffreteurs,
  findAffreteurOptions,
  insertAffreteur,
  updateAffreteur,
  deleteAffreteur,
};
