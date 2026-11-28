
const { db, quoteIdentifier, placeholders, queryRows, queryOptional, withTransaction } = require('./sql-helpers');
const { MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN } = require('./columns');

const BOAT_COLUMNS = Object.freeze([
  'nom',
  'identification',
  'telephone',
  'email',
  'bateau_8_echelle',
  'enfoncement_vide',
  'enfoncement_max',
  'hauteur_plat_bord',
  'longueur',
  'largeur',
  'poids_total',
]);

async function findAllBoats() {
  return queryRows(`
    SELECT
      id,
      nom AS name,
      identification AS immatriculation,
      telephone AS phone,
      email AS email,
      bateau_8_echelle AS isBateauAEchelle,
      enfoncement_vide AS enfoncementVide,
      enfoncement_max AS enfoncementMax,
      hauteur_plat_bord AS hauteurPlatBord,
      longueur,
      largeur,
      poids_total AS poidsTotal
    FROM bateaux
    ORDER BY nom ASC
  `);
}

async function findBoatOptions(previousLookup) {
  return queryOptional(`
    SELECT
      b.id,
      b.nom AS name,
      b.bateau_8_echelle AS isBateauAEchelle,
      b.enfoncement_vide AS enfoncementVide,
      b.enfoncement_max AS enfoncementMax,
      b.hauteur_plat_bord AS hauteurPlatBord,
      (
        SELECT m.id
        FROM mesures m
        WHERE ${previousLookup.where}
        ORDER BY m.date DESC, m.id DESC
        LIMIT 1
      ) AS previousMeasureId
    FROM bateaux b
    ORDER BY b.nom ASC
  `, previousLookup.params);
}

async function findBoatDraftReference(bateauId, connection = db) {
  const [rows] = await connection.query(
    'SELECT enfoncement_max AS enfoncementMax, hauteur_plat_bord AS hauteurPlatBord FROM bateaux WHERE id = ? LIMIT 1',
    [bateauId],
  );
  return rows[0];
}

async function replaceBoatCorrespondences(connection, bateauId, correspondences = [], weightColumn = 'poids') {
  await connection.query('DELETE FROM bateau_correspondances WHERE bateau_id = ?', [bateauId]);

  for (const correspondence of correspondences) {
    await connection.query(
      `INSERT INTO bateau_correspondances
        (bateau_id, enfoncement, ${quoteIdentifier(weightColumn)}, date_mesure, remarque)
       VALUES (?, ?, ?, ?, ?)`,
      [
        bateauId,
        correspondence.enfoncement,
        correspondence.poids,
        correspondence.dateMesure || null,
        correspondence.remarque || null,
      ],
    );
  }
}

async function saveBoat(id, values, correspondences, weightColumn) {
  return withTransaction(async (connection) => {
    let bateauId = id;

    if (bateauId) {
      await connection.query(
        `UPDATE bateaux SET ${BOAT_COLUMNS.map((column) => `${column} = ?`).join(', ')} WHERE id = ?`,
        [...values, bateauId],
      );
    } else {
      const [result] = await connection.query(
        `INSERT INTO bateaux (${BOAT_COLUMNS.join(', ')}) VALUES (${placeholders(BOAT_COLUMNS)})`,
        values,
      );
      bateauId = result.insertId;
    }

    await replaceBoatCorrespondences(connection, bateauId, correspondences, weightColumn);
    return bateauId;
  });
}

async function deleteBoat(id) {
  await queryOptional('DELETE FROM bateau_correspondances WHERE bateau_id = ?', [id]);
  await queryOptional('DELETE FROM bateau_fiches WHERE bateau_id = ?', [id]);
  await db.query('DELETE FROM bateaux WHERE id = ?', [id]);
}

function correspondenceWeightSelectExpression(weightColumns = []) {
  if (!weightColumns.length) return null;
  if (weightColumns.length === 1) return quoteIdentifier(weightColumns[0]);
  return `COALESCE(NULLIF(${quoteIdentifier('poids')}, 0), ${quoteIdentifier('tonnage')}, ${quoteIdentifier('poids')})`;
}

async function findCorrespondencesByBoatIds(ids, weightExpression) {
  return queryOptional(`
    SELECT
      id,
      bateau_id AS boatId,
      enfoncement,
      ${weightExpression} AS poids,
      DATE_FORMAT(date_mesure, '%Y-%m-%d') AS dateMesure,
      remarque
    FROM bateau_correspondances
    WHERE bateau_id IN (${placeholders(ids)})
    ORDER BY bateau_id ASC, enfoncement ASC, id ASC
  `, ids);
}

