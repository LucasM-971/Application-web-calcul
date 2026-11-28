
const { db, quoteIdentifier, placeholders, queryRows, queryOptional } = require('./sql-helpers');
const { CLIENT_WEIGHT_DECIMAL_COLUMN } = require('./columns');

async function findAllClients() {
  return queryRows(
    'SELECT id, nom AS name, contact, telephone AS phone, email, email_bon AS emailBon, adresse AS contactAddress, numero_tva AS vatNumber, code_facturation AS billingCode, facture_par_email AS invoiceByEmail, ' +
    quoteIdentifier(CLIENT_WEIGHT_DECIMAL_COLUMN) +
    ' AS preserveWeightDecimals, logo_base64 AS logoData, login AS loginIdentifier, password AS storedPassword, mail1, mail2, mail3, mail4, mail5, mail6, mail7, mail8, mail9, mail10, mail_bon1, mail_bon2, mail_bon3, mail_bon4, mail_bon5, mail_bon6, mail_bon7, mail_bon8, mail_bon9, mail_bon10, created_at AS createdAt, updated_at AS updatedAt FROM clients ORDER BY nom ASC',
  );
}

async function findClientOptions() {
  return queryOptional(`
    SELECT
      id,
      nom AS name,
      ${quoteIdentifier(CLIENT_WEIGHT_DECIMAL_COLUMN)} AS preserveWeightDecimals
    FROM clients
    ORDER BY nom ASC
  `);
}

async function findClientWeightDecimalSetting(clientId, connection = db) {
  const [rows] = await connection.query(
    `SELECT ${quoteIdentifier(CLIENT_WEIGHT_DECIMAL_COLUMN)} AS preserveWeightDecimals
     FROM clients
     WHERE id = ?
     LIMIT 1`,
    [clientId],
  );

  return rows[0]?.preserveWeightDecimals;
}

async function insertClient(columns, values, connection = db) {
  const [result] = await connection.query(
    `INSERT INTO clients (${columns.map(quoteIdentifier).join(', ')}) VALUES (${placeholders(columns)})`,
    values,
  );
  return result.insertId;
}

async function updateClient(id, assignments, values, connection = db) {
  await connection.query(
    `UPDATE clients SET ${assignments.join(', ')} WHERE id = ?`,
    [...values, id],
  );
}

async function deleteClient(id) {
  await db.query('DELETE FROM clients WHERE id = ?', [id]);
}

async function findTariffsByClientIds(ids = []) {
  if (!ids.length) return [];

  return queryRows(
    `SELECT
      id,
      client_id,
      port,
      tarif_base,
      tarif_1000t,
      tarif_convoi,
      tarif_arrive,
      tarif_arrive_convoi,
      tarif_journee,
      tarif_journee_camion
    FROM client_tarifs
    WHERE client_id IN (${placeholders(ids)})
    ORDER BY port ASC, id ASC`,
    ids,
  );
}

async function replaceClientTariffs(connection, clientId, tariffs = []) {
  await connection.query('DELETE FROM client_tarifs WHERE client_id = ?', [clientId]);

  for (const tariff of tariffs) {
    await connection.query(
      `INSERT INTO client_tarifs
        (client_id, port, tarif_base, tarif_1000t, tarif_convoi, tarif_arrive, tarif_arrive_convoi, tarif_journee, tarif_journee_camion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        clientId,
        tariff.port,
        tariff.base,
        tariff.over1000,
        tariff.convoy,
        tariff.arrival,
        tariff.arrivalConvoy,
        tariff.day,
        tariff.truckDay,
      ],
    );
  }
}

module.exports = {
  findAllClients,
  findClientOptions,
  findClientWeightDecimalSetting,
  insertClient,
  updateClient,
  deleteClient,
  findTariffsByClientIds,
  replaceClientTariffs,
};
