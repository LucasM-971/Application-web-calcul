
const { db, queryRows, queryOptional, withTransaction } = require('./sql-helpers');

async function findPortsWithUsage() {
  return queryRows(`
    SELECT
      p.id,
      p.nom AS name,
      COUNT(DISTINCT m.id) AS measureCount,
      COUNT(DISTINCT ct.id) AS tariffCount
    FROM ports p
    LEFT JOIN mesures m ON m.port_depart = p.nom OR m.port_arrive = p.nom
    LEFT JOIN client_tarifs ct ON ct.port = p.nom
    GROUP BY p.id, p.nom
    ORDER BY p.nom ASC
  `);
}

async function findPortNames() {
  return queryOptional('SELECT nom AS name FROM ports ORDER BY nom ASC');
}

async function findMaterialNames() {
  return queryOptional('SELECT nom AS name FROM materiaux ORDER BY nom ASC');
}

async function insertPort(name) {
  await db.query('INSERT INTO ports (nom) VALUES (?)', [name]);
}

async function renamePort(id, name) {
  return withTransaction(async (connection, { rollback }) => {
    const [rows] = await connection.query('SELECT nom FROM ports WHERE id = ? LIMIT 1 FOR UPDATE', [id]);
    const currentPort = rows[0];

    if (!currentPort) {
      await rollback();
      return false;
    }

    const previousName = currentPort.nom;
    await connection.query('UPDATE ports SET nom = ? WHERE id = ?', [name, id]);

    if (previousName !== name) {
      await connection.query('UPDATE mesures SET port_depart = ? WHERE port_depart = ?', [name, previousName]);
      await connection.query('UPDATE mesures SET port_arrive = ? WHERE port_arrive = ?', [name, previousName]);
      await connection.query('UPDATE client_tarifs SET port = ? WHERE port = ?', [name, previousName]);
    }

    return true;
  });
}

async function deletePortById(id) {
  const [result] = await db.query('DELETE FROM ports WHERE id = ?', [id]);
  return result.affectedRows;
}

async function deletePortByName(name) {
  const [result] = await db.query('DELETE FROM ports WHERE nom = ?', [name]);
  return result.affectedRows;
}

module.exports = {
  findPortsWithUsage,
  findPortNames,
  findMaterialNames,
  insertPort,
  renamePort,
  deletePortById,
  deletePortByName,
};
