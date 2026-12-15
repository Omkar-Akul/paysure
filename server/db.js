import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';

const TURSO_URL = (process.env.TURSO_DATABASE_URL || '').trim();
const TURSO_TOKEN = (process.env.TURSO_AUTH_TOKEN || '').trim();

let mode = 'sqlite';
let sqliteDb = null;
let libsqlClient = null;

if (TURSO_URL) {
  mode = 'turso';
  libsqlClient = createClient({
    url: TURSO_URL,
    authToken: TURSO_TOKEN || undefined,
  });
} else {
  const DATA_DIR = process.env.PAYSURE_DATA_DIR
    ? path.resolve(process.env.PAYSURE_DATA_DIR)
    : path.resolve(process.cwd(), 'data');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const DB_PATH = path.join(DATA_DIR, 'paysure.db');
  sqliteDb = new DatabaseSync(DB_PATH);
  sqliteDb.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
}

function normalizeRow(row) {
  if (!row) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = typeof v === 'bigint' ? Number(v) : v;
  }
  return out;
}

function makeLibsqlExecutor(target) {
  return {
    async get(sql, ...params) {
      const res = await target.execute({ sql, args: params });
      return normalizeRow(res.rows[0]);
    },
    async all(sql, ...params) {
      const res = await target.execute({ sql, args: params });
      return res.rows.map(normalizeRow);
    },
    async run(sql, ...params) {
      return target.execute({ sql, args: params });
    },
  };
}

function makeSqliteExecutor(target) {
  return {
    async get(sql, ...params) {
      return normalizeRow(target.prepare(sql).get(...params));
    },
    async all(sql, ...params) {
      return target.prepare(sql).all(...params).map(normalizeRow);
    },
    async run(sql, ...params) {
      return target.prepare(sql).run(...params);
    },
  };
}

export const db =
  mode === 'turso' ? makeLibsqlExecutor(libsqlClient) : makeSqliteExecutor(sqliteDb);

export function getDbMode() {
  return mode;
}

export async function withTransaction(fn) {
  if (mode === 'turso') {
    const t = await libsqlClient.transaction('write');
    try {
      const result = await fn(makeLibsqlExecutor(t));
      await t.commit();
      return result;
    } catch (err) {
      try {
        await t.rollback();
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  sqliteDb.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn(makeSqliteExecutor(sqliteDb));
    sqliteDb.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      sqliteDb.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS system_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL UNIQUE,
    upi_id TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK(role IN ('user', 'merchant')),
    business_name TEXT,
    business_category TEXT,
    auth_provider TEXT NOT NULL DEFAULT 'password' CHECK(auth_provider IN ('password', 'google')),
    google_sub TEXT UNIQUE,
    avatar_url TEXT,
    password_hash TEXT,
    pin_hash TEXT NOT NULL,
    pin_attempts INTEGER NOT NULL DEFAULT 0,
    pin_locked_until INTEGER NOT NULL DEFAULT 0,
    login_attempts INTEGER NOT NULL DEFAULT 0,
    login_locked_until INTEGER NOT NULL DEFAULT 0,
    totp_secret_enc TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    daily_limit_paise INTEGER NOT NULL DEFAULT 10000000,
    per_tx_limit_paise INTEGER NOT NULL DEFAULT 5000000,
    balance_paise INTEGER NOT NULL DEFAULT 0 CHECK(balance_paise >= 0),
    public_key TEXT NOT NULL,
    encrypted_private_key TEXT NOT NULL,
    avatar_color TEXT NOT NULL DEFAULT '#5f259f',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_label TEXT NOT NULL DEFAULT 'Web Browser',
    ip_address TEXT NOT NULL DEFAULT 'unknown',
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bank_accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bank_name TEXT NOT NULL,
    holder_name TEXT NOT NULL,
    ifsc TEXT NOT NULL,
    account_last4 TEXT NOT NULL,
    account_hash TEXT NOT NULL,
    is_primary INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    UNIQUE(user_id, account_hash)
  )`,
  `CREATE TABLE IF NOT EXISTS trusted_connections (
    id TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED')),
    max_delegate_paise INTEGER NOT NULL DEFAULT 2500000,
    connection_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(requester_id, recipient_id)
  )`,
  `CREATE TABLE IF NOT EXISTS payment_requests (
    id TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    payer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    merchant_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
    requester_note TEXT NOT NULL DEFAULT '',
    payer_message TEXT NOT NULL DEFAULT '',
    rejection_reason TEXT NOT NULL DEFAULT '',
    qr_signature TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK(status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
    tx_id TEXT,
    tx_hash TEXT,
    block_index INTEGER,
    created_at INTEGER NOT NULL,
    resolved_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS blocks (
    block_index INTEGER PRIMARY KEY,
    timestamp INTEGER NOT NULL,
    prev_hash TEXT NOT NULL,
    merkle_root TEXT NOT NULL,
    nonce INTEGER NOT NULL,
    block_hash TEXT NOT NULL UNIQUE,
    validator_signature TEXT NOT NULL,
    tx_count INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    tx_hash TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL CHECK(type IN ('DIRECT_PAY', 'DELEGATED_PAY', 'P2P_UPI', 'BANK_DEPOSIT', 'BANK_WITHDRAWAL')),
    from_user_id TEXT NOT NULL REFERENCES users(id),
    initiated_by_user_id TEXT NOT NULL REFERENCES users(id),
    to_user_id TEXT NOT NULL REFERENCES users(id),
    amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
    note TEXT NOT NULL DEFAULT '',
    payer_message TEXT NOT NULL DEFAULT '',
    signature TEXT NOT NULL,
    signer_public_key TEXT NOT NULL,
    block_index INTEGER NOT NULL REFERENCES blocks(block_index),
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS security_events (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    event_type TEXT NOT NULL,
    detail TEXT NOT NULL,
    hash_ref TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tx_from ON transactions(from_user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tx_to ON transactions(to_user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tx_init ON transactions(initiated_by_user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tx_block ON transactions(block_index)`,
  `CREATE INDEX IF NOT EXISTS idx_req_payer ON payment_requests(payer_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_req_req ON payment_requests(requester_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_conn_users ON trusted_connections(requester_id, recipient_id)`,
  `CREATE INDEX IF NOT EXISTS idx_bank_user ON bank_accounts(user_id)`,
];

export async function initDb() {
  for (const stmt of SCHEMA_STATEMENTS) {
    await db.run(stmt);
  }
}

export async function sanitizeUser(row, executor = db) {
  if (!row) return null;
  const banks = await executor.all(
    'SELECT id, bank_name, holder_name, ifsc, account_last4, is_primary, created_at FROM bank_accounts WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC',
    row.id
  );

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    upiId: row.upi_id,
    role: row.role,
    businessName: row.business_name,
    businessCategory: row.business_category,
    authProvider: row.auth_provider,
    avatarUrl: row.avatar_url,
    totpEnabled: Boolean(row.totp_enabled),
    dailyLimitPaise: row.daily_limit_paise,
    perTxLimitPaise: row.per_tx_limit_paise,
    balancePaise: row.balance_paise,
    publicKey: row.public_key,
    avatarColor: row.avatar_color,
    createdAt: row.created_at,
    bankAccounts: banks.map((b) => ({
      id: b.id,
      bankName: b.bank_name,
      holderName: b.holder_name,
      ifsc: b.ifsc,
      accountLast4: b.account_last4,
      isPrimary: Boolean(b.is_primary),
      createdAt: b.created_at,
    })),
  };
}
