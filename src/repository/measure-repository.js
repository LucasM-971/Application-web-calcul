
const { db, quoteIdentifier, placeholders, queryRows, queryOptional, withTransaction } = require('./sql-helpers');
const {
  CLIENT_WEIGHT_DECIMAL_COLUMN,
  MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN,
  MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN,
  MEASURE_TARIF_JOUR_COLUMN,
} = require('./columns');


function measureAuthorExpression() {
  return `
    COALESCE(
      NULLIF(TRIM(CONCAT_WS(' ', auteur_user.prenom, auteur_user.nom)), ''),
      NULLIF(TRIM(auteur_user.login), ''),
      NULLIF(TRIM(auteur_user.email), ''),
      NULLIF(TRIM(m.auteur_tracage), ''),
      '-'
    )
  `;
}

function scopeNone() {
  return { where: 'WHERE 1 = 0', params: [] };
}

function scopeAll() {
  return { where: '', params: [] };
}

function scopeForClient(clientId) {
  return { where: 'WHERE m.client_id = ?', params: [clientId] };
}

function scopeForAffreteur(affreteurId) {
  return {
    where: `WHERE EXISTS (
      SELECT 1
      FROM mesure_affreteurs ma_scope
      WHERE ma_scope.mesure_id = m.id
        AND ma_scope.affreteur_id = ?
    )`,
    params: [affreteurId],
  };
}

function scopeForAuthor({ authorId = null, authorNames = [], legacyNamesOnlyWithoutAuthor = false } = {}) {
  const clauses = [];
  const params = [];

  if (authorId !== null) {
    clauses.push('m.auteur_id = ?');
    params.push(authorId);
  }

  if (authorNames.length) {
    const namePlaceholders = placeholders(authorNames);
    clauses.push(legacyNamesOnlyWithoutAuthor
      ? `m.auteur_id IS NULL AND LOWER(TRIM(m.auteur_tracage)) IN (${namePlaceholders})`
      : `LOWER(TRIM(m.auteur_tracage)) IN (${namePlaceholders})`);
    params.push(...authorNames);
  }

  if (!clauses.length) return scopeNone();

  return { where: `WHERE (${clauses.join(' OR ')})`, params };
}

