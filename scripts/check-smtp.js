
const { verifySmtpConnection } = require('../src/email-service');

function smtpText(error) {
  return error?.smtpResponse?.text || error?.response || '';
}

function printHint(error) {
  const message = String(error?.message || '');
  const code = String(error?.code || '');
  const response = smtpText(error);
  const combined = `${message}\n${response}`;

  if (code === 'SMTP_CONFIG_MISSING') {
    console.error('Hint: verifiez le fichier .env.local sur ce PC. SMTP_PASS est souvent absent apres un clone.');
    return;
  }

  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) {
    console.error('Hint: le nom SMTP ne se resout pas. Verifiez DNS, VPN, proxy ou connexion internet.');
    return;
  }

  if (['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code)) {
    console.error('Hint: la connexion SMTP est bloquee ou inaccessible. Verifiez le reseau, le pare-feu ou le plan hebergeur.');
    return;
  }

  if (/certificate|self signed|unable to verify|tls|ssl/i.test(combined)) {
    console.error('Hint: probleme TLS/certificat. Verifiez la date du PC, les certificats racine et les antivirus/proxy SSL.');
    return;
  }

  if (/auth|535|authentication|login|password|mot de passe/i.test(combined)) {
    console.error('Hint: identifiant ou mot de passe SMTP incorrect sur ce PC.');
  }
}

async function main() {
  try {
    const result = await verifySmtpConnection();
    console.log('SMTP check OK');
    console.log(`Host: ${result.host}:${result.port}`);
    console.log(`Secure: ${result.secure ? 'true' : 'false'}`);
    console.log(`From: ${result.from}`);
    console.log(`User: ${result.user || 'not configured'}`);
    console.log(`Auth: ${result.userConfigured ? 'configured' : 'not configured'}`);
  } catch (error) {
    console.error('SMTP check failed');
    console.error(`${error.name || 'Error'}: ${error.message}`);
    if (error.code) console.error(`Code: ${error.code}`);
    if (smtpText(error)) console.error(`SMTP response: ${smtpText(error)}`);
    printHint(error);
    process.exitCode = 1;
  }
}

main();
