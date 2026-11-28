
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const initialEnvKeys = new Set(Object.keys(process.env));
const REQUIRED_EMAIL_RECIPIENT = 'bourguignon@metreur-jaugeur.eu';

function loadEnvFile(filePath, { override = false, protectedKeys = new Set() } = {}) {
  if (!fs.existsSync(filePath)) return;

  const parsed = dotenv.parse(fs.readFileSync(filePath));
  Object.entries(parsed).forEach(([key, value]) => {
    if (protectedKeys.has(key)) return;
    if (override || process.env[key] === undefined) {
      process.env[key] = value;
    }
  });
}

loadEnvFile(path.join(__dirname, '..', '.env'));
loadEnvFile(path.join(__dirname, '..', '.env.local'), {
  override: true,
  protectedKeys: initialEnvKeys,
});

function firstValue(...values) {
  return values.find((value) => String(value || '').trim()) || '';
}

function configError(message) {
  const error = new Error(message);
  error.code = 'SMTP_CONFIG_MISSING';
  error.publicMessage = message;
  return error;
}

function deliveryMode() {
  const value = String(firstValue(process.env.EMAIL_TRANSPORT, process.env.EMAIL_PROVIDER, 'auto')).trim().toLowerCase();
  if (value === 'resend') return 'auto';
  if (['auto', 'smtp', 'smtp-only', 'sendmail'].includes(value)) return value;
  throw configError('Configuration email invalide: EMAIL_TRANSPORT doit valoir auto, smtp, smtp-only ou sendmail.');
}

function mailConfig() {
  const fromRaw = firstValue(process.env.SMTP_FROM, process.env.MAIL_FROM, process.env.SMTP_USER, process.env.MAIL_USER);
  const from = emailAddressOnly(fromRaw);
  const timeoutMs = Number(firstValue(process.env.SMTP_TIMEOUT_MS, process.env.MAIL_TIMEOUT_MS, 15000));

  if (!from || !isValidEmail(from)) {
    throw configError('Configuration email manquante: SMTP_FROM doit contenir une adresse email valide.');
  }

  return {
    from,
    fromName: firstValue(process.env.SMTP_FROM_NAME, process.env.MAIL_FROM_NAME, displayNameFromAddress(fromRaw), 'Cabinet BBS'),
    timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 15000,
  };
}

function smtpConfig() {
  const common = mailConfig();
  const host = firstValue(process.env.SMTP_HOST, process.env.MAIL_HOST);
  const user = firstValue(process.env.SMTP_USER, process.env.MAIL_USER);
  const pass = firstValue(process.env.SMTP_PASS, process.env.MAIL_PASS);
  const secure = String(firstValue(process.env.SMTP_SECURE, process.env.MAIL_SECURE)).trim().toLowerCase() === 'true';
  const port = Number(firstValue(process.env.SMTP_PORT, process.env.MAIL_PORT, secure ? 465 : 587));

  if (!host) {
    throw configError('Configuration SMTP manquante: SMTP_HOST est requis.');
  }

  if (!Number.isFinite(port)) {
    throw configError('Configuration SMTP invalide: SMTP_PORT doit etre un nombre.');
  }

  if (!user) {
    throw configError('Configuration SMTP manquante: SMTP_USER est requis.');
  }

  if (!pass) {
    throw configError('Configuration SMTP manquante: SMTP_PASS est requis.');
  }

  return {
    host,
    port,
    secure,
    user,
    pass,
    from: common.from,
    fromName: common.fromName,
    timeoutMs: common.timeoutMs,
  };
}

function createSmtpTransporter(config = smtpConfig()) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    connectionTimeout: config.timeoutMs,
    greetingTimeout: config.timeoutMs,
    socketTimeout: config.timeoutMs,
  });
}

function sendmailPath() {
  const configured = firstValue(process.env.SENDMAIL_PATH, process.env.NODE_SENDMAIL_PATH);
  if (configured) return configured;

  return ['/usr/sbin/sendmail', '/usr/lib/sendmail', '/usr/bin/sendmail'].find((candidate) => fs.existsSync(candidate))
    || '/usr/sbin/sendmail';
}

