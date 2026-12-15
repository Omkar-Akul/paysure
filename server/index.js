import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { db, sanitizeUser, withTransaction } from './db.js';
import {
  buildOtpAuthUri,
  createSignedQrPayload,
  decryptSecret,
  encryptSecret,
  generateSessionToken,
  generateTotpSecret,
  generateUserKeyPair,
  hashSecret,
  sha256,
  verifyGoogleIdToken,
  verifySecret,
  verifySignedQrPayload,
  verifyTotpCode,
} from './crypto.js';
import {
  appendTransactionsBlock,
  ensureGenesisBlock,
  logSecurityEvent,
  verifyEntireChain,
} from './blockchain.js';

ensureGenesisBlock();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const wsClients = new Map();

function registerWsClient(userId, ws) {
  if (!wsClients.has(userId)) wsClients.set(userId, new Set());
  wsClients.get(userId).add(ws);
}

function unregisterWsClient(userId, ws) {
  const set = wsClients.get(userId);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) wsClients.delete(userId);
}

function pushToUser(userId, event, payload) {
  const set = wsClients.get(userId);
  if (!set) return;
  const msg = JSON.stringify({ event, payload, timestamp: Date.now() });
  for (const client of set) {
    if (client.readyState === 1) client.send(msg);
  }
}

function getSessionAndUserByToken(token) {
  if (!token) return null;
  const tokenHash = sha256(token);
  const session = db
    .prepare('SELECT * FROM sessions WHERE token_hash = ?')
    .get(tokenHash);
  if (!session) return null;
  if (session.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id);
  if (!user) return null;
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(Date.now(), session.id);
  return { session, user };
}

wss.on('connection', (ws, req) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const token = url.searchParams.get('token');
    const auth = getSessionAndUserByToken(token);
    if (!auth) {
      ws.close(4001, 'Unauthorized');
      return;
    }
    registerWsClient(auth.user.id, ws);
    ws.send(JSON.stringify({ event: 'CONNECTED', payload: { userId: auth.user.id } }));

    const pingInterval = setInterval(() => {
      if (ws.readyState === 1) ws.ping();
    }, 25000);

    ws.on('close', () => {
      clearInterval(pingInterval);
      unregisterWsClient(auth.user.id, ws);
    });
  } catch {
    ws.close(4000, 'Bad connection');
  }
});

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const auth = getSessionAndUserByToken(token);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.user = auth.user;
  req.session = auth.session;
  req.token = token;
  next();
}

function createSessionForRequest(userId, req) {
  const token = generateSessionToken();
  const now = Date.now();
  const ua = String(req.headers['user-agent'] || 'Web Browser').slice(0, 100);
  const deviceLabel = ua.includes('Mobile')
    ? 'Mobile Browser'
    : ua.includes('Chrome')
      ? 'Chrome Desktop'
      : ua.includes('Firefox')
        ? 'Firefox Browser'
        : ua.includes('Edge')
          ? 'Edge Browser'
          : 'Web Client';
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local')
    .split(',')[0]
    .trim()
    .slice(0, 45);

  db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, device_label, ip_address, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `ses_${crypto.randomUUID().slice(0, 12)}`,
    sha256(token),
    userId,
    deviceLabel,
    ip,
    now + 7 * 86400000,
    now,
    now
  );
  return token;
}

function verifyPinOrThrow(userRow, pin) {
  const now = Date.now();
  if (userRow.pin_locked_until > now) {
    const secs = Math.ceil((userRow.pin_locked_until - now) / 1000);
    const err = new Error(
      `UPI PIN temporarily locked due to failed attempts. Try again in ${secs}s.`
    );
    err.status = 423;
    throw err;
  }

  if (!pin || !/^\d{4,6}$/.test(String(pin))) {
    const err = new Error('Please enter a valid 4 or 6 digit UPI PIN');
    err.status = 400;
    throw err;
  }

  const ok = verifySecret(String(pin), userRow.pin_hash);
  if (!ok) {
    const nextAttempts = userRow.pin_attempts + 1;
    const lockUntil = nextAttempts >= 5 ? now + 120000 : 0;
    db.prepare(
      'UPDATE users SET pin_attempts = ?, pin_locked_until = ? WHERE id = ?'
    ).run(lockUntil ? 0 : nextAttempts, lockUntil, userRow.id);
    logSecurityEvent(
      userRow.id,
      'PIN_FAILED',
      lockUntil
        ? 'UPI PIN locked for 120s after 5 incorrect attempts'
        : `Failed UPI PIN verification attempt (${nextAttempts}/5)`
    );
    const err = new Error(
      lockUntil
        ? 'Too many incorrect PIN attempts. Locked for 2 minutes.'
        : `Incorrect UPI PIN (${5 - nextAttempts} attempts left)`
    );
    err.status = 403;
    throw err;
  }

  if (userRow.pin_attempts > 0 || userRow.pin_locked_until > 0) {
    db.prepare('UPDATE users SET pin_attempts = 0, pin_locked_until = 0 WHERE id = ?').run(
      userRow.id
    );
  }
}

