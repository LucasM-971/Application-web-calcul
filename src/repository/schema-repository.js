
const { db, quoteIdentifier, queryOptional } = require('./sql-helpers');
const {
  CLIENT_WEIGHT_DECIMAL_COLUMN,
  MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN,
  MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN,
  MEASURE_TARIF_JOUR_COLUMN,
  ENFONCEMENT_POSITION_VALUES,
  MEASURE_WEIGHT_DECIMAL_COLUMNS,
  BOAT_FICHE_WEIGHT_DECIMAL_COLUMNS,
} = require('./columns');

const tableColumnsCache = new Map();

const ready = {
  measureWeightDecimalPrecision: false,
  boatFicheWeightDecimalPrecision: false,
  measureManualChargeWeightColumn: false,
  measureManualEmptyWeightColumn: false,
  measureTarifJourColumn: false,
  enfoncementPositionColumn: false,
};

async function pingDatabase() {
  const connection = await db.getConnection();

  try {
    if (typeof connection.ping === 'function') {
      await connection.ping();
    } else {
      await connection.query('SELECT 1');
    }
  } finally {
    connection.release();
  }
}

async function loadTableColumns(tableName) {
  if (tableColumnsCache.has(tableName)) return tableColumnsCache.get(tableName);

  const rows = await queryOptional(`SHOW COLUMNS FROM ${quoteIdentifier(tableName)}`);
  const columns = new Set(rows.map((row) => row.Field).filter(Boolean));
  tableColumnsCache.set(tableName, columns);
  return columns;
}

async function existingColumns(tableName, candidates) {
  const columns = await loadTableColumns(tableName);
  return candidates.filter((column) => columns.has(column));
}

async function firstExistingColumn(tableName, candidates) {
  const columns = await loadTableColumns(tableName);
  return candidates.find((column) => columns.has(column)) || null;
}

async function loadColumnDefinition(connection, tableName, columnName) {
  const [rows] = await connection.query(
    `SELECT
       COLUMN_TYPE AS columnType,
       IS_NULLABLE AS isNullable
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
     LIMIT 1`,
    [tableName, columnName],
  );

  return rows[0] || null;
}

function decimalColumnDefinition(columnType) {
  const match = String(columnType || '').match(/^decimal\((\d+),(\d+)\)/i);
  if (!match) return null;

  return {
    precision: Number.parseInt(match[1], 10),
    scale: Number.parseInt(match[2], 10),
  };
}

async function addColumnIfMissing(connection, tableName, columnName, definition) {
  let added = false;

  try {
    await connection.query(`
      ALTER TABLE ${quoteIdentifier(tableName)}
      ADD COLUMN ${quoteIdentifier(columnName)} ${definition}
    `);
    added = true;
  } catch (error) {
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error;
  } finally {
    tableColumnsCache.delete(tableName);
  }

  return added;
}

async function ensureLongTextColumns(tableName, columnNames = [], connection = db) {
  const columns = await loadTableColumns(tableName);

  for (const column of columnNames) {
    if (columns.has(column)) continue;
    await addColumnIfMissing(connection, tableName, column, 'LONGTEXT NULL');
  }
}

async function ensureClientWeightDecimalColumn(connection = db) {
  const columns = await loadTableColumns('clients');
  if (columns.has(CLIENT_WEIGHT_DECIMAL_COLUMN)) return;

  await addColumnIfMissing(connection, 'clients', CLIENT_WEIGHT_DECIMAL_COLUMN, 'TINYINT(1) NOT NULL DEFAULT 0');
}

async function ensureClientConnectionColumnsOptional(connection = db) {
  const connectionColumns = await existingColumns('clients', ['login', 'password', 'mot_de_passe', 'password_hash']);
  let changed = false;

  for (const column of connectionColumns) {
    const definition = await loadColumnDefinition(connection, 'clients', column);

    if (!definition || String(definition.isNullable || '').toUpperCase() === 'YES') {
      continue;
    }

    await connection.query(
      `ALTER TABLE clients MODIFY ${quoteIdentifier(column)} ${definition.columnType} NULL`,
    );
    changed = true;
  }

  if (changed) {
    tableColumnsCache.delete('clients');
  }
}

async function ensureDecimalScale(connection, tableColumns) {
  for (const { table, column } of tableColumns) {
    const definition = await loadColumnDefinition(connection, table, column);
    const decimalDefinition = decimalColumnDefinition(definition?.columnType);

    if (!definition || (decimalDefinition && decimalDefinition.scale >= 3)) {
      continue;
    }

    const precision = Math.max(decimalDefinition?.precision || 10, 10);
    await connection.query(
      `ALTER TABLE ${quoteIdentifier(table)}
       MODIFY ${quoteIdentifier(column)} DECIMAL(${precision}, 3) NULL`,
    );
    tableColumnsCache.delete(table);
  }
}

async function ensureMeasureWeightDecimalPrecision(connection = db) {
  if (ready.measureWeightDecimalPrecision) return;
  await ensureDecimalScale(connection, MEASURE_WEIGHT_DECIMAL_COLUMNS);
  ready.measureWeightDecimalPrecision = true;
}

async function ensureBoatFicheWeightDecimalPrecision(connection = db) {
  if (ready.boatFicheWeightDecimalPrecision) return;
  await ensureDecimalScale(connection, BOAT_FICHE_WEIGHT_DECIMAL_COLUMNS);
  ready.boatFicheWeightDecimalPrecision = true;
}

