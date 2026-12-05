import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import {
  CaptainAttendancePage,
  CaptainBackupsPage,
  CaptainFinancePage,
  CaptainHistoryPage,
  CaptainMatchesPage,
  CaptainOverviewPage,
  CaptainPlayersPage,
  CaptainPunishmentsPage,
  CaptainRankingsPage,
  CaptainReportsPage,
  CaptainSettingsPage,
} from './components/CaptainPages';
import {
  AddBackupModal,
  AddExpenseModal,
  AddPlayerModal,
  AddPunishmentModal,
  ClubModal,
  ConfirmDeletePlayersModal,
  CreateMatchModal,
  NotificationsModal,
  PlayerProfileModal,
  PreviousGenerationsModal,
  PrintReportModal,
  RecordMatchResultModal,
  RecordPaymentModal,
  ResetCaptainPasswordModal,
} from './components/Modals';
import { LoginScreen, Toast } from './components/SharedUI';
import {
  SuperAnalyticsPage,
  SuperCaptainsPage,
  SuperClubsPage,
  SuperDashboardPage,
  SuperNotificationsPage,
  SuperSettingsPage,
} from './components/SuperPages';
import { TeamGeneratorPage } from './components/TeamGenerator';
import {
  findPlayer,
  ini,
  NAVS,
} from './data';
import type {
  AuthUser,
  ClubData,
  ClubSummary,
  GeneratedTeams,
  MatchItem,
  PeriodKey,
  PlatformOverview,
  Player,
  TeamKey,
  Theme,
} from './types';

type ActiveModal =
  | { type: 'notifications' }
  | { type: 'createClub' }
  | { type: 'editClub'; club: ClubSummary }
  | { type: 'resetCaptainPw'; userId: string; captainName: string }
  | { type: 'addPlayer' }
  | { type: 'playerProfile'; id: number }
  | { type: 'confirmDeleteSinglePlayer'; player: Player }
  | { type: 'confirmDeleteSelectedPlayers'; ids: number[] }
  | { type: 'confirmDeleteAllPlayers' }
  | { type: 'addBackup' }
  | { type: 'recordPayment'; playerId: number; defaultAmount: number }
  | { type: 'addExpense' }
  | { type: 'addPunishment' }
  | { type: 'createMatch' }
  | { type: 'recordMatchResult'; match: MatchItem }
  | { type: 'history' }
  | { type: 'printReport'; title: string; rows: (string | number)[][] }
  | null;

