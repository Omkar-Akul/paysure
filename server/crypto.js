import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Load .env if present
const ENV_PATH = path.resolve(process.cwd(), '.env');
if (fs.existsSync(ENV_PATH)) {
  const lines = fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const DATA_DIR = process.env.PAYSURE_DATA_DIR
  ? path.resolve(process.env.PAYSURE_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
const KEY_FILE = path.join(DATA_DIR, '.master.key');

function ensureMasterKey() {
  const envKey = (process.env.PAYSURE_MASTER_KEY || '').trim();
  if (envKey) {
    if (/^[0-9a-fA-F]{64}$/.test(envKey)) {
      return Buffer.from(envKey, 'hex');
    }
    return crypto.createHash('sha256').update(envKey).digest();
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(KEY_FILE)) {
    return Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  return key;
}

const MASTER_KEY = ensureMasterKey();

let authorityKeys = null;

export async function initAuthorityKeys(db) {
  if (authorityKeys) return authorityKeys;

  const existing = await db.get(
    "SELECT value FROM system_config WHERE key = 'authority_keys'"
  );
  if (existing?.value) {
    authorityKeys = JSON.parse(existing.value);
    return authorityKeys;
  }

  // Migrate from legacy disk file if present
  const legacyFile = path.join(DATA_DIR, '.authority.json');
  if (fs.existsSync(legacyFile)) {
    authorityKeys = JSON.parse(fs.readFileSync(legacyFile, 'utf8'));
    await db.run(
      "INSERT OR REPLACE INTO system_config (key, value) VALUES ('authority_keys', ?)",
      JSON.stringify(authorityKeys)
    );
    return authorityKeys;
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const encryptedPrivateKey = encryptSecret(privateKey);
  authorityKeys = { publicKey, encryptedPrivateKey };
  await db.run(
    "INSERT OR REPLACE INTO system_config (key, value) VALUES ('authority_keys', ?)",
    JSON.stringify(authorityKeys)
  );
  return authorityKeys;
}

export function encryptSecret(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload) {
  const [ivHex, tagHex, encHex] = payload.split(':');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    MASTER_KEY,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function getAuthorityPublicKey() {
  if (!authorityKeys) throw new Error('Authority keys not initialized');
  return authorityKeys.publicKey;
}

export function hashSecret(value) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(value), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(value, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  const actual = crypto.scryptSync(String(value), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function sha256(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function canonicalize(obj) {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return '[' + obj.map(canonicalize).join(',') + ']';
  const keys = Object.keys(obj).sort();
  return (
    '{' +
    keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',') +
    '}'
  );
}

export function generateUserKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return {
    publicKey,
    encryptedPrivateKey: encryptSecret(privateKey),
  };
}

export function signPayload(payloadString, encryptedPrivateKey) {
  const privateKeyPem = decryptSecret(encryptedPrivateKey);
  const signature = crypto.sign(null, Buffer.from(payloadString, 'utf8'), privateKeyPem);
  return signature.toString('hex');
}

export function verifyPayloadSignature(payloadString, signatureHex, publicKeyPem) {
  try {
    return crypto.verify(
      null,
      Buffer.from(payloadString, 'utf8'),
      publicKeyPem,
      Buffer.from(signatureHex, 'hex')
    );
  } catch {
    return false;
  }
}

export function signAuthority(blockHash) {
  if (!authorityKeys) throw new Error('Authority keys not initialized');
  return signPayload(blockHash, authorityKeys.encryptedPrivateKey);
}

export function verifyAuthority(blockHash, signatureHex) {
  if (!authorityKeys) throw new Error('Authority keys not initialized');
  return verifyPayloadSignature(blockHash, signatureHex, authorityKeys.publicKey);
}

export function computeTxHash(txData) {
  const canonical = canonicalize({
    id: txData.id,
    type: txData.type,
    fromUserId: txData.fromUserId,
    initiatedByUserId: txData.initiatedByUserId,
    toUserId: txData.toUserId,
    amountPaise: txData.amountPaise,
    note: txData.note || '',
    payerMessage: txData.payerMessage || '',
    createdAt: txData.createdAt,
  });
  return sha256(canonical);
}

export function computeMerkleRoot(txHashes) {
  if (!txHashes || txHashes.length === 0) {
    return sha256('EMPTY_BLOCK');
  }
  let level = [...txHashes];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = i + 1 < level.length ? level[i + 1] : level[i];
      next.push(sha256(left + right));
    }
    level = next;
  }
  return level[0];
}

export function computeBlockHash(header) {
  return sha256(
    canonicalize({
      blockIndex: header.blockIndex,
      timestamp: header.timestamp,
      prevHash: header.prevHash,
      merkleRoot: header.merkleRoot,
      nonce: header.nonce,
    })
  );
}

export function mineBlockHeader({ blockIndex, timestamp, prevHash, merkleRoot }, difficultyPrefix = '00') {
  let nonce = 0;
  let blockHash = '';
  while (true) {
    blockHash = computeBlockHash({ blockIndex, timestamp, prevHash, merkleRoot, nonce });
    if (blockHash.startsWith(difficultyPrefix)) {
      return { nonce, blockHash };
    }
    nonce++;
  }
}

// ==================== RFC 6238 TOTP (2FA) ====================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function base32Decode(str) {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri({ secret, accountLabel, issuer = 'PaySure' }) {
  const label = encodeURIComponent(`${issuer}:${accountLabel}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpAt(secret, counter) {
  const key = base32Decode(secret);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

export function verifyTotpCode(secret, code, window = 1) {
  const clean = String(code || '').trim();
  if (!/^\d{6}$/.test(clean)) return false;
  const currentCounter = Math.floor(Date.now() / 1000 / 30);
  for (let delta = -window; delta <= window; delta++) {
    const expected = computeTotpAt(secret, currentCounter + delta);
    if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

// ==================== GOOGLE JWKS RS256 VERIFIER ====================

let cachedGoogleCerts = { keys: [], expiresAt: 0 };

async function getGoogleJwks() {
  if (cachedGoogleCerts.keys.length > 0 && cachedGoogleCerts.expiresAt > Date.now()) {
    return cachedGoogleCerts.keys;
  }
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!res.ok) {
    throw new Error('Could not fetch Google public signing keys');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600000;
  const body = await res.json();
  cachedGoogleCerts = {
    keys: body.keys || [],
    expiresAt: Date.now() + maxAgeMs,
  };
  return cachedGoogleCerts.keys;
}

export async function verifyGoogleIdToken(idToken, expectedClientId) {
  if (!expectedClientId) {
    throw new Error('Google Sign-In is not configured on this server (missing GOOGLE_CLIENT_ID)');
  }
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid Google ID token format');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Google token signing algorithm');
  }
  if (
    payload.iss !== 'https://accounts.google.com' &&
    payload.iss !== 'accounts.google.com'
  ) {
    throw new Error('Invalid Google token issuer');
  }
  if (payload.aud !== expectedClientId) {
    throw new Error('Google token audience mismatch');
  }
  if (!payload.exp || payload.exp * 1000 < Date.now()) {
    throw new Error('Google token has expired');
  }
  if (!payload.email || !payload.email_verified) {
    throw new Error('Google account email must be verified');
  }

  const jwks = await getGoogleJwks();
  const jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Matching Google public key not found');
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signedData = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64, 'base64url');
  const valid = crypto.verify('RSA-SHA256', signedData, publicKey, signature);
  if (!valid) {
    throw new Error('Google ID token cryptographic signature invalid');
  }

  return {
    googleSub: payload.sub,
    email: payload.email.toLowerCase(),
    name: payload.name || payload.email.split('@')[0],
    picture: payload.picture || null,
  };
}

// ==================== SIGNED QR PAYLOADS ====================

export function createSignedQrPayload({
  upiId,
  name,
  category,
  accountId,
  kind = 'merchant',
  amountPaise = null,
  orderId = null,
}) {
  const ts = Date.now();
  const baseData = {
    v: '1',
    k: kind,
    pa: upiId,
    pn: name,
    mc: category || (kind === 'merchant' ? 'Merchant' : 'Personal'),
    mid: accountId,
    am: amountPaise ? String(amountPaise) : '',
    oid: orderId || '',
    ts: String(ts),
  };
  const hmac = crypto
    .createHmac('sha256', MASTER_KEY)
    .update(canonicalize(baseData))
    .digest('hex')
    .slice(0, 32);

  const params = new URLSearchParams({ ...baseData, sig: hmac });
  return `paysure://pay?${params.toString()}`;
}

export function verifySignedQrPayload(qrString) {
  try {
    if (!qrString || typeof qrString !== 'string') {
      return { valid: false, error: 'Empty QR payload' };
    }
    const trimmed = qrString.trim();
    if (!trimmed.startsWith('paysure://pay?')) {
      return { valid: false, error: 'Not a valid PaySure UPI QR code' };
    }
    const queryStr = trimmed.slice('paysure://pay?'.length);
    const params = new URLSearchParams(queryStr);
    const sig = params.get('sig');
    if (!sig) return { valid: false, error: 'Missing cryptographic QR signature' };

    const baseData = {
      v: params.get('v') || '1',
      k: params.get('k') || 'merchant',
      pa: params.get('pa') || '',
      pn: params.get('pn') || '',
      mc: params.get('mc') || 'Merchant',
      mid: params.get('mid') || '',
      am: params.get('am') || '',
      oid: params.get('oid') || '',
      ts: params.get('ts') || '',
    };

    const expectedHmac = crypto
      .createHmac('sha256', MASTER_KEY)
      .update(canonicalize(baseData))
      .digest('hex')
      .slice(0, 32);

    const actualBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedHmac, 'utf8');
    if (
      actualBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      return { valid: false, error: 'QR signature mismatch — possible tampering detected' };
    }

    return {
      valid: true,
      data: {
        kind: baseData.k,
        upiId: baseData.pa,
        name: baseData.pn,
        category: baseData.mc,
        accountId: baseData.mid,
        amountPaise: baseData.am ? Number(baseData.am) : null,
        orderId: baseData.oid || null,
        timestamp: Number(baseData.ts),
        signature: sig,
      },
    };
  } catch {
    return { valid: false, error: 'Malformed QR payload' };
  }
}
