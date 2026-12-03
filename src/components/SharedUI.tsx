import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { hue, ini } from '../data';
import type { AnyPlayer } from '../types';

export function Avatar({
  player,
  style,
}: {
  player: Pick<AnyPlayer, 'n'> & { photo?: string | null };
  style?: React.CSSProperties;
}) {
  return (
    <div
      className="av"
      style={{
        backgroundColor: `hsl(${hue(player.n)} 45% 28%)`,
        ...(player.photo ? { backgroundImage: `url(${player.photo})` } : {}),
        ...style,
      }}
    >
      {player.photo ? '' : ini(player.n)}
    </div>
  );
}

export function CountUp({ to, pre = '' }: { to: number; pre?: string }) {
  const [val, setVal] = useState(0);

  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const frame = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      const v = Math.round(to * (1 - Math.pow(1 - k, 3)));
      setVal(v);
      if (k < 1) {
        raf = requestAnimationFrame(frame);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [to]);

  return (
    <>
      {pre}
      {val.toLocaleString()}
    </>
  );
}

export function StatCard({
  label,
  value,
  icon,
  sub,
  onClick,
  pre = '',
}: {
  label: string;
  value: number;
  icon: string;
  sub?: string;
  onClick?: () => void;
  pre?: string;
}) {
  return (
    <div className="card h" onClick={onClick}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span className="mut">{label}</span>
        <span>{icon}</span>
      </div>
      <div className="big-n">
        <CountUp to={value} pre={pre} />
      </div>
      {sub ? <div className="mut">{sub}</div> : null}
    </div>
  );
}

export function BarChart({
  vals,
  labs,
  col = '#16C784',
  emptyText = 'No data recorded yet.',
}: {
  vals: number[];
  labs: string[];
  col?: string;
  emptyText?: string;
}) {
  const maxVal = Math.max(...vals);
  if (!vals.length || maxVal <= 0) {
    return <p className="mut">{emptyText}</p>;
  }
  const m = maxVal || 1;
  return (
    <svg viewBox={`0 0 ${vals.length * 40} 150`} width="100%">
      {vals.map((v, i) => {
        const h = (v / m) * 115;
        const y = 130 - h;
        return (
          <g key={`${labs[i]}-${i}`}>
            <rect
              x={i * 40 + 8}
              y={y}
              width="24"
              height={h}
              rx="6"
              fill={col}
              opacity=".9"
            >
              <animate attributeName="height" from="0" to={String(h)} dur=".7s" />
              <animate attributeName="y" from="130" to={String(y)} dur=".7s" />
              <title>{`${labs[i]}: ${v}`}</title>
            </rect>
            <text
              x={i * 40 + 20}
              y="146"
              fill="#98A69E"
              fontSize="10"
              textAnchor="middle"
            >
              {labs[i]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function CalendarGrid({ marks }: { marks: Record<number, string> }) {
  const n = new Date();
  const f = new Date(n.getFullYear(), n.getMonth(), 1).getDay();
  const dn = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();

  return (
    <div>
      <div className="mut" style={{ marginBottom: 8 }}>
        {n.toLocaleDateString('en', { month: 'long', year: 'numeric' })}
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, 1fr)',
          gap: 4,
          textAlign: 'center',
        }}
      >
        {'SMTWTFS'.split('').map((d, i) => (
          <span key={i} className="mut">
            {d}
          </span>
        ))}
        {Array.from({ length: f }).map((_, i) => (
          <span key={`empty-${i}`} />
        ))}
        {Array.from({ length: dn }).map((_, idx) => {
          const d = idx + 1;
          const k = marks[d];
          return (
            <div
              key={d}
              style={{
                padding: '8px 2px',
                borderRadius: 10,
                background: k ? '#16C78430' : 'var(--bg2)',
                border: `1px solid ${d === n.getDate() ? 'var(--g)' : 'transparent'}`,
              }}
            >
              {d}
              {k ? <div style={{ fontSize: 9, color: 'var(--g)' }}>{k}</div> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Modal({
  onClose,
  children,
}: {
  onClose: () => void;
  children: React.ReactNode;
}) {
  return createPortal(
    <div
      className="mod"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div>
        {children}
        <div style={{ marginTop: 16 }}>
          <button className="btn ghost sm" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function Toast({ message }: { message: string | null }) {
  if (!message) return null;
  return createPortal(<div className="toast">{message}</div>, document.body);
}

export function LoginScreen({
  platformName,
  needsSetup,
  loadingStatus,
  onLogin,
  onSetupOwner,
}: {
  platformName: string;
  needsSetup: boolean;
  loadingStatus: boolean;
  onLogin: (username: string, password: string) => Promise<string | null>;
  onSetupOwner: (
    username: string,
    displayName: string,
    password: string
  ) => Promise<string | null>;
}) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const err = needsSetup
        ? await onSetupOwner(username.trim(), displayName.trim(), password)
        : await onLogin(username.trim(), password);
      if (err) setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login">
      <form className="lc" onSubmit={handleSubmit}>
        <div className="logo">
          <i>⚽</i>
          <span>{platformName}</span>
        </div>

        {loadingStatus ? (
          <p className="mut" style={{ margin: '18px 0' }}>
            Checking account status...
          </p>
        ) : needsSetup ? (
          <>
            <p className="mut" style={{ margin: '6px 0 22px' }}>
              Create the Platform Owner account to initialize {platformName}.
            </p>

            <label htmlFor="u">Owner username</label>
            <input
              id="u"
              autoComplete="username"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />

            <label htmlFor="dn">Display name</label>
            <input
              id="dn"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />

            <label htmlFor="pw">Password (minimum 6 characters)</label>
            <div style={{ position: 'relative' }}>
              <input
                id="pw"
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: 14,
                  color: 'var(--t2)',
                }}
              >
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>

            <button className="btn big" type="submit" disabled={submitting}>
              {submitting ? 'Creating account...' : 'Create owner account'}
            </button>
          </>
        ) : (
          <>
            <p className="mut" style={{ margin: '6px 0 22px' }}>
              Sign in to manage your platform or club.
            </p>

            <label htmlFor="u">Username</label>
            <input
              id="u"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />

            <label htmlFor="pw">Password</label>
            <div style={{ position: 'relative' }}>
              <input
                id="pw"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: 14,
                  color: 'var(--t2)',
                }}
              >
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>

            <button className="btn big" type="submit" disabled={submitting}>
              {submitting ? 'Signing in...' : 'Log in'}
            </button>
          </>
        )}

        {error ? (
          <p className="dn" style={{ marginTop: 10 }}>
            {error}
          </p>
        ) : null}
      </form>
    </div>
  );
}