function enforceSpendingLimits(userRow, amountPaise) {
  if (amountPaise > userRow.per_tx_limit_paise) {
    const err = new Error(
      `Amount exceeds your per-transaction UPI limit of ₹${(userRow.per_tx_limit_paise / 100).toLocaleString('en-IN')}`
    );
    err.status = 400;
    throw err;
  }
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const spentToday = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) as total
       FROM transactions
       WHERE from_user_id = ?
       AND type IN ('DIRECT_PAY', 'DELEGATED_PAY', 'P2P_UPI')
       AND created_at >= ?`
    )
    .get(userRow.id, startOfDay.getTime()).total;

  if (spentToday + amountPaise > userRow.daily_limit_paise) {
    const remaining = Math.max(0, userRow.daily_limit_paise - spentToday);
    const err = new Error(
      `Exceeds daily UPI limit of ₹${(userRow.daily_limit_paise / 100).toLocaleString('en-IN')} (₹${(remaining / 100).toLocaleString('en-IN')} remaining today)`
    );
    err.status = 400;
    throw err;
  }
}

function getAcceptedConnectionBetween(userAId, userBId) {
  return db
    .prepare(
      `SELECT * FROM trusted_connections
       WHERE status = 'ACCEPTED'
       AND ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))`
    )
    .get(userAId, userBId, userBId, userAId);
}

function formatPaymentRequest(row) {
  if (!row) return null;
  const requester = db
    .prepare('SELECT id, name, upi_id, phone, avatar_color, avatar_url FROM users WHERE id = ?')
    .get(row.requester_id);
  const payer = db
    .prepare('SELECT id, name, upi_id, phone, avatar_color, avatar_url FROM users WHERE id = ?')
    .get(row.payer_id);
  const merchant = db
    .prepare(
      'SELECT id, name, upi_id, business_name, business_category, avatar_color FROM users WHERE id = ?'
    )
    .get(row.merchant_id);

  return {
    id: row.id,
    status: row.status,
    amountPaise: row.amount_paise,
    requesterNote: row.requester_note,
    payerMessage: row.payer_message,
    rejectionReason: row.rejection_reason,
    qrSignature: row.qr_signature,
    txId: row.tx_id,
    txHash: row.tx_hash,
    blockIndex: row.block_index,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    requester: requester
      ? {
          id: requester.id,
          name: requester.name,
          upiId: requester.upi_id,
          phone: requester.phone,
          avatarColor: requester.avatar_color,
          avatarUrl: requester.avatar_url,
        }
      : null,
    payer: payer
      ? {
          id: payer.id,
          name: payer.name,
          upiId: payer.upi_id,
          phone: payer.phone,
          avatarColor: payer.avatar_color,
          avatarUrl: payer.avatar_url,
        }
      : null,
    merchant: merchant
      ? {
          id: merchant.id,
          name: merchant.business_name || merchant.name,
          ownerName: merchant.name,
          upiId: merchant.upi_id,
          category: merchant.business_category || 'Merchant',
          avatarColor: merchant.avatar_color,
        }
      : null,
  };
}

function validateStrongPassword(password) {
  if (!password || password.length < 8) {
    return 'Password must be at least 8 characters long';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include both letters and numbers';
  }
  return null;
}

function validateEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return null;
  return clean;
}

// ==================== AUTH & GOOGLE GMAIL OAUTH ====================

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'PaySure Blockchain UPI API', time: Date.now() });
});

app.get('/api/auth/google/config', (req, res) => {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  res.json({
    enabled: Boolean(clientId),
    clientId: clientId || null,
  });
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const { idToken, totpCode } = req.body;
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const gUser = await verifyGoogleIdToken(idToken, clientId);

    const existing = db
      .prepare('SELECT * FROM users WHERE google_sub = ? OR LOWER(email) = ?')
      .get(gUser.googleSub, gUser.email);

    if (!existing) {
      return res.json({
        needsOnboarding: true,
        googleProfile: {
          email: gUser.email,
          name: gUser.name,
          picture: gUser.picture,
        },
      });
    }

    // Link google_sub if account previously registered with the same verified Gmail
    if (!existing.google_sub) {
      db.prepare('UPDATE users SET google_sub = ?, avatar_url = COALESCE(avatar_url, ?) WHERE id = ?').run(
        gUser.googleSub,
        gUser.picture,
        existing.id
      );
    }

    if (existing.totp_enabled) {
      if (!totpCode) {
        return res.status(200).json({ requires2fa: true, email: existing.email });
      }
      const secret = decryptSecret(existing.totp_secret_enc);
      if (!verifyTotpCode(secret, totpCode)) {
        logSecurityEvent(existing.id, '2FA_FAILED', `Invalid TOTP code during Google login for ${existing.email}`);
        return res.status(403).json({ error: 'Invalid 6-digit Authenticator 2FA code' });
      }
    }

    const token = createSessionForRequest(existing.id, req);
    logSecurityEvent(existing.id, 'GOOGLE_LOGIN_SUCCESS', `Google RS256 OAuth login verified for ${existing.email}`);
    const refreshed = db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id);
    res.json({ token, user: sanitizeUser(refreshed) });
  } catch (err) {
    res.status(401).json({ error: err.message || 'Google authentication failed' });
  }
});

app.post('/api/auth/google/complete', async (req, res) => {
  try {
    const {
      idToken,
      name,
      phone,
      upiHandle,
      role = 'user',
      businessName = null,
      businessCategory = null,
      pin,
    } = req.body;

    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const gUser = await verifyGoogleIdToken(idToken, clientId);

    if (!phone || !/^\d{10}$/.test(String(phone).trim())) {
      return res.status(400).json({ error: 'Enter a valid 10-digit mobile number' });
    }
    if (!pin || !/^\d{4,6}$/.test(String(pin))) {
      return res.status(400).json({ error: 'UPI PIN must be 4 or 6 digits' });
    }
    if (role !== 'user' && role !== 'merchant') {
      return res.status(400).json({ error: 'Role must be user or merchant' });
    }
    if (role === 'merchant' && (!businessName || businessName.trim().length < 2)) {
      return res.status(400).json({ error: 'Business name is required for merchants' });
    }

    const cleanHandle = (upiHandle || gUser.email.split('@')[0])
      .toLowerCase()
      .replace(/@paysure$/, '')
      .replace(/[^a-z0-9._-]/g, '');
    if (cleanHandle.length < 3) {
      return res.status(400).json({ error: 'UPI handle must be at least 3 characters' });
    }
    const upiId = `${cleanHandle}@paysure`;

    const conflict = db
      .prepare('SELECT id FROM users WHERE phone = ? OR upi_id = ? OR LOWER(email) = ? OR google_sub = ?')
      .get(String(phone).trim(), upiId, gUser.email, gUser.googleSub);
    if (conflict) {
      return res.status(409).json({ error: 'Email, phone number, or UPI ID is already registered' });
    }

    const colors = ['#5f259f', '#0f766e', '#1d4ed8', '#b45309', '#be185d', '#4338ca'];
    const avatarColor = colors[Math.floor(Math.random() * colors.length)];
    const userId = `${role === 'merchant' ? 'mrc' : 'usr'}_${crypto.randomUUID().slice(0, 8)}`;
    const keys = generateUserKeyPair();
    const now = Date.now();

    withTransaction(() => {
      db.prepare(
        `INSERT INTO users
         (id, name, email, phone, upi_id, role, business_name, business_category, auth_provider, google_sub, avatar_url, password_hash, pin_hash, balance_paise, public_key, encrypted_private_key, avatar_color, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'google', ?, ?, NULL, ?, 0, ?, ?, ?, ?)`
      ).run(
        userId,
        (name || gUser.name).trim(),
        gUser.email,
        String(phone).trim(),
        upiId,
        role,
        role === 'merchant' ? businessName.trim() : null,
        role === 'merchant' ? (businessCategory || 'Retail & Services').trim() : null,
        gUser.googleSub,
        gUser.picture,
        hashSecret(String(pin)),
        keys.publicKey,
        keys.encryptedPrivateKey,
        avatarColor,
        now
      );

      logSecurityEvent(
        userId,
        'GOOGLE_ACCOUNT_CREATED',
        `Registered verified Gmail ${gUser.email} (${upiId}) with Ed25519 keys`
      );
    });

    const token = createSessionForRequest(userId, req);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    res.status(201).json({ token, user: sanitizeUser(userRow) });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Google onboarding failed' });
  }
});

app.post('/api/auth/register', (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      upiHandle,
      role = 'user',
      businessName = null,
      businessCategory = null,
      password,
      pin,
    } = req.body;

    if (!name || name.trim().length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters' });
    }
    const cleanEmail = validateEmail(email);
    if (!cleanEmail) {
      return res.status(400).json({ error: 'Enter a valid email address (e.g. name@gmail.com)' });
    }
    if (!phone || !/^\d{10}$/.test(String(phone).trim())) {
      return res.status(400).json({ error: 'Enter a valid 10-digit mobile number' });
    }
    const pwErr = validateStrongPassword(password);
    if (pwErr) {
      return res.status(400).json({ error: pwErr });
    }
    if (!pin || !/^\d{4,6}$/.test(String(pin))) {
      return res.status(400).json({ error: 'UPI PIN must be 4 or 6 digits' });
    }
    if (role !== 'user' && role !== 'merchant') {
      return res.status(400).json({ error: 'Role must be user or merchant' });
    }
    if (role === 'merchant' && (!businessName || businessName.trim().length < 2)) {
      return res.status(400).json({ error: 'Business name is required for merchants' });
    }

    const cleanHandle = (upiHandle || cleanEmail.split('@')[0])
      .toLowerCase()
      .replace(/@paysure$/, '')
      .replace(/[^a-z0-9._-]/g, '');
    if (cleanHandle.length < 3) {
      return res.status(400).json({ error: 'UPI handle must be at least 3 characters' });
    }
    const upiId = `${cleanHandle}@paysure`;

    const existing = db
      .prepare('SELECT id FROM users WHERE phone = ? OR upi_id = ? OR LOWER(email) = ?')
      .get(String(phone).trim(), upiId, cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'Email, phone number, or UPI ID is already registered' });
    }

    const colors = ['#5f259f', '#0f766e', '#1d4ed8', '#b45309', '#be185d', '#4338ca'];
    const avatarColor = colors[Math.floor(Math.random() * colors.length)];
    const userId = `${role === 'merchant' ? 'mrc' : 'usr'}_${crypto.randomUUID().slice(0, 8)}`;
    const keys = generateUserKeyPair();
    const now = Date.now();

    withTransaction(() => {
      db.prepare(
        `INSERT INTO users
         (id, name, email, phone, upi_id, role, business_name, business_category, auth_provider, password_hash, pin_hash, balance_paise, public_key, encrypted_private_key, avatar_color, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'password', ?, ?, 0, ?, ?, ?, ?)`
      ).run(
        userId,
        name.trim(),
        cleanEmail,
        String(phone).trim(),
        upiId,
        role,
        role === 'merchant' ? businessName.trim() : null,
        role === 'merchant' ? (businessCategory || 'Retail & Services').trim() : null,
        hashSecret(password),
        hashSecret(String(pin)),
        keys.publicKey,
        keys.encryptedPrivateKey,
        avatarColor,
        now
      );

      logSecurityEvent(
        userId,
        'ACCOUNT_CREATED',
        `Ed25519 keypair & salted scrypt credentials initialized for ${upiId} (${cleanEmail})`
      );
    });

    const token = createSessionForRequest(userId, req);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    res.status(201).json({ token, user: sanitizeUser(userRow) });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Registration failed' });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { identifier, password, totpCode } = req.body;
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Email / Phone / UPI ID and password are required' });
    }
    const clean = String(identifier).trim().toLowerCase();
    const userRow = db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(upi_id) = ? OR phone = ?')
      .get(clean, clean, clean);

    if (!userRow) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const now = Date.now();
    if (userRow.login_locked_until > now) {
      const secs = Math.ceil((userRow.login_locked_until - now) / 1000);
      return res.status(423).json({
        error: `Account temporarily locked due to failed logins. Try again in ${secs}s.`,
      });
    }

    if (!userRow.password_hash) {
      return res.status(400).json({
        error: 'This account uses Google Sign-In. Please click "Continue with Google".',
      });
    }

    if (!verifySecret(password, userRow.password_hash)) {
      const attempts = userRow.login_attempts + 1;
      const lockUntil = attempts >= 5 ? now + 300000 : 0;
      db.prepare('UPDATE users SET login_attempts = ?, login_locked_until = ? WHERE id = ?').run(
        lockUntil ? 0 : attempts,
        lockUntil,
        userRow.id
      );
      logSecurityEvent(
        userRow.id,
        'LOGIN_FAILED',
        lockUntil
          ? `Account locked for 5m after 5 failed password attempts`
          : `Failed login attempt (${attempts}/5)`
      );
      return res.status(401).json({
        error: lockUntil
          ? 'Too many failed attempts. Account locked for 5 minutes.'
          : `Invalid credentials (${5 - attempts} attempts left)`,
      });
    }

    if (userRow.totp_enabled) {
      if (!totpCode) {
        return res.status(200).json({ requires2fa: true, email: userRow.email });
      }
      const secret = decryptSecret(userRow.totp_secret_enc);
      if (!verifyTotpCode(secret, totpCode)) {
        logSecurityEvent(userRow.id, '2FA_FAILED', `Invalid TOTP 2FA code during login`);
        return res.status(403).json({ error: 'Invalid 6-digit Authenticator 2FA code' });
      }
    }

    if (userRow.login_attempts > 0 || userRow.login_locked_until > 0) {
      db.prepare('UPDATE users SET login_attempts = 0, login_locked_until = 0 WHERE id = ?').run(
        userRow.id
      );
    }

    const token = createSessionForRequest(userRow.id, req);
    logSecurityEvent(userRow.id, 'LOGIN_SUCCESS', `Authenticated session created for ${userRow.upi_id}`);
    res.json({ token, user: sanitizeUser(userRow) });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Login failed' });
  }
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(req.token));
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

app.get('/api/auth/sessions', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      'SELECT id, device_label, ip_address, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC'
    )
    .all(req.user.id, Date.now());
  res.json({
    sessions: rows.map((s) => ({
      id: s.id,
      deviceLabel: s.device_label,
      ipAddress: s.ip_address,
      createdAt: s.created_at,
      lastSeenAt: s.last_seen_at,
      isCurrent: s.id === req.session.id,
    })),
  });
});

app.delete('/api/auth/sessions/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  logSecurityEvent(req.user.id, 'SESSION_REVOKED', `Revoked active session ${req.params.id}`);
  res.json({ ok: true });
});

// ==================== BANK ACCOUNTS & WALLET ====================

app.post('/api/banks/link', requireAuth, (req, res) => {
  try {
    const { bankName, holderName, ifsc, accountNumber } = req.body;
    if (!bankName || bankName.trim().length < 2) {
      return res.status(400).json({ error: 'Enter a valid bank name' });
    }
    const cleanIfsc = String(ifsc || '').trim().toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
      return res.status(400).json({ error: 'Enter a valid 11-character IFSC code (e.g. HDFC0001234)' });
    }
    const cleanAcc = String(accountNumber || '').replace(/\s+/g, '');
    if (!/^\d{9,18}$/.test(cleanAcc)) {
      return res.status(400).json({ error: 'Bank account number must be 9 to 18 digits' });
    }

    const accHash = sha256(`${cleanIfsc}:${cleanAcc}`);
    const existing = db
      .prepare('SELECT id FROM bank_accounts WHERE user_id = ? AND account_hash = ?')
      .get(req.user.id, accHash);
    if (existing) {
      return res.status(409).json({ error: 'This bank account is already linked' });
    }

    const hasAny = db
      .prepare('SELECT COUNT(*) as c FROM bank_accounts WHERE user_id = ?')
      .get(req.user.id).c;

    const bankId = `bnk_${crypto.randomUUID().slice(0, 10)}`;
    db.prepare(
      `INSERT INTO bank_accounts (id, user_id, bank_name, holder_name, ifsc, account_last4, account_hash, is_primary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      bankId,
      req.user.id,
      bankName.trim(),
      (holderName || req.user.name).trim(),
      cleanIfsc,
      cleanAcc.slice(-4),
      accHash,
      hasAny === 0 ? 1 : 0,
      Date.now()
    );

    logSecurityEvent(
      req.user.id,
      'BANK_LINKED',
      `Linked ${bankName.trim()} (••••${cleanAcc.slice(-4)}, IFSC ${cleanIfsc})`,
      accHash
    );

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.status(201).json({ user: sanitizeUser(updated) });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to link bank account' });
  }
});

