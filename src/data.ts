import { getBoxName, TEAM_KEYS } from './teamRules';
import type {
  AnyPlayer,
  AttendanceCode,
  ClubData,
  GeneratedTeams,
  MatchItem,
  PeriodKey,
  Player,
  Position,
  TeamKey,
} from './types';

export { getBoxName };

export function formatSimpleTeamListText(teams: GeneratedTeams): string {
  return TEAM_KEYS.filter((k) => Array.isArray(teams[k]) && teams[k].length > 0)
    .map((k) => `TEAM ${k}\n${teams[k].map((p, i) => `${i + 1}. ${p.n}`).join('\n')}`)
    .join('\n\n');
}

export function formatWhatsAppTeamsMessage(teams: GeneratedTeams): string {
  const list = formatSimpleTeamListText(teams);
  return `⚽ FOOTBALL TEAMS\n\n${list}\n\nGood luck everyone!`;
}

export const POS: Position[] = ['Defender', 'Midfielder', 'Striker'];

export const NAVS = {
  super: [
    ['dash', 'Dashboard', '◧'],
    ['clubs', 'Clubs', '⛨'],
    ['caps', 'Captain accounts', '☺'],
    ['analytics', 'Platform analytics', '◔'],
    ['notes', 'Notifications', '◉'],
    ['settings', 'Platform settings', '⚙'],
  ] as [string, string, string][],
  cap: [
    ['ov', 'Overview', '◧'],
    ['players', 'Players', '☺'],
    ['att', 'Attendance', '✓'],
    ['gen', 'Team generator', '⚽'],
    ['fin', 'Finance', '$'],
    ['pun', 'Discipline', '⚑'],
    ['mat', 'Matches', '▦'],
    ['rank', 'Rankings', '★'],
    ['bk', 'Backup players', '⇄'],
    ['hist', 'Team history', '⟲'],
    ['rep', 'Reports', '▤'],
    ['set', 'Settings', '⚙'],
  ] as [string, string, string][],
};

export const hue = (n: string): number =>
  [...n].reduce((a, c) => a + c.charCodeAt(0), 0) * 7 % 360;

export const ini = (n: string): string =>
  n
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?';

export function findPlayer(players: Player[], id: number): Player | undefined {
  return players.find((x) => x.id === id);
}

export function getPlayerAttendancePct(
  club: ClubData,
  playerId: number
): number | null {
  let recorded = 0;
  let attended = 0;
  for (const s of club.attendanceSessions) {
    const code = s.records[String(playerId)];
    if (!code) continue;
    recorded++;
    if (code === 'P' || code === 'L') attended++;
  }
  if (recorded === 0) return null;
  return Math.round((attended / recorded) * 100);
}

export function getPlayerAbsenceCount(club: ClubData, playerId: number): number {
  let absences = 0;
  for (const s of club.attendanceSessions) {
    if (s.records[String(playerId)] === 'A') absences++;
  }
  return absences;
}

export function getPlayerSessionCode(
  club: ClubData,
  playerId: number,
  date: string
): AttendanceCode | null {
  const session = club.attendanceSessions.find((s) => s.date === date);
  if (!session) return null;
  return session.records[String(playerId)] || null;
}

export function getPlayerPaidTotal(club: ClubData, playerId: number): number {
  return club.payments
    .filter((p) => p.playerId === playerId)
    .reduce((sum, p) => sum + p.amount, 0);
}

export function getGeneratorParticipants(
  club: ClubData,
  sessionDate: string
): AnyPlayer[] {
  const regular = club.players.filter((p) => {
    const code = getPlayerSessionCode(club, p.id, sessionDate);
    return code !== 'A' && code !== 'E';
  });
  const backups = club.backups.filter((b) => b.inc);
  return [...regular, ...backups];
}