function verifySendmailPath(filePath = sendmailPath()) {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
  } catch (error) {
    const sendmailError = new Error(`Sendmail local indisponible: ${filePath}`);
    sendmailError.code = 'SENDMAIL_NOT_AVAILABLE';
    sendmailError.publicMessage = "Impossible d'envoyer l'email: sendmail local indisponible sur l'hebergement.";
    throw sendmailError;
  }

  return filePath;
}

function createSendmailTransporter(filePath = sendmailPath()) {
  return nodemailer.createTransport({
    sendmail: true,
    newline: 'unix',
    path: filePath,
  });
}

function splitEmailList(value) {
  if (Array.isArray(value)) {
    return value.flatMap(splitEmailList);
  }

  return String(value || '')
    .split(/[,;\s]+/)
    .map((email) => emailAddressOnly(email.trim()))
    .filter(Boolean)
    .filter(isValidEmail)
    .filter((email, index, list) => list.indexOf(email) === index);
}

function addRequiredRecipient(recipients) {
  const validRecipients = splitEmailList(recipients).filter(isValidEmail);
  const knownRecipients = new Set(validRecipients.map((email) => email.toLowerCase()));

  if (!knownRecipients.has(REQUIRED_EMAIL_RECIPIENT.toLowerCase())) {
    validRecipients.push(REQUIRED_EMAIL_RECIPIENT);
  }

  return validRecipients;
}

function isValidEmail(email) {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email);
}