app.delete('/api/banks/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM bank_accounts WHERE id = ? AND user_id = ?').run(
    req.params.id,
    req.user.id
  );
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(updated) });
});

app.post('/api/wallet/deposit', requireAuth, (req, res) => {
  try {
    const { bankId, amountRupees, pin } = req.body;
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100 || amountPaise > 10000000) {
      return res.status(400).json({ error: 'Deposit amount must be between ₹1 and ₹1,00,000' });
    }

    const bank = bankId
      ? db.prepare('SELECT * FROM bank_accounts WHERE id = ? AND user_id = ?').get(bankId, req.user.id)
      : db.prepare('SELECT * FROM bank_accounts WHERE user_id = ? ORDER BY is_primary DESC LIMIT 1').get(req.user.id);

    if (!bank) {
      return res.status(400).json({ error: 'Link a bank account first before depositing funds' });
    }

    verifyPinOrThrow(req.user, pin);

    const result = withTransaction(() => {
      db.prepare('UPDATE users SET balance_paise = balance_paise + ? WHERE id = ?').run(
        amountPaise,
        req.user.id
      );
      const mined = appendTransactionsBlock([
        {
          type: 'BANK_DEPOSIT',
          fromUserId: req.user.id,
          initiatedByUserId: req.user.id,
          toUserId: req.user.id,
          amountPaise,
          note: `Bank Deposit from ${bank.bank_name} ••••${bank.account_last4} (${bank.ifsc})`,
          payerMessage: 'Verified Bank Transfer',
          signerEncryptedPrivateKey: req.user.encrypted_private_key,
          signerPublicKey: req.user.public_key,
        },
      ]);
      logSecurityEvent(
        req.user.id,
        'BANK_DEPOSIT',
        `Deposited ₹${(amountPaise / 100).toFixed(2)} from ${bank.bank_name} ••••${bank.account_last4} in Block #${mined.block.blockIndex}`,
        mined.transactions[0].txHash
      );
      return mined;
    });

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({
      user: sanitizeUser(updated),
      transaction: result.transactions[0],
      block: result.block,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || 'Deposit failed' });
  }
});