export function downloadBlob(blob: Blob, filename: string): void {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportTeamImage(
  clubName: string,
  teams: GeneratedTeams,
  keys: TeamKey[],
  mode: 'pitch' | 'list'
): void {
  const w = mode === 'pitch' ? 380 : 340;
  const H =
    mode === 'pitch'
      ? 520
      : Math.max(...keys.map((k) => teams[k].length)) * 34 + 90;
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  if (!x) return;

  c.width = keys.length * w + 20;
  c.height = H + 70;
  x.fillStyle = '#090E0C';
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#16C784';
  x.font = '700 24px Sora, sans-serif';
  x.fillText(`${clubName} · Fair teams`, 20, 40);

  keys.forEach((k, i) => {
    const ox = 10 + i * w;
    const L = teams[k];
    x.textAlign = 'left';
    x.fillStyle = '#F5F7F5';
    x.font = '700 18px Sora, sans-serif';
    x.fillText('TEAM ' + k + ' · Captain ' + (L[0]?.n || ''), ox + 10, 80);

    if (mode === 'pitch') {
      const ph = H - 30;
      x.fillStyle = '#14975a';
      x.fillRect(ox + 10, 95, w - 30, ph);
      x.strokeStyle = '#ffffff99';
      x.lineWidth = 2;
      x.strokeRect(ox + 20, 105, w - 50, ph - 20);
      x.beginPath();
      x.moveTo(ox + 20, 95 + ph / 2);
      x.lineTo(ox + w - 30, 95 + ph / 2);
      x.stroke();

      const R: Record<Position, number> = {
        Striker: 0.15,
        Midfielder: 0.47,
        Defender: 0.8,
      };
      POS.forEach((pos) => {
        const g = L.filter((p) => p.pos === pos);
        g.forEach((p, j) => {
          const px = ox + 10 + ((j + 1) / (g.length + 1)) * (w - 30);
          const py = 95 + R[pos] * ph;
          x.fillStyle = `hsl(${hue(p.n)} 45% 28%)`;
          x.beginPath();
          x.arc(px, py, 17, 0, Math.PI * 2);
          x.fill();
          x.strokeStyle = '#fff';
          x.lineWidth = 2;
          x.stroke();
          x.fillStyle = '#fff';
          x.textAlign = 'center';
          x.font = '700 11px Sora, sans-serif';
          x.fillText(ini(p.n), px, py + 4);
          x.font = '600 10px Sora, sans-serif';
          x.fillText(p.n.split(' ')[0], px, py + 32);
          if (L[0] === p) x.fillText('C', px + 16, py - 14);
        });
      });
    } else {
      L.forEach((p, j) => {
        x.fillStyle = j % 2 ? '#141F19' : '#101813';
        x.fillRect(ox + 10, 95 + j * 34, w - 30, 32);
        x.fillStyle = '#F5F7F5';
        x.font = '14px Sora, sans-serif';
        x.fillText(j + 1 + '. ' + p.n, ox + 20, 116 + j * 34);
        x.fillStyle = '#98A69E';
        x.fillText(p.pos, ox + w - 120, 116 + j * 34);
      });
    }
  });

  c.toBlob((b) => {
    if (b) downloadBlob(b, 'teams-' + keys.join('') + '.png');
  });
}

export function getMatchMarks(matches: MatchItem[]): Record<number, string> {
  const M: Record<number, string> = {};
  const n = new Date();
  matches.forEach((m) => {
    const d = new Date(m.d + 'T00:00:00');
    if (
      !Number.isNaN(d.getTime()) &&
      d.getMonth() === n.getMonth() &&
      d.getFullYear() === n.getFullYear()
    ) {
      M[d.getDate()] = m.t.replace(/Team /g, '').replace(' vs ', 'v');
    }
  });
  return M;
}

export function getRealAttMarks(club: ClubData): Record<number, string> {
  const M: Record<number, string> = {};
  const n = new Date();
  for (const s of club.attendanceSessions) {
    const d = new Date(s.date + 'T00:00:00');
    if (
      !Number.isNaN(d.getTime()) &&
      d.getMonth() === n.getMonth() &&
      d.getFullYear() === n.getFullYear()
    ) {
      const presentCount = Object.values(s.records).filter(
        (c) => c === 'P' || c === 'L'
      ).length;
      if (presentCount > 0) {
        M[d.getDate()] = `${presentCount}P`;
      }
    }
  }
  return M;
}

export function buildPeriodSeries(
  dates: string[],
  period: PeriodKey
): { vals: number[]; labs: string[] } {
  const now = new Date();
  if (period === 'Daily') {
    const labs: string[] = [];
    const vals: number[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      labs.push(d.toLocaleDateString('en', { weekday: 'narrow' }));
      vals.push(dates.filter((x) => x.slice(0, 10) === iso).length);
    }
    return { vals, labs };
  }
  if (period === 'Weekly') {
    const labs = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7'];
    const vals = [0, 0, 0, 0, 0, 0, 0];
    dates.forEach((raw) => {
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) return;
      const diffDays = Math.floor((now.getTime() - d.getTime()) / 86400000);
      if (diffDays >= 0 && diffDays < 49) {
        const idx = 6 - Math.floor(diffDays / 7);
        vals[idx]++;
      }
    });
    return { vals, labs };
  }
  if (period === 'Monthly') {
    const labs = 'JFMAMJJASOND'.split('');
    const vals = Array(12).fill(0) as number[];
    const yr = now.getFullYear();
    dates.forEach((raw) => {
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime()) && d.getFullYear() === yr) {
        vals[d.getMonth()]++;
      }
    });
    return { vals, labs };
  }
  const yr = now.getFullYear();
  const years = [yr - 3, yr - 2, yr - 1, yr];
  const labs = years.map(String);
  const vals = years.map(
    (y) =>
      dates.filter((raw) => {
        const d = new Date(raw);
        return !Number.isNaN(d.getTime()) && d.getFullYear() === y;
      }).length
  );
  return { vals, labs };
}

