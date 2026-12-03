import React, { useState } from 'react';
import { buildPeriodSeries, hue, ini } from '../data';
import type {
  ClubSummary,
  PeriodKey,
  PlatformOverview,
  PlatformSettings,
} from '../types';
import { BarChart, StatCard } from './SharedUI';

export function SuperDashboardPage({
  overview,
  period,
  onNavigate,
  onChangePeriod,
}: {
  overview: PlatformOverview;
  period: PeriodKey;
  onNavigate: (page: string) => void;
  onChangePeriod: (p: PeriodKey) => void;
}) {
  const activeCount = overview.clubs.filter((c) => c.st === 'Active').length;
  const suspendedCount = overview.clubs.filter((c) => c.st !== 'Active').length;
  const currentMonth = new Date().toISOString().slice(0, 7);
  const newThisMonth = overview.clubs.filter(
    (c) => c.d.slice(0, 7) === currentMonth
  ).length;

  const { vals, labs } = buildPeriodSeries(
    overview.clubs.map((c) => c.d),
    period
  );

  return (
    <>
      <div className="grid g4">
        <StatCard
          label="Registered clubs"
          value={overview.clubs.length}
          icon="⛨"
          sub="Total clubs"
          onClick={() => onNavigate('clubs')}
        />
        <StatCard
          label="Active clubs"
          value={activeCount}
          icon="●"
          sub="Currently active"
          onClick={() => onNavigate('clubs')}
        />
        <StatCard
          label="Suspended"
          value={suspendedCount}
          icon="⏸"
          sub="Suspended clubs"
          onClick={() => onNavigate('clubs')}
        />
        <StatCard
          label="Captain accounts"
          value={overview.captainCount}
          icon="☺"
          sub="Active credentials"
          onClick={() => onNavigate('caps')}
        />
        <StatCard
          label="Registered players"
          value={overview.totalPlayers}
          icon="👥"
          sub="Across all clubs"
          onClick={() => onNavigate('analytics')}
        />
        <StatCard
          label="New clubs this month"
          value={newThisMonth}
          icon="✦"
          sub={currentMonth}
          onClick={() => onNavigate('clubs')}
        />
      </div>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Club registration growth</h3>
          <div className="tabs">
            {(['Daily', 'Weekly', 'Monthly', 'Yearly'] as PeriodKey[]).map((k) => (
              <button
                key={k}
                type="button"
                className={k === period ? 'on' : ''}
                onClick={() => onChangePeriod(k)}
              >
                {k}
              </button>
            ))}
          </div>
          <BarChart
            vals={vals}
            labs={labs}
            emptyText="No clubs registered in this period."
          />
        </div>

        <div className="card">
          <h3>Recent activity</h3>
          {overview.activities.length ? (
            overview.activities.slice(0, 8).map((a) => (
              <div key={a.id} className="row">
                <span
                  className={`pill ${
                    a.tone === 'r' ? 'r' : a.tone === 'a' ? 'a' : ''
                  }`}
                >
                  ●
                </span>
                <div>{a.text}</div>
                <span className="mut">{a.createdAt.slice(0, 10)}</span>
              </div>
            ))
          ) : (
            <p className="mut">No platform activity recorded yet.</p>
          )}
        </div>
      </div>

      <p className="mut" style={{ marginTop: 14 }}>
        Super Admin sees organizations only, never players, payments or matches.
      </p>
    </>
  );
}