app.post('/api/wallet/withdraw', requireAuth, (req, res) => {
  try {
    const { bankId, amountRupees, pin } = req.body;
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100 || amountPaise > 10000000) {
      return res.status(400).json({ error: 'Withdrawal amount must be between ₹1 and ₹1,00,000' });
    }

    const bank = bankId
      ? db.prepare('SELECT * FROM bank_accounts WHERE id = ? AND user_id = ?').get(bankId, req.user.id)
      : db.prepare('SELECT * FROM bank_accounts WHERE user_id = ? ORDER BY is_primary DESC LIMIT 1').get(req.user.id);

    if (!bank) {
      return res.status(400).json({ error: 'Link a bank account first to withdraw funds' });
    }

    verifyPinOrThrow(req.user, pin);

    const result = withTransaction(() => {
      const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (fresh.balance_paise < amountPaise) {
        const err = new Error('Insufficient wallet balance');
        err.status = 400;
        throw err;
      }
      db.prepare('UPDATE users SET balance_paise = balance_paise - ? WHERE id = ?').run(
        amountPaise,
        req.user.id
      );
      const mined = appendTransactionsBlock([
        {
          type: 'BANK_WITHDRAWAL',
          fromUserId: req.user.id,
          initiatedByUserId: req.user.id,
          toUserId: req.user.id,
          amountPaise,
          note: `Settlement to ${bank.bank_name} ••••${bank.account_last4} (${bank.ifsc})`,
          payerMessage: 'Bank Settlement',
          signerEncryptedPrivateKey: req.user.encrypted_private_key,
          signerPublicKey: req.user.public_key,
        },
      ]);
      logSecurityEvent(
        req.user.id,
        'BANK_WITHDRAWAL',
        `Withdrew ₹${(amountPaise / 100).toFixed(2)} to ${bank.bank_name} ••••${bank.account_last4} in Block #${mined.block.blockIndex}`,
        mined.transactions[0].txHash
      );
      return mined;
    });

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({
      user: sanitizeUser(updated),
      transaction: result.transactions[0],
      block: result.block,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || 'Withdrawal failed' });
  }
});

// ==================== SECURITY, 2FA (TOTP) & PIN ====================

app.post('/api/security/check-balance', requireAuth, (req, res) => {
  try {
    verifyPinOrThrow(req.user, req.body.pin);
    res.json({ balancePaise: req.user.balance_paise });
  } catch (err) {
    res.status(err.status || 403).json({ error: err.message });
  }
});

app.post('/api/security/totp/setup', requireAuth, (req, res) => {
  const secret = generateTotpSecret();
  const otpauthUri = buildOtpAuthUri({
    secret,
    accountLabel: req.user.email || req.user.upi_id,
    issuer: 'PaySure',
  });
  db.prepare('UPDATE users SET totp_secret_enc = ?, totp_enabled = 0 WHERE id = ?').run(
    encryptSecret(secret),
    req.user.id
  );
  res.json({ secret, otpauthUri });
});

app.post('/api/security/totp/enable', requireAuth, (req, res) => {
  try {
    const { code, pin } = req.body;
    verifyPinOrThrow(req.user, pin);
    if (!req.user.totp_secret_enc) {
      return res.status(400).json({ error: 'Initialize 2FA setup first' });
    }
    const secret = decryptSecret(req.user.totp_secret_enc);
    if (!verifyTotpCode(secret, code)) {
      return res.status(400).json({ error: 'Invalid 6-digit Authenticator code' });
    }
    db.prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?').run(req.user.id);
    logSecurityEvent(req.user.id, '2FA_ENABLED', 'Enabled RFC 6238 TOTP Two-Factor Authentication');
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || 'Could not enable 2FA' });
  }
});

app.post('/api/security/totp/disable', requireAuth, (req, res) => {
  try {
    const { code, pin } = req.body;
    verifyPinOrThrow(req.user, pin);
    if (req.user.totp_enabled && req.user.totp_secret_enc) {
      const secret = decryptSecret(req.user.totp_secret_enc);
      if (!verifyTotpCode(secret, code)) {
        return res.status(403).json({ error: 'Invalid 6-digit Authenticator code' });
      }
    }
    db.prepare('UPDATE users SET totp_enabled = 0, totp_secret_enc = NULL WHERE id = ?').run(
      req.user.id
    );
    logSecurityEvent(req.user.id, '2FA_DISABLED', 'Disabled TOTP Two-Factor Authentication');
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || 'Could not disable 2FA' });
  }
});

app.post('/api/security/change-pin', requireAuth, (req, res) => {
  try {
    const { currentPin, newPin } = req.body;
    verifyPinOrThrow(req.user, currentPin);
    if (!newPin || !/^\d{4,6}$/.test(String(newPin))) {
      return res.status(400).json({ error: 'New UPI PIN must be 4 or 6 digits' });
    }
    if (String(currentPin) === String(newPin)) {
      return res.status(400).json({ error: 'New UPI PIN must differ from current PIN' });
    }
    db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(
      hashSecret(String(newPin)),
      req.user.id
    );
    logSecurityEvent(req.user.id, 'UPI_PIN_CHANGED', 'User rotated UPI PIN');
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || 'Could not change UPI PIN' });
  }
});

