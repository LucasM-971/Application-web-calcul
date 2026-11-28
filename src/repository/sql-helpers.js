
const db = require('../../db');

function quoteIdentifier(identifier) {
  return `\`${String(identifier).replace(/`/g, '``')}\``;
}

function placeholders(values = []) {
  return values.map(() => '?').join(', ');
}

async function queryRows(sql, params = [], connection = db) {
  const [rows] = await connection.query(sql, params);
  return rows;
}

async function queryOptional(sql, params = [], connection = db) {
  try {
    const [rows] = await connection.query(sql, params);
    return rows;
  } catch (error) {
    console.error('Requête optionnelle impossible:', error.message);
    return [];
  }
}

async function withConnection(callback) {
  const connection = await db.getConnection();

  try {
    return await callback(connection);
  } finally {
    connection.release();
  }
}

async function withTransaction(callback, options = {}) {
  const connection = await db.getConnection();
  let finished = false;

  const rollback = async () => {
    if (finished) return;
    finished = true;
    await connection.rollback();
  };

  try {
    if (typeof options.beforeBegin === 'function') {
      await options.beforeBegin(connection);
    }
    await connection.beginTransaction();
    const result = await callback(connection, { rollback });
    if (!finished) {
      finished = true;
      await connection.commit();
    }
    return result;
  } catch (error) {
    if (!finished) {
      finished = true;
      await connection.rollback();
    }
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  db,
  quoteIdentifier,
  placeholders,
  queryRows,
  queryOptional,
  withConnection,
  withTransaction,
};
