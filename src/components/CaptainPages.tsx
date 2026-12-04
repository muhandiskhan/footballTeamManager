import React, { useState } from 'react';
import {
  downloadBlob,
  findPlayer,
  getBoxName,
  getMatchMarks,
  getPlayerAbsenceCount,
  getPlayerAttendancePct,
  getPlayerPaidTotal,
  getPlayerSessionCode,
  getRealAttMarks,
  ini,
  POS,
  REPORTS,
} from '../data';
import type {
  AttendanceCode,
  ClubData,
  ClubNotificationPrefs,
  MatchItem,
  Player,
} from '../types';
import { Avatar, BarChart, CalendarGrid, CountUp, StatCard } from './SharedUI';

export function CaptainOverviewPage({
  club,
  onNavigate,
}: {
  club: ClubData;
  onNavigate: (page: string) => void;
}) {
  const latestSession = club.attendanceSessions[0];
  const presentCount = latestSession
    ? Object.values(latestSession.records).filter((c) => c === 'P' || c === 'L')
        .length
    : 0;
  const absentCount = latestSession
    ? Object.values(latestSession.records).filter((c) => c === 'A').length
    : 0;

  const collected = club.payments.reduce((sum, p) => sum + p.amount, 0);
  const outstanding = club.players.reduce(
    (sum, p) => sum + Math.max(0, club.weeklyFee - getPlayerPaidTotal(club, p.id)),
    0
  );
  const activePunishments = club.punishments.filter(
    (p) => p.st === 'Active'
  ).length;
  const upcoming = club.matches.filter((m) => m.st === 'Upcoming');

  const recentSessions = [...club.attendanceSessions].slice(0, 7).reverse();
  const weeklyVals = recentSessions.map(
    (s) =>
      Object.values(s.records).filter((c) => c === 'P' || c === 'L').length
  );
  const weeklyLabs = recentSessions.map((s) => s.date.slice(5));

  const attendedList = club.players
    .map((p) => ({ p, pct: getPlayerAttendancePct(club, p.id) }))
    .filter((x): x is { p: typeof x.p; pct: number } => x.pct !== null)
    .sort((a, b) => b.pct - a.pct);

  const absentList = club.players
    .map((p) => ({ p, abs: getPlayerAbsenceCount(club, p.id) }))
    .filter((x) => x.abs > 0)
    .sort((a, b) => b.abs - a.abs);

  const quickActions: [string, string][] = [
    ['Add player', 'players'],
    ['Mark attendance', 'att'],
    ['Record payment', 'fin'],
    ['Generate teams', 'gen'],
    ['Add punishment', 'pun'],
    ['Create match', 'mat'],
  ];

  return (
    <>
      <div
        className="card"
        style={{
          marginBottom: 14,
          background: 'linear-gradient(120deg,#0D9B6540,var(--card))',
        }}
      >
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <div
            className="av"
            style={{
              width: 54,
              height: 54,
              borderRadius: 14,
              background: 'var(--g2)',
              ...(club.logo ? { backgroundImage: `url(${club.logo})` } : {}),
            }}
          >
            {club.logo ? '' : ini(club.name)}
          </div>
          <div>
            <h2>Welcome back, {club.captainName || 'Captain'}</h2>
            <span className="mut">
              {club.name} ·{' '}
              {upcoming[0]
                ? `Next match: ${upcoming[0].t} (${upcoming[0].d})`
                : 'No upcoming match scheduled'}
            </span>
          </div>
        </div>
      </div>

      <div className="grid g4">
        <StatCard
          label="Regular players"
          value={club.players.length}
          icon="☺"
          sub={`${club.comparisonBoxes.length} comparison boxes`}
          onClick={() => onNavigate('players')}
        />
        <StatCard
          label="Present"
          value={presentCount}
          icon="✓"
          sub={latestSession ? `Session ${latestSession.date}` : 'No session yet'}
          onClick={() => onNavigate('att')}
        />
        <StatCard
          label="Absent"
          value={absentCount}
          icon="✗"
          sub={latestSession ? `Session ${latestSession.date}` : 'No session yet'}
          onClick={() => onNavigate('att')}
        />
        <StatCard
          label="Backups"
          value={club.backups.length}
          icon="⇄"
          sub="Reserve players"
          onClick={() => onNavigate('gen')}
        />
        <StatCard
          label="Matches"
          value={club.matches.length}
          icon="▦"
          sub={`${upcoming.length} upcoming`}
          onClick={() => onNavigate('mat')}
        />
        <StatCard
          label="Collected"
          value={collected}
          icon="$"
          pre="$"
          sub={`${club.payments.length} payment(s)`}
          onClick={() => onNavigate('fin')}
        />
        <StatCard
          label="Outstanding"
          value={outstanding}
          icon="!"
          pre="$"
          sub="Remaining dues"
          onClick={() => onNavigate('fin')}
        />
        <StatCard
          label="Active punishments"
          value={activePunishments}
          icon="⚑"
          sub="Discipline records"
          onClick={() => onNavigate('pun')}
        />
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Quick actions</h3>
        {quickActions.map(([label, go]) => (
          <button
            key={label}
            className="btn ghost sm"
            type="button"
            style={{ margin: 3 }}
            onClick={() => onNavigate(go)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Session attendance</h3>
          <BarChart
            vals={weeklyVals}
            labs={weeklyLabs}
            emptyText="No attendance sessions recorded yet."
          />
        </div>

        <div className="card">
          <h3>Most attended</h3>
          {attendedList.length ? (
            attendedList.slice(0, 5).map(({ p, pct }) => (
              <div key={p.id} className="row">
                <Avatar player={p} />
                <div>
                  {p.n}
                  <div className="bar">
                    <i style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <b>{pct}%</b>
              </div>
            ))
          ) : (
            <p className="mut">No attendance recorded yet.</p>
          )}
        </div>

        <div className="card">
          <h3>Most absent</h3>
          {absentList.length ? (
            absentList.slice(0, 4).map(({ p, abs }) => (
              <div key={p.id} className="row">
                <Avatar player={p} />
                <div>{p.n}</div>
                <span className="pill r">{abs} missed</span>
              </div>
            ))
          ) : (
            <p className="mut">No absences recorded yet.</p>
          )}
        </div>

        <div className="card">
          <h3>Upcoming matches</h3>
          {upcoming.length ? (
            upcoming.map((m) => (
              <div key={m.id} className="row">
                <b>{m.d}</b>
                <div>{m.t}</div>
              </div>
            ))
          ) : (
            <p className="mut">No matches scheduled. Create one.</p>
          )}
        </div>
      </div>
    </>
  );
}

export function CaptainPlayersPage({
  club,
  q,
  pf,
  mode,
  selectedIds,
  onChangeSelectedIds,
  onSearchChange,
  onFilterChange,
  onChangeMode,
  onOpenAddPlayer,
  onOpenProfile,
  onRequestDeletePlayer,
  onRequestDeleteSelected,
  onRequestDeleteAll,
}: {
  club: ClubData;
  q: string;
  pf: string;
  mode: 'cards' | 'table' | 'boxes';
  selectedIds: number[];
  onChangeSelectedIds: (ids: number[]) => void;
  onSearchChange: (q: string) => void;
  onFilterChange: (pf: string) => void;
  onChangeMode: (mode: 'cards' | 'table' | 'boxes') => void;
  onOpenAddPlayer: () => void;
  onOpenProfile: (id: number) => void;
  onRequestDeletePlayer: (player: Player) => void;
  onRequestDeleteSelected: (ids: number[]) => void;
  onRequestDeleteAll: () => void;
}) {
  const list = [...club.players]
    .filter(
      (p) =>
        (pf === 'All' || p.pos === pf) &&
        p.n.toLowerCase().includes(q.toLowerCase())
    )
    .sort((a, b) => a.n.localeCompare(b.n, undefined, { sensitivity: 'base' }));

  const validSelected = selectedIds.filter((id) =>
    club.players.some((p) => p.id === id)
  );
  const selectedSet = new Set(validSelected);
  const allVisibleSelected =
    list.length > 0 && list.every((p) => selectedSet.has(p.id));

  const toggleSelect = (id: number) => {
    if (selectedSet.has(id)) {
      onChangeSelectedIds(validSelected.filter((x) => x !== id));
    } else {
      onChangeSelectedIds([...validSelected, id]);
    }
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(list.map((p) => p.id));
      onChangeSelectedIds(validSelected.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set(validSelected);
      for (const p of list) merged.add(p.id);
      onChangeSelectedIds(Array.from(merged));
    }
  };

  const getPaymentBadge = (playerId: number) => {
    const paid = getPlayerPaidTotal(club, playerId);
    if (club.weeklyFee <= 0 || paid >= club.weeklyFee) {
      return { label: 'Paid', cls: '' };
    }
    if (paid > 0) return { label: 'Partial', cls: 'a' };
    return { label: 'Unpaid', cls: 'r' };
  };

  const unassigned = list.filter(
    (p) => !p.boxId || !club.comparisonBoxes.some((b) => b.id === p.boxId)
  );

  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
        <input
          placeholder="Search players"
          value={q}
          onChange={(e) => onSearchChange(e.target.value)}
          style={{ flex: 1, margin: 0, minWidth: 150 }}
        />
        <select
          value={pf}
          onChange={(e) => onFilterChange(e.target.value)}
          style={{ width: 'auto', margin: 0 }}
        >
          {['All', ...POS].map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
        <div className="tabs" style={{ margin: 0 }}>
          {(['cards', 'table', 'boxes'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={mode === m ? 'on' : ''}
              onClick={() => onChangeMode(m)}
            >
              {m === 'cards' ? 'Cards' : m === 'table' ? 'Table' : 'By box'}
            </button>
          ))}
        </div>
        <button className="btn sm" type="button" onClick={onOpenAddPlayer}>
          + Add player
        </button>
        {club.players.length > 0 ? (
          <button
            className="btn ghost sm"
            type="button"
            style={{ color: 'var(--red)', borderColor: 'var(--red)' }}
            onClick={onRequestDeleteAll}
          >
            Delete all
          </button>
        ) : null}
      </div>

      {club.players.length > 0 ? (
        <div
          style={{
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          {list.length > 0 ? (
            <button
              className="btn ghost sm"
              type="button"
              onClick={toggleSelectAllVisible}
            >
              {allVisibleSelected
                ? `Deselect visible (${list.length})`
                : `Select visible (${list.length})`}
            </button>
          ) : null}
          {validSelected.length > 0 ? (
            <>
              <button
                className="btn red sm"
                type="button"
                onClick={() => onRequestDeleteSelected(validSelected)}
              >
                Delete selected ({validSelected.length})
              </button>
              <button
                className="btn ghost sm"
                type="button"
                onClick={() => onChangeSelectedIds([])}
              >
                Clear selection
              </button>
            </>
          ) : (
            <span className="mut">
              Check players to delete selected, or click a player to edit or delete individually.
            </span>
          )}
        </div>
      ) : null}

      {list.length === 0 ? (
        <div className="card">
          <p className="mut">
            {club.players.length === 0
              ? 'No players in this club yet. Add your first player.'
              : 'No players match your search.'}
          </p>
        </div>
      ) : mode === 'boxes' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {unassigned.length > 0 ? (
            <div className="card" style={{ borderColor: 'var(--amb)' }}>
              <h3>
                Unassigned players{' '}
                <span className="pill a">{unassigned.length}</span>
              </h3>
              <div className="grid g4">
                {unassigned.map((p) => {
                  const checked = selectedSet.has(p.id);
                  return (
                    <div
                      key={p.id}
                      className="row"
                      style={{ cursor: 'pointer' }}
                      onClick={() => onOpenProfile(p.id)}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        style={{ width: 'auto', margin: 0, cursor: 'pointer' }}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelect(p.id)}
                      />
                      <Avatar player={p} />
                      <div>
                        <b>{p.n}</b>
                        <div className="mut">{p.pos} · Tap to assign</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {POS.filter((pos) => pf === 'All' || pf === pos).map((pos) => {
            const posBoxes = club.comparisonBoxes.filter((b) => b.pos === pos);
            return (
              <div key={pos} className="card">
                <h3>
                  {pos}s · {posBoxes.length} box(es)
                </h3>
                {posBoxes.length === 0 ? (
                  <p className="mut">No comparison boxes under {pos} yet. Create one in Team generator.</p>
                ) : (
                  <div className="grid g3">
                    {posBoxes.map((b) => {
                      const members = list.filter((p) => p.boxId === b.id);
                      const statusPill =
                        members.length === 3
                          ? { label: '3/3 Ready', cls: '' }
                          : members.length === 0
                          ? { label: '0/3 Empty', cls: 'n' }
                          : members.length < 3
                          ? { label: `${members.length}/3`, cls: 'a' }
                          : { label: `${members.length}/3 Over`, cls: 'r' };
                      return (
                        <div
                          key={b.id}
                          className="card"
                          style={{ background: 'var(--bg2)', padding: 14 }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              marginBottom: 8,
                            }}
                          >
                            <b>{b.name}</b>
                            <span className={`pill ${statusPill.cls}`}>
                              {statusPill.label}
                            </span>
                          </div>
                          {members.length ? (
                            members.map((p) => {
                              const checked = selectedSet.has(p.id);
                              return (
                                <div
                                  key={p.id}
                                  className="row"
                                  style={{ cursor: 'pointer' }}
                                  onClick={() => onOpenProfile(p.id)}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    style={{ width: 'auto', margin: 0, cursor: 'pointer' }}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={() => toggleSelect(p.id)}
                                  />
                                  <Avatar player={p} />
                                  <div>{p.n}</div>
                                  <button
                                    className="btn ghost sm"
                                    type="button"
                                    style={{ color: 'var(--red)', padding: '3px 7px' }}
                                    title={`Delete ${p.n}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onRequestDeletePlayer(p);
                                    }}
                                  >
                                    ✕
                                  </button>
                                </div>
                              );
                            })
                          ) : (
                            <p className="mut">No matching players in this box.</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : mode === 'cards' ? (
        <div className="grid g4">
          {list.map((p) => {
            const pct = getPlayerAttendancePct(club, p.id);
            const badge = getPaymentBadge(p.id);
            const boxName = getBoxName(club.comparisonBoxes, p.boxId);
            const checked = selectedSet.has(p.id);
            return (
              <div
                key={p.id}
                className="card h"
                style={{
                  textAlign: 'center',
                  borderColor: checked ? 'var(--g)' : undefined,
                }}
                onClick={() => onOpenProfile(p.id)}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 4,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    aria-label={`Select ${p.n}`}
                    style={{ width: 'auto', margin: 0, cursor: 'pointer' }}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggleSelect(p.id)}
                  />
                  <button
                    className="btn ghost sm"
                    type="button"
                    style={{ color: 'var(--red)', padding: '2px 7px' }}
                    title={`Delete ${p.n}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequestDeletePlayer(p);
                    }}
                  >
                    ✕
                  </button>
                </div>
                <div style={{ display: 'grid', placeItems: 'center' }}>
                  <Avatar player={p} />
                </div>
                <b style={{ display: 'block', marginTop: 8 }}>{p.n}</b>
                <div className="mut">
                  {p.pos} · {boxName}
                </div>
                <div className="bar" style={{ margin: '8px 0' }}>
                  <i style={{ width: `${pct ?? 0}%` }} />
                </div>
                <span className={`pill ${badge.cls}`}>{badge.label}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card tw">
          <table>
            <thead>
              <tr>
                <th style={{ width: 32 }}>
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    aria-label="Select all visible players"
                    style={{ width: 'auto', margin: 0, cursor: 'pointer' }}
                    onChange={toggleSelectAllVisible}
                  />
                </th>
                <th>Player</th>
                <th>Position</th>
                <th>Comparison box</th>
                <th>Attendance</th>
                <th>Payment</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const pct = getPlayerAttendancePct(club, p.id);
                const badge = getPaymentBadge(p.id);
                const boxName = getBoxName(club.comparisonBoxes, p.boxId);
                const checked = selectedSet.has(p.id);
                return (
                  <tr
                    key={p.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onOpenProfile(p.id)}
                  >
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`Select ${p.n}`}
                        style={{ width: 'auto', margin: 0, cursor: 'pointer' }}
                        onChange={() => toggleSelect(p.id)}
                      />
                    </td>
                    <td>{p.n}</td>
                    <td>{p.pos}</td>
                    <td>{boxName}</td>
                    <td>{pct === null ? '–' : `${pct}%`}</td>
                    <td>{badge.label}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          className="btn ghost sm"
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenProfile(p.id);
                          }}
                        >
                          Edit
                        </button>
                        <button
                          className="btn ghost sm"
                          type="button"
                          style={{ color: 'var(--red)', borderColor: 'var(--red)' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRequestDeletePlayer(p);
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function CaptainAttendancePage({
  club,
  sessionDate,
  onChangeDate,
  onSetAttendance,
}: {
  club: ClubData;
  sessionDate: string;
  onChangeDate: (date: string) => void;
  onSetAttendance: (
    date: string,
    playerId: number,
    code: AttendanceCode
  ) => Promise<void>;
}) {
  const statuses: [AttendanceCode, string][] = [
    ['P', 'Present'],
    ['A', 'Absent'],
    ['E', 'Excused'],
    ['L', 'Late'],
  ];

  return (
    <>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Attendance calendar · recorded sessions</h3>
        <CalendarGrid marks={getRealAttMarks(club)} />
      </div>
      <div className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <h3 style={{ marginBottom: 0 }}>
            Mark attendance · unrecorded players are never counted as absent
          </h3>
          <input
            type="date"
            value={sessionDate}
            onChange={(e) => onChangeDate(e.target.value)}
            style={{ width: 'auto', margin: 0 }}
          />
        </div>
        {club.players.length ? (
          [...club.players]
            .sort((a, b) =>
              a.n.localeCompare(b.n, undefined, { sensitivity: 'base' })
            )
            .map((p) => {
            const current = getPlayerSessionCode(club, p.id, sessionDate);
            return (
              <div key={p.id} className="row">
                <Avatar player={p} />
                <div>
                  {p.n}
                  <div className="mut">
                    {p.pos} · {getBoxName(club.comparisonBoxes, p.boxId)}
                  </div>
                </div>
                <div className="tabs" style={{ margin: 0 }}>
                  {statuses.map(([code, title]) => (
                    <button
                      key={code}
                      type="button"
                      title={title}
                      className={current === code ? 'on' : ''}
                      onClick={() => void onSetAttendance(sessionDate, p.id, code)}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              </div>
            );
          })
        ) : (
          <p className="mut">Add players first to mark attendance.</p>
        )}
      </div>
    </>
  );
}

export function CaptainFinancePage({
  club,
  onOpenRecordPayment,
  onOpenAddExpense,
}: {
  club: ClubData;
  onOpenRecordPayment: (playerId: number, balance: number) => void;
  onOpenAddExpense: () => void;
}) {
  const expected = club.players.length * club.weeklyFee;
  const collected = club.payments.reduce((sum, p) => sum + p.amount, 0);
  const outstanding = club.players.reduce(
    (sum, p) => sum + Math.max(0, club.weeklyFee - getPlayerPaidTotal(club, p.id)),
    0
  );
  const expenses = club.expenses.reduce((sum, e) => sum + e.a, 0);
  const netBalance = collected - expenses;

  const currentYear = new Date().getFullYear();
  const monthlyVals = Array(12).fill(0) as number[];
  club.payments.forEach((p) => {
    const d = new Date(p.date + 'T00:00:00');
    if (!Number.isNaN(d.getTime()) && d.getFullYear() === currentYear) {
      monthlyVals[d.getMonth()] += p.amount;
    }
  });
  const monthlyLabs = 'JFMAMJJASOND'.split('');

  const metrics: [string, number][] = [
    ['Expected', expected],
    ['Collected', collected],
    ['Outstanding', outstanding],
    ['Expenses', expenses],
    ['Net balance', netBalance],
  ];

  return (
    <>
      <div className="grid g4">
        {metrics.map(([label, val]) => (
          <div key={label} className="card">
            <span className="mut">{label}</span>
            <div className="big-n">
              <CountUp to={val} pre="$" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Monthly collection</h3>
          <BarChart
            vals={monthlyVals}
            labs={monthlyLabs}
            emptyText="No payments recorded yet."
          />
        </div>
        <div className="card">
          <h3>
            Club expenses{' '}
            <button
              className="btn sm"
              type="button"
              style={{ float: 'right' }}
              onClick={onOpenAddExpense}
            >
              + Add
            </button>
          </h3>
          {club.expenses.length ? (
            club.expenses.map((e) => (
              <div key={e.id} className="row">
                <div>
                  {e.n}
                  <div className="mut">
                    {e.c} · {e.date}
                  </div>
                </div>
                <b>-${e.a}</b>
              </div>
            ))
          ) : (
            <p className="mut">No expenses recorded yet.</p>
          )}
        </div>
      </div>

      <div className="card tw" style={{ marginTop: 14 }}>
        <h3>Payments · ${club.weeklyFee} contribution</h3>
        {club.players.length ? (
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th>Due</th>
                <th>Paid</th>
                <th>Balance</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {[...club.players]
                .sort((a, b) =>
                  a.n.localeCompare(b.n, undefined, { sensitivity: 'base' })
                )
                .map((p) => {
                const paid = getPlayerPaidTotal(club, p.id);
                const balance = Math.max(0, club.weeklyFee - paid);
                const status =
                  club.weeklyFee <= 0 || paid >= club.weeklyFee
                    ? { label: 'Paid', cls: '' }
                    : paid > 0
                    ? { label: 'Partially paid', cls: 'a' }
                    : { label: 'Unpaid', cls: 'r' };
                return (
                  <tr key={p.id}>
                    <td>{p.n}</td>
                    <td>${club.weeklyFee}</td>
                    <td>${paid}</td>
                    <td>${balance}</td>
                    <td>
                      <span className={`pill ${status.cls}`}>{status.label}</span>
                    </td>
                    <td>
                      <button
                        className="btn ghost sm"
                        type="button"
                        onClick={() =>
                          onOpenRecordPayment(p.id, balance || club.weeklyFee)
                        }
                      >
                        Record payment
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="mut">No players registered yet.</p>
        )}
      </div>
    </>
  );
}

export function CaptainPunishmentsPage({
  club,
  onOpenAddPunishment,
  onCancelPunishment,
}: {
  club: ClubData;
  onOpenAddPunishment: () => void;
  onCancelPunishment: (id: string) => Promise<void>;
}) {
  return (
    <>
      <div style={{ textAlign: 'right', marginBottom: 12 }}>
        <button className="btn sm" type="button" onClick={onOpenAddPunishment}>
          + Add punishment
        </button>
      </div>
      {club.punishments.length ? (
        <div className="grid g3">
          {club.punishments.map((u) => {
            const p = findPlayer(club.players, u.p) || { n: `Player #${u.p}`, photo: null };
            return (
              <div key={u.id} className="card">
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <Avatar player={p} />
                  <div style={{ flex: 1 }}>
                    <b>{p.n}</b>
                    <div className="mut">
                      {u.cat} · {u.why}
                    </div>
                  </div>
                  <span className={`pill ${u.st === 'Active' ? 'r' : 'n'}`}>
                    {u.st}
                  </span>
                </div>
                <div className="mut" style={{ margin: '10px 0' }}>
                  Fine ${u.fine} · {u.games} game(s) remaining
                </div>
                {u.st === 'Active' ? (
                  <button
                    className="btn ghost sm"
                    type="button"
                    onClick={() => void onCancelPunishment(u.id)}
                  >
                    Cancel punishment
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card">
          <p className="mut">No disciplinary records recorded yet.</p>
        </div>
      )}
    </>
  );
}

export function CaptainMatchesPage({
  club,
  onOpenCreateMatch,
  onOpenRecordResult,
}: {
  club: ClubData;
  onOpenCreateMatch: () => void;
  onOpenRecordResult: (match: MatchItem) => void;
}) {
  return (
    <>
      <div style={{ textAlign: 'right', marginBottom: 12 }}>
        <button className="btn sm" type="button" onClick={onOpenCreateMatch}>
          + Create match
        </button>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Match calendar</h3>
        <CalendarGrid marks={getMatchMarks(club.matches)} />
      </div>
      {club.matches.length ? (
        <div className="grid g3">
          {club.matches.map((m) => (
            <div key={m.id} className="card h">
              <span className={`pill ${m.st === 'Played' ? '' : 'a'}`}>
                {m.st}
              </span>
              <h2 style={{ margin: '8px 0' }}>{m.t}</h2>
              <div className="mut">{m.d}</div>
              {m.r ? (
                <>
                  <div className="big-n">{m.r}</div>
                  <span className="mut">Winner: {m.w}</span>
                </>
              ) : (
                <div style={{ marginTop: 10 }}>
                  <button
                    className="btn ghost sm"
                    type="button"
                    onClick={() => onOpenRecordResult(m)}
                  >
                    Record result
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <p className="mut">No matches created yet.</p>
        </div>
      )}
    </>
  );
}

export function CaptainRankingsPage({
  club,
  rk,
  onChangeRank,
}: {
  club: ClubData;
  rk: 'Attendance' | 'Fewest absences' | 'Outstanding';
  onChangeRank: (rk: 'Attendance' | 'Fewest absences' | 'Outstanding') => void;
}) {
  const tabs: ('Attendance' | 'Fewest absences' | 'Outstanding')[] = [
    'Attendance',
    'Fewest absences',
    'Outstanding',
  ];

  const rows = club.players
    .map((p) => ({
      p,
      pct: getPlayerAttendancePct(club, p.id),
      abs: getPlayerAbsenceCount(club, p.id),
      outstanding: Math.max(0, club.weeklyFee - getPlayerPaidTotal(club, p.id)),
    }))
    .sort((a, b) => {
      if (rk === 'Outstanding') return b.outstanding - a.outstanding;
      if (rk === 'Fewest absences') return a.abs - b.abs;
      return (b.pct ?? -1) - (a.pct ?? -1);
    })
    .slice(0, 12);

  return (
    <>
      <div className="tabs">
        {tabs.map((x) => (
          <button
            key={x}
            type="button"
            className={x === rk ? 'on' : ''}
            onClick={() => onChangeRank(x)}
          >
            {x}
          </button>
        ))}
      </div>
      <div className="card">
        {rows.length ? (
          rows.map(({ p, pct, abs, outstanding }, i) => (
            <div key={p.id} className="row">
              <b style={{ width: 26, color: 'var(--g)' }}>{i + 1}</b>
              <Avatar player={p} />
              <div>{p.n}</div>
              <b>
                {rk === 'Outstanding'
                  ? `$${outstanding}`
                  : rk === 'Fewest absences'
                  ? `${abs} missed`
                  : pct === null
                  ? 'No data'
                  : `${pct}%`}
              </b>
            </div>
          ))
        ) : (
          <p className="mut">No players registered yet.</p>
        )}
      </div>
      <p className="mut" style={{ marginTop: 10 }}>
        Rankings update automatically as attendance and payment records are saved.
      </p>
    </>
  );
}

export function CaptainBackupsPage({
  club,
  onOpenAddBackup,
  onRemoveBackup,
}: {
  club: ClubData;
  onOpenAddBackup: () => void;
  onRemoveBackup: (id: number) => Promise<void>;
}) {
  return (
    <div className="card">
      <h3>
        Backup players · selected manually in the Team generator{' '}
        <button
          className="btn sm"
          type="button"
          style={{ float: 'right' }}
          onClick={onOpenAddBackup}
        >
          + Add backup player
        </button>
      </h3>
      {club.backups.length ? (
        club.backups.map((b) => (
          <div key={b.id} className="row">
            <Avatar player={b} />
            <div>
              {b.n}
              <div className="mut">
                {b.pos} · {getBoxName(club.comparisonBoxes, b.boxId)}
              </div>
            </div>
            <span className={`pill ${b.inc ? '' : 'n'}`}>
              {b.inc ? 'Selected for next generation' : 'Available'}
            </span>
            <button
              className="btn ghost sm"
              type="button"
              onClick={() => void onRemoveBackup(b.id)}
            >
              Remove
            </button>
          </div>
        ))
      ) : (
        <p className="mut">No backup players added yet.</p>
      )}
    </div>
  );
}

export function CaptainHistoryPage({ club }: { club: ClubData }) {
  if (!club.generations.length) {
    return (
      <div className="card">
        <p className="mut">
          No saved generations yet. Generate teams, then choose Save generation.
        </p>
      </div>
    );
  }

  return (
    <div className="grid g3">
      {club.generations.map((g, i) => (
        <div key={g.id} className="card">
          <h3>
            Generation {club.generations.length - i} · {g.createdAt.slice(0, 10)}
          </h3>
          {Object.entries(g.teams).map(([t, l]) => (
            <div key={t} className="mut">
              <b style={{ color: 'var(--t)' }}>Team {t}</b> ({l.length}):{' '}
              {l.map((p) => p.n.split(' ')[0]).join(', ')}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function CaptainReportsPage({
  club,
  onOpenPrintReport,
  onToast,
}: {
  club: ClubData;
  onOpenPrintReport: (title: string, rows: (string | number)[][]) => void;
  onToast: (msg: string) => void;
}) {
  const handleExport = (
    key: string,
    title: string,
    rows: (string | number)[][],
    fmt: 'csv' | 'xls' | 'pdf'
  ) => {
    if (rows.length < 2) {
      onToast('No data to export yet');
      return;
    }
    if (fmt === 'csv') {
      const csv = rows
        .map((x) =>
          x.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')
        )
        .join('\n');
      downloadBlob(new Blob([csv], { type: 'text/csv' }), `${key}.csv`);
      return;
    }
    if (fmt === 'xls') {
      const tb = `<table border="1"><tr>${rows[0]
        .map((c) => `<th>${c}</th>`)
        .join('')}</tr>${rows
        .slice(1)
        .map((x) => `<tr>${x.map((c) => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</table>`;
      downloadBlob(
        new Blob([tb], { type: 'application/vnd.ms-excel' }),
        `${key}.xls`
      );
      return;
    }
    onOpenPrintReport(title, rows);
  };

  return (
    <div className="grid g3">
      {REPORTS.map((r) => {
        const rows = r.getRows(club);
        return (
          <div key={r.key} className="card">
            <h3>{r.title}</h3>
            <p className="mut" style={{ marginBottom: 12 }}>
              {rows.length - 1} rows
            </p>
            {(['csv', 'xls', 'pdf'] as const).map((f) => (
              <button
                key={f}
                className="btn ghost sm"
                type="button"
                style={{ marginRight: 6 }}
                onClick={() => handleExport(r.key, r.title, rows, f)}
              >
                {f === 'xls' ? 'Excel' : f.toUpperCase()}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function CaptainSettingsPage({
  club,
  onSaveProfile,
  onSaveNotifs,
  onUpdatePassword,
  onToast,
}: {
  club: ClubData;
  onSaveProfile: (patch: {
    name: string;
    weeklyFee: number;
    logo?: string | null;
  }) => Promise<void>;
  onSaveNotifs: (prefs: ClubNotificationPrefs) => Promise<void>;
  onUpdatePassword: (newPassword: string) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [clubName, setClubName] = useState(club.name);
  const [contribution, setContribution] = useState(String(club.weeklyFee));
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [pw, setPw] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  const notifItems: [keyof ClubNotificationPrefs, string][] = [
    ['upcomingMatches', 'Upcoming matches'],
    ['paymentDeadlines', 'Payment deadlines'],
    ['unpaidContributions', 'Unpaid contributions'],
    ['teamGeneration', 'Team generation completed'],
    ['newPunishments', 'New punishments'],
  ];

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setLogo(String(reader.result));
    reader.readAsDataURL(file);
  };

  return (
    <div className="grid g2">
      <div className="card">
        <h3>Club profile</h3>
        <label>Club name</label>
        <input value={clubName} onChange={(e) => setClubName(e.target.value)} />
        <label>Club logo</label>
        <input type="file" accept="image/*" onChange={handleLogoFile} />
        <label>Weekly contribution per player ($)</label>
        <input
          type="number"
          min="0"
          value={contribution}
          onChange={(e) => setContribution(e.target.value)}
        />
        <button
          className="btn"
          type="button"
          disabled={savingProfile}
          onClick={async () => {
            setSavingProfile(true);
            try {
              await onSaveProfile({
                name: clubName.trim() || club.name,
                weeklyFee: Math.max(0, Number(contribution) || 0),
                ...(logo !== undefined ? { logo } : {}),
              });
            } finally {
              setSavingProfile(false);
            }
          }}
        >
          {savingProfile ? 'Saving...' : 'Save changes'}
        </button>
      </div>

      <div className="card">
        <h3>Notifications</h3>
        {notifItems.map(([key, label]) => (
          <div key={key} className="sw">
            {label}
            <input
              type="checkbox"
              checked={club.notificationPrefs[key]}
              onChange={() =>
                void onSaveNotifs({
                  ...club.notificationPrefs,
                  [key]: !club.notificationPrefs[key],
                })
              }
            />
          </div>
        ))}
      </div>

      <div className="card">
        <h3>Account</h3>
        <label>New password (minimum 6 characters)</label>
        <input
          type="password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
        />
        <button
          className="btn"
          type="button"
          disabled={savingPw}
          onClick={async () => {
            if (pw.length < 6) {
              onToast('Password must be at least 6 characters');
              return;
            }
            setSavingPw(true);
            try {
              await onUpdatePassword(pw);
              setPw('');
            } finally {
              setSavingPw(false);
            }
          }}
        >
          {savingPw ? 'Updating...' : 'Update password'}
        </button>
      </div>
    </div>
  );
}