app.post('/api/security/limits', requireAuth, (req, res) => {
  try {
    const { dailyLimitRupees, perTxLimitRupees, pin } = req.body;
    verifyPinOrThrow(req.user, pin);
    const dailyPaise = Math.max(10000, Math.min(20000000, Math.round(Number(dailyLimitRupees) * 100)));
    const perTxPaise = Math.max(10000, Math.min(dailyPaise, Math.round(Number(perTxLimitRupees) * 100)));

    db.prepare('UPDATE users SET daily_limit_paise = ?, per_tx_limit_paise = ? WHERE id = ?').run(
      dailyPaise,
      perTxPaise,
      req.user.id
    );
    logSecurityEvent(
      req.user.id,
      'LIMITS_UPDATED',
      `Updated UPI limits: Per-Tx ₹${(perTxPaise / 100).toLocaleString('en-IN')}, Daily ₹${(dailyPaise / 100).toLocaleString('en-IN')}`
    );
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || 'Could not update limits' });
  }
});

app.get('/api/security/events', requireAuth, (req, res) => {
  const events = db
    .prepare(
      `SELECT id, event_type, detail, hash_ref, created_at
       FROM security_events
       WHERE user_id = ? OR user_id IS NULL
       ORDER BY created_at DESC
       LIMIT 40`
    )
    .all(req.user.id);
  res.json({ events });
});

// ==================== TRUSTED CONNECTIONS ====================

app.get('/api/users/search', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) return res.json({ users: [] });

  const rows = db
    .prepare(
      `SELECT id, name, email, phone, upi_id, avatar_color, avatar_url
       FROM users
       WHERE role = 'user' AND id != ?
       AND (LOWER(name) LIKE ? OR LOWER(upi_id) LIKE ? OR LOWER(email) LIKE ? OR phone LIKE ?)
       LIMIT 15`
    )
    .all(req.user.id, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);

  const enriched = rows.map((r) => {
    const conn = db
      .prepare(
        `SELECT id, status, requester_id, recipient_id, max_delegate_paise
         FROM trusted_connections
         WHERE (requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?)`
      )
      .get(req.user.id, r.id, r.id, req.user.id);
    return {
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      upiId: r.upi_id,
      avatarColor: r.avatar_color,
      avatarUrl: r.avatar_url,
      connection: conn
        ? {
            id: conn.id,
            status: conn.status,
            isRequester: conn.requester_id === req.user.id,
            maxDelegatePaise: conn.max_delegate_paise,
          }
        : null,
    };
  });

  res.json({ users: enriched });
});

