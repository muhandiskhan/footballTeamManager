import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

dotenv.config({ path: ['.env.local', '.env'] });

const directUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!directUrl) {
  throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL must be set.');
}

const STARTER_BOX_SPECS: Array<{ legacyIndex: number; name: string; pos: string }> = [
  { legacyIndex: 0, name: 'Defender 1', pos: 'Defender' },
  { legacyIndex: 1, name: 'Defender 2', pos: 'Defender' },
  { legacyIndex: 2, name: 'Defender 3', pos: 'Defender' },
  { legacyIndex: 3, name: 'Midfielder 1', pos: 'Midfielder' },
  { legacyIndex: 4, name: 'Midfielder 2', pos: 'Midfielder' },
  { legacyIndex: 5, name: 'Midfielder 3', pos: 'Midfielder' },
  { legacyIndex: 6, name: 'Striker 1', pos: 'Striker' },
  { legacyIndex: 7, name: 'Striker 2', pos: 'Striker' },
  { legacyIndex: 8, name: 'Striker 3', pos: 'Striker' },
];

const SCHEMA_SQL = `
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

ALTER TABLE players
  ALTER COLUMN box SET DEFAULT 0;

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

ALTER TABLE backups
  ALTER COLUMN box SET DEFAULT 0;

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

async function ensureClubBoxesAndBackfill(client: Client, clubId: string) {
  const existingBoxes = await client.query<{
    id: string;
    legacy_index: number | null;
    pos: string;
  }>(
    `SELECT id, legacy_index, pos
     FROM comparison_boxes
     WHERE club_id = $1
     ORDER BY sort_order ASC`,
    [clubId]
  );

  let boxes = existingBoxes.rows;
  if (boxes.length === 0) {
    for (const spec of STARTER_BOX_SPECS) {
      const boxId = crypto.randomUUID();
      await client.query(
        `INSERT INTO comparison_boxes (id, club_id, name, pos, sort_order, legacy_index)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (club_id, LOWER(name)) DO NOTHING`,
        [boxId, clubId, spec.name, spec.pos, spec.legacyIndex, spec.legacyIndex]
      );
    }
    const reloaded = await client.query<{
      id: string;
      legacy_index: number | null;
      pos: string;
    }>(
      `SELECT id, legacy_index, pos
       FROM comparison_boxes
       WHERE club_id = $1
       ORDER BY sort_order ASC`,
      [clubId]
    );
    boxes = reloaded.rows;
  }

  const byLegacy = new Map<number, { id: string; pos: string }>();
  for (const b of boxes) {
    if (b.legacy_index !== null && b.legacy_index !== undefined) {
      byLegacy.set(b.legacy_index, { id: b.id, pos: b.pos });
    }
  }

  // Backfill players whose box_id is still NULL using their legacy numeric box 0..8
  const unlinkedPlayers = await client.query<{ id: number; box: number }>(
    `SELECT id, box FROM players WHERE club_id = $1 AND box_id IS NULL`,
    [clubId]
  );
  for (const p of unlinkedPlayers.rows) {
    const mapped = byLegacy.get(p.box);
    if (mapped) {
      await client.query(
        `UPDATE players SET box_id = $1, pos = $2 WHERE club_id = $3 AND id = $4`,
        [mapped.id, mapped.pos, clubId, p.id]
      );
    }
  }

  // Backfill backups whose box_id is still NULL using their legacy numeric box 0..8
  const unlinkedBackups = await client.query<{ id: number; box: number }>(
    `SELECT id, box FROM backups WHERE club_id = $1 AND box_id IS NULL`,
    [clubId]
  );
  for (const b of unlinkedBackups.rows) {
    const mapped = byLegacy.get(b.box);
    if (mapped) {
      await client.query(
        `UPDATE backups SET box_id = $1, pos = $2 WHERE club_id = $3 AND id = $4`,
        [mapped.id, mapped.pos, clubId, b.id]
      );
    }
  }
}

async function main() {
  const client = new Client({ connectionString: directUrl });
  await client.connect();
  try {
    await client.query(SCHEMA_SQL);
    console.log('Schema applied cleanly to Neon Postgres.');

    const legacyPath = path.resolve(process.cwd(), 'data', 'pitchboard.json');
    if (fs.existsSync(legacyPath)) {
      const legacy = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
      await client.query('BEGIN');
      try {
        if (legacy.platformSettings) {
          await client.query(
            `UPDATE platform_settings
             SET platform_name = $1, support_email = $2, default_theme = $3, notifications = $4::jsonb
             WHERE id = 1`,
            [
              legacy.platformSettings.platformName || 'PitchBoard',
              legacy.platformSettings.supportEmail || '',
              legacy.platformSettings.defaultTheme || 'dark',
              JSON.stringify(legacy.platformSettings.notifications || {}),
            ]
          );
        }

        for (const c of legacy.clubs || []) {
          await client.query(
            `INSERT INTO clubs (
              id, code, name, captain_name, captain_user_id, status,
              created_at, last_active_at, weekly_fee, logo, notification_prefs, next_player_id
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12)
            ON CONFLICT (id) DO NOTHING`,
            [
              c.id,
              c.code,
              c.name,
              c.captainName,
              c.captainUserId || null,
              c.status || 'Active',
              c.createdAt,
              c.lastActiveAt || null,
              c.weeklyFee ?? 10,
              c.logo || null,
              JSON.stringify(c.notificationPrefs || {}),
              c.nextPlayerId || 1,
            ]
          );

          for (const p of c.players || []) {
            await client.query(
              `INSERT INTO players (club_id, id, name, pos, box, photo, created_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7)
               ON CONFLICT (club_id, id) DO NOTHING`,
              [c.id, p.id, p.n, p.pos, p.box ?? 0, p.photo || null, p.createdAt]
            );
          }

          for (const b of c.backups || []) {
            await client.query(
              `INSERT INTO backups (club_id, id, name, pos, box, inc, photo)
               VALUES ($1,$2,$3,$4,$5,$6,$7)
               ON CONFLICT (club_id, id) DO NOTHING`,
              [c.id, b.id, b.n, b.pos, b.box ?? 0, Boolean(b.inc), b.photo || null]
            );
          }

          for (const s of c.attendanceSessions || []) {
            await client.query(
              `INSERT INTO attendance_sessions (club_id, session_date, records)
               VALUES ($1,$2,$3::jsonb)
               ON CONFLICT (club_id, session_date) DO NOTHING`,
              [c.id, s.date, JSON.stringify(s.records || {})]
            );
          }

          for (const pay of c.payments || []) {
            await client.query(
              `INSERT INTO payments (id, club_id, player_id, amount, payment_date, note)
               VALUES ($1,$2,$3,$4,$5,$6)
               ON CONFLICT (id) DO NOTHING`,
              [pay.id, c.id, pay.playerId, pay.amount, pay.date, pay.note || '']
            );
          }

          for (const ex of c.expenses || []) {
            await client.query(
              `INSERT INTO expenses (id, club_id, name, category, amount, expense_date)
               VALUES ($1,$2,$3,$4,$5,$6)
               ON CONFLICT (id) DO NOTHING`,
              [ex.id, c.id, ex.n, ex.c, ex.a, ex.date]
            );
          }

          for (const pun of c.punishments || []) {
            await client.query(
              `INSERT INTO punishments (id, club_id, player_id, cat, why, fine, games, status, punishment_date)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
               ON CONFLICT (id) DO NOTHING`,
              [pun.id, c.id, pun.p, pun.cat, pun.why, pun.fine, pun.games, pun.st, pun.date]
            );
          }

          for (const m of c.matches || []) {
            await client.query(
              `INSERT INTO matches (id, club_id, match_date, teams, status, result, winner)
               VALUES ($1,$2,$3,$4,$5,$6,$7)
               ON CONFLICT (id) DO NOTHING`,
              [m.id, c.id, m.d, m.t, m.st, m.r || null, m.w || null]
            );
          }

          for (const g of c.generations || []) {
            await client.query(
              `INSERT INTO generations (id, club_id, teams, created_at)
               VALUES ($1,$2,$3::jsonb,$4)
               ON CONFLICT (id) DO NOTHING`,
              [g.id, c.id, JSON.stringify(g.teams), g.createdAt]
            );
          }

          for (const n of c.notifications || []) {
            await client.query(
              `INSERT INTO notifications (id, scope, club_id, text, tone, is_read, created_at)
               VALUES ($1,'club',$2,$3,$4,$5,$6)
               ON CONFLICT (id) DO NOTHING`,
              [n.id, c.id, n.text, n.tone || 'g', Boolean(n.read), n.createdAt]
            );
          }
        }

        for (const u of legacy.users || []) {
          await client.query(
            `INSERT INTO users (id, username, display_name, role, club_id, password_hash, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (id) DO NOTHING`,
            [
              u.id,
              u.username,
              u.displayName,
              u.role,
              u.clubId || null,
              u.passwordHash,
              u.createdAt,
            ]
          );
        }

        for (const a of legacy.platformActivities || []) {
          await client.query(
            `INSERT INTO notifications (id, scope, club_id, text, tone, is_read, created_at)
             VALUES ($1,'platform_activity',NULL,$2,$3,$4,$5)
             ON CONFLICT (id) DO NOTHING`,
            [a.id, a.text, a.tone || 'g', Boolean(a.read), a.createdAt]
          );
        }

        for (const n of legacy.platformNotifications || []) {
          await client.query(
            `INSERT INTO notifications (id, scope, club_id, text, tone, is_read, created_at)
             VALUES ($1,'platform_notif',NULL,$2,$3,$4,$5)
             ON CONFLICT (id) DO NOTHING`,
            [n.id, n.text, n.tone || 'g', Boolean(n.read), n.createdAt]
          );
        }

        await client.query('COMMIT');
        console.log('Existing local records migrated to Neon Postgres.');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }

    // Backfill dynamic comparison_boxes and box_id for all existing clubs in Neon Postgres
    const clubRows = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM clubs`
    );
    await client.query('BEGIN');
    try {
      for (const c of clubRows.rows) {
        await ensureClubBoxesAndBackfill(client, c.id);
      }
      await client.query('COMMIT');
      console.log(`Comparison boxes synchronized for ${clubRows.rows.length} club(s).`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
