
const fs = require('fs');
const path = require('path');
const {
  quoteIdentifier,
  withTransaction,
  schemaRepository,
  clientRepository,
  boatRepository,
  measureRepository,
  userRepository,
  portRepository,
  affreteurRepository,
  columns: dbColumns,
} = require('../repository');
const { sendMail, splitEmailList, addRequiredRecipient } = require('../email-service');
const { createMeasuresPdf, createMeasureSlipPdf } = require('../pdf-service');
const { readXlsxWorkbook } = require('../xlsx-workbook');
const {
  createSession,
  destroySession,
  updateSessionUser,
  hasAdminPageAccess,
} = require('../../middleware/auth');
const {
  authenticateUser,
  hashPassword,
  isPasswordResetTokenValid,
  resetPasswordWithToken,
} = require('../auth-service');
const createSystemController = require('./system-controller.js');
const createAuthController = require('./auth-controller.js');
const createMeasureController = require('./measure-controller.js');
const createAdminController = require('./admin-controller.js');
const createBoatController = require('./boat-controller.js');
const createClientController = require('./client-controller.js');
const createAffreteurController = require('./affreteur-controller.js');
const createJaugeController = require('./jauge-controller.js');
const createErrorController = require('./error-controller.js');

function createControllers(app, options = {}) {
  const rootDir = options.rootDir || path.join(__dirname, '..', '..');

  const DEFAULT_JAUGE_SHEET_NAME = 'liste à jour';
  const RECUEIL_JAUGE_XLSX_HREF = '/recueil-jauge.xlsx';
  const RECUEIL_JAUGE_XLSX_PATH = path.join(rootDir, 'data', 'recueil-jauge.xlsx');
  const JAUGE_COLUMN_HEADERS = Object.freeze([
    'LISTE des BARGES devant figurer dans le RECUEIL de JAUGEAGE',
    'Col 2',
    'Col 3',
    'Col 4',
    'Col 5',
  ]);
  const JAUGE_DETAIL_COLUMN_COUNT = 16;
  const MEASURE_DRAFT_POSITIONS = Object.freeze(['avant', 'milieu', 'milieu_1', 'milieu_2', 'arriere']);
  const {
    CLIENT_EMAIL_COLUMNS,
    CLIENT_BON_EMAIL_COLUMNS,
    MEASURE_CLIENT_EMAIL_COLUMNS,
    AFFRETEUR_EMAIL_COLUMNS,
    CLIENT_WEIGHT_DECIMAL_COLUMN,
    MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN,
    MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN,
    MEASURE_TARIF_JOUR_COLUMN,
    PROFILE_USER_TABLES,
    PROFILE_PHOTO_COLUMN,
    PROFILE_SIGNATURE_COLUMN,
    PASSWORD_COLUMN_CANDIDATES,
    MEASURE_VALIDATED_COLUMN_CANDIDATES,
    MEASURE_EMAIL_SENT_COLUMN_CANDIDATES,
  } = dbColumns;
  const {
    tableColumnsCache,
    loadTableColumns,
    existingColumns,
    firstExistingColumn,
    ensureClientWeightDecimalColumn,
    ensureClientConnectionColumnsOptional,
    ensureMeasureWeightDecimalPrecision,
    ensureMeasureManualChargeWeightColumn,
    ensureMeasureManualEmptyWeightColumn,
    ensureMeasureTarifJourColumn,
    ensureEnfoncementPositionColumn,
    ensureBoatCorrespondenceTable,
    ensureBoatFichesTable,
    ensureMeasureEmailHistoryTable,
  } = schemaRepository;
  const {
    measureAuthorExpression,
    buildMeasureWhere,
    replaceMeasureChildren,
    deleteMeasureWithChildren,
  } = measureRepository;
  const { replaceBoatCorrespondences } = boatRepository;
  const PROFILE_IMAGE_MAX_LENGTH = 700 * 1024;

  function renderWithLayout(res, view, locals = {}) {
    const viewLocals = {
      canAccessAdminPages: hasAdminPageAccess(res.locals.user),
      ...res.locals,
      ...locals,
    };
  
    app.render(view, viewLocals, (error, body) => {
      if (error) {
        console.error(`Impossible de rendre la vue ${view}:`, error);
  
        if (res.headersSent) {
          return res.end();
        }
  
        if (view === 'errors/error') {
          return res.status(500).send('Erreur interne du serveur');
        }
  
        return renderErrorPage(res.req, res, 500);
      }
  
      return res.render('layouts/main', {
        ...viewLocals,
        body,
      });
    });
  }
  
  function wantsJson(req) {
    return req.xhr || req.path.startsWith('/api/') || req.get('accept')?.includes('application/json');
  }
  
  async function isDatabaseConnected() {
    let lastError = null;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await schemaRepository.pingDatabase();
        return true;
      } catch (error) {
        lastError = error;
        await new Promise(resolve => setTimeout(resolve, 150));
      }
    }

    console.warn('Connexion BDD indisponible:', lastError?.message || 'erreur inconnue');
    return false;
  }
  
  let jaugeWorkbookCache = null;
  
  async function loadJaugeWorkbook() {
    const stats = await fs.promises.stat(RECUEIL_JAUGE_XLSX_PATH);
  
    if (
      jaugeWorkbookCache
      && jaugeWorkbookCache.mtimeMs === stats.mtimeMs
      && jaugeWorkbookCache.size === stats.size
    ) {
      return jaugeWorkbookCache.workbook;
    }
  
    const workbook = await readXlsxWorkbook(RECUEIL_JAUGE_XLSX_PATH);
    jaugeWorkbookCache = {
      mtimeMs: stats.mtimeMs,
      size: stats.size,
      workbook,
    };
  
    return workbook;
  }
  
  async function loadJaugeSheetNames() {
    const workbook = await loadJaugeWorkbook();
    const sheetNames = workbook.sheets.map((sheet) => sheet.name).filter(Boolean);
  
    if (!sheetNames.length) {
      return [DEFAULT_JAUGE_SHEET_NAME];
    }
  
    return sheetNames;
  }
  
  function resolveJaugeSheetName(value, sheetNames = [DEFAULT_JAUGE_SHEET_NAME]) {
    const requestedName = String(value || '').trim();
  
    if (!requestedName) {
      return DEFAULT_JAUGE_SHEET_NAME;
    }
  
    return sheetNames.find((sheetName) => (
      sheetName.localeCompare(requestedName, 'fr-FR', { sensitivity: 'base' }) === 0
    )) || DEFAULT_JAUGE_SHEET_NAME;
  }
  
  function buildEmptyJaugeDetailSheet(sheetName = DEFAULT_JAUGE_SHEET_NAME) {
    return {
      variant: 'detail',
      columnHeaders: [
        'JAUGEAGE DU BATEAU:',
        ...Array.from({ length: JAUGE_DETAIL_COLUMN_COUNT - 1 }, (_, index) => (
          index === 2 ? sheetName.toLocaleUpperCase('fr-FR') : `Col ${index + 2}`
        )),
      ],
      rows: Array.from({ length: 36 }, () => []),
    };
  }
  
  function buildJaugeColumnHeaders(headerRow = [], columnCount = 0) {
    return Array.from({ length: columnCount }, (_, index) => {
      const value = String(headerRow[index] ?? '').trim();
      return value || `Col ${index + 1}`;
    });
  }
  
  function buildJaugeSheetFromWorkbookSheet(sheet) {
    const rows = Array.isArray(sheet?.rows) ? sheet.rows : [];
    const firstDataIndex = rows.findIndex((row) => row.some((cell) => String(cell ?? '').trim()));
    const columnCount = Math.max(sheet?.columnCount || 0, ...rows.map((row) => row.length));
  
    if (firstDataIndex === -1 || !columnCount) {
      return buildEmptyJaugeDetailSheet(sheet?.name);
    }
  
    return {
      variant: sheet.name.localeCompare(DEFAULT_JAUGE_SHEET_NAME, 'fr-FR', { sensitivity: 'base' }) === 0
        ? 'list'
        : 'detail',
      columnHeaders: buildJaugeColumnHeaders(rows[firstDataIndex], columnCount),
      rows: rows
        .slice(firstDataIndex + 1)
        .map((row) => Array.from({ length: columnCount }, (_, index) => row[index] ?? '')),
    };
  }
  
  async function loadJaugeSheet(sheetName) {
    const workbook = await loadJaugeWorkbook();
    const sheet = workbook.sheets.find((currentSheet) => (
      currentSheet.name.localeCompare(sheetName, 'fr-FR', { sensitivity: 'base' }) === 0
    )) || workbook.sheets[0];
  
    return buildJaugeSheetFromWorkbookSheet(sheet);
  }
  
  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }
  
  function renderJaugeExcelHtml(grid, columnHeaders = JAUGE_COLUMN_HEADERS) {
    const headerCells = columnHeaders
      .map(header => `<th>${escapeHtml(header)}</th>`)
      .join('');
    const bodyRows = grid
      .map(row => `<tr>${columnHeaders.map((_, index) => `<td>${escapeHtml(row[index] || '')}</td>`).join('')}</tr>`)
      .join('');
  
    return `<!doctype html>
  <html>
  <head>
    <meta charset="utf-8">
    <style>
      table { border-collapse: collapse; font-family: Arial, sans-serif; font-size: 10pt; }
      th, td { border: 1px solid #d9d9d9; height: 22px; padding: 2px 8px; }
      th { background: #f2f3f5; font-weight: 700; text-align: left; }
      td { text-align: left; }
      td:first-child { min-width: 360px; text-align: center; color: #555; }
    </style>
  </head>
  <body>
    <table>
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
  </body>
  </html>`;
  }
  
  const errorPageDefaults = {
    400: {
      title: 'Requête invalide',
      heading: 'Requête invalide',
      message: "La demande ne peut pas être traitée en l'état.",
    },
    403: {
      title: 'Accès refusé',
      heading: 'Accès refusé',
      message: "Vous n'avez pas les droits nécessaires pour accéder à cette page.",
    },
    404: {
      title: 'Page introuvable',
      heading: 'Page introuvable',
      message: "La page demandée n'existe pas ou a été déplacée.",
    },
    413: {
      title: 'Envoi trop lourd',
      heading: 'Envoi trop lourd',
      message: "Les données envoyées sont trop volumineuses. Réessayez avec moins de données ou un fichier plus léger.",
    },
    500: {
      title: 'Erreur serveur',
      heading: 'Erreur serveur',
      message: 'Une erreur interne est survenue. Veuillez réessayer plus tard.',
    },
  };
  
  function normalizeErrorStatus(status) {
    const parsedStatus = Number(status);
    return Number.isInteger(parsedStatus) && parsedStatus >= 400 && parsedStatus < 600
      ? parsedStatus
      : 500;
  }
  
  function defaultErrorAction(req) {
    if (!req.user) {
      return { href: '/login', label: 'Retour à la connexion' };
    }
  
    if (hasAdminPageAccess(req.user)) {
      return { href: '/home', label: "Retour à l'accueil" };
    }
  
    return { href: '/list', label: 'Retour à la liste' };
  }
  
  function renderErrorPage(req, res, status = 500, options = {}) {
    const errorStatus = normalizeErrorStatus(status);
    const defaults = errorPageDefaults[errorStatus] || errorPageDefaults[500];
    const publicMessage = options.message || defaults.message;
  
    if (wantsJson(req)) {
      return res.status(errorStatus).json({ error: publicMessage });
    }
  
    return renderWithLayout(res.status(errorStatus), 'errors/error', {
      title: `${errorStatus} - ${options.title || defaults.title}`,
      error: {
        status: errorStatus,
        title: options.title || defaults.title,
        heading: options.heading || defaults.heading,
        message: publicMessage,
        action: options.action || defaultErrorAction(req),
      },
    });
  }
  
  function payloadTooLargeMessage(req, error = {}) {
    const requestPath = String(req.originalUrl || req.path || '');
  
    if (/\/(?:api\/)?clients(?:\/|$|\?)/.test(requestPath)) {
      if (error.type === 'parameters.too.many') {
        return "Le formulaire client contient trop de champs tarifaires. Réessayez avec moins de lignes ou contactez l'administrateur.";
      }
  
      return "Le formulaire client est trop volumineux. Si vous ajoutez un tarif, vérifiez qu'aucun logo trop lourd n'est joint au formulaire.";
    }
  
    if (/\/(?:api\/)?mesures(?:\/|$|\?)/.test(requestPath)) {
      return "La photo envoyée est trop lourde. Réessayez avec une photo moins volumineuse.";
    }
  
    return errorPageDefaults[413].message;
  }
  
  function handleMutationError(req, res, message, error) {
    console.error(`${message}:`, error);
    const status = error?.statusCode || error?.status || 500;
    return renderErrorPage(req, res, status, { message: error?.publicMessage || message });
  }
  
  function sendMutationSuccess(req, res, redirectUrl, payload = {}) {
    if (wantsJson(req)) {
      return res.json({ success: true, ...payload });
    }
  
    return res.redirect(redirectUrl);
  }
  
  function toArray(value) {
    if (Array.isArray(value)) return value;
    if (typeof value === 'undefined') return [];
    return [value];
  }
  
  function firstValue(value) {
    if (Array.isArray(value)) return value[0];
    return value;
  }
  
  function hasSubmittedField(body, name) {
    return Object.prototype.hasOwnProperty.call(body || {}, name);
  }
  
  function parseNullableNumber(value) {
    const raw = firstValue(value);
    if (raw === undefined || raw === null || raw === '') return null;
    const number = Number(String(raw).replace(',', '.'));
    return Number.isFinite(number) ? number : null;
  }

  function parseNullableWeight(value, preserveWeightDecimals = false) {
    const number = parseNullableNumber(value);
    return number === null ? null : number;
  }
  
  function parseMoneyOrZero(value) {
    const number = parseNullableNumber(value);
    return number === null ? 0 : number;
  }
  
  function parseNullableInt(value) {
    const raw = firstValue(value);
    if (raw === undefined || raw === null || raw === '') return null;
    const number = Number.parseInt(raw, 10);
    return Number.isNaN(number) ? null : number;
  }
  
  function parseAuthorChoice(value) {
    const raw = String(firstValue(value) || '').trim();
    const match = raw.match(/^([a-zA-Z0-9_]+):(\d+)$/);
  
    if (!match) {
      return { source: '', id: null };
    }
  
    return {
      source: match[1],
      id: Number.parseInt(match[2], 10),
    };
  }
  
  function checkboxValue(value) {
    if (Array.isArray(value)) return value.some(checkboxValue);
    if (Buffer.isBuffer(value)) {
      const text = value.toString('utf8').trim().toLowerCase();
      if (['0', 'false', 'off', 'no', 'non'].includes(text)) return false;
      if (['1', 'true', 'on', 'yes', 'oui'].includes(text)) return true;
      return value.some((byte) => byte !== 0);
    }
    if (value === true || value === 1) return true;
    return ['true', 'on', '1', 'yes', 'oui'].includes(String(value ?? '').trim().toLowerCase());
  }
  
  function createValidationError(message) {
    const error = new Error(message);
    error.statusCode = 400;
    error.publicMessage = message;
    return error;
  }
  
  function normalizeLookup(value) {
    return String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('fr-FR')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizePortToken(value) {
    return normalizeLookup(value)
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function materialUsesKilogramPrecision(value) {
    const text = normalizeLookup(value);
    return ['ferraill', 'acier', 'plastiqu'].some((keyword) => text.includes(keyword));
  }

  function materialsUseKilogramPrecision(values = []) {
    const list = Array.isArray(values) ? values : [values];
    return list.some((value) => materialUsesKilogramPrecision(
      typeof value === 'object' && value !== null ? value.nom : value,
    ));
  }
  
  function compareFrenchText(left, right) {
    return String(left || '').localeCompare(String(right || ''), 'fr-FR', {
      numeric: true,
      sensitivity: 'base',
    });
  }
  
  function sortByFrenchKey(rows = [], key = 'name') {
    return [...rows].sort((left, right) => compareFrenchText(left?.[key], right?.[key]));
  }
  
  function todayIsoDate() {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  
  function internalAuthorId(user) {
    const [source, rawId] = String(user?.id || '').split(':');
    const id = Number.parseInt(rawId, 10);
    return source === 'utilisateurs_internes' && Number.isInteger(id) && id > 0 ? id : null;
  }
  
  function userAccountSource(user) {
    return String(user?.id || '').split(':')[0];
  }
  
  function isInternalAccount(user) {
    return userAccountSource(user) === 'utilisateurs_internes';
  }
  
  function isInternalStandardUser(user) {
    return isInternalAccount(user) && !isAdminRole(user);
  }
  
  function isAdminRole(user) {
    return String(user?.role || '').trim().toLowerCase() === 'admin';
  }
  
  function canManageInternalAdminUsers(user) {
    return isAdminRole(user);
  }
  
  function isInternalAdminRole(role) {
    return String(role || '').trim().toLowerCase() === 'admin';
  }
  
  async function loadInternalUserMutationTarget(id) {
    return userRepository.findInternalUserRole(id);
  }
  
  function denyAdminUserMutation(req, res, message = 'Seul un administrateur peut modifier un compte admin.') {
    return renderErrorPage(req, res, 403, {
      message,
    });
  }
  
  function currentUserAuthorName(user) {
    return String(
      user?.name
      || [user?.lastName, user?.firstName].filter(Boolean).join(' ')
      || [user?.firstName, user?.lastName].filter(Boolean).join(' ')
      || user?.login
      || user?.email
      || 'Utilisateur',
    ).trim();
  }
  
  
  function parseMeasureIds(value) {
    const rawValues = Array.isArray(value) ? value : String(value || '').split(',');
  
    return [...new Set(rawValues
      .map((item) => Number.parseInt(String(item).trim(), 10))
      .filter((id) => Number.isInteger(id) && id > 0))]
      .slice(0, 500);
  }
  

  function currentUserProfileTarget(user) {
    const tableName = userAccountSource(user);
    const id = userDatabaseId(user);

    if (!PROFILE_USER_TABLES.includes(tableName) || id === null) {
      throw createValidationError('Ce compte ne peut pas modifier son profil.');
    }

    return { tableName, id };
  }

  async function ensureProfileImageColumns(tableName, connection) {
    if (!PROFILE_USER_TABLES.includes(tableName)) {
      throw createValidationError('Table utilisateur non prise en charge.');
    }

    const columns = await loadTableColumns(tableName);
    if (!columns.has('id')) {
      throw createValidationError('Table utilisateur introuvable.');
    }

    await schemaRepository.ensureLongTextColumns(tableName, [PROFILE_PHOTO_COLUMN, PROFILE_SIGNATURE_COLUMN], connection);
  }

  function normalizeProfileUser(row = {}, fallbackUser = {}) {
    const firstName = row.firstName || fallbackUser.firstName || '';
    const lastName = row.lastName || fallbackUser.lastName || '';
    const name = row.name
      || [lastName, firstName].filter(Boolean).join(' ')
      || fallbackUser.name
      || row.login
      || fallbackUser.login
      || 'Utilisateur';

    return {
      id: fallbackUser.id,
      name,
      firstName,
      lastName,
      email: row.email ?? fallbackUser.email ?? '',
      login: row.login || fallbackUser.login || '',
      role: isInternalAdminRole(row.role ?? fallbackUser.role) ? 'admin' : 'user',
      photoProfile: row.photoProfile ?? fallbackUser.photoProfile ?? '',
      signatureImage: row.signatureImage ?? fallbackUser.signatureImage ?? '',
    };
  }

  async function loadUserProfile(user, connection) {
    const { tableName, id } = currentUserProfileTarget(user);
    await ensureProfileImageColumns(tableName, connection);

    const columns = await loadTableColumns(tableName);
    const columnAliases = [
      ['nom', 'lastName'],
      ['prenom', 'firstName'],
      ['name', 'name'],
      ['email', 'email'],
      ['role', 'role'],
      [PROFILE_PHOTO_COLUMN, 'photoProfile'],
      [PROFILE_SIGNATURE_COLUMN, 'signatureImage'],
    ].filter(([column]) => columns.has(column));

    const loginColumn = columns.has('login') ? 'login' : (columns.has('username') ? 'username' : null);
    if (loginColumn) {
      columnAliases.push([loginColumn, 'login']);
    }

    const row = await userRepository.findAccountById(tableName, columnAliases, id, connection);

    if (!row) {
      throw createValidationError('Utilisateur introuvable.');
    }

    return normalizeProfileUser(row, user);
  }

  function isImageDataUrl(value) {
    const raw = String(value || '').trim();
    return /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(raw);
  }

  function buildProfileFromBody(body = {}) {
    return {
      lastName: String(firstValue(body.lastName) || firstValue(body.lastname) || firstValue(body.nom) || '').trim(),
      firstName: String(firstValue(body.firstName) || firstValue(body.firstname) || firstValue(body.prenom) || '').trim(),
      email: String(firstValue(body.email) || '').trim(),
      login: String(firstValue(body.login) || '').trim(),
      password: String(firstValue(body.password) || ''),
      photoProfileData: String(firstValue(body.photoProfileData) || ''),
      photoProfileUnchanged: firstValue(body.photoProfileUnchanged) === '1',
      signatureData: String(firstValue(body.signatureData) || ''),
      signatureUnchanged: firstValue(body.signatureUnchanged) === '1',
    };
  }

  function validateProfile(profile = {}) {
    const issues = [];
    const textLimits = [
      ['lastName', 'Le nom', 255],
      ['firstName', 'Le prénom', 255],
      ['email', "L'email", 255],
      ['login', 'Le login', 255],
    ];

    if (!profile.lastName) {
      issues.push('Le nom est obligatoire.');
    }

    if (!profile.email) {
      issues.push("L'email est obligatoire.");
    }

    if (!profile.login) {
      issues.push('Le login est obligatoire.');
    }

    textLimits.forEach(([key, label, maxLength]) => {
      if (String(profile[key] || '').length > maxLength) {
        issues.push(`${label} ne doit pas dépasser ${maxLength} caractères.`);
      }
    });

    if (profile.email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(profile.email)) {
      issues.push("L'email n'est pas valide.");
    }

    if (profile.password && profile.password.length < 8) {
      issues.push('Le nouveau mot de passe doit contenir au moins 8 caractères.');
    }

    [
      [profile.photoProfileData, 'La photo de profil'],
      [profile.signatureData, 'La signature'],
    ].forEach(([value, label]) => {
      if (!value) return;
      if (value.length > PROFILE_IMAGE_MAX_LENGTH) {
        issues.push(`${label} est trop volumineuse. Choisissez une image plus légère.`);
      } else if (!isImageDataUrl(value)) {
        issues.push(`${label} doit être une image valide.`);
      }
    });

    if (!issues.length) return null;

    return [
      'Le profil ne peut pas être enregistré pour les raisons suivantes :',
      ...issues.map((issue) => `- ${issue}`),
    ].join('\n');
  }

  async function updateUserProfile(user, profile, connection) {
    const { tableName, id } = currentUserProfileTarget(user);
    await ensureProfileImageColumns(tableName, connection);

    const columns = await loadTableColumns(tableName);
    const fields = [];

    if (columns.has('nom')) fields.push(['nom', profile.lastName]);
    if (columns.has('prenom')) fields.push(['prenom', profile.firstName]);
    if (columns.has('name')) {
      fields.push(['name', [profile.lastName, profile.firstName].filter(Boolean).join(' ') || profile.login]);
    }
    if (columns.has('email')) fields.push(['email', profile.email || null]);

    if (columns.has('login')) {
      fields.push(['login', profile.login]);
    } else if (columns.has('username')) {
      fields.push(['username', profile.login]);
    }

    if (!profile.photoProfileUnchanged && columns.has(PROFILE_PHOTO_COLUMN)) {
      fields.push([PROFILE_PHOTO_COLUMN, profile.photoProfileData || '']);
    }

    if (!profile.signatureUnchanged && columns.has(PROFILE_SIGNATURE_COLUMN)) {
      fields.push([PROFILE_SIGNATURE_COLUMN, profile.signatureData || '']);
    }

    if (profile.password) {
      const passwordColumn = await firstExistingColumn(tableName, PASSWORD_COLUMN_CANDIDATES);
      if (!passwordColumn) {
        throw createValidationError('La colonne de mot de passe est introuvable.');
      }

      fields.push([passwordColumn, hashPassword(profile.password)]);
    }

    await userRepository.updateAccountById(tableName, fields, id, connection);

    return loadUserProfile(user, connection);
  }
  
  function uniqueEmailList(values) {
    const seen = new Set();
    return splitEmailList(values).filter((email) => {
      const key = email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  
  function emailListFromRow(row, columns) {
    return uniqueEmailList(columns.map((column) => row?.[column]));
  }
  
  function emailListFromBody(body = {}, columns = ['email']) {
    const submittedEmails = toArray(body.emails);
    const columnEmails = columns.flatMap((column) => toArray(body[column]));
    const values = submittedEmails.length ? submittedEmails : columnEmails;
    return uniqueEmailList(values);
  }

  function rawEmailListFromBody(body = {}, columns = ['email']) {
    const submittedEmails = toArray(body.emails);
    const columnEmails = columns.flatMap((column) => toArray(body[column]));
    const values = submittedEmails.length ? submittedEmails : columnEmails;

    return values
      .flatMap((value) => String(value || '').split(/[,;\s]+/))
      .map((email) => String(email || '').trim())
      .filter(Boolean);
  }

  function isValidClientEmail(email) {
    return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(email || '').trim());
  }
  


  async function clientPreservesWeightDecimals(connection, clientId) {
    const id = parseNullableInt(clientId);
    if (id === null) return false;

    await ensureClientWeightDecimalColumn(connection);
    return checkboxValue(await clientRepository.findClientWeightDecimalSetting(id, connection));
  }









  async function emailColumnValues(tableName, columns, emails) {
    const existingEmailColumns = await existingColumns(tableName, columns);
    return {
      columns: existingEmailColumns,
      values: existingEmailColumns.map((column, index) => emails[index] || ''),
    };
  }
  
  function buildClientTariffs(body) {
    const portValues = toArray(body.tariffPort);
    const customPortValues = toArray(body.tariffCustomPort);
  
    return portValues
      .map((port, index) => ({
        port: customPortValues[index] || port,
        base: toArray(body.tariffBase)[index] || '',
        over1000: toArray(body.tariffOver1000)[index] || '',
        convoy: toArray(body.tariffConvoy)[index] || '',
        arrival: toArray(body.tariffArrival)[index] || '',
        arrivalConvoy: toArray(body.tariffArrivalConvoy)[index] || '',
        day: toArray(body.tariffDay)[index] || '',
        truckDay: toArray(body.tariffTruckDay)[index] || '',
      }))
      .filter((tariff) => tariff.port || tariff.base || tariff.over1000 || tariff.convoy || tariff.arrival || tariff.arrivalConvoy || tariff.day || tariff.truckDay);
  }
  
  function mapClientTariffRow(row) {
    return {
      id: row.id,
      clientId: row.client_id || row.clientId,
      port: row.port || '',
      base: row.tarif_base ?? row.base ?? '',
      over1000: row.tarif_1000t ?? row.over1000 ?? '',
      convoy: row.tarif_convoi ?? row.convoy ?? '',
      arrival: row.tarif_arrive ?? row.arrival ?? '',
      arrivalConvoy: row.tarif_arrive_convoi ?? row.arrivalConvoy ?? '',
      day: row.tarif_journee ?? row.day ?? '',
      truckDay: row.tarif_journee_camion ?? row.truckDay ?? '',
    };
  }
  
  async function loadClientTariffsForClientIds(clientIds = []) {
    const ids = [...new Set(clientIds.map((id) => Number.parseInt(id, 10)).filter((id) => Number.isInteger(id) && id > 0))];
    const tariffsByClient = new Map();

    if (!ids.length) {
      return tariffsByClient;
    }

    const rows = await clientRepository.findTariffsByClientIds(ids);

    rows.forEach((row) => {
      const tariff = mapClientTariffRow(row);
      const current = tariffsByClient.get(tariff.clientId) || [];
      current.push(tariff);
      tariffsByClient.set(tariff.clientId, current);
    });

    return tariffsByClient;
  }
  
  async function replaceClientTariffs(connection, clientId, tariffs = []) {
    await clientRepository.replaceClientTariffs(connection, clientId, tariffs.map((tariff) => ({
      port: tariff.port || 'Défaut',
      base: parseMoneyOrZero(tariff.base),
      over1000: parseMoneyOrZero(tariff.over1000),
      convoy: parseMoneyOrZero(tariff.convoy),
      arrival: parseMoneyOrZero(tariff.arrival),
      arrivalConvoy: parseMoneyOrZero(tariff.arrivalConvoy),
      day: parseMoneyOrZero(tariff.day),
      truckDay: parseMoneyOrZero(tariff.truckDay),
    })));
  }
  
  function positiveMoney(value) {
    const number = parseNullableNumber(value);
    return number !== null && number > 0 ? number : null;
  }
  
  function isDefaultTariffPort(port) {
    return ['defaut', 'default'].includes(normalizeLookup(port));
  }
  
  function billedPortForMeasure(row) {
    const billingMode = normalizeLookup(row.portFacture || row.port_facture);
    if (billingMode === 'depart') return row.portDepart || row.port_depart;
    if (billingMode === 'arrive' || billingMode === 'arrivee') return row.portArrivee || row.port_arrivee;
    return null;
  }
  
  function findTariffForMeasure(row, tariffs = []) {
    const billedPort = normalizeLookup(billedPortForMeasure(row));

    if (billedPort) {
      const exactTariff = tariffs.find((tariff) => normalizeLookup(tariff.port) === billedPort);
      if (exactTariff) return exactTariff;

      const billedToken = normalizePortToken(billedPort);
      if (billedToken) {
        const tokenMatch = tariffs.find((tariff) => {
          const portToken = normalizePortToken(tariff.port);
          return portToken === billedToken || portToken.includes(billedToken) || billedToken.includes(portToken);
        });
        if (tokenMatch) return tokenMatch;
      }

      return tariffs.find((tariff) => isDefaultTariffPort(tariff.port)) || null;
    }

    const dailyTariff = tariffs.find((tariff) => positiveMoney(tariff.day) !== null || positiveMoney(tariff.truckDay) !== null);
    if (dailyTariff) return dailyTariff;

    return tariffs.find((tariff) => isDefaultTariffPort(tariff.port)) || null;
  }

  function buildDailyTariffEligibility(rows = []) {
    const eligibleMeasureIds = new Set();
    const groups = new Map();

    rows.forEach((row) => {
      if (!checkboxValue(row?.tarif_jour ?? row?.tarifJour)) return;

      const clientId = Number.parseInt(row?.clientId, 10);
      const date = String(row?.date || '').slice(0, 10);
      const measureId = Number.parseInt(row?.id, 10);

      if (!Number.isInteger(clientId) || clientId <= 0) return;
      if (!date || !Number.isInteger(measureId) || measureId <= 0) return;

      const key = `${clientId}|${date}`;
      const current = groups.get(key) || [];
      current.push({
        id: measureId,
        createdAt: row?.createdAt || '',
      });
      groups.set(key, current);
    });

    groups.forEach((entries) => {
      entries.sort((left, right) => (
        previousEntrySortTime(left.createdAt) - previousEntrySortTime(right.createdAt)
        || left.id - right.id
      ));

      if (entries[0]?.id) {
        eligibleMeasureIds.add(entries[0].id);
      }
    });

    return eligibleMeasureIds;
  }
  
  function rateForMeasureTariff(row, tariff, options = {}) {
    if (!tariff) return null;
  
    if (checkboxValue(row.tarif_jour ?? row.tarifJour)) {
      const dailyRate = positiveMoney(tariff.day) ?? positiveMoney(tariff.truckDay);
      return options.isDailyTariffEligible === true ? (dailyRate ?? 0) : 0;
    }

    const tonnage = parseNullableNumber(row.tonnage ?? row.tonnage_resultant ?? row.poidsMarchandises);
    const over1000Rate = tonnage !== null && tonnage > 1000 ? positiveMoney(tariff.over1000) : null;
    if (over1000Rate !== null) return over1000Rate;

    const billingMode = normalizeLookup(row.portFacture || row.port_facture);
    if (!['depart', 'arrive', 'arrivee'].includes(billingMode)) return null;
    const isArrival = billingMode !== 'depart';
    const isConvoy = checkboxValue(row.convoi);
  
    if (isArrival) {
      if (isConvoy) {
        return positiveMoney(tariff.arrivalConvoy)
          ?? positiveMoney(tariff.arrival)
          ?? positiveMoney(tariff.convoy)
          ?? positiveMoney(tariff.base);
      }
  
      return positiveMoney(tariff.arrival) ?? positiveMoney(tariff.base);
    }
  
    if (isConvoy) {
      return positiveMoney(tariff.convoy) ?? positiveMoney(tariff.base);
    }
  
    const baseRate = positiveMoney(tariff.base);
    if (baseRate !== null) return baseRate;

    return null;
  }
  
  async function attachTariffsToMeasureRows(rows = []) {
    const tariffsByClient = await loadClientTariffsForClientIds(rows.map((row) => row.clientId));
    const dailyTariffEligibleMeasureIds = buildDailyTariffEligibility(rows);
  
    return rows.map((row) => {
      const tariff = findTariffForMeasure(row, tariffsByClient.get(row.clientId) || []);
      const rate = rateForMeasureTariff(row, tariff, {
        isDailyTariffEligible: dailyTariffEligibleMeasureIds.has(Number.parseInt(row.id, 10)),
      });
  
      return {
        ...row,
        tarif: rate === null ? null : Number(rate.toFixed(2)),
        tarifRate: rate,
        tarifPort: tariff?.port || null,
      };
    });
  }
  
  function buildClientFromBody(body = {}) {
    const password = firstValue(body.loginPassword !== undefined ? body.loginPassword : body.password);
    const storedPassword = firstValue(body.storedLoginPassword !== undefined ? body.storedLoginPassword : body.storedPassword);
    const emails = emailListFromBody(body, CLIENT_EMAIL_COLUMNS);
    const rawEmails = rawEmailListFromBody(body, CLIENT_EMAIL_COLUMNS);
    const invalidEmails = rawEmails.filter((email) => !isValidClientEmail(email));
    const rawBonEmails = rawEmailListFromBody({
      emails: [
        ...toArray(body.emailBon),
        ...toArray(body.email_bon),
      ],
    });
    const emailBon = uniqueEmailList([
      ...toArray(body.emailBon),
      ...toArray(body.email_bon),
    ])[0] || '';
  
    return {
      id: body.id,
      name: String(body.name || body.nom || '').trim(),
      contact: String(body.contact || '').trim(),
      contactAddress: String(body.contactAddress || body.address || '').trim(),
      phone: String(body.phone || body.telephone || '').trim(),
      email: emails[0] || '',
      emails,
      invalidEmails: [
        ...invalidEmails,
        ...rawBonEmails.filter((email) => !isValidClientEmail(email)),
      ],
      emailBon,
      vatNumber: String(body.vatNumber || body.tva || '').trim(),
      billingCode: String(body.billingCode || '').trim(),
      invoiceByEmail: body.invoiceByEmail === 'on',
      preserveWeightDecimals: checkboxValue(body.preserveWeightDecimals ?? body.poids_decimales),
      logoData: body.logoData || '',
      logoUnchanged: firstValue(body.logoUnchanged) === '1',
      loginIdentifier: String(body.loginIdentifier || body.login || '').trim(),
      password: String(password || ''),
      storedPassword: String(storedPassword || ''),
      tariffs: buildClientTariffs(body),
    };
  }

  function validateClient(client = {}, options = {}) {
    const action = options.action || 'enregistré';
    const issues = [];
    const textLimits = [
      ['name', 'Le nom client', 255],
      ['contact', 'Le contact', 255],
      ['phone', 'Le téléphone', 64],
      ['emailBon', "L'email bon", 255],
      ['vatNumber', 'Le numéro de TVA', 64],
      ['billingCode', 'Le code facturation', 64],
      ['loginIdentifier', "L'identifiant", 255],
    ];
  
    if (!client.name) {
      issues.push('Le nom client est obligatoire.');
    }
  
    textLimits.forEach(([key, label, maxLength]) => {
      const value = String(client[key] || '');
      if (value.length > maxLength) {
        issues.push(`${label} ne doit pas dépasser ${maxLength} caractères.`);
      }
    });
  
    if (String(client.contactAddress || '').length > 1000) {
      issues.push("L'adresse contact ne doit pas dépasser 1000 caractères.");
    }
  
    (client.emails || []).forEach((email, index) => {
      if (String(email || '').length > 255) {
        issues.push(`L'email ${index + 1} ne doit pas dépasser 255 caractères.`);
      }
    });
  
    [...new Set(client.invalidEmails || [])].forEach((email) => {
      issues.push(`L'adresse email "${email}" n'est pas valide.`);
    });
  
    if ((client.emails || []).length > CLIENT_EMAIL_COLUMNS.length) {
      issues.push(`Le client ne peut pas avoir plus de ${CLIENT_EMAIL_COLUMNS.length} emails.`);
    }
  
    if (client.logoData && String(client.logoData).length > 700 * 1024) {
      issues.push('Le logo est trop volumineux. Choisissez une image plus légère.');
    }
  
    (client.tariffs || []).forEach((tariff, index) => {
      const rowLabel = `tarif ${index + 1}`;
      const port = String(tariff.port || '').trim();
      const moneyFields = [
        ['base', 'Tarif de base'],
        ['over1000', 'Tarif > 1000 tonnes'],
        ['convoy', 'Tarif convoi'],
        ['arrival', 'Tarif arrivé'],
        ['arrivalConvoy', 'Tarif arrivé convoi'],
        ['day', 'Tarif journée'],
        ['truckDay', 'Tarif journée camion'],
      ];
  
      if (!port) {
        issues.push(`Le ${rowLabel} doit avoir un port ou une option.`);
      } else if (port.length > 255) {
        issues.push(`Le port du ${rowLabel} ne doit pas dépasser 255 caractères.`);
      }
  
      moneyFields.forEach(([key, label]) => {
        const rawValue = String(tariff[key] ?? '').trim();
        const number = parseNullableNumber(rawValue);
        if (!rawValue) return;
        if (number === null) {
          issues.push(`${label} du ${rowLabel} doit être un montant valide.`);
        } else if (number < 0) {
          issues.push(`${label} du ${rowLabel} ne peut pas être négatif.`);
        }
      });
    });
  
    if (!issues.length) return null;
  
    return [
      `Le client ne peut pas être ${action} pour les raisons suivantes :`,
      ...issues.map((issue) => `- ${issue}`),
    ].join('\n');
  }

  function clientColumnLabel(column) {
    const normalizedColumn = String(column || '').trim().toLowerCase();
    const labels = {
      nom: 'Le nom client',
      contact: 'Le contact',
      adresse: "L'adresse contact",
      telephone: 'Le téléphone',
      email: "L'email principal",
      email_bon: "L'email bon",
      numero_tva: 'Le numéro de TVA',
      code_facturation: 'Le code facturation',
      logo_base64: 'Le logo',
      login: "L'identifiant",
      password: 'Le mot de passe',
      mot_de_passe: 'Le mot de passe',
      password_hash: 'Le mot de passe',
      port: 'Le port du tarif',
      tarif_base: 'Le tarif de base',
      tarif_1000t: 'Le tarif > 1000 tonnes',
      tarif_convoi: 'Le tarif convoi',
      tarif_arrive: 'Le tarif arrivé',
      tarif_arrive_convoi: 'Le tarif arrivé convoi',
      tarif_journee: 'Le tarif journée',
      tarif_journee_camion: 'Le tarif journée camion',
    };
  
    if (/^mail\d+$/.test(normalizedColumn)) return "L'un des emails";
    if (/^mail_bon\d+$/.test(normalizedColumn)) return "L'un des emails bon";
    return labels[normalizedColumn] || 'Un champ du formulaire';
  }

  function explainClientMutationError(error, fallbackMessage) {
    if (error?.publicMessage) return error.publicMessage;
  
    const sqlMessage = String(error?.sqlMessage || error?.message || '');
    const columnMatch = sqlMessage.match(/column '([^']+)'/i)
      || sqlMessage.match(/field '([^']+)'/i);
    const columnLabel = clientColumnLabel(columnMatch?.[1]);
  
    if (error?.code === 'ER_DUP_ENTRY') {
      const duplicateTarget = String(error?.sqlMessage || '').match(/key '([^']+)'/i)?.[1] || '';
      const targetLabel = /login/i.test(duplicateTarget)
        ? "L'identifiant"
        : (/email|mail/i.test(duplicateTarget) ? "L'email" : 'Une valeur unique');
      return `${fallbackMessage} : ${targetLabel} est déjà utilisé par un autre client. Modifiez cette valeur puis réessayez.`;
    }
  
    if (error?.code === 'ER_DATA_TOO_LONG' || /Data too long for column/i.test(sqlMessage)) {
      return `${fallbackMessage} : ${columnLabel} est trop long. Raccourcissez cette valeur puis réessayez.`;
    }
  
    if (error?.code === 'ER_BAD_NULL_ERROR' || /cannot be null/i.test(sqlMessage)) {
      return `${fallbackMessage} : ${columnLabel} est obligatoire. Complétez ce champ puis réessayez.`;
    }
  
    if (error?.code === 'ER_NO_DEFAULT_FOR_FIELD') {
      return `${fallbackMessage} : ${columnLabel} est obligatoire dans la base de données. Complétez ce champ puis réessayez.`;
    }
  
    if (error?.code === 'ER_TRUNCATED_WRONG_VALUE' || error?.code === 'ER_WARN_DATA_OUT_OF_RANGE') {
      return `${fallbackMessage} : un montant ou un nombre n'a pas le bon format. Vérifiez les tarifs saisis puis réessayez.`;
    }
  
    if (error?.code === 'ER_NO_REFERENCED_ROW_2' || error?.code === 'ER_ROW_IS_REFERENCED_2') {
      return `${fallbackMessage} : une donnée liée à ce client empêche l'enregistrement. Vérifiez les tarifs ou les éléments rattachés.`;
    }
  
    if (error?.code === 'ER_NET_PACKET_TOO_LARGE' || /packet.*too large/i.test(sqlMessage)) {
      return `${fallbackMessage} : le formulaire est trop volumineux. Réessayez avec un logo plus léger ou moins de lignes tarifaires.`;
    }
  
    return `${fallbackMessage} : le serveur a refusé l'enregistrement. Vérifiez les champs du formulaire puis réessayez.`;
  }
  
  async function updateClientInDatabase(id, client, connection) {
    await ensureClientConnectionColumnsOptional(connection);
    const passwordChanged = Boolean(client.password) && client.password !== client.storedPassword;
    const passwordColumn = passwordChanged
      ? await firstExistingColumn('clients', PASSWORD_COLUMN_CANDIDATES)
      : null;
    if (passwordChanged && !passwordColumn) {
      throw createValidationError('La colonne de mot de passe client est introuvable.');
    }
    const emailFields = await emailColumnValues('clients', CLIENT_EMAIL_COLUMNS, client.emails);
    const bonEmailFields = await emailColumnValues('clients', CLIENT_BON_EMAIL_COLUMNS, [client.emailBon]);
    const assignments = [
      'nom = ?',
      'contact = ?',
      'adresse = ?',
      'telephone = ?',
      ...emailFields.columns.map((column) => `${quoteIdentifier(column)} = ?`),
      ...bonEmailFields.columns.map((column) => `${quoteIdentifier(column)} = ?`),
      'numero_tva = ?',
      'code_facturation = ?',
      'facture_par_email = ?',
      `${quoteIdentifier(CLIENT_WEIGHT_DECIMAL_COLUMN)} = ?`,
      'login = ?',
    ];
    const values = [
      client.name,
      client.contact,
      client.contactAddress,
      client.phone,
      ...emailFields.values,
      ...bonEmailFields.values,
      client.vatNumber,
      client.billingCode,
      client.invoiceByEmail ? 1 : 0,
      client.preserveWeightDecimals ? 1 : 0,
      client.loginIdentifier || null,
    ];
  
    if (!client.logoUnchanged) {
      assignments.splice(assignments.length - 1, 0, 'logo_base64 = ?');
      values.splice(values.length - 1, 0, client.logoData);
    }
  
    if (passwordChanged && passwordColumn) {
      assignments.push(`${quoteIdentifier(passwordColumn)} = ?`);
      values.push(hashPassword(client.password));
    }
  
    await clientRepository.updateClient(id, assignments, values, connection);
  }
  
  function buildBoatFromBody(body) {
    return {
      name: String(body.name || body.nom || '').trim(),
      immatriculation: String(body.immatriculation || body.identification || '').trim(),
      phone: String(body.phone || body.telephone || '').trim(),
      email: String(body.email || '').trim(),
      isBateauAEchelle: checkboxValue(body.isBateauAEchelle) || checkboxValue(body.bateau_8_echelle),
      enfoncementVide: parseNullableNumber(body.enfoncement_vide),
      enfoncementMax: parseNullableNumber(body.enfoncement_max),
      hauteurPlatBord: parseNullableNumber(body.hauteur_plat_bord),
      longueur: parseNullableNumber(body.longueur),
      largeur: parseNullableNumber(body.largeur),
      poidsTotal: parseNullableNumber(body.poids_total),
    };
  }
  
  function validateBoat(boat) {
    if (!boat.name) {
      return 'Le nom du bateau est obligatoire.';
    }
  
    if (boat.enfoncementVide === null) {
      return "L'enfoncement à vide est obligatoire.";
    }
  
    if (boat.enfoncementMax === null) {
      return "L'enfoncement maximum est obligatoire.";
    }
  
    return null;
  }
  
  function buildBoatCorrespondences(body = {}) {
    const enfoncements = toArray(body.correspondance_enfoncement);
    const weights = toArray(body.correspondance_poids);
    const dates = toArray(body.correspondance_date);
    const remarks = toArray(body.correspondance_remarque);
    const rowCount = Math.max(enfoncements.length, weights.length, dates.length, remarks.length);
  
    return Array.from({ length: rowCount }, (_, index) => ({
      enfoncement: parseNullableNumber(enfoncements[index]),
      poids: parseNullableNumber(weights[index]),
      dateMesure: dates[index] ? normalizeDateForInput(dates[index]) : '',
      remarque: String(remarks[index] || '').trim(),
    })).filter((row) => (
      row.enfoncement !== null
      || row.poids !== null
      || row.remarque
    ));
  }
  
  
  
  async function boatCorrespondenceWeightColumn() {
    return firstExistingColumn('bateau_correspondances', ['tonnage', 'poids']);
  }
  
  async function boatCorrespondenceWeightSelectExpression() {
    const columns = await existingColumns('bateau_correspondances', ['poids', 'tonnage']);
    return boatRepository.correspondenceWeightSelectExpression(columns);
  }
  
  
  async function saveBoat(body = {}, id = null) {
    const boat = buildBoatFromBody(body);
    const validationError = validateBoat(boat);

    if (validationError) {
      throw createValidationError(validationError);
    }

    const correspondences = buildBoatCorrespondences(body);
    await ensureBoatCorrespondenceTable();
    const weightColumn = await boatCorrespondenceWeightColumn();

    if (!weightColumn) {
      throw createValidationError('La colonne de poids des correspondances bateau est introuvable.');
    }

    const values = [
      boat.name,
      boat.immatriculation,
      boat.phone,
      boat.email,
      boat.isBateauAEchelle ? 1 : 0,
      boat.enfoncementVide,
      boat.enfoncementMax,
      boat.hauteurPlatBord,
      boat.longueur,
      boat.largeur,
      boat.poidsTotal,
    ];

    return boatRepository.saveBoat(id, values, correspondences, weightColumn);
  }
  
  function normalizeInternalUser(row) {
    return {
      id: row.id,
      lastName: row.lastName || row.nom || row.name || '',
      firstName: row.firstName || row.prenom || '',
      email: row.email || '',
      login: row.login || '',
      storedPassword: row.storedPassword || row.password || row.mot_de_passe || row.password_hash || '',
      role: isInternalAdminRole(row.role) ? 'admin' : 'user',
    };
  }
  
  async function loadInternalUsers() {
    try {
      const passwordColumn = await firstExistingColumn('utilisateurs_internes', PASSWORD_COLUMN_CANDIDATES);
      const rows = await userRepository.findInternalUsers(passwordColumn);
      return rows.map(normalizeInternalUser);
    } catch (error) {
      console.error('Impossible de charger les utilisateurs internes:', error.message);
      return [];
    }
  }
  
  function normalizePort(row) {
    return {
      id: row.id,
      name: row.name || row.nom || '',
      measureCount: Number(row.measureCount || 0),
      tariffCount: Number(row.tariffCount || 0),
    };
  }
  
  async function loadPortsForAdmin() {
    try {
      const rows = await portRepository.findPortsWithUsage();
      return rows.map(normalizePort);
    } catch (error) {
      console.error('Impossible de charger les ports:', error.message);
      return [];
    }
  }
  
  function buildPortFromBody(body = {}) {
    return {
      name: String(body.name || body.nom || '').trim(),
    };
  }
  
  function validatePort(port) {
    if (!port.name) {
      return 'Le nom du port est obligatoire.';
    }
  
    if (port.name.length > 120) {
      return 'Le nom du port est trop long.';
    }
  
    return null;
  }
  
  function buildInternalUserFromBody(body = {}) {
    const password = firstValue(body.password);
    const storedPassword = firstValue(body.storedPassword);
  
    return {
      lastName: String(body.lastName || body.nom || '').trim(),
      firstName: String(body.firstName || body.prenom || '').trim(),
      email: String(body.email || '').trim(),
      login: String(body.login || '').trim(),
      password: String(password || ''),
      storedPassword: String(storedPassword || ''),
      role: String(body.role || '').trim().toLowerCase() === 'admin' ? 'admin' : 'user',
    };
  }
  
  function internalUserDatabaseRole(user) {
    return user.role === 'admin' ? 'admin' : 'utilisateur';
  }
  
  function validateInternalUser(user, { isCreate = false } = {}) {
    if (!user.login) {
      return 'Le login est obligatoire.';
    }
  
    if (isCreate && !user.password) {
      return 'Le mot de passe est obligatoire.';
    }
  
    return null;
  }
  
  
  const MEASURE_AUTHOR_SOURCES = Object.freeze([
    { table: 'utilisateurs_internes', source: 'utilisateurs_internes' },
    { table: 'utilisateurs', source: 'utilisateurs' },
    { table: 'users', source: 'users' },
  ]);
  
  async function loadMeasureAuthorsFromTable(config) {
    const columns = await loadTableColumns(config.table);
    if (!columns.has('id')) return [];

    const columnAliases = [
      ['nom', 'lastName'],
      ['prenom', 'firstName'],
      ['name', 'name'],
      ['email', 'email'],
    ].filter(([column]) => columns.has(column));
    const orderColumns = columnAliases.map(([column]) => column);

    const loginColumn = columns.has('login') ? 'login' : (columns.has('username') ? 'username' : null);
    if (loginColumn) {
      columnAliases.push([loginColumn, 'login']);
      orderColumns.push(loginColumn);
    }

    return userRepository.findAuthorAccounts(config.table, config.source, columnAliases, orderColumns);
  }
  
  async function loadMeasureAuthors(user = null) {
    const authorRows = (await Promise.all(
      MEASURE_AUTHOR_SOURCES.map((config) => loadMeasureAuthorsFromTable(config)),
    )).flat();
  
    const seen = new Set();
    const authors = authorRows
      .map((row) => {
        const id = Number.parseInt(row.id, 10);
        const source = String(row.source || '').trim();
        if (!source || !Number.isInteger(id) || id <= 0) return null;
  
        const displayName = String(
          row.name
          || [row.lastName, row.firstName].filter(Boolean).join(' ')
          || row.login
          || row.email
          || '',
        ).trim();
  
        if (!displayName) return null;
  
        return {
          id: `${source}:${id}`,
          source,
          databaseId: id,
          name: displayName,
          login: row.login || '',
          email: row.email || '',
        };
      })
      .filter(Boolean)
      .filter((author) => {
        const key = author.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((left, right) => left.name.localeCompare(right.name, 'fr-FR', { sensitivity: 'base' }));
  
    if (!isInternalStandardUser(user)) {
      return authors;
    }
  
    const currentAuthorId = internalAuthorId(user);
    if (!currentAuthorId) return [];
  
    const currentAuthorKey = `utilisateurs_internes:${currentAuthorId}`;
    const currentAuthor = authors.find((author) => author.id === currentAuthorKey);
  
    return [currentAuthor || {
      id: currentAuthorKey,
      source: 'utilisateurs_internes',
      databaseId: currentAuthorId,
      name: currentUserAuthorName(user),
      login: user.login || '',
      email: user.email || '',
    }];
  }
  
  function buildPreviousMeasureLookup(options = {}) {
    return measureRepository.previousMeasureLookup({
      referenceDate: normalizeDateForInput(options.referenceDate || todayIsoDate()),
      excludeMeasureId: parseNullableInt(options.excludeMeasureId),
    });
  }

  async function loadMeasureFormOptions(user = null, options = {}) {
    await ensureClientWeightDecimalColumn();
    const previousMeasureLookup = buildPreviousMeasureLookup(options);

    const [clients, bateaux, affreteurs, ports, materiaux, authors] = await Promise.all([
      clientRepository.findClientOptions(),
      boatRepository.findBoatOptions(previousMeasureLookup),
      affreteurRepository.findAffreteurOptions(),
      portRepository.findPortNames(),
      portRepository.findMaterialNames(),
      loadMeasureAuthors(user),
    ]);
    const correspondencesByBoat = await loadBoatCorrespondences(bateaux.map((bateau) => bateau.id));
  
    return {
      clients: sortByFrenchKey(clients),
      bateaux: sortByFrenchKey(bateaux).map((bateau) => ({
        ...bateau,
        isBateauAEchelle: checkboxValue(bateau.isBateauAEchelle),
        correspondences: correspondencesByBoat.get(Number.parseInt(bateau.id, 10)) || [],
      })),
      affreteurs: sortByFrenchKey(affreteurs),
      ports: ports.map((row) => row.name).filter(Boolean).sort(compareFrenchText),
      materiaux: materiaux.map((row) => row.name).filter(Boolean).sort(compareFrenchText),
      authors: sortByFrenchKey(authors),
    };
  }
  
  async function loadPortNames() {
    const rows = await portRepository.findPortNames();
    return rows.map((row) => row.name || row).filter(Boolean);
  }
  
  function previousEntrySortTime(value) {
    if (!value) return 0;
    if (value instanceof Date) return value.getTime();
    const parsed = Date.parse(String(value).slice(0, 19));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  
  function previousEntryNumberKey(value) {
    if (value === null || value === undefined || value === '') return '';
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(3) : String(value).trim();
  }
  
  function previousEntryDedupKey(entry) {
    const chargeKey = previousEntryNumberKey(entry.enfoncementCharge);
    const fallbackDraftKey = chargeKey || previousEntryNumberKey(entry.enfoncementVide);
  
    return [
      entry.date || '',
      fallbackDraftKey,
      previousEntryNumberKey(entry.poidsAnnonce),
      previousEntryNumberKey(entry.tonnageNet),
    ].join('|');
  }

  function previousMeasureEntryHasVideDraftSource(row = {}) {
    return checkboxValue(row.hasVideReadings)
      || parseNullableNumber(row.enfoncementVideManuel) !== null;
  }

  function previousMeasureEntryHasManualVideWeight(row = {}) {
    return checkboxValue(row.poidsVideSaisiManuellement)
      && parseNullableNumber(row.poidsVide) !== null;
  }

  function previousEntryFallbackTonnage(row = {}, currentTonnage = null) {
    const merchandiseTotal = parseNullableNumber(row.marchandisesTotal);
    if (merchandiseTotal !== null && merchandiseTotal > 0) return merchandiseTotal;

    const announcedWeight = parseNullableNumber(row.poidsAnnonce);
    if (announcedWeight !== null) return announcedWeight;

    return currentTonnage;
  }

  function previousEntryPdfHref(entry = {}) {
    if (entry.measureId) {
      return `/mesures/${encodeURIComponent(entry.measureId)}/pdf?previous=1`;
    }

    if (entry.ficheId) {
      return `/bateau/fiches/${encodeURIComponent(entry.ficheId)}/pdf`;
    }

    return '';
  }
  
  function mapBoatPreviousEntry(row) {
    const measureId = Number.parseInt(row.measureId, 10);
    const ficheId = Number.parseInt(row.ficheId, 10);
    const isMeasureWithoutVideDraftSource = row.sourceType === 'mesure' && !previousMeasureEntryHasVideDraftSource(row);
    const hasManualVideWeight = row.sourceType === 'mesure' && previousMeasureEntryHasManualVideWeight(row);
    const entry = {
      boatId: Number.parseInt(row.boatId, 10),
      date: row.date || '',
      enfoncementVide: row.enfoncementVide,
      enfoncementCharge: row.enfoncementCharge,
      poidsVide: row.poidsVide,
      poidsCharge: row.poidsCharge,
      poidsAnnonce: row.poidsAnnonce,
      tonnageNet: row.tonnageNet,
      sortDate: row.sortDate || row.date || '',
      createdAt: row.createdAt || '',
      sourceId: Number.parseInt(row.sourceId, 10) || 0,
      measureId: Number.isInteger(measureId) && measureId > 0 ? measureId : null,
      ficheId: Number.isInteger(ficheId) && ficheId > 0 ? ficheId : null,
    };

    if (isMeasureWithoutVideDraftSource) {
      entry.enfoncementVide = null;
      if (!hasManualVideWeight) {
        entry.poidsVide = null;
        entry.tonnageNet = previousEntryFallbackTonnage(row, entry.tonnageNet);
      }
    }

    entry.pdfHref = previousEntryPdfHref(entry);
    return entry;
  }
  
  function displayBoatPreviousEntry(entry) {
    return {
      date: entry.date || '',
      enfoncementVide: entry.enfoncementVide,
      enfoncementCharge: entry.enfoncementCharge,
      poidsVide: entry.poidsVide,
      poidsCharge: entry.poidsCharge,
      poidsAnnonce: entry.poidsAnnonce,
      tonnageNet: entry.tonnageNet,
      measureId: entry.measureId || null,
      pdfHref: entry.pdfHref || '',
    };
  }
  
  async function loadBoatPreviousEntries(boatIds = []) {
    const ids = [...new Set(boatIds
      .map((id) => Number.parseInt(id, 10))
      .filter((id) => Number.isInteger(id) && id > 0))];
    const previousByBoat = new Map();
  
    if (!ids.length) return previousByBoat;
  
    await ensureMeasureManualEmptyWeightColumn();
    const measurementRows = await boatRepository.findPreviousMeasureEntries(ids);
  
    let ficheRows = [];
  
    try {
      await ensureBoatFichesTable();
      ficheRows = await boatRepository.findPreviousFicheEntries(ids);
    } catch (error) {
      console.error('Impossible de preparer les fiches bateau:', error.message);
    }
  
    [...measurementRows, ...ficheRows]
      .map(mapBoatPreviousEntry)
      .filter((entry) => Number.isInteger(entry.boatId) && entry.boatId > 0)
      .forEach((entry) => {
        const currentRows = previousByBoat.get(entry.boatId) || [];
        currentRows.push(entry);
        previousByBoat.set(entry.boatId, currentRows);
      });
  
    previousByBoat.forEach((entries, boatId) => {
      const seen = new Set();
      const sortedRows = entries
        .sort((left, right) => (
          previousEntrySortTime(right.sortDate) - previousEntrySortTime(left.sortDate)
          || Number(Boolean(right.measureId)) - Number(Boolean(left.measureId))
          || previousEntrySortTime(right.createdAt) - previousEntrySortTime(left.createdAt)
          || right.sourceId - left.sourceId
        ))
        .filter((entry) => {
          const key = previousEntryDedupKey(entry);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, 50)
        .map(displayBoatPreviousEntry);
  
      previousByBoat.set(boatId, sortedRows);
    });
  
    return previousByBoat;
  }
  
  async function loadBoatCorrespondences(boatIds = []) {
    const ids = [...new Set(boatIds
      .map((id) => Number.parseInt(id, 10))
      .filter((id) => Number.isInteger(id) && id > 0))];
    const correspondencesByBoat = new Map();
  
    if (!ids.length) return correspondencesByBoat;
  
    try {
      await ensureBoatCorrespondenceTable();
    } catch (error) {
      console.error('Impossible de preparer les correspondances bateau:', error.message);
      return correspondencesByBoat;
    }
  
    const weightExpression = await boatCorrespondenceWeightSelectExpression();
    if (!weightExpression) return correspondencesByBoat;
  
    const rows = await boatRepository.findCorrespondencesByBoatIds(ids, weightExpression);
  
    rows.forEach((row) => {
      const boatId = Number.parseInt(row.boatId, 10);
      const currentRows = correspondencesByBoat.get(boatId) || [];
      currentRows.push({
        id: row.id,
        enfoncement: row.enfoncement,
        poids: row.poids,
        dateMesure: row.dateMesure || '',
        remarque: row.remarque || '',
      });
      correspondencesByBoat.set(boatId, currentRows);
    });
  
    return correspondencesByBoat;
  }

  function polynomialDegree7(xs = [], ys = [], x) {
    let sum = 0;

    for (let i = 0; i < 8; i += 1) {
      let li = ys[i];

      for (let j = 0; j < 8; j += 1) {
        if (i !== j) {
          li *= (x - xs[j]) / (xs[i] - xs[j]);
        }
      }

      sum += li;
    }

    return sum;
  }

  function normalizedBoatCorrespondencePoints(correspondences = []) {
    const rawPoints = correspondences
      .map((correspondence) => ({
        e: parseNullableNumber(correspondence.enfoncement),
        p: parseNullableNumber(correspondence.poids),
      }))
      .filter((point) => point.e !== null && point.p !== null);
    const positiveDrafts = rawPoints
      .map((point) => point.e)
      .filter((draftValue) => draftValue > 0);
    const seriesLooksLikeMeters = positiveDrafts.length > 0
      && positiveDrafts.every((draftValue) => draftValue <= 20);
    const seenDrafts = new Set();

    return rawPoints
      .map((point) => ({
        e: seriesLooksLikeMeters && point.e > 0 ? point.e * 100 : point.e,
        p: point.p,
      }))
      .filter((point) => {
        const draftKey = point.e.toFixed(6);
        if (seenDrafts.has(draftKey)) return false;
        seenDrafts.add(draftKey);
        return true;
      })
      .sort((left, right) => left.e - right.e);
  }

  function draftForBoatCorrespondencePoints(value, points = []) {
    const rawDraft = parseNullableNumber(value);
    if (rawDraft === null) return null;
    if (rawDraft <= 0 || rawDraft > 20 || !points.length) return rawDraft;

    const draftAsCentimeters = rawDraft * 100;
    const minimumDraft = points[0].e;
    const maximumDraft = points[points.length - 1].e;
    const rawDraftInRange = rawDraft >= minimumDraft && rawDraft <= maximumDraft;
    const centimeterDraftInRange = draftAsCentimeters >= minimumDraft && draftAsCentimeters <= maximumDraft;

    if (centimeterDraftInRange && !rawDraftInRange) return draftAsCentimeters;
    if (rawDraftInRange && !centimeterDraftInRange) return rawDraft;
    return normalizeDraftInCentimeters(rawDraft);
  }

  function boatWeightFromDraft(draft, correspondences = []) {
    const points = normalizedBoatCorrespondencePoints(correspondences);
    if (points.length < 8) return null;

    const x = draftForBoatCorrespondencePoints(draft, points);
    if (x === null) return null;

    const selectedPoints = [...points]
      .sort((left, right) => Math.abs(left.e - x) - Math.abs(right.e - x) || left.e - right.e)
      .slice(0, 8);
    const weight = polynomialDegree7(
      selectedPoints.map((point) => point.e),
      selectedPoints.map((point) => point.p),
      x,
    );

    return Number.isFinite(weight) ? weight : null;
  }

  async function loadBoatFicheSlip(id) {
    const ficheId = parseNullableInt(id);
    if (ficheId === null) return null;

    await ensureBoatFichesTable();
    const fiche = await boatRepository.findBoatFicheById(ficheId);
    if (!fiche) return null;

    const correspondencesByBoat = await loadBoatCorrespondences([fiche.bateauId]);
    const correspondences = correspondencesByBoat.get(Number.parseInt(fiche.bateauId, 10)) || [];
    const poidsVide = boatWeightFromDraft(fiche.enfoncementVide, correspondences);
    const poidsCharge = boatWeightFromDraft(fiche.enfoncementCharge, correspondences);
    const computedTonnage = poidsCharge !== null && poidsVide !== null
      ? poidsCharge - poidsVide
      : null;
    const tonnage = parseNullableNumber(fiche.tonnage) ?? computedTonnage ?? parseNullableNumber(fiche.poidsAnnonce);

    return {
      ...fiche,
      client: '-',
      auteur: '',
      portDepart: '-',
      portArrivee: '-',
      poidsVide,
      poidsCharge,
      tonnage,
      cacherSaisieVide: 1,
      enfoncements: {},
      marchandises: [{
        nom: 'Historique bateau',
        poids: tonnage,
        bon_livraison: '-',
      }],
      photos: [],
    };
  }
  
  async function loadBoatsForPage() {
    const rows = await boatRepository.findAllBoats();
    const boatIds = rows.map((row) => row.id);
    const [previousByBoat, correspondencesByBoat] = await Promise.all([
      loadBoatPreviousEntries(boatIds),
      loadBoatCorrespondences(boatIds),
    ]);

    const weightFromEntryOrDraft = (currentWeight, draft, correspondences) => (
      parseNullableNumber(currentWeight) !== null
        ? currentWeight
        : boatWeightFromDraft(draft, correspondences)
    );
  
    return sortByFrenchKey(rows).map((row) => ({
      ...row,
      isBateauAEchelle: checkboxValue(row.isBateauAEchelle),
      correspondences: correspondencesByBoat.get(Number.parseInt(row.id, 10)) || [],
    })).map((row) => {
      const boatId = Number.parseInt(row.id, 10);
      const correspondences = row.correspondences || [];
      const previousEntries = (previousByBoat.get(boatId) || []).map((entry) => ({
        ...entry,
        poidsVide: weightFromEntryOrDraft(entry.poidsVide, entry.enfoncementVide, correspondences),
        poidsCharge: weightFromEntryOrDraft(entry.poidsCharge, entry.enfoncementCharge, correspondences),
      }));

      return {
        ...row,
        previousEntries,
      };
    });
  }
  
  function normalizeDateForInput(value) {
    if (!value) return todayIsoDate();
    if (value instanceof Date) {
      const year = value.getFullYear();
      const month = String(value.getMonth() + 1).padStart(2, '0');
      const day = String(value.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
    const raw = String(value);
    return raw.includes('T') ? raw.slice(0, 10) : raw;
  }
  
  function normalizeDraftInCentimeters(value) {
    const draft = parseNullableNumber(value);
    if (draft === null) return null;
    return draft <= 20 ? draft * 100 : draft;
  }
  
  function filledDraftInCentimeters(value) {
    const draft = normalizeDraftInCentimeters(value);
    return draft !== null && Math.abs(draft) > 0.000001 ? draft : null;
  }
  
  function boatDraftReference(boat = {}) {
    const maxDraft = normalizeDraftInCentimeters(boat.enfoncementMax ?? boat.enfoncement_max);
    return filledDraftInCentimeters(boat.hauteurPlatBord ?? boat.hauteur_plat_bord) ?? maxDraft;
  }
  
  function draftFromAirDraftAverage(maxDraft, average) {
    if (maxDraft === null || average === null) return null;
    return Math.round((maxDraft - average) * 100) / 100;
  }
  
  function hasNonZeroNumber(value) {
    return value !== null && value !== undefined && Math.abs(Number(value)) > 0.000001;
  }
  
  function shouldRecalculateDraft(average, existingDraft) {
    if (average === null) return false;
    return !(Math.abs(Number(average)) < 0.000001 && hasNonZeroNumber(existingDraft));
  }
  
  function averagePayloadEnfoncement(enfoncements, type) {
    const values = enfoncements
      .filter((entry) => entry.type === type && entry.valeur !== null)
      .map((entry) => entry.valeur);
  
    if (!values.length) return null;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }
  
  function hasEnfoncementEntries(enfoncements = [], type) {
    return enfoncements.some((entry) => (
      entry.type === type
      && parseNullableNumber(entry.valeur) !== null
    ));
  }

  function hasUsableVideSource(measure = {}, enfoncements = [], fields = {}) {
    const manualDraft = parseNullableNumber(measure?.[fields.manualDraft]);
    return hasEnfoncementEntries(enfoncements, 'vide') || manualDraft !== null;
  }

  function hasManualVideWeight(measure = {}, fields = {}) {
    if (!fields.emptyWeight || !fields.manualWeightFlag) return false;
    return checkboxValue(measure?.[fields.manualWeightFlag])
      && parseNullableNumber(measure?.[fields.emptyWeight]) !== null;
  }

  function measureMerchandiseTotal(marchandises = []) {
    return (Array.isArray(marchandises) ? marchandises : [])
      .map((item) => parseNullableNumber(item?.poids))
      .filter((value) => value !== null)
      .reduce((sum, value) => sum + value, 0);
  }

  function fallbackMeasureResultWeight(measure = {}, fields = {}) {
    const chargeWeight = parseNullableNumber(measure?.[fields.chargeWeight]);
    const emptyWeight = parseNullableNumber(measure?.[fields.emptyWeight]);

    if (chargeWeight !== null && emptyWeight !== null) {
      return chargeWeight - emptyWeight;
    }

    const merchandiseTotal = measureMerchandiseTotal(measure?.marchandises);
    if (merchandiseTotal > 0) return merchandiseTotal;

    return parseNullableNumber(measure?.[fields.announcedWeight]);
  }

  function refreshMeasureResultWeight(measure = {}, fields = {}, options = {}) {
    const resultField = fields.resultWeight;
    if (!resultField) return measure;

    const existingResult = parseNullableNumber(measure?.[resultField]);
    if (!options.force && existingResult !== null) return measure;

    return {
      ...measure,
      [resultField]: fallbackMeasureResultWeight(measure, fields),
    };
  }
  
  function clearComputedVideWithoutReadings(measure, enfoncements = [], fields = {}) {
    if (hasUsableVideSource(measure, enfoncements, fields)) {
      return measure;
    }

    const keepManualEmptyWeight = hasManualVideWeight(measure, fields);
  
    const clearedMeasure = {
      ...measure,
      [fields.manualAverage]: null,
      [fields.calculatedAverage]: null,
      [fields.calculatedDraft]: null,
      [fields.visibleDraft]: null,
    };

    if (fields.emptyWeight && !keepManualEmptyWeight) {
      clearedMeasure[fields.emptyWeight] = null;
    }

    if (fields.manualWeightFlag && !keepManualEmptyWeight) {
      clearedMeasure[fields.manualWeightFlag] = 0;
    }

    if (fields.resultWeight && !keepManualEmptyWeight) {
      clearedMeasure[fields.resultWeight] = null;
    }

    return clearedMeasure;
  }
  
  async function applyComputedMeasureDrafts(payload, connection) {
    const bateauId = payload.mesure.bateau_id;
    if (!bateauId) return;
  
    const boat = await boatRepository.findBoatDraftReference(bateauId, connection);
    const referenceDraft = boatDraftReference(boat);
    if (referenceDraft === null) return;
  
    const chargeAverage = payload.mesure.moyenne_charge_calculee
      ?? averagePayloadEnfoncement(payload.enfoncements, 'charge');
    const videAverage = payload.mesure.moyenne_vide_calculee
      ?? averagePayloadEnfoncement(payload.enfoncements, 'vide');
    const existingVideDraft = payload.mesure.enfoncement_vide_manuel
      ?? payload.mesure.enfoncement_vide
      ?? payload.mesure.enfoncement_vide_calcule;
    const chargeDraft = shouldRecalculateDraft(chargeAverage, payload.mesure.enfoncement_charge)
      ? draftFromAirDraftAverage(referenceDraft, chargeAverage)
      : null;
    const videDraft = shouldRecalculateDraft(videAverage, existingVideDraft)
      ? draftFromAirDraftAverage(referenceDraft, videAverage)
      : null;
  
    if (chargeDraft !== null) {
      payload.mesure.enfoncement_charge = chargeDraft;
    }
  
    if (videDraft !== null) {
      payload.mesure.enfoncement_vide_calcule = videDraft;
      payload.mesure.enfoncement_vide = videDraft;
    }
  }
  
  function enfoncementKey(type, cote, position) {
    return `${type}_${cote}_${position}`;
  }
  
  function buildMeasurePayload(body = {}, user = null, options = {}) {
    const marchandiseNames = toArray(body.marchandise_nom);
    const preserveWeightDecimals = options.preserveWeightDecimals === undefined
      ? true
      : checkboxValue(options.preserveWeightDecimals) || materialsUseKilogramPrecision(marchandiseNames);
    const marchandiseWeights = toArray(body.marchandise_poids);
    const marchandiseBons = toArray(body.marchandise_bon);
    const marchandises = marchandiseNames
      .map((name, index) => {
        const poids = parseNullableWeight(marchandiseWeights[index], preserveWeightDecimals);
        const bonLivraison = marchandiseBons[index] || '';
        return {
          nom: String(name || '').trim() || (poids !== null || bonLivraison ? 'Marchandise' : ''),
          poids,
          bon_livraison: bonLivraison,
        };
      })
      .filter((item) => item.nom || item.poids !== null || item.bon_livraison);
  
    const affreteurIds = [...new Set(
      toArray(body.affreteur_id)
        .map(parseNullableInt)
        .filter((id) => id !== null),
    )];
  
    const enfoncements = [];
    ['charge', 'vide'].forEach((type) => {
      ['babord', 'tribord'].forEach((cote) => {
        MEASURE_DRAFT_POSITIONS.forEach((position) => {
          const valeur = parseNullableNumber(body[enfoncementKey(type, cote, position)]);
          if (valeur !== null) {
            enfoncements.push({ type, cote, position, valeur });
          }
        });
      });
    });
  
    const poidsCharge = parseNullableWeight(body.poids_charge, preserveWeightDecimals);
    const submittedPoidsVide = parseNullableWeight(body.poids_vide, preserveWeightDecimals);
    const shouldKeepManualChargeWeight = checkboxValue(body.poids_charge_saisi_manuellement)
      && poidsCharge !== null;
    const shouldRecomputeChargeWeight = checkboxValue(body.poids_charge_recalculer);
    const hasVideEnfoncements = hasEnfoncementEntries(enfoncements, 'vide');
    const enfoncementVideManuel = parseNullableNumber(body.enfoncement_vide_manuel);
    const shouldKeepComputedVide = hasVideEnfoncements || enfoncementVideManuel !== null;
    const shouldKeepManualVideWeight = checkboxValue(body.poids_vide_saisi_manuellement)
      && submittedPoidsVide !== null;
    const shouldRecomputeVideWeight = checkboxValue(body.poids_vide_recalculer);
    const poidsVide = (shouldKeepComputedVide || shouldKeepManualVideWeight) ? submittedPoidsVide : null;
    const marchandisesTotal = marchandises.reduce((sum, item) => sum + (item.poids || 0), 0);
    const submittedTonnageResultant = hasSubmittedField(body, 'tonnage_resultant')
      ? parseNullableWeight(body.tonnage_resultant, preserveWeightDecimals)
      : null;
    const computedTonnageResultant = (poidsCharge !== null && poidsVide !== null ? poidsCharge - poidsVide : null)
      ?? (marchandisesTotal ? marchandisesTotal : null)
      ?? parseNullableWeight(body.poids_annonce, preserveWeightDecimals);
    const shouldRecomputeTonnageResultant = checkboxValue(body.tonnage_resultant_recalculer)
      || submittedTonnageResultant === null;
    const tonnageResultant = checkboxValue(body.tonnage_resultant_manuel)
      ? submittedTonnageResultant
      : (shouldRecomputeTonnageResultant
        ? (computedTonnageResultant ?? submittedTonnageResultant)
        : (submittedTonnageResultant ?? computedTonnageResultant));
  
    const portFactureRaw = firstValue(body.port_facture);
    const portFacture = ['depart', 'arrive'].includes(portFactureRaw) ? portFactureRaw : null;
  
    return {
      mesure: {
        client_id: parseNullableInt(body.client_id),
        bateau_id: parseNullableInt(body.bateau_id),
        date: normalizeDateForInput(body.date),
        port_depart: firstValue(body.port_depart) || null,
        port_arrive: firstValue(body.port_arrive) || null,
        port_facture: portFacture,
        convoi: checkboxValue(body.convoi) ? 1 : 0,
        allege: checkboxValue(body.allege) ? 1 : 0,
        [MEASURE_TARIF_JOUR_COLUMN]: checkboxValue(body.tarif_jour) ? 1 : 0,
        auteur_tracage: firstValue(body.auteur_tracage) || user?.name || null,
        commentaire: firstValue(body.commentaire) || null,
        remarque: firstValue(body.remarque) || null,
        observation: firstValue(body.observation) || null,
        poids_charge: poidsCharge,
        [MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN]: shouldKeepManualChargeWeight ? 1 : 0,
        poids_vide: poidsVide,
        [MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN]: shouldKeepManualVideWeight ? 1 : 0,
        poids_annonce: parseNullableWeight(body.poids_annonce, preserveWeightDecimals),
        eau_estimee: parseNullableNumber(body.eau_estimee),
        tonnage_resultant: tonnageResultant,
        moyenne_charge_manuelle: parseNullableNumber(body.moyenne_charge_manuelle),
        moyenne_charge_calculee: parseNullableNumber(body.moyenne_charge_calculee),
        enfoncement_charge: parseNullableNumber(body.enfoncement_charge),
        moyenne_vide_manuelle: shouldKeepComputedVide ? parseNullableNumber(body.moyenne_vide_manuelle) : null,
        moyenne_vide_calculee: shouldKeepComputedVide ? parseNullableNumber(body.moyenne_vide_calculee) : null,
        enfoncement_vide_manuel: enfoncementVideManuel,
        enfoncement_vide_calcule: shouldKeepComputedVide ? parseNullableNumber(body.enfoncement_vide_calcule) : null,
        enfoncement_vide: shouldKeepComputedVide ? parseNullableNumber(body.enfoncement_vide) : null,
        cacher_saisie_vide: checkboxValue(body.cacher_saisie_vide) ? 1 : 0,
      },
      marchandises,
      affreteurIds,
      enfoncements,
      photos: toArray(body.photos).filter(Boolean),
      recalculations: {
        poidsCharge: shouldRecomputeChargeWeight && !shouldKeepManualChargeWeight,
        poidsVide: shouldRecomputeVideWeight && !shouldKeepManualVideWeight,
        tonnageResultant: shouldRecomputeTonnageResultant && !checkboxValue(body.tonnage_resultant_manuel),
      },
    };
  }

  function payloadDraftForWeight(payload, type) {
    if (type === 'charge') {
      return payload.mesure.enfoncement_charge;
    }

    return payload.mesure.enfoncement_vide_manuel
      ?? payload.mesure.enfoncement_vide
      ?? payload.mesure.enfoncement_vide_calcule;
  }

  async function applyComputedMeasureWeights(payload) {
    const bateauId = payload.mesure.bateau_id;
    const needsChargeWeight = Boolean(payload.recalculations?.poidsCharge);
    const needsEmptyWeight = Boolean(payload.recalculations?.poidsVide);

    if (!bateauId || (!needsChargeWeight && !needsEmptyWeight)) return;

    const correspondencesByBoat = await loadBoatCorrespondences([bateauId]);
    const correspondences = correspondencesByBoat.get(Number.parseInt(bateauId, 10)) || [];

    if (needsChargeWeight) {
      const chargeWeight = boatWeightFromDraft(payloadDraftForWeight(payload, 'charge'), correspondences);
      if (chargeWeight !== null) {
        payload.mesure.poids_charge = chargeWeight;
      }
    }

    if (needsEmptyWeight) {
      const emptyWeight = boatWeightFromDraft(payloadDraftForWeight(payload, 'vide'), correspondences);
      if (emptyWeight !== null) {
        payload.mesure.poids_vide = emptyWeight;
      }
    }
  }

  function applyComputedMeasureResultWeight(payload) {
    if (!payload.recalculations?.tonnageResultant) return;

    payload.mesure.tonnage_resultant = fallbackMeasureResultWeight(
      { ...payload.mesure, marchandises: payload.marchandises },
      {
        resultWeight: 'tonnage_resultant',
        chargeWeight: 'poids_charge',
        emptyWeight: 'poids_vide',
        announcedWeight: 'poids_annonce',
      },
    );
  }
  
  
  
  async function saveMeasure(body, user, id = null) {
    const selectedAuthor = parseAuthorChoice(body?.auteur_id);
    const fallbackAuthorId = internalAuthorId(user);
    const hasSelectedAuthor = Boolean(selectedAuthor.source && selectedAuthor.id);
    const selectedInternalAuthorId = selectedAuthor.source === 'utilisateurs_internes' ? selectedAuthor.id : null;
    const authorId = isInternalStandardUser(user)
      ? fallbackAuthorId
      : selectedInternalAuthorId || (hasSelectedAuthor ? null : fallbackAuthorId);
    let payload = null;

    return withTransaction(async (connection) => {
      await applyComputedMeasureDrafts(payload, connection);
      await applyComputedMeasureWeights(payload);
      applyComputedMeasureResultWeight(payload);

      const mesureId = await measureRepository.upsertMeasure(connection, id, payload.mesure);
      await replaceMeasureChildren(connection, mesureId, payload);
      return mesureId;
    }, {
      beforeBegin: async (connection) => {
        const preserveWeightDecimals = await clientPreservesWeightDecimals(connection, body?.client_id);
        await ensureMeasureWeightDecimalPrecision(connection);
        await ensureMeasureManualChargeWeightColumn(connection);
        await ensureMeasureManualEmptyWeightColumn(connection);
        await ensureMeasureTarifJourColumn(connection);
        await ensureEnfoncementPositionColumn(connection);
        payload = buildMeasurePayload(body, user, { preserveWeightDecimals });

        if (isInternalStandardUser(user)) {
          payload.mesure.auteur_tracage = currentUserAuthorName(user);
        }

        const authorColumn = authorId ? await firstExistingMeasureColumn(['auteur_id']) : null;
        if (authorColumn && authorId) {
          payload.mesure[authorColumn] = authorId;
        }
      },
    });
  }
  
  async function loadMeasureForForm(id, user) {
    await ensureMeasureManualChargeWeightColumn();
    await ensureMeasureManualEmptyWeightColumn();
    await ensureMeasureTarifJourColumn();
    const scope = measureListScope(user);
    const filter = buildMeasureWhere(scope, [id]);
    const mesure = await measureRepository.findMeasureForForm(filter);
    if (!mesure) return null;
  
    const [marchandises, affreteurIds, enfoncementRows, photos] = await Promise.all([
      measureRepository.findMeasureMarchandises(id),
      measureRepository.findMeasureAffreteurIds(id),
      measureRepository.findMeasureEnfoncements(id),
      measureRepository.findMeasurePhotos(id),
    ]);
  
    const enfoncements = enfoncementRows.reduce((data, row) => {
      data[enfoncementKey(row.type, row.cote, row.position)] = row.valeur;
      return data;
    }, {});
    const videFields = {
      manualAverage: 'moyenne_vide_manuelle',
      calculatedAverage: 'moyenne_vide_calculee',
      manualDraft: 'enfoncement_vide_manuel',
      calculatedDraft: 'enfoncement_vide_calcule',
      visibleDraft: 'enfoncement_vide',
      emptyWeight: 'poids_vide',
      manualWeightFlag: MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN,
      resultWeight: 'tonnage_resultant',
      chargeWeight: 'poids_charge',
      announcedWeight: 'poids_annonce',
    };
    const shouldRefreshResult = !hasUsableVideSource(mesure, enfoncementRows, videFields)
      && !hasManualVideWeight(mesure, videFields);
    const sanitizedMeasure = refreshMeasureResultWeight(
      clearComputedVideWithoutReadings({ ...mesure, marchandises }, enfoncementRows, videFields),
      videFields,
      { force: shouldRefreshResult },
    );
  
    return {
      ...sanitizedMeasure,
      marchandises,
      affreteurIds,
      enfoncements,
      photos,
    };
  }
  
  function userDatabaseId(user) {
    const [, rawId] = String(user?.id || '').split(':');
    const id = Number.parseInt(rawId, 10);
    return Number.isNaN(id) ? null : id;
  }
  
  function userAuthorNameCandidates(user) {
    const authorNames = [
      currentUserAuthorName(user),
      [user?.lastName, user?.firstName].filter(Boolean).join(' '),
      [user?.firstName, user?.lastName].filter(Boolean).join(' '),
      user?.login,
      user?.email,
    ]
      .map((value) => String(value || '').trim().toLowerCase())
      .filter(Boolean);
  
    return [...new Set(authorNames)];
  }
  
  function measureListScope(user) {
    if (!user) {
      return measureRepository.scopeNone();
    }

    const source = userAccountSource(user);
    const databaseId = userDatabaseId(user);

    if (source === 'clients' && databaseId !== null) {
      return measureRepository.scopeForClient(databaseId);
    }

    if (source === 'affreteurs' && databaseId !== null) {
      return measureRepository.scopeForAffreteur(databaseId);
    }

    if (isAdminRole(user)) {
      return measureRepository.scopeAll();
    }

    return measureRepository.scopeForAuthor({
      authorId: source === 'utilisateurs_internes' ? databaseId : null,
      authorNames: userAuthorNameCandidates(user),
      legacyNamesOnlyWithoutAuthor: source === 'utilisateurs_internes',
    });
  }
  
  
  
  
  
  async function firstExistingMeasureColumn(candidates) {
    return firstExistingColumn('mesures', candidates);
  }
  
  
  async function canAccessMeasure(user, id) {
    const filter = buildMeasureWhere(measureListScope(user), [id]);
    return measureRepository.existsMeasure(filter);
  }
  
  async function loadMeasureListRows(user, options = {}) {
    await ensureClientWeightDecimalColumn();
    await ensureMeasureTarifJourColumn();
    const scope = measureListScope(user);
    const source = userAccountSource(user);
    const databaseId = userDatabaseId(user);
    const isAffreteurList = source === 'affreteurs' && databaseId !== null;
    const ids = Array.isArray(options.ids) ? options.ids : [];
    const filter = buildMeasureWhere(scope, ids);
    const validatedColumn = await firstExistingMeasureColumn(MEASURE_VALIDATED_COLUMN_CANDIDATES);
    const emailSentColumn = await firstExistingMeasureColumn(MEASURE_EMAIL_SENT_COLUMN_CANDIDATES);
    const clientEmailColumns = await existingColumns('clients', MEASURE_CLIENT_EMAIL_COLUMNS);
    const affreteurEmailColumns = await existingColumns('affreteurs', AFFRETEUR_EMAIL_COLUMNS);

    const rows = await measureRepository.findMeasureListRows({
      filter,
      validatedColumn,
      emailSentColumn,
      clientEmailColumns,
      affreteurEmailColumns,
      affreteurId: isAffreteurList ? databaseId : null,
    });
    const emailHistoryByMeasure = await loadMeasureEmailHistoryForMeasureIds(rows.map((row) => row.id));
  
    const rowsWithEmails = rows.map((row) => {
      const emailHistory = emailHistoryByMeasure.get(Number.parseInt(row.id, 10)) || [];
  
      return {
        ...row,
        preserveWeightDecimals: checkboxValue(row.preserveWeightDecimals)
          || materialsUseKilogramPrecision(row.marchandises || ''),
        clientEmails: uniqueEmailList(clientEmailColumns.map((column) => row[`clientEmail_${column}`])),
        affreteurEmails: uniqueEmailList(splitEmailList(row.affreteurEmailsRaw || '')),
        emailHistory,
        emailEnvoye: (Number(row.emailEnvoye) || emailHistory.length) ? 1 : 0,
      };
    });
  
    return isInternalAccount(user) ? attachTariffsToMeasureRows(rowsWithEmails) : rowsWithEmails;
  }
  
  function buildEnfoncementLookup(rows = []) {
    return rows.reduce((data, row) => {
      data[enfoncementKey(row.type, row.cote, row.position)] = row.valeur;
      return data;
    }, {});
  }
  
  async function loadMeasureSlip(id, user, options = {}) {
    await ensureClientWeightDecimalColumn();
    await ensureMeasureManualEmptyWeightColumn();
    const scope = options.ignoreUserScope ? measureRepository.scopeAll() : measureListScope(user);
    const filter = buildMeasureWhere(scope, [id]);
    const measure = await measureRepository.findMeasureSlip(filter);
    if (!measure) return null;
  
    const [marchandises, enfoncementRows, photos] = await Promise.all([
      measureRepository.findMeasureMarchandises(id),
      measureRepository.findMeasureEnfoncements(id),
      measureRepository.findMeasurePhotos(id),
    ]);
    const measureWithChildren = {
      ...measure,
      preserveWeightDecimals: checkboxValue(measure.preserveWeightDecimals)
        || materialsUseKilogramPrecision(marchandises),
      marchandises,
      enfoncements: buildEnfoncementLookup(enfoncementRows),
      photos: photos.filter(Boolean),
    };
    const videFields = {
      manualAverage: 'moyenneVideManuelle',
      calculatedAverage: 'moyenneVideCalculee',
      manualDraft: 'enfoncementVideManuel',
      calculatedDraft: 'enfoncementVideCalcule',
      visibleDraft: 'enfoncementVide',
      emptyWeight: 'poidsVide',
      manualWeightFlag: 'poidsVideSaisiManuellement',
      resultWeight: 'tonnage',
      chargeWeight: 'poidsCharge',
      announcedWeight: 'poidsAnnonce',
    };
    const shouldRefreshResult = !hasUsableVideSource(measureWithChildren, enfoncementRows, videFields)
      && !hasManualVideWeight(measureWithChildren, videFields);
    return refreshMeasureResultWeight(
      clearComputedVideWithoutReadings(measureWithChildren, enfoncementRows, videFields),
      videFields,
      { force: shouldRefreshResult },
    );
  }
  
  async function loadMeasureEmailRecipients(user, ids = []) {
    const clientEmailColumns = await existingColumns('clients', MEASURE_CLIENT_EMAIL_COLUMNS);

    if (!clientEmailColumns.length) return [];

    const filter = buildMeasureWhere(measureListScope(user), ids);
    const rows = await measureRepository.findMeasureClientEmailRows(filter, clientEmailColumns);

    return [...new Set(rows.flatMap((row) => splitEmailList(Object.values(row))))];
  }
  
  async function markMeasuresEmailSent(ids = []) {
    if (!ids.length) return;

    const sentColumn = await firstExistingMeasureColumn(MEASURE_EMAIL_SENT_COLUMN_CANDIDATES);
    if (!sentColumn) return;

    await measureRepository.markMeasuresEmailSent(ids, sentColumn);
  }
  
  
  async function recordMeasureEmailHistory(ids = [], details = {}) {
    const measureIds = parseMeasureIds(ids);
    if (!measureIds.length) return;
  
    try {
      await ensureMeasureEmailHistoryTable();
      const recipients = uniqueEmailList(details.recipients || []);
      const entry = {
        type: details.type || 'Email',
        subject: details.subject || '',
        recipients: recipients.join(', '),
        author: details.author || '',
      };

      for (const measureId of measureIds) {
        await measureRepository.insertMeasureEmailHistory(measureId, entry);
      }
    } catch (error) {
      console.warn("Impossible d'enregistrer l'historique email:", error.message);
    }
  }
  
  async function loadMeasureEmailHistoryForMeasureIds(ids = []) {
    const measureIds = parseMeasureIds(ids);
    const historyByMeasure = new Map();
  
    if (!measureIds.length) return historyByMeasure;
  
    try {
      await ensureMeasureEmailHistoryTable();
      const rows = await measureRepository.findMeasureEmailHistory(measureIds);
  
      rows.forEach((row) => {
        const measureId = Number.parseInt(row.measureId, 10);
        const entries = historyByMeasure.get(measureId) || [];
        if (entries.length < 5) {
          entries.push({
            sentAt: row.sentAt || '',
            type: row.type || 'Email',
            subject: row.subject || '',
            recipients: splitEmailList(row.destinataires || ''),
            author: row.auteur || '',
          });
        }
        historyByMeasure.set(measureId, entries);
      });
    } catch (error) {
      console.warn("Impossible de charger l'historique email:", error.message);
    }
  
    return historyByMeasure;
  }
  
  function clientFilenamePrefix(rows = []) {
    const clients = [...new Set(rows.map((row) => String(row.client || '').trim()).filter(Boolean))];
    if (clients.length !== 1) return '';
    const safeName = clients[0]
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase();
    return safeName ? `${safeName}-` : '';
  }

  function exportPdfFilename(rows = []) {
    return `${clientFilenamePrefix(rows)}Liste_Bons_${todayIsoDate()}.pdf`;
  }
  
  function slipPdfFilename(id) {
    return `bon-releve-${String(id).padStart(5, '0')}.pdf`;
  }
  
  function emailDisplayDate(value) {
    if (!value) return '';
    if (value instanceof Date) return value.toLocaleDateString('fr-FR');
    const raw = String(value);
    const isoDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoDate) return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`;
    return raw;
  }
  
  function emailSubjectValue(value) {
    return String(value ?? '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  
  function emailSubjectField(label, value) {
    const cleanValue = emailSubjectValue(value);
    return cleanValue ? `${label} : ${cleanValue}` : '';
  }
  
  function measureRouteSubjectPart(measure = {}) {
    const departure = emailSubjectValue(measure.portDepart);
    const arrival = emailSubjectValue(measure.portArrivee);
  
    if (departure && arrival) {
      return `de Port départ : ${departure} à Port arrivée : ${arrival}`;
    }
  
    if (departure) {
      return `de Port départ : ${departure}`;
    }
  
    if (arrival) {
      return `vers Port arrivée : ${arrival}`;
    }
  
    return '';
  }
  
  function sharedMeasureEmailContext(rows = []) {
    const firstRow = rows[0] || {};
    const sameValue = (key) => rows.every((row) => (
      normalizeLookup(row?.[key]) === normalizeLookup(firstRow?.[key])
    ));
  
    return {
      bateau: sameValue('bateau') ? firstRow.bateau : '',
      portDepart: sameValue('portDepart') ? firstRow.portDepart : '',
      portArrivee: sameValue('portArrivee') ? firstRow.portArrivee : '',
    };
  }
  
  function buildPigeageEmailSubject(measure = {}, options = {}) {
    const count = Number(options.count || 1);
    const isPlural = Boolean(options.plural || count > 1);
    const subjectParts = [
      isPlural ? 'Bons de Pigeage' : 'Bon de Pigeage',
      'Cabinet BBS',
      emailSubjectField('Bateau', measure.bateau),
      measureRouteSubjectPart(measure),
    ];
  
    if (count > 1) {
      subjectParts.push(`${count} bons`);
    }
  
    return subjectParts.filter(Boolean).join(', ');
  }
  
  function buildExportEmailBody(rows, user) {
    return [
      'Bonjour,',
      '',
      'Veuillez trouver en pièce jointe le PDF des bons de pigeage.',
      `Nombre de mesures: ${rows.length}`,
      user?.name ? `Export realise par: ${user.name}` : '',
      '',
      'Cordialement,',
      'Cabinet BBS',
    ].filter((line) => line !== '').join('\n');
  }
  
  function buildSlipEmailBody(measure, user) {
    return [
      'Bonjour,',
      '',
      'Veuillez trouver en pièce jointe le bon de pigeage.',
      measure?.client ? `Client: ${measure.client}` : '',
      measure?.date ? `Date: ${emailDisplayDate(measure.date)}` : '',
      measure?.bateau ? `Bateau: ${measure.bateau}` : '',
      measure?.portDepart ? `Port départ: ${measure.portDepart}` : '',
      measure?.portArrivee ? `Port arrivée: ${measure.portArrivee}` : '',
      user?.name ? `Envoi réalisé par: ${user.name}` : '',
      '',
      'Cordialement,',
      'Cabinet BBS',
    ].filter((line) => line !== '').join('\n');
  }
  
  function isValidResetPassword(password) {
    return typeof password === 'string' && password.length >= 8;
  }
  
  const context = {
    app,
    withTransaction,
    clientRepository,
    boatRepository,
    measureRepository,
    userRepository,
    portRepository,
    affreteurRepository,
    sendMail,
    splitEmailList,
    addRequiredRecipient,
    createMeasuresPdf,
    createMeasureSlipPdf,
    readXlsxWorkbook,
    createSession,
    destroySession,
    hasAdminPageAccess,
    authenticateUser,
    hashPassword,
    isPasswordResetTokenValid,
    resetPasswordWithToken,
    rootDir,
    DEFAULT_JAUGE_SHEET_NAME,
    RECUEIL_JAUGE_XLSX_HREF,
    RECUEIL_JAUGE_XLSX_PATH,
    JAUGE_COLUMN_HEADERS,
    JAUGE_DETAIL_COLUMN_COUNT,
    MEASURE_DRAFT_POSITIONS,
    CLIENT_EMAIL_COLUMNS,
    CLIENT_BON_EMAIL_COLUMNS,
    MEASURE_CLIENT_EMAIL_COLUMNS,
    AFFRETEUR_EMAIL_COLUMNS,
    CLIENT_WEIGHT_DECIMAL_COLUMN,
    renderWithLayout,
    wantsJson,
    isDatabaseConnected,
    loadJaugeWorkbook,
    loadJaugeSheetNames,
    resolveJaugeSheetName,
    buildEmptyJaugeDetailSheet,
    buildJaugeColumnHeaders,
    buildJaugeSheetFromWorkbookSheet,
    loadJaugeSheet,
    escapeHtml,
    renderJaugeExcelHtml,
    errorPageDefaults,
    normalizeErrorStatus,
    defaultErrorAction,
    renderErrorPage,
    payloadTooLargeMessage,
    handleMutationError,
    sendMutationSuccess,
    toArray,
    firstValue,
    hasSubmittedField,
    parseNullableNumber,
    parseMoneyOrZero,
    parseNullableInt,
    parseAuthorChoice,
    checkboxValue,
    createValidationError,
    normalizeLookup,
    compareFrenchText,
    sortByFrenchKey,
    todayIsoDate,
    internalAuthorId,
    userAccountSource,
    isInternalAccount,
    isInternalStandardUser,
    isAdminRole,
    canManageInternalAdminUsers,
    isInternalAdminRole,
    loadInternalUserMutationTarget,
    denyAdminUserMutation,
    currentUserAuthorName,
    measureAuthorExpression,
    parseMeasureIds,
    quoteIdentifier,
    uniqueEmailList,
    emailListFromRow,
    emailListFromBody,
    ensureClientWeightDecimalColumn,
    ensureClientConnectionColumnsOptional,
    emailColumnValues,
    buildClientTariffs,
    mapClientTariffRow,
    loadClientTariffsForClientIds,
    replaceClientTariffs,
    positiveMoney,
    isDefaultTariffPort,
    billedPortForMeasure,
    findTariffForMeasure,
    rateForMeasureTariff,
    attachTariffsToMeasureRows,
    buildClientFromBody,
    validateClient,
    explainClientMutationError,
    updateClientInDatabase,
    buildBoatFromBody,
    validateBoat,
    buildBoatCorrespondences,
    ensureBoatCorrespondenceTable,
    ensureBoatFichesTable,
    boatCorrespondenceWeightColumn,
    boatCorrespondenceWeightSelectExpression,
    replaceBoatCorrespondences,
    saveBoat,
    normalizeInternalUser,
    loadInternalUsers,
    normalizePort,
    loadPortsForAdmin,
    buildPortFromBody,
    validatePort,
    buildInternalUserFromBody,
    internalUserDatabaseRole,
    validateInternalUser,
    MEASURE_AUTHOR_SOURCES,
    loadMeasureAuthorsFromTable,
    loadMeasureAuthors,
    loadMeasureFormOptions,
    loadPortNames,
    previousEntrySortTime,
    previousEntryNumberKey,
    previousEntryDedupKey,
    mapBoatPreviousEntry,
    displayBoatPreviousEntry,
    loadBoatPreviousEntries,
    loadBoatCorrespondences,
    polynomialDegree7,
    normalizedBoatCorrespondencePoints,
    draftForBoatCorrespondencePoints,
    boatWeightFromDraft,
    loadBoatFicheSlip,
    loadBoatsForPage,
    normalizeDateForInput,
    normalizeDraftInCentimeters,
    filledDraftInCentimeters,
    boatDraftReference,
    draftFromAirDraftAverage,
    hasNonZeroNumber,
    shouldRecalculateDraft,
    averagePayloadEnfoncement,
    hasEnfoncementEntries,
    clearComputedVideWithoutReadings,
    applyComputedMeasureDrafts,
    enfoncementKey,
    buildMeasurePayload,
    replaceMeasureChildren,
    deleteMeasureWithChildren,
    saveMeasure,
    loadMeasureForForm,
    userDatabaseId,
    userAuthorNameCandidates,
    measureListScope,
    tableColumnsCache,
    loadTableColumns,
    existingColumns,
    firstExistingColumn,
    firstExistingMeasureColumn,
    buildMeasureWhere,
    canAccessMeasure,
    loadMeasureListRows,
    buildEnfoncementLookup,
    loadMeasureSlip,
    loadMeasureEmailRecipients,
    markMeasuresEmailSent,
    ensureMeasureEmailHistoryTable,
    recordMeasureEmailHistory,
    loadMeasureEmailHistoryForMeasureIds,
    exportPdfFilename,
    slipPdfFilename,
    emailDisplayDate,
    emailSubjectValue,
    emailSubjectField,
    measureRouteSubjectPart,
    sharedMeasureEmailContext,
    buildPigeageEmailSubject,
    buildExportEmailBody,
    buildSlipEmailBody,
    isValidResetPassword,
    updateSessionUser,
    loadUserProfile,
    buildProfileFromBody,
    validateProfile,
    updateUserProfile,
  };

  return {
    system: createSystemController(context),
    auth: createAuthController(context),
    measure: createMeasureController(context),
    admin: createAdminController(context),
    boat: createBoatController(context),
    client: createClientController(context),
    affreteur: createAffreteurController(context),
    jauge: createJaugeController(context),
    error: createErrorController(context),
  };

}

module.exports = {
  createControllers,
};