app.get('/api/connections', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT tc.*,
              u1.name as req_name, u1.upi_id as req_upi, u1.phone as req_phone, u1.avatar_color as req_color,
              u2.name as rec_name, u2.upi_id as rec_upi, u2.phone as rec_phone, u2.avatar_color as rec_color
       FROM trusted_connections tc
       JOIN users u1 ON tc.requester_id = u1.id
       JOIN users u2 ON tc.recipient_id = u2.id
       WHERE tc.requester_id = ? OR tc.recipient_id = ?
       ORDER BY tc.updated_at DESC`
    )
    .all(req.user.id, req.user.id);

  const accepted = [];
  const incoming = [];
  const outgoing = [];

  for (const r of rows) {
    const isRequester = r.requester_id === req.user.id;
    const peer = isRequester
      ? {
          id: r.recipient_id,
          name: r.rec_name,
          upiId: r.rec_upi,
          phone: r.rec_phone,
          avatarColor: r.rec_color,
        }
      : {
          id: r.requester_id,
          name: r.req_name,
          upiId: r.req_upi,
          phone: r.req_phone,
          avatarColor: r.req_color,
        };

    const item = {
      id: r.id,
      status: r.status,
      maxDelegatePaise: r.max_delegate_paise,
      connectionHash: r.connection_hash,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      isRequester,
      peer,
    };

    if (r.status === 'ACCEPTED') accepted.push(item);
    else if (r.status === 'PENDING' && !isRequester) incoming.push(item);
    else if (r.status === 'PENDING' && isRequester) outgoing.push(item);
  }

  res.json({ accepted, incoming, outgoing });
});

app.post('/api/connections/request', requireAuth, (req, res) => {
  try {
    if (req.user.role !== 'user') {
      return res.status(403).json({ error: 'Only personal user accounts can create payment-sharing connections' });
    }
    const { targetId, maxDelegateRupees = 25000 } = req.body;
    const recipient = db
      .prepare("SELECT * FROM users WHERE id = ? AND role = 'user'")
      .get(targetId);
    if (!recipient || recipient.id === req.user.id) {
      return res.status(404).json({ error: 'Target user not found' });
    }

    const maxPaise = Math.max(10000, Math.min(10000000, Math.round(Number(maxDelegateRupees) * 100)));
    const existing = db
      .prepare(
        `SELECT * FROM trusted_connections
         WHERE (requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?)`
      )
      .get(req.user.id, recipient.id, recipient.id, req.user.id);

    const now = Date.now();
    let connId;
    if (existing) {
      if (existing.status === 'ACCEPTED') {
        return res.status(409).json({ error: 'You are already mutually connected for payment sharing' });
      }
      if (existing.status === 'PENDING') {
        return res.status(409).json({ error: 'A connection request is already pending between you' });
      }
      connId = existing.id;
      const connHash = sha256(`${req.user.id}:${recipient.id}:PENDING:${now}`);
      db.prepare(
        `UPDATE trusted_connections
         SET requester_id = ?, recipient_id = ?, status = 'PENDING', max_delegate_paise = ?, connection_hash = ?, updated_at = ?
         WHERE id = ?`
      ).run(req.user.id, recipient.id, maxPaise, connHash, now, connId);
    } else {
      connId = `conn_${crypto.randomUUID().slice(0, 12)}`;
      const connHash = sha256(`${req.user.id}:${recipient.id}:PENDING:${now}`);
      db.prepare(
        `INSERT INTO trusted_connections
         (id, requester_id, recipient_id, status, max_delegate_paise, connection_hash, created_at, updated_at)
         VALUES (?, ?, ?, 'PENDING', ?, ?, ?, ?)`
      ).run(connId, req.user.id, recipient.id, maxPaise, connHash, now, now);
    }

    logSecurityEvent(
      req.user.id,
      'TRUST_REQUEST_SENT',
      `Sent mutual payment-sharing request to ${recipient.upi_id}`
    );

    pushToUser(recipient.id, 'CONNECTION_REQUEST', {
      connectionId: connId,
      from: sanitizeUser(req.user),
      maxDelegatePaise: maxPaise,
    });

    res.status(201).json({ ok: true, connectionId: connId });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to send request' });
  }
});

app.post('/api/connections/:id/respond', requireAuth, (req, res) => {
  const { action } = req.body;
  const conn = db.prepare('SELECT * FROM trusted_connections WHERE id = ?').get(req.params.id);
  if (!conn || conn.recipient_id !== req.user.id || conn.status !== 'PENDING') {
    return res.status(404).json({ error: 'Pending connection request not found' });
  }

  const nextStatus = action === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';
  const now = Date.now();
  const connHash = sha256(`${conn.requester_id}:${conn.recipient_id}:${nextStatus}:${now}`);

  db.prepare(
    'UPDATE trusted_connections SET status = ?, connection_hash = ?, updated_at = ? WHERE id = ?'
  ).run(nextStatus, connHash, now, conn.id);

  logSecurityEvent(
    req.user.id,
    nextStatus === 'ACCEPTED' ? 'TRUST_LINK_ESTABLISHED' : 'TRUST_LINK_DECLINED',
    `${req.user.upi_id} ${nextStatus.toLowerCase()} payment-sharing connection`,
    connHash
  );

  pushToUser(conn.requester_id, 'CONNECTION_UPDATED', {
    connectionId: conn.id,
    status: nextStatus,
    peer: sanitizeUser(req.user),
  });
  pushToUser(req.user.id, 'CONNECTION_UPDATED', {
    connectionId: conn.id,
    status: nextStatus,
  });

  res.json({ ok: true, status: nextStatus, connectionHash: connHash });
});

app.post('/api/connections/:id/revoke', requireAuth, (req, res) => {
  const conn = db.prepare('SELECT * FROM trusted_connections WHERE id = ?').get(req.params.id);
  if (
    !conn ||
    (conn.requester_id !== req.user.id && conn.recipient_id !== req.user.id)
  ) {
    return res.status(404).json({ error: 'Connection not found' });
  }
  const now = Date.now();
  const connHash = sha256(`${conn.requester_id}:${conn.recipient_id}:REVOKED:${now}`);
  db.prepare(
    "UPDATE trusted_connections SET status = 'REVOKED', connection_hash = ?, updated_at = ? WHERE id = ?"
  ).run(connHash, now, conn.id);

  const peerId = conn.requester_id === req.user.id ? conn.recipient_id : conn.requester_id;
  logSecurityEvent(req.user.id, 'TRUST_LINK_REVOKED', `Revoked payment-sharing trust link`, connHash);

  pushToUser(peerId, 'CONNECTION_UPDATED', { connectionId: conn.id, status: 'REVOKED' });
  pushToUser(req.user.id, 'CONNECTION_UPDATED', { connectionId: conn.id, status: 'REVOKED' });

  res.json({ ok: true });
});

// ==================== MERCHANTS, PERSONAL QR & VERIFICATION ====================

app.get('/api/qr/my-qr', requireAuth, (req, res) => {
  const payload = createSignedQrPayload({
    upiId: req.user.upi_id,
    name: req.user.business_name || req.user.name,
    category: req.user.business_category || 'Personal UPI',
    accountId: req.user.id,
    kind: req.user.role === 'merchant' ? 'merchant' : 'user',
  });
  res.json({ payload });
});

app.post('/api/merchant/qr', requireAuth, (req, res) => {
  if (req.user.role !== 'merchant') {
    return res.status(403).json({ error: 'Only merchant accounts can generate shop bill QRs' });
  }
  const { amountRupees, orderId } = req.body;
  const amountPaise =
    amountRupees && Number(amountRupees) > 0 ? Math.round(Number(amountRupees) * 100) : null;

  const payload = createSignedQrPayload({
    upiId: req.user.upi_id,
    name: req.user.business_name || req.user.name,
    category: req.user.business_category || 'Merchant',
    accountId: req.user.id,
    kind: 'merchant',
    amountPaise,
    orderId: orderId ? String(orderId).trim().slice(0, 40) : null,
  });

  res.json({ payload, amountPaise });
});

app.post('/api/qr/verify', requireAuth, (req, res) => {
  const { qrPayload } = req.body;
  const verified = verifySignedQrPayload(qrPayload);
  if (!verified.valid) {
    logSecurityEvent(req.user.id, 'QR_SIGNATURE_FAILED', verified.error);
    return res.status(400).json({ error: verified.error });
  }

  const target = db
    .prepare('SELECT * FROM users WHERE id = ? OR upi_id = ?')
    .get(verified.data.accountId, verified.data.upiId);

  if (!target) {
    return res.status(404).json({ error: 'Account referenced by QR code does not exist' });
  }

  res.json({
    verified: true,
    kind: target.role,
    qrSignature: verified.data.signature,
    presetAmountPaise: verified.data.amountPaise,
    orderId: verified.data.orderId,
    merchant: {
      id: target.id,
      role: target.role,
      businessName: target.business_name || target.name,
      ownerName: target.name,
      upiId: target.upi_id,
      category: target.business_category || (target.role === 'merchant' ? 'Merchant' : 'Personal UPI'),
      avatarColor: target.avatar_color,
      publicKey: target.public_key,
    },
  });
});

app.get('/api/accounts/resolve', requireAuth, (req, res) => {
  const q = String(req.query.identifier || '').trim().toLowerCase();
  if (!q) return res.status(400).json({ error: 'Enter a UPI ID or 10-digit phone number' });

  const target = db
    .prepare('SELECT * FROM users WHERE LOWER(upi_id) = ? OR phone = ?')
    .get(q, q);
  if (!target || target.id === req.user.id) {
    return res.status(404).json({ error: 'No registered PaySure account found for that UPI ID or mobile number' });
  }

  res.json({
    account: {
      id: target.id,
      role: target.role,
      businessName: target.business_name || target.name,
      ownerName: target.name,
      upiId: target.upi_id,
      category: target.business_category || (target.role === 'merchant' ? 'Merchant' : 'Personal UPI'),
      avatarColor: target.avatar_color,
    },
  });
});

// ==================== PAYMENTS (DIRECT, P2P, & DELEGATED) ====================

app.post('/api/payments/direct', requireAuth, (req, res) => {
  try {
    const { qrPayload, merchantId, amountRupees, note = '', pin } = req.body;
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100 || amountPaise > 10000000) {
      return res.status(400).json({ error: 'Amount must be between ₹1 and ₹1,00,000' });
    }

    let resolvedTargetId = merchantId;
    if (qrPayload) {
      const check = verifySignedQrPayload(qrPayload);
      if (!check.valid) return res.status(400).json({ error: check.error });
      resolvedTargetId = check.data.accountId;
    }

    const recipient = db.prepare('SELECT * FROM users WHERE id = ?').get(resolvedTargetId);
    if (!recipient) {
      return res.status(404).json({ error: 'Verified recipient not found' });
    }
    if (recipient.id === req.user.id) {
      return res.status(400).json({ error: 'Cannot pay your own account' });
    }

    verifyPinOrThrow(req.user, pin);
    enforceSpendingLimits(req.user, amountPaise);

    const txType = recipient.role === 'merchant' ? 'DIRECT_PAY' : 'P2P_UPI';

    const result = withTransaction(() => {
      const freshPayer = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (freshPayer.balance_paise < amountPaise) {
        const err = new Error('Insufficient wallet balance. Deposit from your linked bank account first.');
        err.status = 400;
        throw err;
      }

      db.prepare('UPDATE users SET balance_paise = balance_paise - ? WHERE id = ?').run(
        amountPaise,
        freshPayer.id
      );
      db.prepare('UPDATE users SET balance_paise = balance_paise + ? WHERE id = ?').run(
        amountPaise,
        recipient.id
      );

      const mined = appendTransactionsBlock([
        {
          type: txType,
          fromUserId: freshPayer.id,
          initiatedByUserId: freshPayer.id,
          toUserId: recipient.id,
          amountPaise,
          note: String(note || '').slice(0, 140),
          payerMessage: txType === 'DIRECT_PAY' ? 'Direct UPI QR Payment' : 'P2P UPI Transfer',
          signerEncryptedPrivateKey: freshPayer.encrypted_private_key,
          signerPublicKey: freshPayer.public_key,
        },
      ]);

      logSecurityEvent(
        freshPayer.id,
        `${txType}_SETTLED`,
        `Signed & settled ₹${(amountPaise / 100).toFixed(2)} to ${recipient.upi_id} in Block #${mined.block.blockIndex}`,
        mined.transactions[0].txHash
      );

      return mined;
    });

    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const tx = result.transactions[0];

    pushToUser(recipient.id, 'PAYMENT_RECEIVED', {
      type: txType,
      amountPaise,
      fromName: req.user.name,
      fromUpiId: req.user.upi_id,
      note: tx.note,
      txHash: tx.txHash,
      blockIndex: result.block.blockIndex,
    });

    res.json({
      ok: true,
      user: sanitizeUser(updatedUser),
      transaction: tx,
      block: result.block,
      merchant: {
        id: recipient.id,
        businessName: recipient.business_name || recipient.name,
        upiId: recipient.upi_id,
      },
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || 'Payment failed' });
  }
});

