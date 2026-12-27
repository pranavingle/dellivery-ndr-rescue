// PII (personally identifiable information) masking, hashing and encryption.
const crypto = require('node:crypto');

const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

const maskPhone = (phone) => String(phone || '').replace(/\d(?=\d{2})/g, '*');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Hide anything that could identify a person before text leaves our server.
// `secrets` are known values for this shipment (name, address line, city).
function maskText(text, secrets = []) {
  let out = String(text || '');
  for (const secret of secrets.filter(Boolean)) {
    for (const part of [secret, ...String(secret).split(/[\s,]+/)]) {
      if (part.length > 2) out = out.replace(new RegExp(escapeRegex(part), 'gi'), '[HIDDEN]');
    }
  }
  return out
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[EMAIL]')
    .replace(/\+?\d(?:[\s-]?\d){9,}/g, '[PHONE]')
    .replace(/\d{3,}/g, '[NUMBER]');
}

// Logs carry ids and event names only, never message text. maskText is a second safety net.
function log(event, data = {}) {
  if (process.env.QUIET === 'true') return;
  const safe = {};
  for (const [key, value] of Object.entries(data)) {
    safe[key] = typeof value === 'string' && !/^(id|awb|ndr)/i.test(key) ? maskText(value) : value;
  }
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...safe }));
}

// The TMS key must be stored (to write back later), so we encrypt it (AES-256-GCM).
const aesKey = (secret) => Buffer.from(sha256(secret), 'hex');

function encrypt(text, secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey(secret), iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

function decrypt(payload, secret) {
  const raw = Buffer.from(payload, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey(secret), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

module.exports = { sha256, maskPhone, maskText, log, encrypt, decrypt };