export function SuperClubsPage({
  clubs,
  onCreateClub,
  onEditClub,
  onToggleClub,
}: {
  clubs: ClubSummary[];
  onCreateClub: () => void;
  onEditClub: (club: ClubSummary) => void;
  onToggleClub: (club: ClubSummary) => void;
}) {
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
        <span className="mut">{clubs.length} clubs</span>
        <button className="btn sm" type="button" onClick={onCreateClub}>
          + Create club
        </button>
      </div>
      {clubs.length ? (
        <div className="grid g3">
          {clubs.map((c) => (
            <div key={c.id} className="card h">
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <div
                  className="av"
                  style={{
                    background: `hsl(${hue(c.n)} 50% 30%)`,
                    borderRadius: 12,
                  }}
                >
                  {ini(c.n)}
                </div>
                <div style={{ flex: 1 }}>
                  <b>{c.n}</b>
                  <div className="mut">
                    {c.code} · Captain {c.cap}
                  </div>
                </div>
                <span className={`pill ${c.st === 'Active' ? '' : 'r'}`}>
                  {c.st}
                </span>
              </div>
              <div className="mut" style={{ margin: '12px 0' }}>
                Registered {c.d} · {c.u} players · Last active{' '}
                {c.la ? c.la.slice(0, 10) : 'Never'}
              </div>
              <button
                className={`btn sm ${c.st === 'Active' ? 'red' : ''}`}
                type="button"
                onClick={() => onToggleClub(c)}
              >
                {c.st === 'Active' ? 'Suspend' : 'Activate'}
              </button>{' '}
              <button
                className="btn ghost sm"
                type="button"
                onClick={() => onEditClub(c)}
              >
                Edit
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <p className="mut">
            No clubs created yet. Click &ldquo;+ Create club&rdquo; to register your
            first club and captain account.
          </p>
        </div>
      )}
    </>
  );
}

export function SuperCaptainsPage({
  clubs,
  onResetPassword,
}: {
  clubs: ClubSummary[];
  onResetPassword: (captainUserId: string, captainName: string) => void;
}) {
  const withCaptains = clubs.filter((c) => c.captainUserId);
  return (
    <div className="card tw">
      {withCaptains.length ? (
        <table>
          <thead>
            <tr>
              <th>Captain Admin</th>
              <th>Username</th>
              <th>Club</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {withCaptains.map((c) => (
              <tr key={c.id}>
                <td>{c.cap}</td>
                <td>{c.captainUsername}</td>
                <td>{c.n}</td>
                <td>
                  <span className={`pill ${c.st === 'Active' ? '' : 'r'}`}>
                    {c.st}
                  </span>
                </td>
                <td>
                  <button
                    className="btn ghost sm"
                    type="button"
                    onClick={() =>
                      onResetPassword(c.captainUserId!, c.cap)
                    }
                  >
                    Reset password
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mut">
          No captain accounts created yet. Create a club with captain credentials to
          manage them here.
        </p>
      )}
    </div>
  );
}

export function SuperAnalyticsPage({
  overview,
}: {
  overview: PlatformOverview;
}) {
  const clubsMonthly = buildPeriodSeries(
    overview.clubs.map((c) => c.d),
    'Monthly'
  );
  const captainsMonthly = buildPeriodSeries(
    overview.captainCreatedDates,
    'Monthly'
  );
  const activeCount = overview.clubs.filter((c) => c.st === 'Active').length;
  const suspendedCount = overview.clubs.filter((c) => c.st === 'Suspended').length;
  const clubPlayersLabs = overview.clubs.map((c) => c.code);
  const clubPlayersVals = overview.clubs.map((c) => c.u);

  return (
    <div className="grid g2">
      <div className="card">
        <h3>New clubs per month</h3>
        <BarChart
          vals={clubsMonthly.vals}
          labs={clubsMonthly.labs}
          emptyText="No clubs registered this year."
        />
      </div>
      <div className="card">
        <h3>Club status breakdown</h3>
        <BarChart
          vals={[activeCount, suspendedCount]}
          labs={['Active', 'Suspended']}
          col="#0D9B65"
          emptyText="No clubs registered yet."
        />
      </div>
      <div className="card">
        <h3>New captain accounts</h3>
        <BarChart
          vals={captainsMonthly.vals}
          labs={captainsMonthly.labs}
          col="#F2B84B"
          emptyText="No captain accounts created this year."
        />
      </div>
      <div className="card">
        <h3>Registered players per club</h3>
        <BarChart
          vals={clubPlayersVals}
          labs={clubPlayersLabs}
          emptyText="No players registered across clubs yet."
        />
      </div>
    </div>
  );
}

export function SuperNotificationsPage({
  settings,
  onSave,
}: {
  settings: PlatformSettings;
  onSave: (notifications: PlatformSettings['notifications']) => Promise<void>;
}) {
  const toggle = (key: keyof PlatformSettings['notifications']) => {
    void onSave({
      ...settings.notifications,
      [key]: !settings.notifications[key],
    });
  };

  const items: [keyof PlatformSettings['notifications'], string][] = [
    ['newClub', 'New club registered'],
    ['clubSuspended', 'Club suspended'],
    ['newCaptain', 'New captain account'],
    ['subscription', 'Subscription events'],
  ];

  return (
    <div className="card">
      <h3>Platform notifications</h3>
      {items.map(([key, label]) => (
        <div key={key} className="sw">
          {label}
          <input
            type="checkbox"
            checked={settings.notifications[key]}
            onChange={() => toggle(key)}
          />
        </div>
      ))}
    </div>
  );
}

export function SuperSettingsPage({
  settings,
  onSave,
}: {
  settings: PlatformSettings;
  onSave: (patch: Partial<PlatformSettings>) => Promise<void>;
}) {
  const [platformName, setPlatformName] = useState(settings.platformName);
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail);
  const [defaultTheme, setDefaultTheme] = useState<'dark' | 'light'>(
    settings.defaultTheme
  );
  const [saving, setSaving] = useState(false);

  return (
    <div className="card" style={{ maxWidth: 480 }}>
      <h3>Platform settings</h3>
      <label>Platform name</label>
      <input
        value={platformName}
        onChange={(e) => setPlatformName(e.target.value)}
      />
      <label>Support email</label>
      <input
        type="email"
        value={supportEmail}
        onChange={(e) => setSupportEmail(e.target.value)}
      />
      <label>Default theme</label>
      <select
        value={defaultTheme}
        onChange={(e) => setDefaultTheme(e.target.value as 'dark' | 'light')}
      >
        <option value="dark">Dark</option>
        <option value="light">Light</option>
      </select>
      <button
        className="btn"
        type="button"
        disabled={saving}
        onClick={async () => {
          setSaving(true);
          try {
            await onSave({ platformName, supportEmail, defaultTheme });
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? 'Saving...' : 'Save changes'}
      </button>
    </div>
  );
}