app.post('/api/payments/forward', requireAuth, (req, res) => {
  try {
    if (req.user.role !== 'user') {
      return res.status(403).json({ error: 'Only personal user accounts can forward payments' });
    }
    const { qrPayload, merchantId, payerId, amountRupees, note = '' } = req.body;
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100 || amountPaise > 10000000) {
      return res.status(400).json({ error: 'Amount must be between ₹1 and ₹1,00,000' });
    }

    let resolvedMerchantId = merchantId;
    let qrSignature = '';
    if (qrPayload) {
      const check = verifySignedQrPayload(qrPayload);
      if (!check.valid) return res.status(400).json({ error: check.error });
      resolvedMerchantId = check.data.accountId;
      qrSignature = check.data.signature;
    }

    const merchant = db
      .prepare("SELECT * FROM users WHERE id = ? AND role = 'merchant'")
      .get(resolvedMerchantId);
    if (!merchant) {
      return res.status(404).json({ error: 'Verified merchant not found. Forwarding is supported for merchant QR bills.' });
    }

    const payer = db
      .prepare("SELECT * FROM users WHERE id = ? AND role = 'user'")
      .get(payerId);
    if (!payer || payer.id === req.user.id) {
      return res.status(404).json({ error: 'Target trusted user not found' });
    }

    const conn = getAcceptedConnectionBetween(req.user.id, payer.id);
    if (!conn) {
      return res.status(403).json({
        error: 'Mutual payment-sharing consent is required before forwarding requests to this user.',
      });
    }

    if (amountPaise > conn.max_delegate_paise) {
      return res.status(400).json({
        error: `Amount exceeds your shared trust limit of ₹${(conn.max_delegate_paise / 100).toLocaleString('en-IN')}`,
      });
    }

    const requestId = `req_${crypto.randomUUID().slice(0, 14)}`;
    const now = Date.now();
    db.prepare(
      `INSERT INTO payment_requests
       (id, requester_id, payer_id, merchant_id, amount_paise, requester_note, qr_signature, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
    ).run(
      requestId,
      req.user.id,
      payer.id,
      merchant.id,
      amountPaise,
      String(note || '').trim().slice(0, 160),
      qrSignature,
      now
    );

    const row = db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(requestId);
    const formatted = formatPaymentRequest(row);

    logSecurityEvent(
      req.user.id,
      'DELEGATE_REQUEST_SENT',
      `Forwarded ₹${(amountPaise / 100).toFixed(2)} merchant request (${merchant.upi_id}) to trusted contact ${payer.upi_id}`
    );

    pushToUser(payer.id, 'PAYMENT_REQUEST_INCOMING', formatted);

    res.status(201).json({ request: formatted });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to forward payment request' });
  }
});

app.get('/api/payments/requests', requireAuth, (req, res) => {
  const incomingRows = db
    .prepare(
      `SELECT * FROM payment_requests
       WHERE payer_id = ?
       ORDER BY CASE WHEN status = 'PENDING' THEN 0 ELSE 1 END, created_at DESC
       LIMIT 30`
    )
    .all(req.user.id);

  const outgoingRows = db
    .prepare(
      `SELECT * FROM payment_requests
       WHERE requester_id = ?
       ORDER BY CASE WHEN status = 'PENDING' THEN 0 ELSE 1 END, created_at DESC
       LIMIT 30`
    )
    .all(req.user.id);

  res.json({
    incoming: incomingRows.map(formatPaymentRequest),
    outgoing: outgoingRows.map(formatPaymentRequest),
  });
});

app.post('/api/payments/requests/:id/approve', requireAuth, (req, res) => {
  try {
    const { pin, message = '' } = req.body;
    const reqRow = db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(req.params.id);
    if (!reqRow || reqRow.payer_id !== req.user.id) {
      return res.status(404).json({ error: 'Payment request not found' });
    }
    if (reqRow.status !== 'PENDING') {
      return res.status(409).json({ error: `This request was already ${reqRow.status.toLowerCase()}` });
    }

    const conn = getAcceptedConnectionBetween(reqRow.requester_id, reqRow.payer_id);
    if (!conn) {
      return res.status(403).json({ error: 'Trusted payment-sharing connection is no longer active' });
    }

    verifyPinOrThrow(req.user, pin);
    enforceSpendingLimits(req.user, reqRow.amount_paise);

    const cleanMessage = String(message || '').trim().slice(0, 160);
    const now = Date.now();

    const result = withTransaction(() => {
      const freshReq = db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(reqRow.id);
      if (freshReq.status !== 'PENDING') {
        const err = new Error(`Request already ${freshReq.status.toLowerCase()}`);
        err.status = 409;
        throw err;
      }

      const freshPayer = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (freshPayer.balance_paise < freshReq.amount_paise) {
        const err = new Error('Insufficient wallet balance. Deposit from your linked bank account first.');
        err.status = 400;
        throw err;
      }

      const merchant = db.prepare('SELECT * FROM users WHERE id = ?').get(freshReq.merchant_id);

      db.prepare('UPDATE users SET balance_paise = balance_paise - ? WHERE id = ?').run(
        freshReq.amount_paise,
        freshPayer.id
      );
      db.prepare('UPDATE users SET balance_paise = balance_paise + ? WHERE id = ?').run(
        freshReq.amount_paise,
        merchant.id
      );

      const mined = appendTransactionsBlock([
        {
          type: 'DELEGATED_PAY',
          fromUserId: freshPayer.id,
          initiatedByUserId: freshReq.requester_id,
          toUserId: merchant.id,
          amountPaise: freshReq.amount_paise,
          note: freshReq.requester_note,
          payerMessage: cleanMessage,
          signerEncryptedPrivateKey: freshPayer.encrypted_private_key,
          signerPublicKey: freshPayer.public_key,
        },
      ]);

      const tx = mined.transactions[0];

      db.prepare(
        `UPDATE payment_requests
         SET status = 'APPROVED', payer_message = ?, tx_id = ?, tx_hash = ?, block_index = ?, resolved_at = ?
         WHERE id = ?`
      ).run(cleanMessage, tx.id, tx.txHash, mined.block.blockIndex, now, freshReq.id);

      logSecurityEvent(
        freshPayer.id,
        'DELEGATED_PAY_APPROVED',
        `Authorized delegated payment of ₹${(freshReq.amount_paise / 100).toFixed(2)} to ${merchant.upi_id} in Block #${mined.block.blockIndex}`,
        tx.txHash
      );

      return { mined, merchant };
    });

    const updatedPayer = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const updatedReq = formatPaymentRequest(
      db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(reqRow.id)
    );

    pushToUser(reqRow.requester_id, 'PAYMENT_REQUEST_RESOLVED', updatedReq);
    pushToUser(req.user.id, 'PAYMENT_REQUEST_RESOLVED', updatedReq);

    pushToUser(reqRow.merchant_id, 'PAYMENT_RECEIVED', {
      type: 'DELEGATED_PAY',
      amountPaise: reqRow.amount_paise,
      fromName: `${updatedReq.payer.name} (for ${updatedReq.requester.name})`,
      fromUpiId: updatedReq.payer.upiId,
      note: updatedReq.requesterNote || updatedReq.payerMessage,
      txHash: updatedReq.txHash,
      blockIndex: updatedReq.blockIndex,
    });

    res.json({
      ok: true,
      user: sanitizeUser(updatedPayer),
      request: updatedReq,
      block: result.mined.block,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || 'Approval failed' });
  }
});