async function findPreviousMeasureEntries(ids) {
  return queryOptional(`
    SELECT
      'mesure' AS sourceType,
      bateau_id AS boatId,
      DATE_FORMAT(date, '%d/%m/%Y') AS date,
      DATE_FORMAT(date, '%Y-%m-%d') AS sortDate,
      COALESCE(NULLIF(enfoncement_vide_manuel, 0), NULLIF(enfoncement_vide, 0), NULLIF(enfoncement_vide_calcule, 0), enfoncement_vide) AS enfoncementVide,
      enfoncement_vide_manuel AS enfoncementVideManuel,
      enfoncement_charge AS enfoncementCharge,
      poids_vide AS poidsVide,
      ${quoteIdentifier(MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN)} AS poidsVideSaisiManuellement,
      poids_charge AS poidsCharge,
      poids_annonce AS poidsAnnonce,
      tonnage_resultant AS tonnageNet,
      EXISTS (
        SELECT 1
        FROM mesure_enfoncements me
        WHERE me.mesure_id = mesures.id
          AND me.type = 'vide'
        LIMIT 1
      ) AS hasVideReadings,
      (
        SELECT COALESCE(SUM(mm.poids), 0)
        FROM mesure_marchandises mm
        WHERE mm.mesure_id = mesures.id
      ) AS marchandisesTotal,
      created_at AS createdAt,
      id AS sourceId,
      id AS measureId,
      NULL AS ficheId
    FROM mesures
    WHERE bateau_id IN (${placeholders(ids)})
    ORDER BY bateau_id ASC, date DESC, id DESC
  `, ids);
}

async function findPreviousFicheEntries(ids) {
  return queryOptional(`
    SELECT
      'fiche' AS sourceType,
      bateau_id AS boatId,
      DATE_FORMAT(date, '%d/%m/%Y') AS date,
      DATE_FORMAT(date, '%Y-%m-%d') AS sortDate,
      enfoncement_vide AS enfoncementVide,
      enfoncement_vide AS enfoncementVideManuel,
      enfoncement_charge AS enfoncementCharge,
      NULL AS poidsVide,
      NULL AS poidsCharge,
      tonnage_annonce AS poidsAnnonce,
      tonnage_net AS tonnageNet,
      1 AS hasVideReadings,
      NULL AS marchandisesTotal,
      created_at AS createdAt,
      id AS sourceId,
      NULL AS measureId,
      id AS ficheId
    FROM bateau_fiches
    WHERE bateau_id IN (${placeholders(ids)})
    ORDER BY bateau_id ASC, date DESC, created_at DESC, id DESC
  `, ids);
}

async function findBoatFicheById(ficheId) {
  const rows = await queryOptional(`
    SELECT
      f.id,
      f.bateau_id AS bateauId,
      DATE_FORMAT(f.date, '%Y-%m-%d') AS date,
      f.enfoncement_vide AS enfoncementVide,
      f.enfoncement_charge AS enfoncementCharge,
      f.tonnage_annonce AS poidsAnnonce,
      f.tonnage_net AS tonnage,
      b.nom AS bateau,
      b.identification AS bateauIdentification,
      b.enfoncement_vide AS bateauEnfoncementMini,
      b.enfoncement_max AS bateauEnfoncementMaxi,
      b.hauteur_plat_bord AS bateauHauteurPlatBord,
      b.longueur AS bateauLongueur,
      b.largeur AS bateauLargeur,
      b.poids_total AS bateauPoidsTotal,
      b.bateau_8_echelle AS isBateauAEchelle
    FROM bateau_fiches f
    LEFT JOIN bateaux b ON b.id = f.bateau_id
    WHERE f.id = ?
    LIMIT 1
  `, [ficheId]);

  return rows[0] || null;
}

module.exports = {
  BOAT_COLUMNS,
  findAllBoats,
  findBoatOptions,
  findBoatDraftReference,
  replaceBoatCorrespondences,
  saveBoat,
  deleteBoat,
  correspondenceWeightSelectExpression,
  findCorrespondencesByBoatIds,
  findPreviousMeasureEntries,
  findPreviousFicheEntries,
  findBoatFicheById,
};
