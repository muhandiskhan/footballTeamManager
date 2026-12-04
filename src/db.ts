import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Pool } from 'pg';

const envPaths = ['.env.local', '.env'].filter((p) =>
  fs.existsSync(path.resolve(process.cwd(), p))
);
if (envPaths.length > 0) {
  dotenv.config({ path: envPaths, quiet: true });
}

declare global {
  var _neonPool: Pool | undefined;
  var _pitchboardSchemaReady: boolean | undefined;
  var _pitchboardSchemaPromise: Promise<void> | undefined;
}

const ENV_CANDIDATES = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'NEON_DATABASE_URL',
  'DATABASE_URL_UNPOOLED',
  'POSTGRES_URL_NON_POOLING',
  'POSTGRES_PRISMA_URL',
  'PG_URL',
];

function stripOuterQuotes(val: string): string {
  const s = val.trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function cleanConnectionString(raw: string): string {
  let cleaned = stripOuterQuotes(raw);
  if (cleaned.toLowerCase().startsWith('psql ')) {
    cleaned = stripOuterQuotes(cleaned.slice(5));
  }
  return cleaned;
}

export function resolveDatabaseUrl(): string | null {
  for (const key of ENV_CANDIDATES) {
    const raw = process.env[key];
    if (typeof raw === 'string' && raw.trim()) {
      const cleaned = cleanConnectionString(raw);
      if (cleaned) return cleaned;
    }
  }
  return null;
}

export class DatabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseConfigError';
  }
}

export function getPool(): Pool {
  if (!globalThis._neonPool) {
    const connectionString = resolveDatabaseUrl();
    if (!connectionString) {
      throw new DatabaseConfigError(
        'Database is not configured. Add DATABASE_URL in Vercel Project Settings -> Environment Variables and redeploy.'
      );
    }

    let isLocal = false;
    let sslDisabled = false;
    try {
      const parsed = new URL(connectionString);
      const host = parsed.hostname.toLowerCase();
      isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
      sslDisabled = parsed.searchParams.get('sslmode') === 'disable';
    } catch {
      // Fall back to remote SSL default if URL parsing fails
    }

    globalThis._neonPool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 15000,
      ...(isLocal || sslDisabled ? {} : { ssl: { rejectUnauthorized: false } }),
    });
    globalThis._neonPool.on('error', (err) => {
      console.error('Unexpected Postgres pool error:', err);
    });
  }
  return globalThis._neonPool;
}

const BOOTSTRAP_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_secrets (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  platform_name TEXT NOT NULL DEFAULT 'PitchBoard',
  support_email TEXT NOT NULL DEFAULT '',
  default_theme TEXT NOT NULL DEFAULT 'dark',
  notifications JSONB NOT NULL DEFAULT '{"newClub":true,"clubSuspended":true,"newCaptain":true,"subscription":true}'::jsonb
);

INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS clubs (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  captain_name TEXT NOT NULL,
  captain_user_id UUID,
  status TEXT NOT NULL DEFAULT 'Active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ,
  weekly_fee NUMERIC NOT NULL DEFAULT 10,
  logo TEXT,
  notification_prefs JSONB NOT NULL DEFAULT '{"upcomingMatches":true,"paymentDeadlines":true,"unpaidContributions":true,"teamGeneration":true,"newPunishments":true}'::jsonb,
  next_player_id INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS comparison_boxes (
  id UUID PRIMARY KEY,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pos TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  legacy_index INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_comparison_boxes_club_name_lower
  ON comparison_boxes (club_id, LOWER(name));

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL,
  club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS players (
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  id INTEGER NOT NULL,
  name TEXT NOT NULL,
  pos TEXT NOT NULL,
  box INTEGER NOT NULL DEFAULT 0,
  box_id UUID REFERENCES comparison_boxes(id) ON DELETE SET NULL,
  photo TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (club_id, id)
);

ALTER TABLE players
  ADD COLUMN IF NOT EXISTS box_id UUID REFERENCES comparison_boxes(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS backups (
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  id INTEGER NOT NULL,
  name TEXT NOT NULL,
  pos TEXT NOT NULL,
  box INTEGER NOT NULL DEFAULT 0,
  box_id UUID REFERENCES comparison_boxes(id) ON DELETE SET NULL,
  inc BOOLEAN NOT NULL DEFAULT FALSE,
  photo TEXT,
  PRIMARY KEY (club_id, id)
);

ALTER TABLE backups
  ADD COLUMN IF NOT EXISTS box_id UUID REFERENCES comparison_boxes(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS attendance_sessions (
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  session_date TEXT NOT NULL,
  records JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (club_id, session_date)
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL,
  amount NUMERIC NOT NULL,
  payment_date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  expense_date TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS punishments (
  id UUID PRIMARY KEY,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL,
  cat TEXT NOT NULL,
  why TEXT NOT NULL,
  fine NUMERIC NOT NULL DEFAULT 0,
  games INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Active',
  punishment_date TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id UUID PRIMARY KEY,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  match_date TEXT NOT NULL,
  teams TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Upcoming',
  result TEXT,
  winner TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS generations (
  id UUID PRIMARY KEY,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  teams JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY,
  scope TEXT NOT NULL,
  club_id UUID REFERENCES clubs(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  tone TEXT NOT NULL DEFAULT 'g',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export async function ensureSchema(): Promise<void> {
  if (globalThis._pitchboardSchemaReady) return;
  if (!globalThis._pitchboardSchemaPromise) {
    const pool = getPool();
    globalThis._pitchboardSchemaPromise = pool
      .query(BOOTSTRAP_SCHEMA_SQL)
      .then(() => {
        globalThis._pitchboardSchemaReady = true;
      })
      .catch((err) => {
        globalThis._pitchboardSchemaPromise = undefined;
        throw err;
      });
  }
  await globalThis._pitchboardSchemaPromise;
}

export function formatDatabaseError(err: unknown): string {
  if (err instanceof DatabaseConfigError) {
    return err.message;
  }
  const e = err as { code?: string; message?: string } | null;
  const code = e?.code || '';
  const msg = (e?.message || '').toLowerCase();

  if (code === '28P01' || msg.includes('password authentication failed')) {
    return 'Database authentication failed. Verify your Neon DATABASE_URL credentials in Vercel Environment Variables.';
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || msg.includes('enotfound')) {
    return 'Cannot reach the database host. Verify DATABASE_URL in Vercel Environment Variables.';
  }
  if (
    code === 'ETIMEDOUT' ||
    code === 'ECONNREFUSED' ||
    msg.includes('timeout') ||
    msg.includes('econnrefused')
  ) {
    return 'Database connection timed out. Ensure your Neon database is active and DATABASE_URL uses the pooled Neon URL.';
  }
  if (code === '3D000' || msg.includes('does not exist')) {
    return 'Database or schema was not found. Check your DATABASE_URL database name.';
  }
  if (msg.includes('ssl') || msg.includes('certificate') || msg.includes('tls')) {
    return 'Database SSL connection failed. Ensure your Neon DATABASE_URL includes ?sslmode=require.';
  }
  return code
    ? `Database request failed (${code}).`
    : 'Database request failed. Check DATABASE_URL in Vercel Environment Variables.';
}

export async function query<T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const pool = getPool();
  const result = await pool.query<T>(text, params);
  return result.rows;
}