app.post('/api/payments/requests/:id/reject', requireAuth, (req, res) => {
  const { reason = '' } = req.body;
  const reqRow = db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(req.params.id);
  if (!reqRow || reqRow.payer_id !== req.user.id) {
    return res.status(404).json({ error: 'Payment request not found' });
  }
  if (reqRow.status !== 'PENDING') {
    return res.status(409).json({ error: `This request was already ${reqRow.status.toLowerCase()}` });
  }

  const cleanReason =
    String(reason || '').trim().slice(0, 180) || 'Declined by trusted contact';
  const now = Date.now();

  db.prepare(
    `UPDATE payment_requests
     SET status = 'REJECTED', rejection_reason = ?, resolved_at = ?
     WHERE id = ?`
  ).run(cleanReason, now, reqRow.id);

  const updatedReq = formatPaymentRequest(
    db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(reqRow.id)
  );

  logSecurityEvent(
    req.user.id,
    'DELEGATED_PAY_REJECTED',
    `Rejected delegated request (${reqRow.id}): ${cleanReason}`
  );

  pushToUser(reqRow.requester_id, 'PAYMENT_REQUEST_RESOLVED', updatedReq);
  pushToUser(req.user.id, 'PAYMENT_REQUEST_RESOLVED', updatedReq);

  res.json({ ok: true, request: updatedReq });
});

app.post('/api/payments/requests/:id/cancel', requireAuth, (req, res) => {
  const reqRow = db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(req.params.id);
  if (!reqRow || reqRow.requester_id !== req.user.id) {
    return res.status(404).json({ error: 'Payment request not found' });
  }
  if (reqRow.status !== 'PENDING') {
    return res.status(409).json({ error: 'Only pending requests can be cancelled' });
  }
  db.prepare(
    "UPDATE payment_requests SET status = 'CANCELLED', resolved_at = ? WHERE id = ?"
  ).run(Date.now(), reqRow.id);

  const updatedReq = formatPaymentRequest(
    db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(reqRow.id)
  );
  pushToUser(reqRow.payer_id, 'PAYMENT_REQUEST_RESOLVED', updatedReq);
  res.json({ ok: true, request: updatedReq });
});

// ==================== TRANSACTIONS & BLOCKCHAIN EXPLORER ====================

app.get('/api/transactions', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT t.*, b.block_hash, b.merkle_root,
              uf.name as from_name, uf.upi_id as from_upi, uf.business_name as from_biz,
              ui.name as init_name, ui.upi_id as init_upi,
              ut.name as to_name, ut.upi_id as to_upi, ut.business_name as to_biz, ut.business_category as to_cat
       FROM transactions t
       JOIN blocks b ON t.block_index = b.block_index
       JOIN users uf ON t.from_user_id = uf.id
       JOIN users ui ON t.initiated_by_user_id = ui.id
       JOIN users ut ON t.to_user_id = ut.id
       WHERE t.from_user_id = ? OR t.initiated_by_user_id = ? OR t.to_user_id = ?
       ORDER BY t.created_at DESC
       LIMIT 60`
    )
    .all(req.user.id, req.user.id, req.user.id);

  res.json({
    transactions: rows.map((r) => ({
      id: r.id,
      txHash: r.tx_hash,
      type: r.type,
      amountPaise: r.amount_paise,
      note: r.note,
      payerMessage: r.payer_message,
      signature: r.signature,
      blockIndex: r.block_index,
      blockHash: r.block_hash,
      merkleRoot: r.merkle_root,
      createdAt: r.created_at,
      from: {
        id: r.from_user_id,
        name: r.from_biz || r.from_name,
        upiId: r.from_upi,
      },
      initiatedBy: {
        id: r.initiated_by_user_id,
        name: r.init_name,
        upiId: r.init_upi,
      },
      to: {
        id: r.to_user_id,
        name: r.to_biz || r.to_name,
        upiId: r.to_upi,
        category: r.to_cat,
      },
    })),
  });
});

app.get('/api/blockchain/blocks', requireAuth, (req, res) => {
  const blocks = db
    .prepare('SELECT * FROM blocks ORDER BY block_index DESC LIMIT 30')
    .all();

  const getTxs = db.prepare(
    `SELECT t.*,
            uf.name as from_name, uf.upi_id as from_upi,
            ui.name as init_name, ui.upi_id as init_upi,
            ut.name as to_name, ut.upi_id as to_upi, ut.business_name as to_biz
     FROM transactions t
     JOIN users uf ON t.from_user_id = uf.id
     JOIN users ui ON t.initiated_by_user_id = ui.id
     JOIN users ut ON t.to_user_id = ut.id
     WHERE t.block_index = ?`
  );

  const enriched = blocks.map((b) => ({
    blockIndex: b.block_index,
    timestamp: b.timestamp,
    prevHash: b.prev_hash,
    merkleRoot: b.merkle_root,
    nonce: b.nonce,
    blockHash: b.block_hash,
    validatorSignature: b.validator_signature,
    txCount: b.tx_count,
    transactions: getTxs.all(b.block_index).map((t) => ({
      id: t.id,
      txHash: t.tx_hash,
      type: t.type,
      amountPaise: t.amount_paise,
      fromUpi: t.from_upi,
      fromName: t.from_name,
      initiatedByUpi: t.init_upi,
      toUpi: t.to_upi,
      toName: t.to_biz || t.to_name,
      note: t.note,
      payerMessage: t.payer_message,
      signature: t.signature,
      createdAt: t.created_at,
    })),
  }));

  res.json({ blocks: enriched });
});

app.get('/api/blockchain/verify', requireAuth, (req, res) => {
  const report = verifyEntireChain();
  res.json(report);
});

// Serve built SPA in production if dist/ exists
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
      return next();
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT || 3001);
server.listen(PORT, () => {
  console.log(`PaySure Blockchain UPI server running on http://localhost:${PORT}`);
});
