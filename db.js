
const mysql = require('mysql2/promise');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '.env.local'), override: true, quiet: true });
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

function parsePositiveInt(value, fallback) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function firstValue(...values) {
  return values.find((value) => value !== undefined && value !== null && String(value) !== '');
}

function parseDatabaseUrl() {
  const databaseUrl = firstValue(
    process.env.MYSQL_URL,
    process.env.MYSQL_PRIVATE_URL,
    process.env.MYSQL_PUBLIC_URL,
    process.env.DATABASE_URL,
    process.env.MYSQL_ADDON_URI,
  );

  if (!databaseUrl) return {};

  try {
    const url = new URL(databaseUrl);

    if (!/^mysql2?:$/i.test(url.protocol)) {
      return {};
    }

    return {
      host: url.hostname,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.replace(/^\//, '')),
      port: url.port ? Number(url.port) : 3306,
    };
  } catch (error) {
    console.error('URL MySQL invalide:', error.message);
    return {};
  }
}

function isEnabled(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function mysqlSslConfig() {
  if (!isEnabled(process.env.DB_SSL || process.env.MYSQL_SSL)) {
    return undefined;
  }

  return {
    rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
  };
}

const databaseUrlConfig = parseDatabaseUrl();
const ssl = mysqlSslConfig();

const poolConfig = {
  host: firstValue(databaseUrlConfig.host, process.env.MYSQLHOST, process.env.MYSQL_ADDON_HOST, process.env.DB_HOST, 'localhost'),
  user: firstValue(databaseUrlConfig.user, process.env.MYSQLUSER, process.env.MYSQL_ADDON_USER, process.env.DB_USER, 'root'),
  password: firstValue(databaseUrlConfig.password, process.env.MYSQLPASSWORD, process.env.MYSQL_ADDON_PASSWORD, process.env.DB_PASSWORD, ''),
  database: firstValue(databaseUrlConfig.database, process.env.MYSQLDATABASE, process.env.MYSQL_ADDON_DB, process.env.DB_NAME, 'cabinetbbs'),
  port: parsePositiveInt(firstValue(databaseUrlConfig.port, process.env.MYSQLPORT, process.env.MYSQL_ADDON_PORT, process.env.DB_PORT), 3306),
  waitForConnections: true,
  connectionLimit: parsePositiveInt(process.env.DB_CONNECTION_LIMIT || process.env.MYSQL_CONNECTION_LIMIT, 4),
  connectTimeout: parsePositiveInt(process.env.DB_CONNECT_TIMEOUT_MS || process.env.MYSQL_CONNECT_TIMEOUT_MS, 10000),
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
};

if (ssl) {
  poolConfig.ssl = ssl;
}

const pool = mysql.createPool(poolConfig);

module.exports = pool;