export interface ReportDefinition {
  key: string;
  title: string;
  getRows: (club: ClubData) => (string | number)[][];
}

export const REPORTS: ReportDefinition[] = [
  {
    key: 'att',
    title: 'Attendance report',
    getRows: (club) => {
      const latestDate = club.attendanceSessions[0]?.date || '';
      return [
        ['Player', 'Position', 'Attendance %', 'Latest status'],
        ...club.players.map((p) => {
          const pct = getPlayerAttendancePct(club, p.id);
          const status = latestDate
            ? getPlayerSessionCode(club, p.id, latestDate) || 'Unrecorded'
            : 'Unrecorded';
          return [p.n, p.pos, pct === null ? 'N/A' : `${pct}%`, status];
        }),
      ];
    },
  },
  {
    key: 'player',
    title: 'Player report',
    getRows: (club) => [
      ['Player', 'Position', 'Comparison box'],
      ...club.players.map((p) => [
        p.n,
        p.pos,
        getBoxName(club.comparisonBoxes, p.boxId),
      ]),
    ],
  },
  {
    key: 'fin',
    title: 'Financial report',
    getRows: (club) => [
      ['Player', 'Expected', 'Paid', 'Balance'],
      ...club.players.map((p) => {
        const paid = getPlayerPaidTotal(club, p.id);
        return [
          p.n,
          club.weeklyFee,
          paid,
          Math.max(0, club.weeklyFee - paid),
        ];
      }),
    ],
  },
  {
    key: 'exp',
    title: 'Expense report',
    getRows: (club) => [
      ['Expense', 'Category', 'Amount', 'Date'],
      ...club.expenses.map((e) => [e.n, e.c, e.a, e.date]),
    ],
  },
  {
    key: 'pun',
    title: 'Punishment report',
    getRows: (club) => [
      ['Player', 'Category', 'Reason', 'Fine', 'Games', 'Status'],
      ...club.punishments.map((u) => [
        findPlayer(club.players, u.p)?.n || `Player #${u.p}`,
        u.cat,
        u.why,
        u.fine,
        u.games,
        u.st,
      ]),
    ],
  },
  {
    key: 'mat',
    title: 'Match report',
    getRows: (club) => [
      ['Date', 'Teams', 'Status', 'Result', 'Winner'],
      ...club.matches.map((m) => [m.d, m.t, m.st, m.r || '', m.w || '']),
    ],
  },
  {
    key: 'gen',
    title: 'Team generation history',
    getRows: (club) => [
      ['Generation', 'Date', 'Team', 'Players'],
      ...club.generations.flatMap((g, i) =>
        Object.entries(g.teams).map(([t, l]) => [
          club.generations.length - i,
          g.createdAt.slice(0, 10),
          t,
          l.map((p) => p.n).join('; '),
        ])
      ),
    ],
  },
];