function buildMeasureWhere(scope, ids = []) {
  const clauses = [];
  const params = [...scope.params];

  if (scope.where) {
    clauses.push(scope.where.replace(/^WHERE\s+/i, ''));
  }

  if (ids.length) {
    clauses.push(`m.id IN (${placeholders(ids)})`);
    params.push(...ids);
  }

  return {
    where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

function previousMeasureLookup({ referenceDate = null, excludeMeasureId = null } = {}) {
  const filters = ['m.bateau_id = b.id'];
  const params = [];

  if (referenceDate) {
    filters.push('m.date < ?');
    params.push(referenceDate);
  }

  if (excludeMeasureId !== null) {
    filters.push('m.id <> ?');
    params.push(excludeMeasureId);
  }

  return {
    where: filters.join('\n            AND '),
    params,
  };
}


async function existsMeasure(filter) {
  const rows = await queryOptional(`
    SELECT m.id
    FROM mesures m
    LEFT JOIN utilisateurs_internes auteur_user ON auteur_user.id = m.auteur_id
    ${filter.where}
    LIMIT 1
  `, filter.params);

  return rows.length > 0;
}

async function findMeasureForForm(filter) {
  const rows = await queryRows(
    `SELECT
      m.id,
      m.client_id,
      m.bateau_id,
      DATE_FORMAT(m.date, '%Y-%m-%d') AS date,
      m.port_depart,
      m.port_arrive,
      m.port_facture,
      m.convoi,
      m.allege,
      m.${quoteIdentifier(MEASURE_TARIF_JOUR_COLUMN)} AS ${quoteIdentifier(MEASURE_TARIF_JOUR_COLUMN)},
      m.auteur_id,
      ${measureAuthorExpression()} AS auteur_tracage,
      m.commentaire,
      m.remarque,
      m.observation,
      m.poids_charge,
      m.${quoteIdentifier(MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN)} AS ${quoteIdentifier(MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN)},
      m.poids_vide,
      m.${quoteIdentifier(MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN)} AS ${quoteIdentifier(MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN)},
      m.poids_annonce,
      m.eau_estimee,
      m.tonnage_resultant,
      m.moyenne_charge_manuelle,
      m.moyenne_charge_calculee,
      m.enfoncement_charge,
      m.moyenne_vide_manuelle,
      m.moyenne_vide_calculee,
      m.enfoncement_vide_manuel,
      COALESCE(NULLIF(m.enfoncement_vide_manuel, 0), NULLIF(m.enfoncement_vide, 0), NULLIF(m.enfoncement_vide_calcule, 0), m.enfoncement_vide_calcule) AS enfoncement_vide_calcule,
      COALESCE(NULLIF(m.enfoncement_vide_manuel, 0), NULLIF(m.enfoncement_vide, 0), NULLIF(m.enfoncement_vide_calcule, 0), m.enfoncement_vide) AS enfoncement_vide,
      m.cacher_saisie_vide,
      m.validee
    FROM mesures m
    LEFT JOIN utilisateurs_internes auteur_user ON auteur_user.id = m.auteur_id
    ${filter.where}
    LIMIT 1`,
    filter.params,
  );

  return rows[0] || null;
}

async function findMeasureSlip(filter) {
  const rows = await queryOptional(`
    SELECT
      m.id,
      m.client_id AS clientId,
      m.bateau_id AS bateauId,
      DATE_FORMAT(m.date, '%Y-%m-%d') AS date,
      m.port_depart AS portDepart,
      m.port_arrive AS portArrivee,
      m.port_facture AS portFacture,
      m.convoi,
      m.allege,
      m.auteur_id AS auteurId,
      ${measureAuthorExpression()} AS auteur,
      m.commentaire,
      m.remarque,
      m.observation,
      m.poids_charge AS poidsCharge,
      m.poids_vide AS poidsVide,
      m.${quoteIdentifier(MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN)} AS poidsVideSaisiManuellement,
      m.poids_annonce AS poidsAnnonce,
      m.eau_estimee AS eauEstimee,
      m.tonnage_resultant AS tonnage,
      m.moyenne_charge_manuelle AS moyenneChargeManuelle,
      m.moyenne_charge_calculee AS moyenneChargeCalculee,
      m.enfoncement_charge AS enfoncementCharge,
      m.moyenne_vide_manuelle AS moyenneVideManuelle,
      m.moyenne_vide_calculee AS moyenneVideCalculee,
      m.enfoncement_vide_manuel AS enfoncementVideManuel,
      m.enfoncement_vide_calcule AS enfoncementVideCalcule,
      COALESCE(NULLIF(m.enfoncement_vide_manuel, 0), NULLIF(m.enfoncement_vide, 0), NULLIF(m.enfoncement_vide_calcule, 0), m.enfoncement_vide) AS enfoncementVide,
      m.cacher_saisie_vide AS cacherSaisieVide,
      c.nom AS client,
      c.${quoteIdentifier(CLIENT_WEIGHT_DECIMAL_COLUMN)} AS preserveWeightDecimals,
      c.logo_base64 AS clientLogoData,
      b.nom AS bateau,
      b.identification AS bateauIdentification,
      b.enfoncement_vide AS bateauEnfoncementMini,
      b.enfoncement_max AS bateauEnfoncementMaxi,
      b.hauteur_plat_bord AS bateauHauteurPlatBord,
      b.longueur AS bateauLongueur,
      b.largeur AS bateauLargeur,
      b.poids_total AS bateauPoidsTotal,
      b.bateau_8_echelle AS isBateauAEchelle
    FROM mesures m
    LEFT JOIN clients c ON c.id = m.client_id
    LEFT JOIN bateaux b ON b.id = m.bateau_id
    LEFT JOIN utilisateurs_internes auteur_user ON auteur_user.id = m.auteur_id
    ${filter.where}
    LIMIT 1
  `, filter.params);

  return rows[0] || null;
}

async function findMeasureMarchandises(mesureId) {
  return queryRows(
    'SELECT nom, poids, bon_livraison FROM mesure_marchandises WHERE mesure_id = ? ORDER BY id ASC',
    [mesureId],
  );
}

async function findMeasureAffreteurIds(mesureId) {
  const rows = await queryRows(
    'SELECT affreteur_id FROM mesure_affreteurs WHERE mesure_id = ? ORDER BY id ASC',
    [mesureId],
  );
  return rows.map((row) => row.affreteur_id);
}

async function findMeasureEnfoncements(mesureId) {
  return queryRows(
    'SELECT type, cote, position, valeur FROM mesure_enfoncements WHERE mesure_id = ?',
    [mesureId],
  );
}

async function findMeasurePhotos(mesureId) {
  const rows = await queryRows(
    'SELECT image_base64 FROM mesure_photos WHERE mesure_id = ? ORDER BY ordre ASC, id ASC',
    [mesureId],
  );
  return rows.map((row) => row.image_base64);
}

async function findMeasureListRows(options) {
  const {
    filter,
    validatedColumn = null,
    emailSentColumn = null,
    clientEmailColumns = [],
    affreteurEmailColumns = [],
    affreteurId = null,
  } = options;
  const validatedExpression = validatedColumn ? `m.${quoteIdentifier(validatedColumn)}` : '0';
  const emailSentExpression = emailSentColumn ? `m.${quoteIdentifier(emailSentColumn)}` : '0';
  const clientEmailSelect = clientEmailColumns.length
    ? `,\n      ${clientEmailColumns.map((column) => `c.${quoteIdentifier(column)} AS ${quoteIdentifier(`clientEmail_${column}`)}`).join(',\n      ')}`
    : '';
  const affreteurEmailExpression = affreteurEmailColumns.length
    ? `CONCAT_WS(',', ${affreteurEmailColumns.map((column) => `a.${quoteIdentifier(column)}`).join(', ')})`
    : "''";
  const affreteurSubqueryWhere = affreteurId !== null
    ? 'ma.mesure_id = m.id AND ma.affreteur_id = ?'
    : 'ma.mesure_id = m.id';
  const affreteurSubqueryParams = affreteurId !== null ? [affreteurId, affreteurId] : [];

  return queryOptional(`
    SELECT
      m.id,
      m.client_id AS clientId,
      DATE_FORMAT(m.date, '%Y-%m-%d') AS date,
      m.auteur_id AS auteurId,
      ${measureAuthorExpression()} AS auteur,
      c.nom AS client,
      c.${quoteIdentifier(CLIENT_WEIGHT_DECIMAL_COLUMN)} AS preserveWeightDecimals,
      b.nom AS bateau,
      m.port_depart AS portDepart,
      m.port_arrive AS portArrivee,
      m.port_facture AS portFacture,
      m.remarque,
      m.convoi,
      m.${quoteIdentifier(MEASURE_TARIF_JOUR_COLUMN)} AS tarifJour,
      ${validatedExpression} AS validee,
      ${emailSentExpression} AS emailEnvoye,
      m.tonnage_resultant AS tonnage,
      m.poids_annonce AS poidsAnnonce,
      m.created_at AS createdAt,
      (
        SELECT GROUP_CONCAT(mm.nom ORDER BY mm.id SEPARATOR ', ')
        FROM mesure_marchandises mm
        WHERE mm.mesure_id = m.id
      ) AS marchandises,
      (
        SELECT COALESCE(SUM(mm.poids), 0)
        FROM mesure_marchandises mm
        WHERE mm.mesure_id = m.id
      ) AS poidsMarchandises,
      (
        SELECT GROUP_CONCAT(a.nom ORDER BY a.nom SEPARATOR ', ')
        FROM mesure_affreteurs ma
        INNER JOIN affreteurs a ON a.id = ma.affreteur_id
        WHERE ${affreteurSubqueryWhere}
      ) AS affreteur,
      (
        SELECT GROUP_CONCAT(${affreteurEmailExpression} SEPARATOR ',')
        FROM mesure_affreteurs ma
        INNER JOIN affreteurs a ON a.id = ma.affreteur_id
        WHERE ${affreteurSubqueryWhere}
      ) AS affreteurEmailsRaw
      ${clientEmailSelect}
    FROM mesures m
    LEFT JOIN clients c ON c.id = m.client_id
    LEFT JOIN bateaux b ON b.id = m.bateau_id
    LEFT JOIN utilisateurs_internes auteur_user ON auteur_user.id = m.auteur_id
    ${filter.where}
    ORDER BY m.date DESC, m.id DESC
  `, [...affreteurSubqueryParams, ...filter.params]);
}

async function findMeasureClientEmailRows(filter, clientEmailColumns) {
  return queryOptional(`
    SELECT
      ${clientEmailColumns.map((column) => `c.${quoteIdentifier(column)} AS ${quoteIdentifier(column)}`).join(',\n      ')}
    FROM mesures m
    LEFT JOIN clients c ON c.id = m.client_id
    ${filter.where}
  `, filter.params);
}

async function findMeasureEmailHistory(measureIds) {
  return queryOptional(`
    SELECT
      mesure_id AS measureId,
      type,
      subject,
      destinataires,
      auteur,
      DATE_FORMAT(created_at, '%d/%m/%Y %H:%i') AS sentAt
    FROM mesure_email_envois
    WHERE mesure_id IN (${placeholders(measureIds)})
    ORDER BY created_at DESC, id DESC
  `, measureIds);
}


async function upsertMeasure(connection, id, fields) {
  const columns = Object.keys(fields);
  const values = columns.map((column) => fields[column]);

  if (id) {
    await connection.query(
      `UPDATE mesures SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = ?`,
      [...values, id],
    );
    return id;
  }

  const [result] = await connection.query(
    `INSERT INTO mesures (${columns.join(', ')}) VALUES (${placeholders(columns)})`,
    values,
  );
  return result.insertId;
}

async function deleteMeasureChildren(connection, mesureId) {
  await connection.query('DELETE FROM mesure_marchandises WHERE mesure_id = ?', [mesureId]);
  await connection.query('DELETE FROM mesure_affreteurs WHERE mesure_id = ?', [mesureId]);
  await connection.query('DELETE FROM mesure_enfoncements WHERE mesure_id = ?', [mesureId]);
  await connection.query('DELETE FROM mesure_photos WHERE mesure_id = ?', [mesureId]);
}

async function replaceMeasureChildren(connection, mesureId, payload) {
  await deleteMeasureChildren(connection, mesureId);

  for (const marchandise of payload.marchandises) {
    await connection.query(
      'INSERT INTO mesure_marchandises (mesure_id, nom, poids, bon_livraison) VALUES (?, ?, ?, ?)',
      [mesureId, marchandise.nom || 'Marchandise', marchandise.poids, marchandise.bon_livraison],
    );
  }

  for (const affreteurId of payload.affreteurIds) {
    await connection.query(
      'INSERT IGNORE INTO mesure_affreteurs (mesure_id, affreteur_id) VALUES (?, ?)',
      [mesureId, affreteurId],
    );
  }

  for (const enfoncement of payload.enfoncements) {
    await connection.query(
      'INSERT INTO mesure_enfoncements (mesure_id, type, cote, position, valeur) VALUES (?, ?, ?, ?, ?)',
      [mesureId, enfoncement.type, enfoncement.cote, enfoncement.position, enfoncement.valeur],
    );
  }

  for (const [index, photo] of payload.photos.entries()) {
    await connection.query(
      'INSERT INTO mesure_photos (mesure_id, image_base64, ordre) VALUES (?, ?, ?)',
      [mesureId, photo, index],
    );
  }
}

async function deleteMeasureWithChildren(mesureId) {
  return withTransaction(async (connection) => {
    await deleteMeasureChildren(connection, mesureId);
    const [result] = await connection.query('DELETE FROM mesures WHERE id = ?', [mesureId]);
    return result.affectedRows || 0;
  });
}

async function updateMeasureValidation(id, validee) {
  await db.query('UPDATE mesures SET validee = ? WHERE id = ?', [validee, id]);
}

async function markMeasuresEmailSent(ids, sentColumn) {
  await queryOptional(
    `UPDATE mesures SET ${quoteIdentifier(sentColumn)} = 1 WHERE id IN (${placeholders(ids)})`,
    ids,
  );
}

async function insertMeasureEmailHistory(measureId, { type, subject, recipients, author }) {
  await db.query(
    `INSERT INTO mesure_email_envois
      (mesure_id, type, subject, destinataires, auteur)
     VALUES (?, ?, ?, ?, ?)`,
    [measureId, type, subject, recipients, author],
  );
}

module.exports = {
  measureAuthorExpression,
  scopeNone,
  scopeAll,
  scopeForClient,
  scopeForAffreteur,
  scopeForAuthor,
  buildMeasureWhere,
  previousMeasureLookup,
  existsMeasure,
  findMeasureForForm,
  findMeasureSlip,
  findMeasureMarchandises,
  findMeasureAffreteurIds,
  findMeasureEnfoncements,
  findMeasurePhotos,
  findMeasureListRows,
  findMeasureClientEmailRows,
  findMeasureEmailHistory,
  upsertMeasure,
  replaceMeasureChildren,
  deleteMeasureWithChildren,
  updateMeasureValidation,
  markMeasuresEmailSent,
  insertMeasureEmailHistory,
};
