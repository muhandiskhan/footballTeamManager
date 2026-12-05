import type { GenerationValidationResult } from './teamRules';
import type {
  AttendanceCode,
  AuthUser,
  ClubData,
  ClubNotificationPrefs,
  GeneratedTeams,
  PlatformOverview,
  PlatformSettings,
  Position,
  TeamKey,
} from './types';

export interface AuthStatusResponse {
  needsSetup: boolean;
  defaultTheme: 'dark' | 'light';
  platformName: string;
}

export interface AuthSessionResponse {
  token: string;
  user: AuthUser;
}

export class ApiError extends Error {
  errors?: string[];
  constructor(message: string, errors?: string[]) {
    super(message);
    this.errors = errors;
  }
}

async function apiRequest<T>(
  url: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`,
      Array.isArray(data?.errors) ? data.errors : undefined
    );
  }
  return data as T;
}

export const api = {
  getAuthStatus: () => apiRequest<AuthStatusResponse>('/api/auth/status'),
  setupOwner: (username: string, displayName: string, password: string) =>
    apiRequest<AuthSessionResponse>('/api/auth/setup', {
      method: 'POST',
      body: { username, displayName, password },
    }),
  login: (username: string, password: string) =>
    apiRequest<AuthSessionResponse>('/api/auth/login', {
      method: 'POST',
      body: { username, password },
    }),
  getMe: (token: string) =>
    apiRequest<{ user: AuthUser }>('/api/auth/me', { token }),
  updateOwnPassword: (token: string, newPassword: string) =>
    apiRequest<{ ok: boolean }>('/api/auth/password', {
      method: 'POST',
      token,
      body: { newPassword },
    }),

  // Super Admin
  getSuperOverview: (token: string) =>
    apiRequest<PlatformOverview>('/api/super/overview', { token }),
  createClub: (
    token: string,
    body: {
      name: string;
      captainName: string;
      captainUsername: string;
      captainPassword: string;
    }
  ) =>
    apiRequest<PlatformOverview>('/api/super/clubs', {
      method: 'POST',
      token,
      body,
    }),
  updateClub: (
    token: string,
    clubId: string,
    body: { name?: string; captainName?: string; status?: 'Active' | 'Suspended' }
  ) =>
    apiRequest<PlatformOverview>(`/api/super/clubs/${clubId}`, {
      method: 'PATCH',
      token,
      body,
    }),
  resetCaptainPassword: (token: string, userId: string, newPassword: string) =>
    apiRequest<{ ok: boolean }>(`/api/super/captains/${userId}/reset-password`, {
      method: 'POST',
      token,
      body: { newPassword },
    }),
  updatePlatformSettings: (token: string, body: Partial<PlatformSettings>) =>
    apiRequest<PlatformOverview>('/api/super/settings', {
      method: 'PATCH',
      token,
      body,
    }),
  markPlatformNotificationsRead: (token: string) =>
    apiRequest<PlatformOverview>('/api/super/notifications/read', {
      method: 'POST',
      token,
    }),

  // Captain Admin
  getClub: (token: string) => apiRequest<ClubData>('/api/club', { token }),
  createBox: (token: string, body: { name: string; pos: Position }) =>
    apiRequest<ClubData>('/api/club/boxes', {
      method: 'POST',
      token,
      body,
    }),
  updateBox: (
    token: string,
    boxId: string,
    body: { name?: string; pos?: Position }
  ) =>
    apiRequest<ClubData>(`/api/club/boxes/${boxId}`, {
      method: 'PATCH',
      token,
      body,
    }),
  deleteBox: (token: string, boxId: string) =>
    apiRequest<ClubData>(`/api/club/boxes/${boxId}`, {
      method: 'DELETE',
      token,
    }),
  addPlayer: (
    token: string,
    body: { n: string; pos: Position; boxId: string | null; photo: string | null }
  ) =>
    apiRequest<ClubData>('/api/club/players', {
      method: 'POST',
      token,
      body,
    }),
  updatePlayer: (
    token: string,
    id: number,
    body: { n?: string; pos?: Position; boxId?: string | null; photo?: string | null }
  ) =>
    apiRequest<ClubData>(`/api/club/players/${id}`, {
      method: 'PATCH',
      token,
      body,
    }),
  deletePlayer: (token: string, id: number) =>
    apiRequest<ClubData>(`/api/club/players/${id}`, {
      method: 'DELETE',
      token,
    }),
  deletePlayers: (token: string, body: { ids?: number[]; all?: boolean }) =>
    apiRequest<ClubData>('/api/club/players/delete', {
      method: 'POST',
      token,
      body,
    }),
  setAttendance: (
    token: string,
    body: { date: string; playerId: number; code: AttendanceCode }
  ) =>
    apiRequest<ClubData>('/api/club/attendance', {
      method: 'POST',
      token,
      body,
    }),
  addBackup: (
    token: string,
    body: { n: string; pos: Position; boxId: string | null; photo: string | null }
  ) =>
    apiRequest<ClubData>('/api/club/backups', {
      method: 'POST',
      token,
      body,
    }),
  updateBackup: (
    token: string,
    id: number,
    body: { inc?: boolean; pos?: Position; boxId?: string | null }
  ) =>
    apiRequest<ClubData>(`/api/club/backups/${id}`, {
      method: 'PATCH',
      token,
      body,
    }),
  removeBackup: (token: string, id: number) =>
    apiRequest<ClubData>(`/api/club/backups/${id}`, {
      method: 'DELETE',
      token,
    }),
  generateTeams: (token: string, sessionDate: string) =>
    apiRequest<{
      generationId: string;
      teams: GeneratedTeams;
      validation: GenerationValidationResult;
      club: ClubData;
    }>('/api/club/generate', {
      method: 'POST',
      token,
      body: { sessionDate },
    }),
  saveGeneration: (token: string, teams: GeneratedTeams) =>
    apiRequest<ClubData>('/api/club/generations', {
      method: 'POST',
      token,
      body: { teams },
    }),
  transferGenerationPlayer: (
    token: string,
    generationId: string,
    body: { playerId: number; fromTeam: TeamKey; toTeam: TeamKey }
  ) =>
    apiRequest<{ generationId: string; teams: GeneratedTeams; club: ClubData }>(
      `/api/club/generations/${generationId}/transfer`,
      {
        method: 'POST',
        token,
        body,
      }
    ),
  swapGenerationPlayers: (
    token: string,
    generationId: string,
    body: { playerAId: number; teamA: TeamKey; playerBId: number; teamB: TeamKey }
  ) =>
    apiRequest<{ generationId: string; teams: GeneratedTeams; club: ClubData }>(
      `/api/club/generations/${generationId}/swap`,
      {
        method: 'POST',
        token,
        body,
      }
    ),
  setGenerationCaptain: (
    token: string,
    generationId: string,
    body: { team: TeamKey; playerId: number }
  ) =>
    apiRequest<{ generationId: string; teams: GeneratedTeams; club: ClubData }>(
      `/api/club/generations/${generationId}/captain`,
      {
        method: 'PATCH',
        token,
        body,
      }
    ),
  recordPayment: (
    token: string,
    body: { playerId: number; amount: number; date: string; note: string }
  ) =>
    apiRequest<ClubData>('/api/club/payments', {
      method: 'POST',
      token,
      body,
    }),
  addExpense: (
    token: string,
    body: { n: string; c: string; a: number }
  ) =>
    apiRequest<ClubData>('/api/club/expenses', {
      method: 'POST',
      token,
      body,
    }),
  addPunishment: (
    token: string,
    body: { p: number; cat: string; why: string; fine: number; games: number }
  ) =>
    apiRequest<ClubData>('/api/club/punishments', {
      method: 'POST',
      token,
      body,
    }),
  updatePunishment: (
    token: string,
    id: string,
    body: { st: 'Cancelled' | 'Completed' }
  ) =>
    apiRequest<ClubData>(`/api/club/punishments/${id}`, {
      method: 'PATCH',
      token,
      body,
    }),
  createMatch: (token: string, body: { d: string; t: string }) =>
    apiRequest<ClubData>('/api/club/matches', {
      method: 'POST',
      token,
      body,
    }),
  updateMatch: (
    token: string,
    id: string,
    body: { r: string; w: string; st: 'Played' | 'Upcoming' }
  ) =>
    apiRequest<ClubData>(`/api/club/matches/${id}`, {
      method: 'PATCH',
      token,
      body,
    }),
  updateClubSettings: (
    token: string,
    body: {
      name?: string;
      weeklyFee?: number;
      logo?: string | null;
      notificationPrefs?: Partial<ClubNotificationPrefs>;
    }
  ) =>
    apiRequest<ClubData>('/api/club/settings', {
      method: 'PATCH',
      token,
      body,
    }),
  markClubNotificationsRead: (token: string) =>
    apiRequest<ClubData>('/api/club/notifications/read', {
      method: 'POST',
      token,
    }),
};
