export type Role = 'super' | 'cap';
export type Theme = 'dark' | 'light';
export type Position = 'Defender' | 'Midfielder' | 'Striker';
export type AttendanceCode = 'P' | 'A' | 'E' | 'L';
export type TeamKey = 'A' | 'B' | 'C';
export type PeriodKey = 'Daily' | 'Weekly' | 'Monthly' | 'Yearly';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  clubId: string | null;
}

export interface ComparisonBox {
  id: string;
  name: string;
  pos: Position;
  sortOrder: number;
}

export interface Player {
  id: number;
  n: string;
  pos: Position;
  boxId: string | null;
  photo: string | null;
  createdAt: string;
}

export interface BackupPlayer {
  id: number;
  n: string;
  pos: Position;
  boxId: string | null;
  inc: boolean;
  photo: string | null;
}

export type AnyPlayer = Player | BackupPlayer;

export interface AssignedTeamPlayer {
  id: number;
  n: string;
  pos: Position;
  boxId: string | null;
  boxName?: string;
  photo: string | null;
  inc?: boolean;
  createdAt?: string;
}

export interface AttendanceSession {
  date: string;
  records: Record<string, AttendanceCode>;
}

export interface PaymentRecord {
  id: string;
  playerId: number;
  amount: number;
  date: string;
  note: string;
}

export interface Expense {
  id: string;
  n: string;
  a: number;
  c: string;
  date: string;
}

export interface Punishment {
  id: string;
  p: number;
  cat: string;
  why: string;
  fine: number;
  games: number;
  st: 'Active' | 'Completed' | 'Cancelled';
  date: string;
}

export interface MatchItem {
  id: string;
  d: string;
  t: string;
  st: 'Upcoming' | 'Played';
  r?: string;
  w?: string;
}

export type GeneratedTeams = Record<TeamKey, AssignedTeamPlayer[]>;

export interface SavedGeneration {
  id: string;
  createdAt: string;
  teams: GeneratedTeams;
}

export interface NotificationItem {
  id: string;
  text: string;
  createdAt: string;
  read: boolean;
  tone?: 'g' | 'r' | 'a';
}

export interface ClubSummary {
  id: string;
  code: string;
  n: string;
  cap: string;
  captainUserId: string | null;
  captainUsername: string | null;
  u: number;
  st: 'Active' | 'Suspended';
  d: string;
  la: string | null;
}

export interface PlatformSettings {
  platformName: string;
  supportEmail: string;
  defaultTheme: Theme;
  notifications: {
    newClub: boolean;
    clubSuspended: boolean;
    newCaptain: boolean;
    subscription: boolean;
  };
}

export interface PlatformOverview {
  clubs: ClubSummary[];
  totalPlayers: number;
  captainCount: number;
  captainCreatedDates: string[];
  activities: NotificationItem[];
  notifications: NotificationItem[];
  settings: PlatformSettings;
}

export interface ClubNotificationPrefs {
  upcomingMatches: boolean;
  paymentDeadlines: boolean;
  unpaidContributions: boolean;
  teamGeneration: boolean;
  newPunishments: boolean;
}

export interface ClubData {
  id: string;
  code: string;
  name: string;
  captainName: string;
  status: 'Active' | 'Suspended';
  createdAt: string;
  weeklyFee: number;
  logo: string | null;
  notificationPrefs: ClubNotificationPrefs;
  comparisonBoxes: ComparisonBox[];
  players: Player[];
  backups: BackupPlayer[];
  attendanceSessions: AttendanceSession[];
  payments: PaymentRecord[];
  expenses: Expense[];
  punishments: Punishment[];
  matches: MatchItem[];
  generations: SavedGeneration[];
  notifications: NotificationItem[];
}
