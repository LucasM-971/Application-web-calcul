
const { verifyEmailTransport } = require('../src/email-service');

function providerText(result) {
  if (result.provider === 'sendmail') {
    const lines = [
      'Email check OK',
      'Provider: Sendmail local / Nodemailer',
      `Path: ${result.path}`,
      `From: ${result.from}`,
    ];

    if (result.fallbackFrom === 'smtp') {
      lines.push('Fallback: SMTP indisponible, sendmail local disponible');
      if (result.smtpError?.response) lines.push(`SMTP response: ${result.smtpError.response}`);
    }

    return lines;
  }

  return [
    'Email check OK',
    'Provider: SMTP / Nodemailer',
    `Host: ${result.host}:${result.port}`,
    `Secure: ${result.secure ? 'true' : 'false'}`,
    `From: ${result.from}`,
    `User: ${result.user || 'not configured'}`,
    `Auth: ${result.userConfigured ? 'configured' : 'not configured'}`,
  ];
}

function smtpText(error) {
  return error?.smtpResponse?.text || error?.response || '';
}

function printHint(error) {
  const message = String(error?.message || '');
  const code = String(error?.code || '');
  const response = smtpText(error);
  const combined = `${message}\n${response}`;

  if (code === 'SMTP_CONFIG_MISSING') {
    console.error('Hint: verifiez les variables SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS et SMTP_FROM.');
    return;
  }

  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) {
    console.error('Hint: le service email ne se resout pas. Verifiez DNS, proxy ou connexion internet.');
    return;
  }

  if (['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code)) {
    console.error('Hint: la connexion SMTP est bloquee ou inaccessible. Verifiez le reseau, le pare-feu ou le plan hebergeur.');
    return;
  }

  if (/certificate|self signed|unable to verify|tls|ssl/i.test(combined)) {
    console.error('Hint: probleme TLS/certificat. Verifiez les certificats racine et les proxy SSL.');
    return;
  }

  if (/auth|535|authentication|login|password|mot de passe/i.test(combined)) {
    console.error('Hint: identifiant, mot de passe SMTP ou cle API incorrect.');
  }
}

async function main() {
  try {
    const result = await verifyEmailTransport();
    providerText(result).forEach((line) => console.log(line));
  } catch (error) {
    console.error('Email check failed');
    console.error(`${error.name || 'Error'}: ${error.message}`);
    if (error.code) console.error(`Code: ${error.code}`);
    if (smtpText(error)) console.error(`SMTP response: ${smtpText(error)}`);
    printHint(error);
    process.exitCode = 1;
  }
}

main();