async function ensureMeasureManualChargeWeightColumn(connection = db) {
  if (ready.measureManualChargeWeightColumn) return;

  const columns = await loadTableColumns('mesures');
  if (!columns.has(MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN)) {
    await addColumnIfMissing(connection, 'mesures', MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN, 'TINYINT(1) NOT NULL DEFAULT 0');
  }

  ready.measureManualChargeWeightColumn = true;
}

async function ensureMeasureManualEmptyWeightColumn(connection = db) {
  if (ready.measureManualEmptyWeightColumn) return;

  const columns = await loadTableColumns('mesures');
  if (columns.has(MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN)) {
    ready.measureManualEmptyWeightColumn = true;
    return;
  }

  const columnAdded = await addColumnIfMissing(
    connection,
    'mesures',
    MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN,
    'TINYINT(1) NOT NULL DEFAULT 0',
  );

  if (columnAdded) {
    await connection.query(`
      UPDATE mesures m
      SET m.${quoteIdentifier(MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN)} = 1
      WHERE m.poids_vide IS NOT NULL
        AND m.enfoncement_vide_manuel IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM mesure_enfoncements me
          WHERE me.mesure_id = m.id
            AND me.type = 'vide'
          LIMIT 1
        )
    `);
  }

  ready.measureManualEmptyWeightColumn = true;
}

async function ensureMeasureTarifJourColumn(connection = db) {
  if (ready.measureTarifJourColumn) return;

  const columns = await loadTableColumns('mesures');
  if (!columns.has(MEASURE_TARIF_JOUR_COLUMN)) {
    await addColumnIfMissing(connection, 'mesures', MEASURE_TARIF_JOUR_COLUMN, 'TINYINT(1) NOT NULL DEFAULT 0');
  }

  ready.measureTarifJourColumn = true;
}

async function ensureEnfoncementPositionColumn(connection = db) {
  if (ready.enfoncementPositionColumn) return;

  const rows = await queryOptional(
    "SHOW COLUMNS FROM mesure_enfoncements LIKE 'position'",
  );
  const columnType = String(rows[0]?.Type || '').toLowerCase();

  if (!columnType) {
    ready.enfoncementPositionColumn = true;
    return;
  }

  const isEnum = columnType.startsWith('enum(');
  const missesMiddleScales = isEnum
    && (!columnType.includes("'milieu_1'") || !columnType.includes("'milieu_2'"));
  if (!missesMiddleScales) {
    ready.enfoncementPositionColumn = true;
    return;
  }

  const enumValues = ENFONCEMENT_POSITION_VALUES.map((value) => `'${value}'`).join(', ');
  try {
    await connection.query(`
      ALTER TABLE mesure_enfoncements
      MODIFY COLUMN position ENUM(${enumValues}) NOT NULL
    `);
  } catch (error) {
    console.error('Migration position ENUM impossible:', error.message);
    return;
  }

  ready.enfoncementPositionColumn = true;
}

async function ensureBoatCorrespondenceTable(connection = db) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS bateau_correspondances (
      id INT NOT NULL AUTO_INCREMENT,
      bateau_id INT NOT NULL,
      enfoncement DECIMAL(10, 2) NULL,
      poids DECIMAL(10, 3) NULL,
      date_mesure DATE NULL,
      remarque VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      INDEX idx_bateau_correspondances_bateau_id (bateau_id)
    )
  `);
}

async function ensureBoatFichesTable(connection = db) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS bateau_fiches (
      id INT NOT NULL AUTO_INCREMENT,
      bateau_id INT NOT NULL,
      date DATE NOT NULL,
      enfoncement_vide DECIMAL(10, 2) NULL,
      enfoncement_charge DECIMAL(10, 2) NULL,
      tonnage_annonce DECIMAL(10, 3) NULL,
      tonnage_net DECIMAL(10, 3) NULL,
      file_path VARCHAR(500) NULL,
      validee TINYINT(1) DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      INDEX idx_bateau_fiches_bateau_id (bateau_id)
    )
  `);
  await ensureBoatFicheWeightDecimalPrecision(connection);
}

async function ensureMeasureEmailHistoryTable(connection = db) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS mesure_email_envois (
      id INT NOT NULL AUTO_INCREMENT,
      mesure_id INT NOT NULL,
      type VARCHAR(80) NULL,
      subject VARCHAR(255) NULL,
      destinataires TEXT NULL,
      auteur VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      INDEX idx_mesure_email_envois_mesure_id (mesure_id)
    )
  `);
}

module.exports = {
  tableColumnsCache,
  pingDatabase,
  loadTableColumns,
  existingColumns,
  firstExistingColumn,
  loadColumnDefinition,
  ensureLongTextColumns,
  ensureClientWeightDecimalColumn,
  ensureClientConnectionColumnsOptional,
  ensureMeasureWeightDecimalPrecision,
  ensureBoatFicheWeightDecimalPrecision,
  ensureMeasureManualChargeWeightColumn,
  ensureMeasureManualEmptyWeightColumn,
  ensureMeasureTarifJourColumn,
  ensureEnfoncementPositionColumn,
  ensureBoatCorrespondenceTable,
  ensureBoatFichesTable,
  ensureMeasureEmailHistoryTable,
};
