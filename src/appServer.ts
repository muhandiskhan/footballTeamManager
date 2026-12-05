import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { ensureSchema, formatDatabaseError, getPool } from './db.ts';
import {
  generateStrictFairTeams,
  TEAM_KEYS,
  validateTeamsPayloadForSave,
} from './teamRules.ts';
import type {
  AttendanceCode,
  AttendanceSession,
  AuthUser,
  BackupPlayer,
  ClubData,
  ClubNotificationPrefs,
  ClubSummary,
  ComparisonBox,
  Expense,
  GeneratedTeams,
  MatchItem,
  NotificationItem,
  PaymentRecord,
  PlatformOverview,
  PlatformSettings,
  Player,
  Position,
  Punishment,
  Role,
  TeamKey,
} from './types.ts';

interface DbUserRow {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  club_id: string | null;
  password_hash: string;
  created_at: Date | string;
}

declare global {
  var _pitchboardSessionSecret: string | undefined;
}

async function getSessionSecret(): Promise<string> {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  if (globalThis._pitchboardSessionSecret) {
    return globalThis._pitchboardSessionSecret;
  }
  const pool = getPool();
  await pool.query(
    `CREATE TABLE IF NOT EXISTS app_secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL)`
  );
  const generated = crypto.randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO app_secrets (key, value) VALUES ('session_secret', $1) ON CONFLICT (key) DO NOTHING`,
    [generated]
  );
  const { rows } = await pool.query<{ value: string }>(
    `SELECT value FROM app_secrets WHERE key = 'session_secret'`
  );
  globalThis._pitchboardSessionSecret = rows[0]?.value || generated;
  return globalThis._pitchboardSessionSecret;
}

const VALID_POSITIONS: Position[] = ['Defender', 'Midfielder', 'Striker'];
const VALID_ATT: AttendanceCode[] = ['P', 'A', 'E', 'L'];
const SAFE_IMAGE_DATA_URL =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

async function signToken(user: AuthUser): Promise<string> {
  const secret = await getSessionSecret();
  const payload = {
    uid: user.id,
    role: user.role,
    clubId: user.clubId,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

async function verifyToken(
  token: string
): Promise<{ uid: string; role: Role; clubId: string | null } | null> {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const secret = await getSessionSecret();
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as { uid: string; role: Role; clubId: string | null; exp: number };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return { uid: parsed.uid, role: parsed.role, clubId: parsed.clubId };
  } catch {
    return null;
  }
}

function sanitizeImage(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val !== 'string') return null;
  if (val.length > 2_500_000) return null;
  if (!SAFE_IMAGE_DATA_URL.test(val)) return null;
  return val;
}

function toIso(val: Date | string | null | undefined): string {
  if (!val) return new Date().toISOString();
  return val instanceof Date ? val.toISOString() : String(val);
}

function toAuthUser(u: DbUserRow): AuthUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    role: u.role,
    clubId: u.club_id,
  };
}

interface AuthedRequest extends Request {
  authUser?: DbUserRow;
}

function asyncRoute(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    Promise.resolve()
      .then(async () => {
        await ensureSchema();
        await fn(req, res, next);
      })
      .catch((err) => {
        console.error('API route error:', err);
        if (!res.headersSent) {
          res.status(500).json({ error: formatDatabaseError(err) });
        }
      });
  };
}

const authenticate = asyncRoute(
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const token = header.slice(7).trim();
    const decoded = await verifyToken(token);
    if (!decoded) {
      res.status(401).json({ error: 'Session expired or invalid.' });
      return;
    }
    const pool = getPool();
    const { rows } = await pool.query<DbUserRow>(
      `SELECT id, username, display_name, role, club_id, password_hash, created_at
       FROM users
       WHERE id = $1`,
      [decoded.uid]
    );
    const user = rows[0];
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    req.authUser = user;
    next();
  }
);

function requireRole(role: Role) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser || req.authUser.role !== role) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    next();
  };
}

async function getActiveCaptainClubId(
  req: AuthedRequest,
  res: Response
): Promise<string | null> {
  const clubId = req.authUser?.club_id;
  if (!clubId) {
    res.status(404).json({ error: 'No club assigned to this account.' });
    return null;
  }
  const pool = getPool();
  const { rows } = await pool.query<{ status: string }>(
    `SELECT status FROM clubs WHERE id = $1`,
    [clubId]
  );
  if (!rows[0]) {
    res.status(404).json({ error: 'Club not found.' });
    return null;
  }
  if (rows[0].status !== 'Active') {
    res.status(403).json({ error: 'Club is currently suspended.' });
    return null;
  }
  return clubId;
}

async function buildPlatformOverview(): Promise<PlatformOverview> {
  const pool = getPool();

  const [
    clubsRes,
    captainsRes,
    settingsRes,
    activitiesRes,
    notificationsRes,
  ] = await Promise.all([
    pool.query<{
      id: string;
      code: string;
      name: string;
      captain_name: string;
      captain_user_id: string | null;
      captain_username: string | null;
      player_count: number;
      status: 'Active' | 'Suspended';
      created_at: Date | string;
      last_active_at: Date | string | null;
    }>(`
      SELECT
        c.id,
        c.code,
        c.name,
        c.captain_name,
        c.captain_user_id,
        u.username AS captain_username,
        COALESCE(pc.cnt, 0)::int AS player_count,
        c.status,
        c.created_at,
        c.last_active_at
      FROM clubs c
      LEFT JOIN users u ON u.id = c.captain_user_id
      LEFT JOIN (
        SELECT club_id, COUNT(*)::int AS cnt
        FROM players
        GROUP BY club_id
      ) pc ON pc.club_id = c.id
      ORDER BY c.created_at DESC
    `),
    pool.query<{ created_at: Date | string }>(
      `SELECT created_at FROM users WHERE role = 'cap' ORDER BY created_at DESC`
    ),
    pool.query<{
      platform_name: string;
      support_email: string;
      default_theme: 'dark' | 'light';
      notifications: PlatformSettings['notifications'];
    }>(
      `SELECT platform_name, support_email, default_theme, notifications
       FROM platform_settings
       WHERE id = 1`
    ),
    pool.query<{
      id: string;
      text: string;
      tone: 'g' | 'r' | 'a';
      is_read: boolean;
      created_at: Date | string;
    }>(
      `SELECT id, text, tone, is_read, created_at
       FROM notifications
       WHERE scope = 'platform_activity'
       ORDER BY created_at DESC
       LIMIT 50`
    ),
    pool.query<{
      id: string;
      text: string;
      tone: 'g' | 'r' | 'a';
      is_read: boolean;
      created_at: Date | string;
    }>(
      `SELECT id, text, tone, is_read, created_at
       FROM notifications
       WHERE scope = 'platform_notif'
       ORDER BY created_at DESC
       LIMIT 50`
    ),
  ]);

  const clubs: ClubSummary[] = clubsRes.rows.map((r) => ({
    id: r.id,
    code: r.code,
    n: r.name,
    cap: r.captain_name,
    captainUserId: r.captain_user_id,
    captainUsername: r.captain_username,
    u: r.player_count,
    st: r.status,
    d: toIso(r.created_at).slice(0, 10),
    la: r.last_active_at ? toIso(r.last_active_at) : null,
  }));

  const totalPlayers = clubs.reduce((sum, c) => sum + c.u, 0);

  const settingsRow = settingsRes.rows[0];
  const settings: PlatformSettings = settingsRow
    ? {
        platformName: settingsRow.platform_name,
        supportEmail: settingsRow.support_email,
        defaultTheme: settingsRow.default_theme,
        notifications: settingsRow.notifications,
      }
    : {
        platformName: 'PitchBoard',
        supportEmail: '',
        defaultTheme: 'dark',
        notifications: {
          newClub: true,
          clubSuspended: true,
          newCaptain: true,
          subscription: true,
        },
      };

  const toNotif = (r: {
    id: string;
    text: string;
    tone: 'g' | 'r' | 'a';
    is_read: boolean;
    created_at: Date | string;
  }): NotificationItem => ({
    id: r.id,
    text: r.text,
    tone: r.tone,
    read: r.is_read,
    createdAt: toIso(r.created_at),
  });

  return {
    clubs,
    totalPlayers,
    captainCount: captainsRes.rows.length,
    captainCreatedDates: captainsRes.rows.map((r) => toIso(r.created_at)),
    activities: activitiesRes.rows.map(toNotif),
    notifications: notificationsRes.rows.map(toNotif),
    settings,
  };
}

async function buildClubData(clubId: string): Promise<ClubData> {
  const pool = getPool();

  const [
    clubRes,
    boxesRes,
    playersRes,
    backupsRes,
    attRes,
    payRes,
    expRes,
    punRes,
    matchRes,
    genRes,
    notifRes,
  ] = await Promise.all([
    pool.query<{
      id: string;
      code: string;
      name: string;
      captain_name: string;
      status: 'Active' | 'Suspended';
      created_at: Date | string;
      weekly_fee: string | number;
      logo: string | null;
      notification_prefs: ClubNotificationPrefs;
    }>(
      `SELECT id, code, name, captain_name, status, created_at, weekly_fee, logo, notification_prefs
       FROM clubs
       WHERE id = $1`,
      [clubId]
    ),
    pool.query<{
      id: string;
      name: string;
      pos: Position;
      sort_order: number;
    }>(
      `SELECT id, name, pos, sort_order
       FROM comparison_boxes
       WHERE club_id = $1
       ORDER BY sort_order ASC, created_at ASC`,
      [clubId]
    ),
    pool.query<{
      id: number;
      name: string;
      pos: Position;
      box_id: string | null;
      photo: string | null;
      created_at: Date | string;
    }>(
      `SELECT id, name, pos, box_id, photo, created_at
       FROM players
       WHERE club_id = $1
       ORDER BY LOWER(name) ASC, name ASC`,
      [clubId]
    ),
    pool.query<{
      id: number;
      name: string;
      pos: Position;
      box_id: string | null;
      inc: boolean;
      photo: string | null;
    }>(
      `SELECT id, name, pos, box_id, inc, photo
       FROM backups
       WHERE club_id = $1
       ORDER BY id ASC`,
      [clubId]
    ),
    pool.query<{
      session_date: string;
      records: Record<string, AttendanceCode>;
    }>(
      `SELECT session_date, records
       FROM attendance_sessions
       WHERE club_id = $1
       ORDER BY session_date DESC`,
      [clubId]
    ),
    pool.query<{
      id: string;
      player_id: number;
      amount: string | number;
      payment_date: string;
      note: string;
    }>(
      `SELECT id, player_id, amount, payment_date, note
       FROM payments
       WHERE club_id = $1
       ORDER BY created_at DESC`,
      [clubId]
    ),
    pool.query<{
      id: string;
      name: string;
      category: string;
      amount: string | number;
      expense_date: string;
    }>(
      `SELECT id, name, category, amount, expense_date
       FROM expenses
       WHERE club_id = $1
       ORDER BY created_at DESC`,
      [clubId]
    ),
    pool.query<{
      id: string;
      player_id: number;
      cat: string;
      why: string;
      fine: string | number;
      games: number;
      status: 'Active' | 'Completed' | 'Cancelled';
      punishment_date: string;
    }>(
      `SELECT id, player_id, cat, why, fine, games, status, punishment_date
       FROM punishments
       WHERE club_id = $1
       ORDER BY created_at DESC`,
      [clubId]
    ),
    pool.query<{
      id: string;
      match_date: string;
      teams: string;
      status: 'Upcoming' | 'Played';
      result: string | null;
      winner: string | null;
    }>(
      `SELECT id, match_date, teams, status, result, winner
       FROM matches
       WHERE club_id = $1
       ORDER BY created_at DESC`,
      [clubId]
    ),
    pool.query<{
      id: string;
      teams: GeneratedTeams;
      created_at: Date | string;
    }>(
      `SELECT id, teams, created_at
       FROM generations
       WHERE club_id = $1
       ORDER BY created_at DESC`,
      [clubId]
    ),
    pool.query<{
      id: string;
      text: string;
      tone: 'g' | 'r' | 'a';
      is_read: boolean;
      created_at: Date | string;
    }>(
      `SELECT id, text, tone, is_read, created_at
       FROM notifications
       WHERE scope = 'club' AND club_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [clubId]
    ),
  ]);

  const c = clubRes.rows[0];
  if (!c) {
    throw new Error('Club not found.');
  }

  const comparisonBoxes: ComparisonBox[] = boxesRes.rows.map((b) => ({
    id: b.id,
    name: b.name,
    pos: b.pos,
    sortOrder: b.sort_order,
  }));

  const players: Player[] = playersRes.rows.map((p) => ({
    id: p.id,
    n: p.name,
    pos: p.pos,
    boxId: p.box_id || null,
    photo: p.photo,
    createdAt: toIso(p.created_at),
  }));

  const backups: BackupPlayer[] = backupsRes.rows.map((b) => ({
    id: b.id,
    n: b.name,
    pos: b.pos,
    boxId: b.box_id || null,
    inc: b.inc,
    photo: b.photo,
  }));

  const attendanceSessions: AttendanceSession[] = attRes.rows.map((a) => ({
    date: a.session_date,
    records: a.records || {},
  }));

  const payments: PaymentRecord[] = payRes.rows.map((p) => ({
    id: p.id,
    playerId: p.player_id,
    amount: Number(p.amount),
    date: p.payment_date,
    note: p.note,
  }));

  const expenses: Expense[] = expRes.rows.map((e) => ({
    id: e.id,
    n: e.name,
    c: e.category,
    a: Number(e.amount),
    date: e.expense_date,
  }));

  const punishments: Punishment[] = punRes.rows.map((u) => ({
    id: u.id,
    p: u.player_id,
    cat: u.cat,
    why: u.why,
    fine: Number(u.fine),
    games: u.games,
    st: u.status,
    date: u.punishment_date,
  }));

  const matches: MatchItem[] = matchRes.rows.map((m) => ({
    id: m.id,
    d: m.match_date,
    t: m.teams,
    st: m.status,
    ...(m.result ? { r: m.result } : {}),
    ...(m.winner ? { w: m.winner } : {}),
  }));

  const generations = genRes.rows.map((g) => ({
    id: g.id,
    createdAt: toIso(g.created_at),
    teams: g.teams,
  }));

  const notifications: NotificationItem[] = notifRes.rows.map((n) => ({
    id: n.id,
    text: n.text,
    tone: n.tone,
    read: n.is_read,
    createdAt: toIso(n.created_at),
  }));

  return {
    id: c.id,
    code: c.code,
    name: c.name,
    captainName: c.captain_name,
    status: c.status,
    createdAt: toIso(c.created_at),
    weeklyFee: Number(c.weekly_fee),
    logo: c.logo,
    notificationPrefs: c.notification_prefs,
    comparisonBoxes,
    players,
    backups,
    attendanceSessions,
    payments,
    expenses,
    punishments,
    matches,
    generations,
    notifications,
  };
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get(
    '/api/health',
    asyncRoute(async (_req, res) => {
      const pool = getPool();
      await pool.query('SELECT 1');
      res.json({ ok: true, db: 'connected' });
    })
  );

  app.get(
    '/api/auth/status',
    asyncRoute(async (_req, res) => {
      const pool = getPool();
      const [ownerRes, settingsRes] = await Promise.all([
        pool.query<{ exists: boolean }>(
          `SELECT EXISTS(SELECT 1 FROM users WHERE role = 'super') AS exists`
        ),
        pool.query<{ platform_name: string; default_theme: 'dark' | 'light' }>(
          `SELECT platform_name, default_theme FROM platform_settings WHERE id = 1`
        ),
      ]);
      const hasOwner = Boolean(ownerRes.rows[0]?.exists);
      const settings = settingsRes.rows[0];
      res.json({
        needsSetup: !hasOwner,
        defaultTheme: settings?.default_theme || 'dark',
        platformName: settings?.platform_name || 'PitchBoard',
      });
    })
  );

  app.post(
    '/api/auth/setup',
    asyncRoute(async (req, res) => {
      const username =
        typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const displayName =
        typeof req.body?.displayName === 'string'
          ? req.body.displayName.trim()
          : '';
      const password =
        typeof req.body?.password === 'string' ? req.body.password : '';

      if (username.length < 3) {
        res
          .status(400)
          .json({ error: 'Username must be at least 3 characters.' });
        return;
      }
      if (password.length < 6) {
        res
          .status(400)
          .json({ error: 'Password must be at least 6 characters.' });
        return;
      }

      const pool = getPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const existing = await client.query<{ id: string }>(
          `SELECT id FROM users WHERE role = 'super' LIMIT 1 FOR UPDATE`
        );
        if (existing.rows.length > 0) {
          await client.query('ROLLBACK');
          res
            .status(409)
            .json({ error: 'Platform owner account already exists.' });
          return;
        }

        const id = crypto.randomUUID();
        const passwordHash = hashPassword(password);
        const { rows } = await client.query<DbUserRow>(
          `INSERT INTO users (id, username, display_name, role, club_id, password_hash)
           VALUES ($1, $2, $3, 'super', NULL, $4)
           RETURNING id, username, display_name, role, club_id, password_hash, created_at`,
          [id, username, displayName || username, passwordHash]
        );
        await client.query('COMMIT');
        const authUser = toAuthUser(rows[0]);
        res.status(201).json({ token: await signToken(authUser), user: authUser });
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    })
  );

  app.post(
    '/api/auth/login',
    asyncRoute(async (req, res) => {
      const username =
        typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password =
        typeof req.body?.password === 'string' ? req.body.password : '';

      const pool = getPool();
      const { rows } = await pool.query<DbUserRow>(
        `SELECT id, username, display_name, role, club_id, password_hash, created_at
         FROM users
         WHERE LOWER(username) = LOWER($1)
         LIMIT 1`,
        [username]
      );
      const user = rows[0];
      if (!user || !verifyPassword(password, user.password_hash)) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      if (user.role === 'cap' && user.club_id) {
        const clubRes = await pool.query<{ status: string }>(
          `SELECT status FROM clubs WHERE id = $1`,
          [user.club_id]
        );
        const club = clubRes.rows[0];
        if (club && club.status !== 'Active') {
          res.status(403).json({
            error: 'Your club is suspended. Contact the platform owner.',
          });
          return;
        }
        if (club) {
          await pool.query(
            `UPDATE clubs SET last_active_at = NOW() WHERE id = $1`,
            [user.club_id]
          );
        }
      }

      const authUser = toAuthUser(user);
      res.json({ token: await signToken(authUser), user: authUser });
    })
  );

  app.get('/api/auth/me', authenticate, (req: AuthedRequest, res) => {
    res.json({ user: toAuthUser(req.authUser!) });
  });

  app.post(
    '/api/auth/password',
    authenticate,
    asyncRoute(async (req: AuthedRequest, res) => {
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (newPassword.length < 6) {
        res
          .status(400)
          .json({ error: 'Password must be at least 6 characters.' });
        return;
      }
      const pool = getPool();
      await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [
        hashPassword(newPassword),
        req.authUser!.id,
      ]);
      res.json({ ok: true });
    })
  );

  // --- Super Admin Routes ---
  app.get(
    '/api/super/overview',
    authenticate,
    requireRole('super'),
    asyncRoute(async (_req, res) => {
      res.json(await buildPlatformOverview());
    })
  );

  app.post(
    '/api/super/clubs',
    authenticate,
    requireRole('super'),
    asyncRoute(async (req, res) => {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const captainName =
        typeof req.body?.captainName === 'string'
          ? req.body.captainName.trim()
          : '';
      const captainUsername =
        typeof req.body?.captainUsername === 'string'
          ? req.body.captainUsername.trim()
          : '';
      const captainPassword =
        typeof req.body?.captainPassword === 'string'
          ? req.body.captainPassword
          : '';

      if (!name) {
        res.status(400).json({ error: 'Club name is required.' });
        return;
      }
      if (captainUsername) {
        if (captainUsername.length < 3) {
          res.status(400).json({
            error: 'Captain username must be at least 3 characters.',
          });
          return;
        }
        if (captainPassword.length < 6) {
          res.status(400).json({
            error: 'Captain password must be at least 6 characters.',
          });
          return;
        }
      }

      const pool = getPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (captainUsername) {
          const dup = await client.query<{ id: string }>(
            `SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`,
            [captainUsername]
          );
          if (dup.rows.length > 0) {
            await client.query('ROLLBACK');
            res.status(409).json({ error: 'That username is already taken.' });
            return;
          }
        }

        const countRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM clubs`
        );
        const codePrefix =
          name
            .replace(/[^A-Za-z]/g, '')
            .slice(0, 2)
            .toUpperCase() || 'CL';
        const code = `${codePrefix}-${String((countRes.rows[0]?.cnt || 0) + 1).padStart(2, '0')}`;
        const clubId = crypto.randomUUID();
        const capId = captainUsername ? crypto.randomUUID() : null;
        const resolvedCapName = captainName || captainUsername || 'Unassigned';

        await client.query(
          `INSERT INTO clubs (id, code, name, captain_name, captain_user_id, status)
           VALUES ($1, $2, $3, $4, $5, 'Active')`,
          [clubId, code, name, resolvedCapName, capId]
        );

        const initialBoxes: Array<[string, Position, number]> = [
          ['Defender 1', 'Defender', 0],
          ['Defender 2', 'Defender', 1],
          ['Defender 3', 'Defender', 2],
          ['Midfielder 1', 'Midfielder', 3],
          ['Midfielder 2', 'Midfielder', 4],
          ['Midfielder 3', 'Midfielder', 5],
          ['Striker 1', 'Striker', 6],
          ['Striker 2', 'Striker', 7],
          ['Striker 3', 'Striker', 8],
        ];
        for (const [bName, bPos, bIdx] of initialBoxes) {
          await client.query(
            `INSERT INTO comparison_boxes (id, club_id, name, pos, sort_order, legacy_index)
             VALUES ($1, $2, $3, $4, $5, $5)`,
            [crypto.randomUUID(), clubId, bName, bPos, bIdx]
          );
        }

        const settingsRes = await client.query<{
          notifications: PlatformSettings['notifications'];
        }>(`SELECT notifications FROM platform_settings WHERE id = 1`);
        const prefs = settingsRes.rows[0]?.notifications;

        if (capId && captainUsername) {
          await client.query(
            `INSERT INTO users (id, username, display_name, role, club_id, password_hash)
             VALUES ($1, $2, $3, 'cap', $4, $5)`,
            [
              capId,
              captainUsername,
              resolvedCapName,
              clubId,
              hashPassword(captainPassword),
            ]
          );
          if (prefs?.newCaptain !== false) {
            const msg = `New captain account: ${resolvedCapName}`;
            await client.query(
              `INSERT INTO notifications (id, scope, club_id, text, tone)
               VALUES ($1, 'platform_activity', NULL, $2, 'a'),
                      ($3, 'platform_notif', NULL, $2, 'a')`,
              [crypto.randomUUID(), msg, crypto.randomUUID()]
            );
          }
        }

        if (prefs?.newClub !== false) {
          const msg = `${name} registered`;
          await client.query(
            `INSERT INTO notifications (id, scope, club_id, text, tone)
             VALUES ($1, 'platform_activity', NULL, $2, 'g'),
                    ($3, 'platform_notif', NULL, $2, 'g')`,
            [crypto.randomUUID(), msg, crypto.randomUUID()]
          );
        }

        await client.query('COMMIT');
        res.status(201).json(await buildPlatformOverview());
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    })
  );

  app.patch(
    '/api/super/clubs/:id',
    authenticate,
    requireRole('super'),
    asyncRoute(async (req, res) => {
      const pool = getPool();
      const { rows } = await pool.query<{
        id: string;
        name: string;
        captain_name: string;
        captain_user_id: string | null;
        status: 'Active' | 'Suspended';
      }>(
        `SELECT id, name, captain_name, captain_user_id, status
         FROM clubs
         WHERE id = $1`,
        [req.params.id]
      );
      const club = rows[0];
      if (!club) {
        res.status(404).json({ error: 'Club not found.' });
        return;
      }

      const nextName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim()
          : club.name;
      const nextCapName =
        typeof req.body?.captainName === 'string'
          ? req.body.captainName.trim() || 'Unassigned'
          : club.captain_name;
      const nextStatus: 'Active' | 'Suspended' =
        req.body?.status === 'Active' || req.body?.status === 'Suspended'
          ? req.body.status
          : club.status;

      await pool.query(
        `UPDATE clubs SET name = $1, captain_name = $2, status = $3 WHERE id = $4`,
        [nextName, nextCapName, nextStatus, club.id]
      );

      if (club.captain_user_id && typeof req.body?.captainName === 'string') {
        await pool.query(`UPDATE users SET display_name = $1 WHERE id = $2`, [
          nextCapName,
          club.captain_user_id,
        ]);
      }

      if (club.status !== nextStatus) {
        const settingsRes = await pool.query<{
          notifications: PlatformSettings['notifications'];
        }>(`SELECT notifications FROM platform_settings WHERE id = 1`);
        const prefs = settingsRes.rows[0]?.notifications;
        if (nextStatus === 'Active' || prefs?.clubSuspended !== false) {
          const verb = nextStatus === 'Active' ? 'activated' : 'suspended';
          const tone = nextStatus === 'Active' ? 'g' : 'r';
          const msg = `${nextName} ${verb}`;
          await pool.query(
            `INSERT INTO notifications (id, scope, club_id, text, tone)
             VALUES ($1, 'platform_activity', NULL, $2, $3),
                    ($4, 'platform_notif', NULL, $2, $3)`,
            [crypto.randomUUID(), msg, tone, crypto.randomUUID()]
          );
        }
      }

      res.json(await buildPlatformOverview());
    })
  );

  app.post(
    '/api/super/captains/:userId/reset-password',
    authenticate,
    requireRole('super'),
    asyncRoute(async (req, res) => {
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (newPassword.length < 6) {
        res
          .status(400)
          .json({ error: 'Password must be at least 6 characters.' });
        return;
      }
      const pool = getPool();
      const result = await pool.query(
        `UPDATE users SET password_hash = $1 WHERE id = $2 AND role = 'cap'`,
        [hashPassword(newPassword), req.params.userId]
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: 'Captain account not found.' });
        return;
      }
      res.json({ ok: true });
    })
  );

  app.patch(
    '/api/super/settings',
    authenticate,
    requireRole('super'),
    asyncRoute(async (req, res) => {
      const pool = getPool();
      const { rows } = await pool.query<{
        platform_name: string;
        support_email: string;
        default_theme: 'dark' | 'light';
        notifications: PlatformSettings['notifications'];
      }>(
        `SELECT platform_name, support_email, default_theme, notifications
         FROM platform_settings
         WHERE id = 1`
      );
      const cur = rows[0];
      const nextName =
        typeof req.body?.platformName === 'string' && req.body.platformName.trim()
          ? req.body.platformName.trim()
          : cur?.platform_name || 'PitchBoard';
      const nextEmail =
        typeof req.body?.supportEmail === 'string'
          ? req.body.supportEmail.trim()
          : cur?.support_email || '';
      const nextTheme =
        req.body?.defaultTheme === 'dark' || req.body?.defaultTheme === 'light'
          ? req.body.defaultTheme
          : cur?.default_theme || 'dark';
      const nextNotifs =
        req.body?.notifications && typeof req.body.notifications === 'object'
          ? { ...(cur?.notifications || {}), ...req.body.notifications }
          : cur?.notifications || {};

      await pool.query(
        `UPDATE platform_settings
         SET platform_name = $1, support_email = $2, default_theme = $3, notifications = $4::jsonb
         WHERE id = 1`,
        [nextName, nextEmail, nextTheme, JSON.stringify(nextNotifs)]
      );
      res.json(await buildPlatformOverview());
    })
  );

  app.post(
    '/api/super/notifications/read',
    authenticate,
    requireRole('super'),
    asyncRoute(async (_req, res) => {
      const pool = getPool();
      await pool.query(
        `UPDATE notifications SET is_read = TRUE WHERE scope = 'platform_notif'`
      );
      res.json(await buildPlatformOverview());
    })
  );

  // --- Captain Admin Routes ---
  app.get(
    '/api/club',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      res.json(await buildClubData(clubId));
    })
  );

  app.post(
    '/api/club/boxes',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const pos = req.body?.pos as Position;

      if (!name) {
        res.status(400).json({ error: 'Comparison box name is required.' });
        return;
      }
      if (!VALID_POSITIONS.includes(pos)) {
        res.status(400).json({ error: 'Position must be Defender, Midfielder, or Striker.' });
        return;
      }

      const pool = getPool();
      const dup = await pool.query<{ id: string }>(
        `SELECT id FROM comparison_boxes WHERE club_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
        [clubId, name]
      );
      if (dup.rows.length > 0) {
        res.status(409).json({ error: `A comparison box named "${name}" already exists.` });
        return;
      }

      const maxOrder = await pool.query<{ max_order: number }>(
        `SELECT COALESCE(MAX(sort_order), -1)::int AS max_order FROM comparison_boxes WHERE club_id = $1`,
        [clubId]
      );
      const nextOrder = (maxOrder.rows[0]?.max_order ?? -1) + 1;

      await pool.query(
        `INSERT INTO comparison_boxes (id, club_id, name, pos, sort_order)
         VALUES ($1, $2, $3, $4, $5)`,
        [crypto.randomUUID(), clubId, name, pos, nextOrder]
      );
      await pool.query(`UPDATE clubs SET last_active_at = NOW() WHERE id = $1`, [clubId]);
      res.status(201).json(await buildClubData(clubId));
    })
  );

  app.patch(
    '/api/club/boxes/:id',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const boxId = req.params.id;
      const pool = getPool();

      const { rows } = await pool.query<{
        id: string;
        name: string;
        pos: Position;
      }>(
        `SELECT id, name, pos FROM comparison_boxes WHERE club_id = $1 AND id = $2`,
        [clubId, boxId]
      );
      const cur = rows[0];
      if (!cur) {
        res.status(404).json({ error: 'Comparison box not found.' });
        return;
      }

      const nextName =
        typeof req.body?.name === 'string' ? req.body.name.trim() : cur.name;
      if (!nextName) {
        res.status(400).json({ error: 'Comparison box name cannot be empty.' });
        return;
      }

      if (nextName.toLowerCase() !== cur.name.toLowerCase()) {
        const dup = await pool.query<{ id: string }>(
          `SELECT id FROM comparison_boxes WHERE club_id = $1 AND LOWER(name) = LOWER($2) AND id <> $3 LIMIT 1`,
          [clubId, nextName, boxId]
        );
        if (dup.rows.length > 0) {
          res.status(409).json({ error: `A comparison box named "${nextName}" already exists.` });
          return;
        }
      }

      const nextPos = VALID_POSITIONS.includes(req.body?.pos) ? req.body.pos : cur.pos;
      if (nextPos !== cur.pos) {
        const assignedRes = await pool.query<{ cnt: number }>(
          `SELECT (
             (SELECT COUNT(*)::int FROM players WHERE club_id = $1 AND box_id = $2) +
             (SELECT COUNT(*)::int FROM backups WHERE club_id = $1 AND box_id = $2)
           )::int AS cnt`,
          [clubId, boxId]
        );
        const cnt = assignedRes.rows[0]?.cnt || 0;
        if (cnt > 0) {
          res.status(400).json({
            error: `Cannot change position of "${cur.name}" while ${cnt} player(s) are assigned to it. Move or unassign them first.`,
          });
          return;
        }
      }

      await pool.query(
        `UPDATE comparison_boxes SET name = $1, pos = $2 WHERE club_id = $3 AND id = $4`,
        [nextName, nextPos, clubId, boxId]
      );
      await pool.query(`UPDATE clubs SET last_active_at = NOW() WHERE id = $1`, [clubId]);
      res.json(await buildClubData(clubId));
    })
  );

  app.delete(
    '/api/club/boxes/:id',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const boxId = req.params.id;
      const pool = getPool();

      const { rows } = await pool.query<{ id: string; name: string }>(
        `SELECT id, name FROM comparison_boxes WHERE club_id = $1 AND id = $2`,
        [clubId, boxId]
      );
      const cur = rows[0];
      if (!cur) {
        res.status(404).json({ error: 'Comparison box not found.' });
        return;
      }

      const assignedRes = await pool.query<{ cnt: number }>(
        `SELECT (
           (SELECT COUNT(*)::int FROM players WHERE club_id = $1 AND box_id = $2) +
           (SELECT COUNT(*)::int FROM backups WHERE club_id = $1 AND box_id = $2)
         )::int AS cnt`,
        [clubId, boxId]
      );
      const cnt = assignedRes.rows[0]?.cnt || 0;
      if (cnt > 0) {
        res.status(400).json({
          error: `Cannot delete "${cur.name}" because ${cnt} player(s) are assigned to it. Move or reassign those players first.`,
        });
        return;
      }

      await pool.query(
        `DELETE FROM comparison_boxes WHERE club_id = $1 AND id = $2`,
        [clubId, boxId]
      );
      await pool.query(`UPDATE clubs SET last_active_at = NOW() WHERE id = $1`, [clubId]);
      res.json(await buildClubData(clubId));
    })
  );

  app.post(
    '/api/club/players',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const n = typeof req.body?.n === 'string' ? req.body.n.trim() : '';
      const pos = req.body?.pos as Position;
      const rawBoxId = req.body?.boxId;
      const boxId = typeof rawBoxId === 'string' && rawBoxId.trim() ? rawBoxId.trim() : null;
      const photo = sanitizeImage(req.body?.photo);

      if (!n) {
        res.status(400).json({ error: 'Player name is required.' });
        return;
      }
      if (!VALID_POSITIONS.includes(pos)) {
        res.status(400).json({ error: 'Invalid position.' });
        return;
      }

      const pool = getPool();
      if (boxId) {
        const boxRes = await pool.query<{ name: string; pos: Position }>(
          `SELECT name, pos FROM comparison_boxes WHERE club_id = $1 AND id = $2`,
          [clubId, boxId]
        );
        const boxRow = boxRes.rows[0];
        if (!boxRow) {
          res.status(400).json({ error: 'Selected comparison box does not exist.' });
          return;
        }
        if (boxRow.pos !== pos) {
          res.status(400).json({
            error: `Comparison box "${boxRow.name}" is for ${boxRow.pos}, not ${pos}.`,
          });
          return;
        }
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const idRes = await client.query<{ new_id: number }>(
          `UPDATE clubs
           SET next_player_id = next_player_id + 1, last_active_at = NOW()
           WHERE id = $1
           RETURNING next_player_id - 1 AS new_id`,
          [clubId]
        );
        const newId = idRes.rows[0].new_id;
        await client.query(
          `INSERT INTO players (club_id, id, name, pos, box, box_id, photo)
           VALUES ($1, $2, $3, $4, 0, $5, $6)`,
          [clubId, newId, n, pos, boxId, photo]
        );
        await client.query('COMMIT');
        res.status(201).json(await buildClubData(clubId));
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    })
  );

  app.patch(
    '/api/club/players/:id',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const playerId = Number(req.params.id);
      const pool = getPool();

      const { rows } = await pool.query<{
        name: string;
        pos: Position;
        box_id: string | null;
        photo: string | null;
      }>(`SELECT name, pos, box_id, photo FROM players WHERE club_id = $1 AND id = $2`, [
        clubId,
        playerId,
      ]);
      const cur = rows[0];
      if (!cur) {
        res.status(404).json({ error: 'Player not found.' });
        return;
      }

      const nextName =
        typeof req.body?.n === 'string' && req.body.n.trim()
          ? req.body.n.trim()
          : cur.name;
      const nextPos = VALID_POSITIONS.includes(req.body?.pos)
        ? req.body.pos
        : cur.pos;

      let nextBoxId: string | null = cur.box_id;
      if (req.body?.boxId !== undefined) {
        nextBoxId =
          typeof req.body.boxId === 'string' && req.body.boxId.trim()
            ? req.body.boxId.trim()
            : null;
      } else if (nextPos !== cur.pos && cur.box_id) {
        // Never automatically move a player into another box; clear incompatible box if position changed without a new boxId
        const curBoxRes = await pool.query<{ pos: Position }>(
          `SELECT pos FROM comparison_boxes WHERE club_id = $1 AND id = $2`,
          [clubId, cur.box_id]
        );
        if (curBoxRes.rows[0] && curBoxRes.rows[0].pos !== nextPos) {
          nextBoxId = null;
        }
      }

      if (nextBoxId) {
        const boxRes = await pool.query<{ name: string; pos: Position }>(
          `SELECT name, pos FROM comparison_boxes WHERE club_id = $1 AND id = $2`,
          [clubId, nextBoxId]
        );
        const boxRow = boxRes.rows[0];
        if (!boxRow) {
          res.status(400).json({ error: 'Selected comparison box does not exist.' });
          return;
        }
        if (boxRow.pos !== nextPos) {
          res.status(400).json({
            error: `Comparison box "${boxRow.name}" is for ${boxRow.pos}, not ${nextPos}.`,
          });
          return;
        }
      }

      const nextPhoto =
        req.body?.photo !== undefined ? sanitizeImage(req.body.photo) : cur.photo;

      await pool.query(
        `UPDATE players SET name = $1, pos = $2, box_id = $3, photo = $4 WHERE club_id = $5 AND id = $6`,
        [nextName, nextPos, nextBoxId, nextPhoto, clubId, playerId]
      );
      await pool.query(`UPDATE clubs SET last_active_at = NOW() WHERE id = $1`, [
        clubId,
      ]);
      res.json(await buildClubData(clubId));
    })
  );

  app.delete(
    '/api/club/players/:id',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const playerId = Number(req.params.id);
      if (!Number.isInteger(playerId) || playerId <= 0) {
        res.status(400).json({ error: 'Invalid player ID.' });
        return;
      }

      const pool = getPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const deleted = await client.query<{ id: number }>(
          `DELETE FROM players WHERE club_id = $1 AND id = $2 RETURNING id`,
          [clubId, playerId]
        );
        if (deleted.rows.length === 0) {
          await client.query('ROLLBACK');
          res.status(404).json({ error: 'Player not found.' });
          return;
        }
        await client.query(
          `DELETE FROM payments WHERE club_id = $1 AND player_id = $2`,
          [clubId, playerId]
        );
        await client.query(
          `DELETE FROM punishments WHERE club_id = $1 AND player_id = $2`,
          [clubId, playerId]
        );
        await client.query(
          `UPDATE attendance_sessions
           SET records = records - $2::text
           WHERE club_id = $1 AND records ? $2::text`,
          [clubId, String(playerId)]
        );
        await client.query(
          `UPDATE clubs SET last_active_at = NOW() WHERE id = $1`,
          [clubId]
        );
        await client.query('COMMIT');
        res.json(await buildClubData(clubId));
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    })
  );

  app.post(
    '/api/club/players/delete',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const deleteAll = req.body?.all === true;
      const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const ids: number[] = Array.from(
        new Set(
          rawIds
            .map((v) => Number(v))
            .filter((n): n is number => Number.isInteger(n) && n > 0)
        )
      );

      if (!deleteAll && ids.length === 0) {
        res
          .status(400)
          .json({ error: 'Select at least one player to delete.' });
        return;
      }

      const pool = getPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (deleteAll) {
          const allPlayers = await client.query<{ id: number }>(
            `SELECT id FROM players WHERE club_id = $1`,
            [clubId]
          );
          if (allPlayers.rows.length === 0) {
            await client.query('ROLLBACK');
            res.status(400).json({ error: 'No players to delete.' });
            return;
          }
          await client.query(`DELETE FROM players WHERE club_id = $1`, [clubId]);
          await client.query(`DELETE FROM payments WHERE club_id = $1`, [clubId]);
          await client.query(`DELETE FROM punishments WHERE club_id = $1`, [
            clubId,
          ]);
          await client.query(
            `DELETE FROM attendance_sessions WHERE club_id = $1`,
            [clubId]
          );
        } else {
          const deleted = await client.query<{ id: number }>(
            `DELETE FROM players
             WHERE club_id = $1 AND id = ANY($2::int[])
             RETURNING id`,
            [clubId, ids]
          );
          if (deleted.rows.length === 0) {
            await client.query('ROLLBACK');
            res
              .status(404)
              .json({ error: 'No matching players found to delete.' });
            return;
          }
          const deletedIds = deleted.rows.map((r) => r.id);
          const deletedKeys = deletedIds.map((id) => String(id));
          await client.query(
            `DELETE FROM payments WHERE club_id = $1 AND player_id = ANY($2::int[])`,
            [clubId, deletedIds]
          );
          await client.query(
            `DELETE FROM punishments WHERE club_id = $1 AND player_id = ANY($2::int[])`,
            [clubId, deletedIds]
          );
          await client.query(
            `UPDATE attendance_sessions
             SET records = records - $2::text[]
             WHERE club_id = $1`,
            [clubId, deletedKeys]
          );
        }

        await client.query(
          `UPDATE clubs SET last_active_at = NOW() WHERE id = $1`,
          [clubId]
        );
        await client.query('COMMIT');
        res.json(await buildClubData(clubId));
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    })
  );

  app.post(
    '/api/club/attendance',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const date =
        typeof req.body?.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(req.body.date)
          ? req.body.date
          : new Date().toISOString().slice(0, 10);
      const playerId = Number(req.body?.playerId);
      const code = req.body?.code as AttendanceCode;

      const pool = getPool();
      const playerCheck = await pool.query(
        `SELECT 1 FROM players WHERE club_id = $1 AND id = $2`,
        [clubId, playerId]
      );
      if (playerCheck.rows.length === 0) {
        res.status(404).json({ error: 'Player not found.' });
        return;
      }
      if (!VALID_ATT.includes(code)) {
        res.status(400).json({ error: 'Invalid attendance status.' });
        return;
      }

      await pool.query(
        `INSERT INTO attendance_sessions (club_id, session_date, records)
         VALUES ($1, $2, jsonb_build_object($3::text, $4::text))
         ON CONFLICT (club_id, session_date)
         DO UPDATE SET records = attendance_sessions.records || jsonb_build_object($3::text, $4::text)`,
        [clubId, date, String(playerId), code]
      );
      await pool.query(`UPDATE clubs SET last_active_at = NOW() WHERE id = $1`, [
        clubId,
      ]);
      res.json(await buildClubData(clubId));
    })
  );

  app.post(
    '/api/club/backups',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const n = typeof req.body?.n === 'string' ? req.body.n.trim() : '';
      const pos = req.body?.pos as Position;
      const rawBoxId = req.body?.boxId;
      const boxId = typeof rawBoxId === 'string' && rawBoxId.trim() ? rawBoxId.trim() : null;
      const photo = sanitizeImage(req.body?.photo);
      if (!n) {
        res.status(400).json({ error: 'Player name is required.' });
        return;
      }
      if (!VALID_POSITIONS.includes(pos)) {
        res.status(400).json({ error: 'Invalid position.' });
        return;
      }

      const pool = getPool();
      if (boxId) {
        const boxRes = await pool.query<{ name: string; pos: Position }>(
          `SELECT name, pos FROM comparison_boxes WHERE club_id = $1 AND id = $2`,
          [clubId, boxId]
        );
        const boxRow = boxRes.rows[0];
        if (!boxRow) {
          res.status(400).json({ error: 'Selected comparison box does not exist.' });
          return;
        }
        if (boxRow.pos !== pos) {
          res.status(400).json({
            error: `Comparison box "${boxRow.name}" is for ${boxRow.pos}, not ${pos}.`,
          });
          return;
        }
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const idRes = await client.query<{ new_id: number }>(
          `UPDATE clubs
           SET next_player_id = next_player_id + 1
           WHERE id = $1
           RETURNING next_player_id - 1 AS new_id`,
          [clubId]
        );
        const newId = idRes.rows[0].new_id;
        await client.query(
          `INSERT INTO backups (club_id, id, name, pos, box, box_id, inc, photo)
           VALUES ($1, $2, $3, $4, 0, $5, FALSE, $6)`,
          [clubId, newId, n, pos, boxId, photo]
        );
        await client.query('COMMIT');
        res.status(201).json(await buildClubData(clubId));
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    })
  );

  app.patch(
    '/api/club/backups/:id',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const backupId = Number(req.params.id);
      const pool = getPool();
      const { rows } = await pool.query<{
        inc: boolean;
        pos: Position;
        box_id: string | null;
      }>(`SELECT inc, pos, box_id FROM backups WHERE club_id = $1 AND id = $2`, [
        clubId,
        backupId,
      ]);
      const cur = rows[0];
      if (!cur) {
        res.status(404).json({ error: 'Backup player not found.' });
        return;
      }
      const nextInc =
        typeof req.body?.inc === 'boolean' ? req.body.inc : cur.inc;
      const nextPos = VALID_POSITIONS.includes(req.body?.pos)
        ? req.body.pos
        : cur.pos;
      let nextBoxId: string | null = cur.box_id;
      if (req.body?.boxId !== undefined) {
        nextBoxId =
          typeof req.body.boxId === 'string' && req.body.boxId.trim()
            ? req.body.boxId.trim()
            : null;
      } else if (nextPos !== cur.pos && cur.box_id) {
        const curBoxRes = await pool.query<{ pos: Position }>(
          `SELECT pos FROM comparison_boxes WHERE club_id = $1 AND id = $2`,
          [clubId, cur.box_id]
        );
        if (curBoxRes.rows[0] && curBoxRes.rows[0].pos !== nextPos) {
          nextBoxId = null;
        }
      }

      if (nextBoxId) {
        const boxRes = await pool.query<{ name: string; pos: Position }>(
          `SELECT name, pos FROM comparison_boxes WHERE club_id = $1 AND id = $2`,
          [clubId, nextBoxId]
        );
        const boxRow = boxRes.rows[0];
        if (!boxRow) {
          res.status(400).json({ error: 'Selected comparison box does not exist.' });
          return;
        }
        if (boxRow.pos !== nextPos) {
          res.status(400).json({
            error: `Comparison box "${boxRow.name}" is for ${boxRow.pos}, not ${nextPos}.`,
          });
          return;
        }
      }

      await pool.query(
        `UPDATE backups SET inc = $1, pos = $2, box_id = $3 WHERE club_id = $4 AND id = $5`,
        [nextInc, nextPos, nextBoxId, clubId, backupId]
      );
      res.json(await buildClubData(clubId));
    })
  );

  app.delete(
    '/api/club/backups/:id',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const backupId = Number(req.params.id);
      const pool = getPool();
      await pool.query(`DELETE FROM backups WHERE club_id = $1 AND id = $2`, [
        clubId,
        backupId,
      ]);
      res.json(await buildClubData(clubId));
    })
  );

  app.post(
    '/api/club/generate',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const sessionDate =
        typeof req.body?.sessionDate === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(req.body.sessionDate)
          ? req.body.sessionDate
          : new Date().toISOString().slice(0, 10);

      const clubData = await buildClubData(clubId);
      const session = clubData.attendanceSessions.find((s) => s.date === sessionDate);
      const regularParticipants = clubData.players.filter((p) => {
        const code = session?.records[String(p.id)];
        return code !== 'A' && code !== 'E';
      });
      const selectedBackups = clubData.backups.filter((b) => b.inc);
      const participants = [...regularParticipants, ...selectedBackups];

      const result = generateStrictFairTeams(participants, clubData.comparisonBoxes);
      if (!result.ok) {
        res.status(400).json({
          error: result.errors[0] || 'Invalid comparison box assignments.',
          errors: result.errors,
          validation: result.validation,
        });
        return;
      }

      const pool = getPool();
      const generationId = crypto.randomUUID();
      await pool.query(
        `INSERT INTO generations (id, club_id, teams) VALUES ($1, $2, $3::jsonb)`,
        [generationId, clubId, JSON.stringify(result.teams)]
      );
      await pool.query(
        `UPDATE clubs SET last_active_at = NOW() WHERE id = $1`,
        [clubId]
      );
      const prefRes = await pool.query<{
        notification_prefs: ClubNotificationPrefs;
      }>(`SELECT notification_prefs FROM clubs WHERE id = $1`, [clubId]);
      if (prefRes.rows[0]?.notification_prefs?.teamGeneration) {
        await pool.query(
          `INSERT INTO notifications (id, scope, club_id, text, tone)
           VALUES ($1, 'club', $2, 'Team generation completed', 'g')`,
          [crypto.randomUUID(), clubId]
        );
      }

      const updatedClub = await buildClubData(clubId);
      res.json({
        generationId,
        teams: result.teams,
        validation: result.validation,
        club: updatedClub,
      });
    })
  );

  app.post(
    '/api/club/generations',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const teams = req.body?.teams as GeneratedTeams | undefined;
      if (!teams || !teams.A || !teams.B || !teams.C) {
        res.status(400).json({ error: 'Valid generated teams are required.' });
        return;
      }

      const clubData = await buildClubData(clubId);
      const roster = [...clubData.players, ...clubData.backups];
      const check = validateTeamsPayloadForSave(
        teams,
        roster,
        clubData.comparisonBoxes
      );
      if (!check.valid || !check.sanitizedTeams) {
        res.status(400).json({
          error: check.errors[0] || 'Generated teams violate comparison box rules.',
          errors: check.errors,
        });
        return;
      }

      const pool = getPool();
      await pool.query(
        `INSERT INTO generations (id, club_id, teams) VALUES ($1, $2, $3::jsonb)`,
        [crypto.randomUUID(), clubId, JSON.stringify(check.sanitizedTeams)]
      );
      const prefRes = await pool.query<{
        notification_prefs: ClubNotificationPrefs;
      }>(`SELECT notification_prefs FROM clubs WHERE id = $1`, [clubId]);
      if (prefRes.rows[0]?.notification_prefs?.teamGeneration) {
        await pool.query(
          `INSERT INTO notifications (id, scope, club_id, text, tone)
           VALUES ($1, 'club', $2, 'Team generation completed', 'g')`,
          [crypto.randomUUID(), clubId]
        );
      }
      res.status(201).json(await buildClubData(clubId));
    })
  );

  app.post(
    '/api/club/generations/:id/transfer',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const generationId = req.params.id;
      if (
        typeof generationId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(generationId)
      ) {
        res.status(400).json({ error: 'Invalid generation ID.' });
        return;
      }

      const playerId = Number(req.body?.playerId);
      const fromTeam = req.body?.fromTeam as TeamKey;
      const toTeam = req.body?.toTeam as TeamKey;
      if (!Number.isInteger(playerId) || playerId <= 0) {
        res.status(400).json({ error: 'Valid playerId is required.' });
        return;
      }
      if (!TEAM_KEYS.includes(fromTeam) || !TEAM_KEYS.includes(toTeam)) {
        res.status(400).json({ error: 'Valid source and destination teams are required.' });
        return;
      }
      if (fromTeam === toTeam) {
        res.status(400).json({ error: 'Destination team must be different from original team.' });
        return;
      }

      const clubData = await buildClubData(clubId);
      const rosterMap = new Map(
        [...clubData.players, ...clubData.backups].map((p) => [p.id, p])
      );
      const boxMap = new Map(clubData.comparisonBoxes.map((b) => [b.id, b]));
      const rosterPlayer = rosterMap.get(playerId);
      if (!rosterPlayer) {
        res.status(404).json({ error: 'Player not found in club roster.' });
        return;
      }

      const pool = getPool();
      const client = await pool.connect();
      let updatedTeams: GeneratedTeams | null = null;
      try {
        await client.query('BEGIN');
        const genRes = await client.query<{ teams: GeneratedTeams }>(
          `SELECT teams FROM generations WHERE id = $1 AND club_id = $2 FOR UPDATE`,
          [generationId, clubId]
        );
        const row = genRes.rows[0];
        if (!row) {
          await client.query('ROLLBACK');
          res.status(404).json({ error: 'Team generation not found.' });
          return;
        }

        const curTeams = row.teams;
        const fromList = Array.isArray(curTeams?.[fromTeam]) ? [...curTeams[fromTeam]] : [];
        const toList = Array.isArray(curTeams?.[toTeam]) ? [...curTeams[toTeam]] : [];
        const playerIdx = fromList.findIndex((p) => p.id === playerId);
        if (playerIdx === -1) {
          await client.query('ROLLBACK');
          res.status(400).json({
            error: `Player "${rosterPlayer.n}" is not currently assigned to Team ${fromTeam}.`,
          });
          return;
        }

        const existingOtherTeam = TEAM_KEYS.find(
          (k) => k !== fromTeam && Array.isArray(curTeams?.[k]) && curTeams[k].some((p) => p.id === playerId)
        );
        if (existingOtherTeam) {
          await client.query('ROLLBACK');
          res.status(400).json({
            error: `Player "${rosterPlayer.n}" already appears in Team ${existingOtherTeam}.`,
          });
          return;
        }

        fromList.splice(playerIdx, 1);
        toList.push({
          id: rosterPlayer.id,
          n: rosterPlayer.n,
          pos: rosterPlayer.pos,
          boxId: rosterPlayer.boxId,
          boxName: rosterPlayer.boxId ? boxMap.get(rosterPlayer.boxId)?.name : undefined,
          photo: rosterPlayer.photo,
        });

        const nextTeams: GeneratedTeams = {
          A: fromTeam === 'A' ? fromList : toTeam === 'A' ? toList : [...(curTeams.A || [])],
          B: fromTeam === 'B' ? fromList : toTeam === 'B' ? toList : [...(curTeams.B || [])],
          C: fromTeam === 'C' ? fromList : toTeam === 'C' ? toList : [...(curTeams.C || [])],
        };

        // Integrity check: ensure no player appears in more than one team
        const seen = new Set<number>();
        for (const k of TEAM_KEYS) {
          for (const member of nextTeams[k]) {
            if (seen.has(member.id)) {
              await client.query('ROLLBACK');
              res.status(400).json({ error: 'Transfer would create a duplicate player across teams.' });
              return;
            }
            seen.add(member.id);
          }
        }

        await client.query(
          `UPDATE generations SET teams = $1::jsonb WHERE id = $2 AND club_id = $3`,
          [JSON.stringify(nextTeams), generationId, clubId]
        );
        await client.query(
          `UPDATE clubs SET last_active_at = NOW() WHERE id = $1`,
          [clubId]
        );
        await client.query('COMMIT');
        updatedTeams = nextTeams;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      const refreshedClub = await buildClubData(clubId);
      res.json({ generationId, teams: updatedTeams, club: refreshedClub });
    })
  );

  app.post(
    '/api/club/generations/:id/swap',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const generationId = req.params.id;
      if (
        typeof generationId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(generationId)
      ) {
        res.status(400).json({ error: 'Invalid generation ID.' });
        return;
      }

      const playerAId = Number(req.body?.playerAId);
      const playerBId = Number(req.body?.playerBId);
      const teamA = req.body?.teamA as TeamKey;
      const teamB = req.body?.teamB as TeamKey;

      if (
        !Number.isInteger(playerAId) ||
        playerAId <= 0 ||
        !Number.isInteger(playerBId) ||
        playerBId <= 0 ||
        playerAId === playerBId
      ) {
        res.status(400).json({ error: 'Two distinct valid players are required to swap.' });
        return;
      }
      if (!TEAM_KEYS.includes(teamA) || !TEAM_KEYS.includes(teamB) || teamA === teamB) {
        res.status(400).json({ error: 'Two distinct valid teams are required to swap.' });
        return;
      }

      const clubData = await buildClubData(clubId);
      const rosterMap = new Map(
        [...clubData.players, ...clubData.backups].map((p) => [p.id, p])
      );
      const boxMap = new Map(clubData.comparisonBoxes.map((b) => [b.id, b]));
      const rosterPlayerA = rosterMap.get(playerAId);
      const rosterPlayerB = rosterMap.get(playerBId);
      if (!rosterPlayerA || !rosterPlayerB) {
        res.status(404).json({ error: 'One or both players were not found in club roster.' });
        return;
      }

      const pool = getPool();
      const client = await pool.connect();
      let updatedTeams: GeneratedTeams | null = null;
      try {
        await client.query('BEGIN');
        const genRes = await client.query<{ teams: GeneratedTeams }>(
          `SELECT teams FROM generations WHERE id = $1 AND club_id = $2 FOR UPDATE`,
          [generationId, clubId]
        );
        const row = genRes.rows[0];
        if (!row) {
          await client.query('ROLLBACK');
          res.status(404).json({ error: 'Team generation not found.' });
          return;
        }

        const curTeams = row.teams;
        const listA = Array.isArray(curTeams?.[teamA]) ? [...curTeams[teamA]] : [];
        const listB = Array.isArray(curTeams?.[teamB]) ? [...curTeams[teamB]] : [];
        const idxA = listA.findIndex((p) => p.id === playerAId);
        const idxB = listB.findIndex((p) => p.id === playerBId);

        if (idxA === -1) {
          await client.query('ROLLBACK');
          res.status(400).json({
            error: `Player "${rosterPlayerA.n}" is not currently assigned to Team ${teamA}.`,
          });
          return;
        }
        if (idxB === -1) {
          await client.query('ROLLBACK');
          res.status(400).json({
            error: `Player "${rosterPlayerB.n}" is not currently assigned to Team ${teamB}.`,
          });
          return;
        }

        const otherA = TEAM_KEYS.find(
          (k) => k !== teamA && Array.isArray(curTeams?.[k]) && curTeams[k].some((p) => p.id === playerAId)
        );
        const otherB = TEAM_KEYS.find(
          (k) => k !== teamB && Array.isArray(curTeams?.[k]) && curTeams[k].some((p) => p.id === playerBId)
        );
        if (otherA || otherB) {
          await client.query('ROLLBACK');
          res.status(400).json({ error: 'A player already exists in another team.' });
          return;
        }

        listA[idxA] = {
          id: rosterPlayerB.id,
          n: rosterPlayerB.n,
          pos: rosterPlayerB.pos,
          boxId: rosterPlayerB.boxId,
          boxName: rosterPlayerB.boxId ? boxMap.get(rosterPlayerB.boxId)?.name : undefined,
          photo: rosterPlayerB.photo,
        };
        listB[idxB] = {
          id: rosterPlayerA.id,
          n: rosterPlayerA.n,
          pos: rosterPlayerA.pos,
          boxId: rosterPlayerA.boxId,
          boxName: rosterPlayerA.boxId ? boxMap.get(rosterPlayerA.boxId)?.name : undefined,
          photo: rosterPlayerA.photo,
        };

        const nextTeams: GeneratedTeams = {
          A: teamA === 'A' ? listA : teamB === 'A' ? listB : [...(curTeams.A || [])],
          B: teamA === 'B' ? listA : teamB === 'B' ? listB : [...(curTeams.B || [])],
          C: teamA === 'C' ? listA : teamB === 'C' ? listB : [...(curTeams.C || [])],
        };

        const seen = new Set<number>();
        for (const k of TEAM_KEYS) {
          for (const member of nextTeams[k]) {
            if (seen.has(member.id)) {
              await client.query('ROLLBACK');
              res.status(400).json({ error: 'Swap would create a duplicate player across teams.' });
              return;
            }
            seen.add(member.id);
          }
        }

        await client.query(
          `UPDATE generations SET teams = $1::jsonb WHERE id = $2 AND club_id = $3`,
          [JSON.stringify(nextTeams), generationId, clubId]
        );
        await client.query(
          `UPDATE clubs SET last_active_at = NOW() WHERE id = $1`,
          [clubId]
        );
        await client.query('COMMIT');
        updatedTeams = nextTeams;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      const refreshedClub = await buildClubData(clubId);
      res.json({ generationId, teams: updatedTeams, club: refreshedClub });
    })
  );

  app.patch(
    '/api/club/generations/:id/captain',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const generationId = req.params.id;
      if (
        typeof generationId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(generationId)
      ) {
        res.status(400).json({ error: 'Invalid generation ID.' });
        return;
      }

      const team = req.body?.team as TeamKey;
      const playerId = Number(req.body?.playerId);
      if (!TEAM_KEYS.includes(team) || !Number.isInteger(playerId) || playerId <= 0) {
        res.status(400).json({ error: 'Valid team and playerId are required.' });
        return;
      }

      const pool = getPool();
      const client = await pool.connect();
      let updatedTeams: GeneratedTeams | null = null;
      try {
        await client.query('BEGIN');
        const genRes = await client.query<{ teams: GeneratedTeams }>(
          `SELECT teams FROM generations WHERE id = $1 AND club_id = $2 FOR UPDATE`,
          [generationId, clubId]
        );
        const row = genRes.rows[0];
        if (!row) {
          await client.query('ROLLBACK');
          res.status(404).json({ error: 'Team generation not found.' });
          return;
        }
        const curList = Array.isArray(row.teams?.[team]) ? [...row.teams[team]] : [];
        const idx = curList.findIndex((p) => p.id === playerId);
        if (idx === -1) {
          await client.query('ROLLBACK');
          res.status(400).json({ error: 'Selected captain is not in that team.' });
          return;
        }
        const [picked] = curList.splice(idx, 1);
        curList.unshift(picked);
        const nextTeams: GeneratedTeams = { ...row.teams, [team]: curList };
        await client.query(
          `UPDATE generations SET teams = $1::jsonb WHERE id = $2 AND club_id = $3`,
          [JSON.stringify(nextTeams), generationId, clubId]
        );
        await client.query('COMMIT');
        updatedTeams = nextTeams;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      res.json({ generationId, teams: updatedTeams, club: await buildClubData(clubId) });
    })
  );

  app.post(
    '/api/club/payments',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const playerId = Number(req.body?.playerId);
      const amount = Number(req.body?.amount);
      const date =
        typeof req.body?.date === 'string' && req.body.date
          ? req.body.date
          : new Date().toISOString().slice(0, 10);
      const note =
        typeof req.body?.note === 'string' ? req.body.note.trim() : '';

      const pool = getPool();
      const playerCheck = await pool.query(
        `SELECT 1 FROM players WHERE club_id = $1 AND id = $2`,
        [clubId, playerId]
      );
      if (playerCheck.rows.length === 0) {
        res.status(404).json({ error: 'Player not found.' });
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        res.status(400).json({ error: 'Amount must be greater than zero.' });
        return;
      }

      await pool.query(
        `INSERT INTO payments (id, club_id, player_id, amount, payment_date, note)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [crypto.randomUUID(), clubId, playerId, amount, date, note]
      );
      res.status(201).json(await buildClubData(clubId));
    })
  );

  app.post(
    '/api/club/expenses',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const n = typeof req.body?.n === 'string' ? req.body.n.trim() : '';
      const c = typeof req.body?.c === 'string' ? req.body.c.trim() : '';
      const a = Number(req.body?.a);
      if (!n || !Number.isFinite(a) || a <= 0) {
        res
          .status(400)
          .json({ error: 'Expense name and positive amount required.' });
        return;
      }

      const pool = getPool();
      await pool.query(
        `INSERT INTO expenses (id, club_id, name, category, amount, expense_date)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          crypto.randomUUID(),
          clubId,
          n,
          c || 'General',
          a,
          new Date().toISOString().slice(0, 10),
        ]
      );
      res.status(201).json(await buildClubData(clubId));
    })
  );

  app.post(
    '/api/club/punishments',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const p = Number(req.body?.p);
      const cat = typeof req.body?.cat === 'string' ? req.body.cat : 'Other';
      const why =
        typeof req.body?.why === 'string' && req.body.why.trim()
          ? req.body.why.trim()
          : 'Unspecified';
      const fine = Math.max(0, Number(req.body?.fine) || 0);
      const games = Math.max(0, Number(req.body?.games) || 0);

      const pool = getPool();
      const playerRes = await pool.query<{ name: string }>(
        `SELECT name FROM players WHERE club_id = $1 AND id = $2`,
        [clubId, p]
      );
      if (!playerRes.rows[0]) {
        res.status(404).json({ error: 'Player not found.' });
        return;
      }

      await pool.query(
        `INSERT INTO punishments (id, club_id, player_id, cat, why, fine, games, status, punishment_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'Active', $8)`,
        [
          crypto.randomUUID(),
          clubId,
          p,
          cat,
          why,
          fine,
          games,
          new Date().toISOString().slice(0, 10),
        ]
      );

      const prefRes = await pool.query<{
        notification_prefs: ClubNotificationPrefs;
      }>(`SELECT notification_prefs FROM clubs WHERE id = $1`, [clubId]);
      if (prefRes.rows[0]?.notification_prefs?.newPunishments) {
        await pool.query(
          `INSERT INTO notifications (id, scope, club_id, text, tone)
           VALUES ($1, 'club', $2, $3, 'r')`,
          [
            crypto.randomUUID(),
            clubId,
            `New punishment recorded for ${playerRes.rows[0].name}`,
          ]
        );
      }

      res.status(201).json(await buildClubData(clubId));
    })
  );

  app.patch(
    '/api/club/punishments/:id',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      if (req.body?.st !== 'Cancelled' && req.body?.st !== 'Completed') {
        res.status(400).json({ error: 'Invalid punishment status.' });
        return;
      }
      const pool = getPool();
      const result = await pool.query(
        `UPDATE punishments SET status = $1 WHERE club_id = $2 AND id = $3`,
        [req.body.st, clubId, req.params.id]
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: 'Punishment not found.' });
        return;
      }
      res.json(await buildClubData(clubId));
    })
  );

  app.post(
    '/api/club/matches',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const d =
        typeof req.body?.d === 'string' && req.body.d.trim()
          ? req.body.d.trim()
          : new Date().toISOString().slice(0, 10);
      const t =
        typeof req.body?.t === 'string' && req.body.t.trim()
          ? req.body.t.trim()
          : 'Team A vs B';

      const pool = getPool();
      await pool.query(
        `INSERT INTO matches (id, club_id, match_date, teams, status)
         VALUES ($1, $2, $3, $4, 'Upcoming')`,
        [crypto.randomUUID(), clubId, d, t]
      );
      const prefRes = await pool.query<{
        notification_prefs: ClubNotificationPrefs;
      }>(`SELECT notification_prefs FROM clubs WHERE id = $1`, [clubId]);
      if (prefRes.rows[0]?.notification_prefs?.upcomingMatches) {
        await pool.query(
          `INSERT INTO notifications (id, scope, club_id, text, tone)
           VALUES ($1, 'club', $2, $3, 'a')`,
          [crypto.randomUUID(), clubId, `Match scheduled: ${t} (${d})`]
        );
      }
      res.status(201).json(await buildClubData(clubId));
    })
  );

  app.patch(
    '/api/club/matches/:id',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const pool = getPool();
      const { rows } = await pool.query<{
        result: string | null;
        winner: string | null;
        status: 'Upcoming' | 'Played';
      }>(`SELECT result, winner, status FROM matches WHERE club_id = $1 AND id = $2`, [
        clubId,
        req.params.id,
      ]);
      const cur = rows[0];
      if (!cur) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      const nextResult =
        typeof req.body?.r === 'string' ? req.body.r.trim() : cur.result;
      const nextWinner =
        typeof req.body?.w === 'string' ? req.body.w.trim() : cur.winner;
      const nextStatus =
        req.body?.st === 'Played' || req.body?.st === 'Upcoming'
          ? req.body.st
          : cur.status;

      await pool.query(
        `UPDATE matches SET result = $1, winner = $2, status = $3 WHERE club_id = $4 AND id = $5`,
        [nextResult, nextWinner, nextStatus, clubId, req.params.id]
      );
      res.json(await buildClubData(clubId));
    })
  );

  app.patch(
    '/api/club/settings',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const pool = getPool();
      const { rows } = await pool.query<{
        name: string;
        weekly_fee: string | number;
        logo: string | null;
        notification_prefs: ClubNotificationPrefs;
      }>(
        `SELECT name, weekly_fee, logo, notification_prefs FROM clubs WHERE id = $1`,
        [clubId]
      );
      const cur = rows[0];
      const nextName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim()
          : cur.name;
      const nextFee =
        req.body?.weeklyFee !== undefined &&
        Number.isFinite(Number(req.body.weeklyFee)) &&
        Number(req.body.weeklyFee) >= 0
          ? Number(req.body.weeklyFee)
          : Number(cur.weekly_fee);
      const nextLogo =
        req.body?.logo !== undefined
          ? sanitizeImage(req.body.logo) ?? cur.logo
          : cur.logo;
      const nextPrefs =
        req.body?.notificationPrefs &&
        typeof req.body.notificationPrefs === 'object'
          ? { ...cur.notification_prefs, ...req.body.notificationPrefs }
          : cur.notification_prefs;

      await pool.query(
        `UPDATE clubs
         SET name = $1, weekly_fee = $2, logo = $3, notification_prefs = $4::jsonb
         WHERE id = $5`,
        [nextName, nextFee, nextLogo, JSON.stringify(nextPrefs), clubId]
      );
      res.json(await buildClubData(clubId));
    })
  );

  app.post(
    '/api/club/notifications/read',
    authenticate,
    requireRole('cap'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const clubId = await getActiveCaptainClubId(req, res);
      if (!clubId) return;
      const pool = getPool();
      await pool.query(
        `UPDATE notifications SET is_read = TRUE WHERE scope = 'club' AND club_id = $1`,
        [clubId]
      );
      res.json(await buildClubData(clubId));
    })
  );

  return app;
}