const TOKEN_STORAGE_KEY = 'pb_auth_token';
const PAGE_STORAGE_KEY = 'pb_active_page';

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [platformName, setPlatformName] = useState('PitchBoard');
  const [theme, setTheme] = useState<Theme>('dark');

  const [superOverview, setSuperOverview] = useState<PlatformOverview | null>(
    null
  );
  const [club, setClub] = useState<ClubData | null>(null);

  const [page, setPage] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [more, setMore] = useState(false);
  const [loadingPage, setLoadingPage] = useState(false);

  // UI view state (not mock data)
  const [period, setPeriod] = useState<PeriodKey>('Monthly');
  const [q, setQ] = useState('');
  const [pf, setPf] = useState('All');
  const [mode, setMode] = useState<'cards' | 'table' | 'boxes'>('cards');
  const [sessionDate, setSessionDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [rk, setRk] = useState<'Attendance' | 'Fewest absences' | 'Outstanding'>(
    'Attendance'
  );
  const [selectedChipId, setSelectedChipId] = useState<number | null>(null);
  const [teams, setTeams] = useState<GeneratedTeams | null>(null);
  const [activeGenerationId, setActiveGenerationId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generationErrors, setGenerationErrors] = useState<string[]>([]);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<number[]>([]);

  const [modal, setModal] = useState<ActiveModal>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const skeletonTimer = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 2200);
  };

  const triggerSkeleton = () => {
    setLoadingPage(true);
    if (skeletonTimer.current) window.clearTimeout(skeletonTimer.current);
    skeletonTimer.current = window.setTimeout(() => setLoadingPage(false), 260);
  };

  const navigate = (nextPage: string) => {
    setPage(nextPage);
    setMore(false);
    try {
      window.localStorage.setItem(PAGE_STORAGE_KEY, nextPage);
    } catch {
      // Ignore storage errors
    }
    triggerSkeleton();
  };

  const startSession = async (
    nextToken: string,
    nextUser: AuthUser,
    preferredPage?: string
  ) => {
    const allowedPages = NAVS[nextUser.role].map((n) => n[0]);
    const initialPage =
      preferredPage && allowedPages.includes(preferredPage)
        ? preferredPage
        : allowedPages[0];
    setToken(nextToken);
    setUser(nextUser);
    setPage(initialPage);
    setMore(false);
    setTeams(null);
    setActiveGenerationId(null);
    setSelectedChipId(null);
    try {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
      window.localStorage.setItem(PAGE_STORAGE_KEY, initialPage);
    } catch {
      // Ignore storage errors
    }
    triggerSkeleton();

    if (nextUser.role === 'super') {
      const overview = await api.getSuperOverview(nextToken);
      setSuperOverview(overview);
      setPlatformName(overview.settings.platformName);
    } else {
      const clubData = await api.getClub(nextToken);
      setClub(clubData);
      const latestGen = clubData.generations[0] || null;
      setTeams(latestGen ? latestGen.teams : null);
      setActiveGenerationId(latestGen ? latestGen.id : null);
    }
  };

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      try {
        const status = await api.getAuthStatus();
        if (!mounted) return;
        setNeedsSetup(status.needsSetup);
        setPlatformName(status.platformName || 'PitchBoard');
        setTheme(status.defaultTheme || 'dark');

        let savedToken: string | null = null;
        let savedPage: string | undefined;
        try {
          savedToken = window.localStorage.getItem(TOKEN_STORAGE_KEY);
          savedPage = window.localStorage.getItem(PAGE_STORAGE_KEY) || undefined;
        } catch {
          savedToken = null;
        }
        if (savedToken) {
          try {
            const me = await api.getMe(savedToken);
            if (!mounted) return;
            await startSession(savedToken, me.user, savedPage);
          } catch {
            try {
              window.localStorage.removeItem(TOKEN_STORAGE_KEY);
              window.localStorage.removeItem(PAGE_STORAGE_KEY);
            } catch {
              // Ignore storage errors
            }
          }
        }
      } catch {
        // Handled on login attempt
      } finally {
        if (mounted) setLoadingStatus(false);
      }
    };
    void init();

    return () => {
      mounted = false;
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (skeletonTimer.current) window.clearTimeout(skeletonTimer.current);
    };
  }, []);

  const handleLogin = async (
    username: string,
    password: string
  ): Promise<string | null> => {
    try {
      const res = await api.login(username, password);
      await startSession(res.token, res.user);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Unable to sign in.';
    }
  };

  const handleSetupOwner = async (
    username: string,
    displayName: string,
    password: string
  ): Promise<string | null> => {
    try {
      const res = await api.setupOwner(username, displayName, password);
      setNeedsSetup(false);
      await startSession(res.token, res.user);
      showToast('Platform owner account created');
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Unable to create owner account.';
    }
  };

  const handleLogout = () => {
    try {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.localStorage.removeItem(PAGE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setModal(null);
    setToken(null);
    setUser(null);
    setSuperOverview(null);
    setClub(null);
    setTeams(null);
    setActiveGenerationId(null);
    setSelectedChipId(null);
    setSelectedPlayerIds([]);
    setMore(false);
  };

  if (!user || !token) {
    return (
      <>
        <LoginScreen
          platformName={platformName}
          needsSetup={needsSetup}
          loadingStatus={loadingStatus}
          onLogin={handleLogin}
          onSetupOwner={handleSetupOwner}
        />
        <Toast message={toastMsg} />
      </>
    );
  }

  const navItems = NAVS[user.role];
  const isSuper = user.role === 'super';
  const currentNav = navItems.find((n) => n[0] === page) || navItems[0];
  const dateLabel = new Date().toLocaleDateString('en', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const activeNotifications = isSuper
    ? superOverview?.notifications || []
    : club?.notifications || [];
  const unreadCount = activeNotifications.filter((n) => !n.read).length;

  const renderPage = () => {
    if (isSuper) {
      if (!superOverview) {
        return (
          <div className="card">
            <p className="mut">Loading platform data...</p>
          </div>
        );
      }
      switch (page) {
        case 'dash':
          return (
            <SuperDashboardPage
              overview={superOverview}
              period={period}
              onNavigate={navigate}
              onChangePeriod={setPeriod}
            />
          );
        case 'clubs':
          return (
            <SuperClubsPage
              clubs={superOverview.clubs}
              onCreateClub={() => setModal({ type: 'createClub' })}
              onEditClub={(target) =>
                setModal({ type: 'editClub', club: target })
              }
              onToggleClub={async (target) => {
                const nextStatus =
                  target.st === 'Active' ? 'Suspended' : 'Active';
                const updated = await api.updateClub(token, target.id, {
                  status: nextStatus,
                });
                setSuperOverview(updated);
                showToast(`${target.n} is now ${nextStatus.toLowerCase()}`);
              }}
            />
          );
        case 'caps':
          return (
            <SuperCaptainsPage
              clubs={superOverview.clubs}
              onResetPassword={(userId, captainName) =>
                setModal({ type: 'resetCaptainPw', userId, captainName })
              }
            />
          );
        case 'analytics':
          return <SuperAnalyticsPage overview={superOverview} />;
        case 'notes':
          return (
            <SuperNotificationsPage
              settings={superOverview.settings}
              onSave={async (notifications) => {
                const updated = await api.updatePlatformSettings(token, {
                  notifications,
                });
                setSuperOverview(updated);
                showToast('Notification preferences saved');
              }}
            />
          );
        case 'settings':
          return (
            <SuperSettingsPage
              settings={superOverview.settings}
              onSave={async (patch) => {
                const updated = await api.updatePlatformSettings(token, patch);
                setSuperOverview(updated);
                setPlatformName(updated.settings.platformName);
                setTheme(updated.settings.defaultTheme);
                showToast('Settings saved');
              }}
            />
          );
        default:
          return null;
      }
    }

    if (!club) {
      return (
        <div className="card">
          <p className="mut">Loading club data...</p>
        </div>
      );
    }

    switch (page) {
      case 'ov':
        return <CaptainOverviewPage club={club} onNavigate={navigate} />;
      case 'players':
        return (
          <CaptainPlayersPage
            club={club}
            q={q}
            pf={pf}
            mode={mode}
            selectedIds={selectedPlayerIds}
            onChangeSelectedIds={setSelectedPlayerIds}
            onSearchChange={setQ}
            onFilterChange={setPf}
            onChangeMode={setMode}
            onOpenAddPlayer={() => setModal({ type: 'addPlayer' })}
            onOpenProfile={(id) => setModal({ type: 'playerProfile', id })}
            onRequestDeletePlayer={(player) =>
              setModal({ type: 'confirmDeleteSinglePlayer', player })
            }
            onRequestDeleteSelected={(ids) =>
              setModal({ type: 'confirmDeleteSelectedPlayers', ids })
            }
            onRequestDeleteAll={() =>
              setModal({ type: 'confirmDeleteAllPlayers' })
            }
          />
        );
      case 'att':
        return (
          <CaptainAttendancePage
            club={club}
            sessionDate={sessionDate}
            onChangeDate={setSessionDate}
            onSetAttendance={async (date, playerId, code) => {
              const updated = await api.setAttendance(token, {
                date,
                playerId,
                code,
              });
              setClub(updated);
            }}
          />
        );
      case 'gen':
        return (
          <TeamGeneratorPage
            club={club}
            sessionDate={sessionDate}
            selectedChipId={selectedChipId}
            teams={teams}
            generating={generating}
            generationErrors={generationErrors}
            onSelectChip={setSelectedChipId}
            onMoveChip={async (bx, playerIdOverride) => {
              const targetId = playerIdOverride ?? selectedChipId;
              if (targetId === null) return;
              setSelectedChipId(null);
              setTeams(null);
              setActiveGenerationId(null);
              setGenerationErrors([]);
              const isBackup = club.backups.some((b) => b.id === targetId);

              if (bx === 'abs') {
                if (isBackup) {
                  const updated = await api.updateBackup(token, targetId, {
                    inc: false,
                  });
                  setClub(updated);
                } else {
                  const updated = await api.setAttendance(token, {
                    date: sessionDate,
                    playerId: targetId,
                    code: 'A',
                  });
                  setClub(updated);
                }
                return;
              }

              const targetBox = club.comparisonBoxes.find((b) => b.id === bx);
              if (!targetBox) return;

              if (isBackup) {
                const updated = await api.updateBackup(token, targetId, {
                  boxId: targetBox.id,
                  pos: targetBox.pos,
                });
                setClub(updated);
              } else {
                let updated = await api.updatePlayer(token, targetId, {
                  boxId: targetBox.id,
                  pos: targetBox.pos,
                });
                const currentCode = updated.attendanceSessions.find(
                  (s) => s.date === sessionDate
                )?.records[String(targetId)];
                if (currentCode === 'A' || currentCode === 'E') {
                  updated = await api.setAttendance(token, {
                    date: sessionDate,
                    playerId: targetId,
                    code: 'P',
                  });
                }
                setClub(updated);
              }
            }}
            onCreateBox={async (name, pos) => {
              const updated = await api.createBox(token, { name, pos });
              setClub(updated);
              setGenerationErrors([]);
            }}
            onRenameBox={async (boxId, name, pos) => {
              const updated = await api.updateBox(token, boxId, { name, pos });
              setClub(updated);
              setTeams(null);
              setActiveGenerationId(null);
              setGenerationErrors([]);
            }}
            onDeleteBox={async (boxId) => {
              const updated = await api.deleteBox(token, boxId);
              setClub(updated);
              setGenerationErrors([]);
            }}
            onToggleBackup={async (id, nextInc) => {
              const updated = await api.updateBackup(token, id, { inc: nextInc });
              setClub(updated);
              setTeams(null);
              setActiveGenerationId(null);
              setGenerationErrors([]);
            }}
            onOpenAddBackup={() => setModal({ type: 'addBackup' })}
            onGenerate={async () => {
              setGenerating(true);
              setGenerationErrors([]);
              try {
                const res = await api.generateTeams(token, sessionDate);
                setClub(res.club);
                setTeams(res.teams);
                setActiveGenerationId(res.generationId);
                return true;
              } catch (e) {
                if (e instanceof ApiError && e.errors && e.errors.length > 0) {
                  setGenerationErrors(e.errors);
                } else {
                  setGenerationErrors([
                    e instanceof Error ? e.message : 'Unable to generate teams.',
                  ]);
                }
                setTeams(null);
                setActiveGenerationId(null);
                return false;
              } finally {
                setGenerating(false);
              }
            }}
            onConfirmTeamTransfer={async (playerId, fromTeam, toTeam) => {
              let targetGenId = activeGenerationId;
              if (!targetGenId && teams) {
                const savedClub = await api.saveGeneration(token, teams);
                setClub(savedClub);
                targetGenId = savedClub.generations[0]?.id ?? null;
                setActiveGenerationId(targetGenId);
              }
              if (!targetGenId) {
                throw new Error('No active team generation found. Generate teams first.');
              }
              const res = await api.transferGenerationPlayer(token, targetGenId, {
                playerId,
                fromTeam,
                toTeam,
              });
              setClub(res.club);
              setTeams(res.teams);
              setActiveGenerationId(res.generationId);
              showToast(`Moved player to Team ${toTeam}`);
            }}
            onConfirmTeamSwap={async (playerAId, teamA, playerBId, teamB) => {
              let targetGenId = activeGenerationId;
              if (!targetGenId && teams) {
                const savedClub = await api.saveGeneration(token, teams);
                setClub(savedClub);
                targetGenId = savedClub.generations[0]?.id ?? null;
                setActiveGenerationId(targetGenId);
              }
              if (!targetGenId) {
                throw new Error('No active team generation found. Generate teams first.');
              }
              const res = await api.swapGenerationPlayers(token, targetGenId, {
                playerAId,
                teamA,
                playerBId,
                teamB,
              });
              setClub(res.club);
              setTeams(res.teams);
              setActiveGenerationId(res.generationId);
              showToast(`Swapped players between Team ${teamA} and Team ${teamB}`);
            }}
            onChangeCaptain={async (team: TeamKey, playerIdx: number) => {
              if (!teams) return;
              const picked = teams[team][playerIdx];
              if (!picked) return;
              const prevTeams = teams;
              const nextList = [...teams[team]];
              nextList.splice(playerIdx, 1);
              nextList.unshift(picked);
              setTeams({ ...teams, [team]: nextList });

              if (!activeGenerationId) return;
              try {
                const res = await api.setGenerationCaptain(token, activeGenerationId, {
                  team,
                  playerId: picked.id,
                });
                setClub(res.club);
                setTeams(res.teams);
                setActiveGenerationId(res.generationId);
              } catch (e) {
                setTeams(prevTeams);
                showToast(
                  e instanceof Error ? e.message : 'Unable to update team captain.'
                );
              }
            }}
            onOpenHistory={() => setModal({ type: 'history' })}
            onToast={showToast}
          />
        );
      case 'fin':
        return (
          <CaptainFinancePage
            club={club}
            onOpenRecordPayment={(playerId, defaultAmount) =>
              setModal({ type: 'recordPayment', playerId, defaultAmount })
            }
            onOpenAddExpense={() => setModal({ type: 'addExpense' })}
          />
        );
      case 'pun':
        return (
          <CaptainPunishmentsPage
            club={club}
            onOpenAddPunishment={() => setModal({ type: 'addPunishment' })}
            onCancelPunishment={async (id) => {
              const updated = await api.updatePunishment(token, id, {
                st: 'Cancelled',
              });
              setClub(updated);
            }}
          />
        );
      case 'mat':
        return (
          <CaptainMatchesPage
            club={club}
            onOpenCreateMatch={() => setModal({ type: 'createMatch' })}
            onOpenRecordResult={(match) =>
              setModal({ type: 'recordMatchResult', match })
            }
          />
        );
      case 'rank':
        return (
          <CaptainRankingsPage
            club={club}
            rk={rk}
            onChangeRank={setRk}
          />
        );
      case 'bk':
        return (
          <CaptainBackupsPage
            club={club}
            onOpenAddBackup={() => setModal({ type: 'addBackup' })}
            onRemoveBackup={async (id) => {
              const updated = await api.removeBackup(token, id);
              setClub(updated);
              setTeams(null);
              setActiveGenerationId(null);
            }}
          />
        );
      case 'hist':
        return <CaptainHistoryPage club={club} />;
      case 'rep':
        return (
          <CaptainReportsPage
            club={club}
            onOpenPrintReport={(title, rows) =>
              setModal({ type: 'printReport', title, rows })
            }
            onToast={showToast}
          />
        );
      case 'set':
        return (
          <CaptainSettingsPage
            club={club}
            onSaveProfile={async (patch) => {
              const updated = await api.updateClubSettings(token, patch);
              setClub(updated);
              showToast('Settings saved');
            }}
            onSaveNotifs={async (notificationPrefs) => {
              const updated = await api.updateClubSettings(token, {
                notificationPrefs,
              });
              setClub(updated);
              showToast('Notification preferences saved');
            }}
            onUpdatePassword={async (newPassword) => {
              await api.updateOwnPassword(token, newPassword);
              showToast('Password updated');
            }}
            onToast={showToast}
          />
        );
      default:
        return (
          <div className="card">
            <p className="mut">Nothing here yet.</p>
          </div>
        );
    }
  };

  return (
    <>
      <div className="shell">
        <aside className={collapsed ? 'c' : ''}>
          <div className="logo" style={{ margin: '0 6px 22px' }}>
            <i>⚽</i>
            <span>{isSuper ? platformName : club?.name || platformName}</span>
          </div>

          {navItems.map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              className={`nv ${id === page ? 'on' : ''}`}
              onClick={() => navigate(id)}
            >
              <span style={{ width: 20, textAlign: 'center' }}>{icon}</span>
              <span className="lbl">{label}</span>
            </button>
          ))}

          <button
            type="button"
            className="nv"
            onClick={() => setCollapsed((v) => !v)}
          >
            <span style={{ width: 20, textAlign: 'center' }}>
              {collapsed ? '»' : '«'}
            </span>
            <span className="lbl">Collapse</span>
          </button>

          <button type="button" className="nv" onClick={handleLogout}>
            <span style={{ width: 20, textAlign: 'center' }}>⏻</span>
            <span className="lbl">Log out</span>
          </button>
        </aside>

        <main>
          <div className="top">
            <div style={{ flex: 1 }}>
              <h1>{currentNav[1]}</h1>
              <small>
                {dateLabel} · {isSuper ? 'Platform owner' : 'Captain Admin'}
              </small>
            </div>
            <button
              className="btn ghost sm"
              type="button"
              title="Switch theme"
              onClick={() =>
                setTheme((t) => (t === 'light' ? 'dark' : 'light'))
              }
            >
              {theme === 'light' ? '🌙' : '☀'}
            </button>
            <button
              className="btn ghost sm"
              type="button"
              onClick={() => setModal({ type: 'notifications' })}
            >
              🔔 {unreadCount}
            </button>
            <div className="av" style={{ background: 'var(--g2)' }}>
              {ini(user.displayName || user.username)}
            </div>
          </div>

          <div
            className="pg"
            key={`${user.role}:${page}:${loadingPage ? 'sk' : 'ok'}`}
          >
            {loadingPage ? (
              <div className="grid g4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="card">
                    <div className="skl" style={{ width: '50%' }} />
                    <div
                      className="skl"
                      style={{ height: 34, margin: '12px 0' }}
                    />
                    <div className="skl" />
                  </div>
                ))}
              </div>
            ) : (
              renderPage()
            )}
          </div>
        </main>
      </div>

      <nav className="bn">
        {navItems.slice(0, 4).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            className={id === page ? 'on' : ''}
            onClick={() => navigate(id)}
          >
            <span style={{ fontSize: 18 }}>{icon}</span>
            {label.split(' ')[0]}
          </button>
        ))}
        <button type="button" onClick={() => setMore((v) => !v)}>
          <span style={{ fontSize: 18 }}>⋯</span>
          More
        </button>
      </nav>

      {more ? (
        <div className="mm">
          {navItems.slice(4).map(([id, label, icon]) => (
            <button key={id} type="button" onClick={() => navigate(id)}>
              {icon} {label}
            </button>
          ))}
          <button type="button" onClick={handleLogout}>
            ⏻ Log out
          </button>
        </div>
      ) : null}

      {modal?.type === 'notifications' && (
        <NotificationsModal
          notifications={activeNotifications}
          onMarkAllRead={async () => {
            if (isSuper) {
              const updated = await api.markPlatformNotificationsRead(token);
              setSuperOverview(updated);
            } else {
              const updated = await api.markClubNotificationsRead(token);
              setClub(updated);
            }
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'createClub' && (
        <ClubModal
          onClose={() => setModal(null)}
          onSave={async (data) => {
            const updated = await api.createClub(token, data);
            setSuperOverview(updated);
            setModal(null);
            showToast('Club created');
          }}
        />
      )}

      {modal?.type === 'editClub' && (
        <ClubModal
          club={modal.club}
          onClose={() => setModal(null)}
          onSave={async ({ name, captainName }) => {
            const updated = await api.updateClub(token, modal.club.id, {
              name,
              captainName,
            });
            setSuperOverview(updated);
            setModal(null);
            showToast('Club updated');
          }}
        />
      )}

      {modal?.type === 'resetCaptainPw' && (
        <ResetCaptainPasswordModal
          captainName={modal.captainName}
          onClose={() => setModal(null)}
          onSave={async (newPassword) => {
            await api.resetCaptainPassword(token, modal.userId, newPassword);
            setModal(null);
            showToast(`Password updated for ${modal.captainName}`);
          }}
        />
      )}

      {modal?.type === 'addPlayer' && club && (
        <AddPlayerModal
          boxes={club.comparisonBoxes}
          onClose={() => setModal(null)}
          onAdd={async (data) => {
            const updated = await api.addPlayer(token, data);
            setClub(updated);
            setModal(null);
            showToast('Player added');
          }}
        />
      )}

      {modal?.type === 'playerProfile' &&
        club &&
        (() => {
          const targetPlayer = findPlayer(club.players, modal.id);
          if (!targetPlayer) return null;
          return (
            <PlayerProfileModal
              player={targetPlayer}
              club={club}
              onSave={async (data) => {
                const updated = await api.updatePlayer(
                  token,
                  targetPlayer.id,
                  data
                );
                setClub(updated);
                setModal(null);
                showToast('Player saved');
              }}
              onDelete={async () => {
                const updated = await api.deletePlayer(token, targetPlayer.id);
                setClub(updated);
                setSelectedPlayerIds((prev) =>
                  prev.filter((id) => id !== targetPlayer.id)
                );
                setTeams(null);
                setActiveGenerationId(null);
                setSelectedChipId(null);
                setGenerationErrors([]);
                setModal(null);
                showToast(`Deleted ${targetPlayer.n}`);
              }}
              onClose={() => setModal(null)}
            />
          );
        })()}

      {modal?.type === 'confirmDeleteSinglePlayer' && club && (
        <ConfirmDeletePlayersModal
          title={`Delete ${modal.player.n}?`}
          message={`This will permanently remove ${modal.player.n} along with their attendance, payment, and discipline records from ${club.name}.`}
          confirmLabel="Delete player"
          onConfirm={async () => {
            const deletedId = modal.player.id;
            const deletedName = modal.player.n;
            const updated = await api.deletePlayer(token, deletedId);
            setClub(updated);
            setSelectedPlayerIds((prev) => prev.filter((id) => id !== deletedId));
            setTeams(null);
            setActiveGenerationId(null);
            setSelectedChipId(null);
            setGenerationErrors([]);
            setModal(null);
            showToast(`Deleted ${deletedName}`);
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'confirmDeleteSelectedPlayers' && club && (
        <ConfirmDeletePlayersModal
          title={`Delete ${modal.ids.length} selected player(s)?`}
          message={`This will permanently remove ${modal.ids.length} selected player(s) along with their attendance, payment, and discipline records from ${club.name}.`}
          confirmLabel={`Delete ${modal.ids.length} player(s)`}
          onConfirm={async () => {
            const count = modal.ids.length;
            const updated = await api.deletePlayers(token, { ids: modal.ids });
            setClub(updated);
            setSelectedPlayerIds([]);
            setTeams(null);
            setActiveGenerationId(null);
            setSelectedChipId(null);
            setGenerationErrors([]);
            setModal(null);
            showToast(`Deleted ${count} player(s)`);
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'confirmDeleteAllPlayers' && club && (
        <ConfirmDeletePlayersModal
          title={`Delete all ${club.players.length} players?`}
          message={`This will permanently remove every regular player (${club.players.length}) along with their attendance, payment, and discipline records from ${club.name}. This cannot be undone.`}
          confirmLabel={`Delete all (${club.players.length})`}
          onConfirm={async () => {
            const total = club.players.length;
            const updated = await api.deletePlayers(token, { all: true });
            setClub(updated);
            setSelectedPlayerIds([]);
            setTeams(null);
            setActiveGenerationId(null);
            setSelectedChipId(null);
            setGenerationErrors([]);
            setModal(null);
            showToast(`Deleted all ${total} player(s)`);
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'addBackup' && club && (
        <AddBackupModal
          boxes={club.comparisonBoxes}
          onClose={() => setModal(null)}
          onAdd={async (data) => {
            const updated = await api.addBackup(token, data);
            setClub(updated);
            setModal(null);
            showToast('Backup player added');
          }}
        />
      )}

      {modal?.type === 'recordPayment' &&
        club &&
        (() => {
          const targetPlayer = findPlayer(club.players, modal.playerId);
          if (!targetPlayer) return null;
          return (
            <RecordPaymentModal
              player={targetPlayer}
              defaultAmount={modal.defaultAmount}
              onClose={() => setModal(null)}
              onSave={async (amount, date, note) => {
                const updated = await api.recordPayment(token, {
                  playerId: targetPlayer.id,
                  amount,
                  date,
                  note,
                });
                setClub(updated);
                setModal(null);
                showToast('Payment recorded');
              }}
            />
          );
        })()}

      {modal?.type === 'addExpense' && (
        <AddExpenseModal
          onClose={() => setModal(null)}
          onAdd={async (n, c, a) => {
            const updated = await api.addExpense(token, { n, c, a });
            setClub(updated);
            setModal(null);
            showToast('Expense saved');
          }}
        />
      )}

      {modal?.type === 'addPunishment' && club && (
        <AddPunishmentModal
          players={club.players}
          onClose={() => setModal(null)}
          onAdd={async (p, cat, why, fine, games) => {
            const updated = await api.addPunishment(token, {
              p,
              cat,
              why,
              fine,
              games,
            });
            setClub(updated);
            setModal(null);
            showToast('Punishment saved');
          }}
        />
      )}

      {modal?.type === 'createMatch' && (
        <CreateMatchModal
          onClose={() => setModal(null)}
          onAdd={async (d, t) => {
            const updated = await api.createMatch(token, { d, t });
            setClub(updated);
            setModal(null);
            showToast('Match created');
          }}
        />
      )}

      {modal?.type === 'recordMatchResult' && (
        <RecordMatchResultModal
          match={modal.match}
          onClose={() => setModal(null)}
          onSave={async (r, w) => {
            const updated = await api.updateMatch(token, modal.match.id, {
              r,
              w,
              st: 'Played',
            });
            setClub(updated);
            setModal(null);
            showToast('Match result saved');
          }}
        />
      )}

      {modal?.type === 'history' && club && (
        <PreviousGenerationsModal
          generations={club.generations}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'printReport' && club && (
        <PrintReportModal
          clubName={club.name}
          title={modal.title}
          rows={modal.rows}
          onClose={() => setModal(null)}
        />
      )}

      <Toast message={toastMsg} />
    </>
  );
}