function emailAddressOnly(value) {
  const text = String(value || '').trim();
  const angleMatch = text.match(/<([^<>@\s]+@[^<>\s]+)>/);
  if (angleMatch && isValidEmail(angleMatch[1])) return angleMatch[1];

  const directMatch = text.match(/[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+/);
  return directMatch && isValidEmail(directMatch[0]) ? directMatch[0] : text;
}

function displayNameFromAddress(value) {
  const text = String(value || '').trim();
  const angleIndex = text.indexOf('<');
  if (angleIndex <= 0) return '';
  return text.slice(0, angleIndex).replace(/^["']|["']$/g, '').trim();
}

function formatAddress(email, name = '') {
  const safeEmail = emailAddressOnly(email);
  const safeName = String(name || '').replace(/["\r\n]/g, '').trim();
  return safeName ? `"${safeName}" <${safeEmail}>` : safeEmail;
}

function validateRecipients(recipients) {
  const validRecipients = splitEmailList(recipients).filter(isValidEmail);

  if (!validRecipients.length) {
    const error = new Error('Aucun destinataire email valide.');
    error.code = 'EMAIL_RECIPIENT_REQUIRED';
    error.publicMessage = 'Aucun destinataire email valide.';
    throw error;
  }

  return addRequiredRecipient(validRecipients);
}

function nodemailerAttachments(attachments = []) {
  return attachments.map((attachment) => ({
    filename: attachment.filename || 'piece-jointe.pdf',
    content: attachment.content,
    contentType: attachment.mimeType || attachment.contentType || 'application/octet-stream',
  }));
}

function recipientFields(recipients) {
  const [primaryRecipient, ...ccRecipients] = splitEmailList(recipients);

  return {
    to: primaryRecipient,
    ...(ccRecipients.length ? { cc: ccRecipients } : {}),
  };
}

function mailPayload(config, { to, subject, text, attachments = [] }) {
  return {
    from: formatAddress(config.from, config.fromName),
    ...recipientFields(to),
    subject: subject || 'Cabinet BBS',
    text: text || '',
    attachments: nodemailerAttachments(attachments),
  };
}

function deliveryResult(info, recipients, provider, extra = {}) {
  const accepted = Array.isArray(info.accepted) && info.accepted.length ? info.accepted : recipients;
  const rejected = Array.isArray(info.rejected) ? info.rejected : [];

  if (!accepted.length) {
    const error = new Error('Aucun destinataire email accepte.');
    error.code = 'EMAIL_RECIPIENT_REJECTED';
    error.rejected = rejected;
    error.publicMessage = "Aucun destinataire email n'a ete accepte par le serveur. Verifiez les adresses email du client.";
    throw error;
  }

  return {
    accepted,
    rejected,
    provider,
    messageId: info.messageId,
    response: info.response,
    ...extra,
  };
}

function isSmtpAuthError(error) {
  const message = String(error?.message || '');
  const response = String(error?.response || error?.smtpResponse?.text || '');
  return error?.code === 'EAUTH' || /auth|login|password|535|mot de passe/i.test(`${message}\n${response}`);
}

function decorateSmtpError(error) {
  if (error.publicMessage) return error;

  const message = String(error.message || '');
  error.publicMessage = "Impossible d'envoyer l'email pour le moment.";

  if (error.code === 'EAUTH' || /auth|login|password|535|mot de passe/i.test(message)) {
    error.publicMessage = 'Configuration SMTP invalide: identifiant ou mot de passe refuse.';
  }

  return error;
}

function deliveryError(primaryError, fallbackError) {
  const error = fallbackError || primaryError;
  if (!error.publicMessage) {
    error.publicMessage = "Impossible d'envoyer l'email pour le moment.";
  }

  if (primaryError && fallbackError) {
    error.primaryError = {
      code: primaryError.code,
      message: primaryError.message,
      response: primaryError.response,
    };
  }

  return error;
}

async function verifySmtpConnection() {
  const config = smtpConfig();
  const transporter = createSmtpTransporter(config);

  try {
    await transporter.verify();
  } catch (error) {
    throw decorateSmtpError(error);
  } finally {
    if (typeof transporter.close === 'function') transporter.close();
  }

  return {
    provider: 'smtp',
    host: config.host,
    port: config.port,
    secure: config.secure,
    from: config.from,
    user: config.user,
    userConfigured: Boolean(config.user),
    timeoutMs: config.timeoutMs,
  };
}

async function verifySendmailConnection() {
  const config = mailConfig();
  const filePath = verifySendmailPath();

  return {
    provider: 'sendmail',
    path: filePath,
    from: config.from,
    user: '',
    userConfigured: false,
    timeoutMs: config.timeoutMs,
  };
}

async function verifyEmailTransport() {
  const mode = deliveryMode();

  if (mode === 'sendmail') {
    return verifySendmailConnection();
  }

  try {
    return await verifySmtpConnection();
  } catch (error) {
    if (mode === 'smtp-only') throw error;

    const sendmailResult = await verifySendmailConnection();
    return {
      ...sendmailResult,
      fallbackFrom: 'smtp',
      smtpError: {
        code: error.code,
        message: error.message,
        response: error.response,
      },
    };
  }
}

async function sendMailWithSmtp({ to, subject, text, attachments = [] }) {
  const config = smtpConfig();
  const transporter = createSmtpTransporter(config);

  try {
    const info = await transporter.sendMail(mailPayload(config, { to, subject, text, attachments }));
    return deliveryResult(info, to, 'smtp');
  } catch (error) {
    throw decorateSmtpError(error);
  } finally {
    if (typeof transporter.close === 'function') transporter.close();
  }
}

async function sendMailWithSendmail({ to, subject, text, attachments = [] }, extra = {}) {
  const config = mailConfig();
  const filePath = verifySendmailPath();
  const transporter = createSendmailTransporter(filePath);

  try {
    const info = await transporter.sendMail(mailPayload(config, { to, subject, text, attachments }));
    return deliveryResult(info, to, 'sendmail', { path: filePath, ...extra });
  } catch (error) {
    error.publicMessage = "Impossible d'envoyer l'email via sendmail local.";
    throw error;
  } finally {
    if (typeof transporter.close === 'function') transporter.close();
  }
}

async function sendMail({ to, subject, text, attachments = [] }) {
  const recipients = validateRecipients(to);
  const message = { to: recipients, subject, text, attachments };
  const mode = deliveryMode();

  if (mode === 'sendmail') {
    return sendMailWithSendmail(message);
  }

  try {
    return await sendMailWithSmtp(message);
  } catch (smtpError) {
    if (mode === 'smtp' || mode === 'smtp-only' || smtpError.code === 'SMTP_CONFIG_MISSING') {
      throw smtpError;
    }

    const reason = isSmtpAuthError(smtpError) ? 'auth refused' : 'failed';
    console.warn(`SMTP ${reason} (${smtpError.code || 'ERROR'}), trying local sendmail fallback.`);

    try {
      return await sendMailWithSendmail(message, { fallbackFrom: 'smtp' });
    } catch (sendmailError) {
      throw deliveryError(smtpError, sendmailError);
    }
  }
}

module.exports = {
  sendMail,
  verifyEmailTransport,
  verifySmtpConnection,
  verifySendmailConnection,
  splitEmailList,
  addRequiredRecipient,
};
