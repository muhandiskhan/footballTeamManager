import React, { useState } from 'react';
import { getBoxName, getPlayerAttendancePct, POS } from '../data';
import type {
  AssignedTeamPlayer,
  ClubData,
  ClubSummary,
  ComparisonBox,
  MatchItem,
  NotificationItem,
  Player,
  Position,
  SavedGeneration,
  TeamKey,
} from '../types';
import { Avatar, Modal } from './SharedUI';

export function NotificationsModal({
  notifications,
  onMarkAllRead,
  onClose,
}: {
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
  onClose: () => void;
}) {
  const unread = notifications.some((n) => !n.read);
  return (
    <Modal onClose={onClose}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 12,
        }}
      >
        <h3>Notifications</h3>
        {unread ? (
          <button
            className="btn ghost sm"
            type="button"
            onClick={onMarkAllRead}
          >
            Mark all read
          </button>
        ) : null}
      </div>
      {notifications.length ? (
        notifications.map((n) => (
          <div key={n.id} className="row">
            <span className={`pill ${n.tone === 'r' ? 'r' : n.tone === 'a' ? 'a' : ''}`}>
              ●
            </span>
            <div>
              {n.text}
              <div className="mut">{n.createdAt.slice(0, 10)}</div>
            </div>
          </div>
        ))
      ) : (
        <p className="mut">No notifications yet.</p>
      )}
    </Modal>
  );
}

export function ClubModal({
  club,
  onSave,
  onClose,
}: {
  club?: ClubSummary | null;
  onSave: (data: {
    name: string;
    captainName: string;
    captainUsername: string;
    captainPassword: string;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(club?.n || '');
  const [cap, setCap] = useState(club?.cap || '');
  const [captainUsername, setCaptainUsername] = useState('');
  const [captainPassword, setCaptainPassword] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!name.trim()) {
      setErr('Club name is required.');
      return;
    }
    setErr('');
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        captainName: cap.trim(),
        captainUsername: captainUsername.trim(),
        captainPassword,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save club.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <h3>{club ? 'Edit club' : 'Create club'}</h3>
      <label>Club name</label>
      <input value={name} onChange={(e) => setName(e.target.value)} />
      <label>{club ? 'Captain Admin' : 'Captain Admin name'}</label>
      <input value={cap} onChange={(e) => setCap(e.target.value)} />
      {!club ? (
        <>
          <label>Captain login username (optional)</label>
          <input
            value={captainUsername}
            onChange={(e) => setCaptainUsername(e.target.value)}
          />
          {captainUsername.trim() ? (
            <>
              <label>Captain initial password (min 6 characters)</label>
              <input
                type="password"
                value={captainPassword}
                onChange={(e) => setCaptainPassword(e.target.value)}
              />
            </>
          ) : null}
        </>
      ) : null}
      {err ? (
        <p className="dn" style={{ marginBottom: 10 }}>
          {err}
        </p>
      ) : null}
      <button className="btn" type="button" disabled={saving} onClick={handleSave}>
        {saving ? 'Saving...' : club ? 'Save changes' : 'Create club'}
      </button>
    </Modal>
  );
}

export function ResetCaptainPasswordModal({
  captainName,
  onSave,
  onClose,
}: {
  captainName: string;
  onSave: (newPassword: string) => Promise<void>;
  onClose: () => void;
}) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (pw.length < 6) {
      setErr('Password must be at least 6 characters.');
      return;
    }
    setErr('');
    setSaving(true);
    try {
      await onSave(pw);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to reset password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <h3>Reset password · {captainName}</h3>
      <label>New password (minimum 6 characters)</label>
      <input
        type="password"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
      />
      {err ? (
        <p className="dn" style={{ marginBottom: 10 }}>
          {err}
        </p>
      ) : null}
      <button className="btn" type="button" disabled={saving} onClick={handleSubmit}>
        {saving ? 'Updating...' : 'Update password'}
      </button>
    </Modal>
  );
}

export function AddPlayerModal({
  boxes,
  onAdd,
  onClose,
}: {
  boxes: ComparisonBox[];
  onAdd: (data: {
    n: string;
    pos: Position;
    boxId: string | null;
    photo: string | null;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [n, setN] = useState('');
  const [pos, setPos] = useState<Position>('Defender');
  const [boxId, setBoxId] = useState<string>(
    () => boxes.find((b) => b.pos === 'Defender')?.id || ''
  );
  const [photo, setPhoto] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const boxesForPos = boxes.filter((b) => b.pos === pos);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhoto(String(reader.result));
    reader.readAsDataURL(file);
  };

  return (
    <Modal onClose={onClose}>
      <h3>Add player</h3>
      <label>Name</label>
      <input value={n} onChange={(e) => setN(e.target.value)} />
      <label>Position</label>
      <select
        value={pos}
        onChange={(e) => {
          const nextPos = e.target.value as Position;
          setPos(nextPos);
          const currentBox = boxes.find((b) => b.id === boxId);
          if (!currentBox || currentBox.pos !== nextPos) {
            setBoxId('');
          }
        }}
      >
        {POS.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
      </select>
      <label>Comparison box ({pos})</label>
      <select value={boxId} onChange={(e) => setBoxId(e.target.value)}>
        <option value="">Unassigned (select a box)</option>
        {boxesForPos.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      <label>Photo (upload or take one)</label>
      <input type="file" accept="image/*" capture="user" onChange={handleFile} />
      {photo ? (
        <div style={{ marginBottom: 12 }}>
          <div
            className="av"
            style={{ width: 70, height: 70, backgroundImage: `url(${photo})` }}
          />
        </div>
      ) : null}
      {err ? (
        <p className="dn" style={{ marginBottom: 10 }}>
          {err}
        </p>
      ) : null}
      <button
        className="btn"
        type="button"
        disabled={saving}
        onClick={async () => {
          if (!n.trim()) {
            setErr('Player name is required.');
            return;
          }
          setSaving(true);
          setErr('');
          try {
            await onAdd({ n: n.trim(), pos, boxId: boxId || null, photo });
          } catch (e) {
            setErr(e instanceof Error ? e.message : 'Unable to add player.');
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? 'Adding...' : 'Add player'}
      </button>
    </Modal>
  );
}

export function PlayerProfileModal({
  player,
  club,
  onSave,
  onDelete,
  onClose,
}: {
  player: Player;
  club: ClubData;
  onSave: (data: {
    n: string;
    pos: Position;
    boxId: string | null;
    photo: string | null;
  }) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<
    'Edit' | 'Attendance' | 'Payments' | 'Matches' | 'Punishments'
  >('Edit');
  const tabs: ('Edit' | 'Attendance' | 'Payments' | 'Matches' | 'Punishments')[] =
    ['Edit', 'Attendance', 'Payments', 'Matches', 'Punishments'];

  const [editName, setEditName] = useState(player.n);
  const [editPos, setEditPos] = useState<Position>(player.pos);
  const [editBoxId, setEditBoxId] = useState<string>(player.boxId || '');
  const [editPhoto, setEditPhoto] = useState<string | null>(player.photo);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState('');

  const boxesForPos = club.comparisonBoxes.filter((b) => b.pos === editPos);
  const pct = getPlayerAttendancePct(club, player.id);
  const attEntries = club.attendanceSessions
    .filter((s) => Boolean(s.records[String(player.id)]))
    .map((s) => ({ date: s.date, code: s.records[String(player.id)] }));

  const playerPayments = club.payments.filter((p) => p.playerId === player.id);
  const playedMatches = club.matches.filter((m) => m.st === 'Played');
  const playerPuns = club.punishments.filter((u) => u.p === player.id);

  const attLabel: Record<string, { label: string; cls: string }> = {
    P: { label: 'Present', cls: '' },
    L: { label: 'Late', cls: 'a' },
    E: { label: 'Excused', cls: 'n' },
    A: { label: 'Absent', cls: 'r' },
  };

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setEditPhoto(String(reader.result));
    reader.readAsDataURL(file);
  };

  return (
    <Modal onClose={onClose}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ display: 'grid', placeItems: 'center', marginBottom: 6 }}>
          <Avatar player={{ n: editName || player.n, photo: editPhoto }} />
        </div>
        <h2>{editName || player.n}</h2>
        <span className="mut">
          {editPos} · {getBoxName(club.comparisonBoxes, editBoxId || null)} · registered{' '}
          {player.createdAt.slice(0, 10)}
        </span>
      </div>

      <div className="tabs" style={{ margin: '14px 0' }}>
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            className={k === tab ? 'on' : ''}
            onClick={() => setTab(k)}
          >
            {k}
          </button>
        ))}
      </div>

      {tab === 'Edit' && (
        <div>
          <label>Player name</label>
          <input
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
          />
          <label>Position</label>
          <select
            value={editPos}
            onChange={(e) => {
              const nextPos = e.target.value as Position;
              setEditPos(nextPos);
              const existingBox = club.comparisonBoxes.find((b) => b.id === editBoxId);
              if (existingBox && existingBox.pos !== nextPos) {
                setEditBoxId('');
              }
            }}
          >
            {POS.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
          <label>Comparison box ({editPos})</label>
          <select
            value={editBoxId}
            onChange={(e) => setEditBoxId(e.target.value)}
          >
            <option value="">Unassigned (select a {editPos} box)</option>
            {boxesForPos.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {!editBoxId ? (
            <p className="mut" style={{ marginBottom: 10 }}>
              Choose a {editPos} comparison box explicitly before generating teams.
            </p>
          ) : null}
          <label>Photo</label>
          <input
            type="file"
            accept="image/*"
            capture="user"
            onChange={handlePhotoFile}
          />
          {editPhoto ? (
            <div style={{ marginBottom: 12 }}>
              <button
                className="btn ghost sm"
                type="button"
                onClick={() => setEditPhoto(null)}
              >
                Remove photo
              </button>
            </div>
          ) : null}
          {err ? (
            <p className="dn" style={{ marginBottom: 10 }}>
              {err}
            </p>
          ) : null}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              className="btn"
              type="button"
              disabled={saving || deleting}
              onClick={async () => {
                if (!editName.trim()) {
                  setErr('Player name is required.');
                  return;
                }
                setSaving(true);
                setErr('');
                try {
                  await onSave({
                    n: editName.trim(),
                    pos: editPos,
                    boxId: editBoxId || null,
                    photo: editPhoto,
                  });
                } catch (e) {
                  setErr(
                    e instanceof Error ? e.message : 'Unable to save player.'
                  );
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? 'Saving...' : 'Save'}
            </button>

            {!confirmingDelete ? (
              <button
                className="btn ghost"
                type="button"
                disabled={saving || deleting}
                style={{ color: 'var(--red)', borderColor: 'var(--red)' }}
                onClick={() => setConfirmingDelete(true)}
              >
                Delete player
              </button>
            ) : (
              <>
                <button
                  className="btn red"
                  type="button"
                  disabled={saving || deleting}
                  onClick={async () => {
                    setDeleting(true);
                    setErr('');
                    try {
                      await onDelete();
                    } catch (e) {
                      setErr(
                        e instanceof Error
                          ? e.message
                          : 'Unable to delete player.'
                      );
                      setDeleting(false);
                    }
                  }}
                >
                  {deleting ? 'Deleting...' : 'Confirm delete'}
                </button>
                <button
                  className="btn ghost"
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmingDelete(false)}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'Attendance' &&
        (attEntries.length ? (
          <>
            <p className="mut">
              {attEntries.length} recorded session(s) · {pct}% attended
            </p>
            {attEntries.map((e) => {
              const meta = attLabel[e.code] || { label: e.code, cls: 'n' };
              return (
                <div key={e.date} className="row">
                  <div>{e.date}</div>
                  <span className={`pill ${meta.cls}`}>{meta.label}</span>
                </div>
              );
            })}
          </>
        ) : (
          <p className="mut">No attendance recorded yet.</p>
        ))}

      {tab === 'Payments' &&
        (playerPayments.length ? (
          playerPayments.map((p) => (
            <div key={p.id} className="row">
              <div>
                {p.date}
                {p.note ? <div className="mut">{p.note}</div> : null}
              </div>
              <span className="pill">${p.amount}</span>
            </div>
          ))
        ) : (
          <p className="mut">No payments recorded yet.</p>
        ))}

      {tab === 'Matches' &&
        (playedMatches.length ? (
          playedMatches.map((m) => (
            <div key={m.id} className="row">
              <div>
                {m.d} · {m.t}
              </div>
              <b>{m.r}</b>
            </div>
          ))
        ) : (
          <p className="mut">No played matches yet.</p>
        ))}

      {tab === 'Punishments' &&
        (playerPuns.length ? (
          playerPuns.map((u) => (
            <div key={u.id} className="row">
              <div>
                {u.why}
                <div className="mut">
                  {u.cat} · {u.games} game(s)
                </div>
              </div>
              <span className={`pill ${u.st === 'Active' ? 'r' : 'n'}`}>{u.st}</span>
            </div>
          ))
        ) : (
          <p className="mut">Clean record.</p>
        ))}
    </Modal>
  );
}

export function AddBackupModal({
  boxes,
  onAdd,
  onClose,
}: {
  boxes: ComparisonBox[];
  onAdd: (data: {
    n: string;
    pos: Position;
    boxId: string | null;
    photo: string | null;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [n, setN] = useState('');
  const [pos, setPos] = useState<Position>('Defender');
  const [boxId, setBoxId] = useState<string>('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const boxesForPos = boxes.filter((b) => b.pos === pos);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhoto(String(reader.result));
    reader.readAsDataURL(file);
  };

  return (
    <Modal onClose={onClose}>
      <h3>Add backup player</h3>
      <label>Player name</label>
      <input value={n} onChange={(e) => setN(e.target.value)} autoFocus />
      <label>Position</label>
      <select
        value={pos}
        onChange={(e) => {
          const nextPos = e.target.value as Position;
          setPos(nextPos);
          const cur = boxes.find((b) => b.id === boxId);
          if (!cur || cur.pos !== nextPos) {
            setBoxId('');
          }
        }}
      >
        {POS.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
      </select>
      <label>Comparison box ({pos})</label>
      <select value={boxId} onChange={(e) => setBoxId(e.target.value)}>
        <option value="">Unassigned (assign in generator)</option>
        {boxesForPos.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      <label>Photo (optional)</label>
      <input type="file" accept="image/*" capture="user" onChange={handleFile} />
      {photo ? (
        <div style={{ marginBottom: 12 }}>
          <div
            className="av"
            style={{ width: 70, height: 70, backgroundImage: `url(${photo})` }}
          />
        </div>
      ) : null}
      <button
        className="btn"
        type="button"
        disabled={saving}
        onClick={async () => {
          if (!n.trim()) return;
          setSaving(true);
          try {
            await onAdd({ n: n.trim(), pos, boxId: boxId || null, photo });
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? 'Adding...' : 'Add backup player'}
      </button>
    </Modal>
  );
}

export function RecordPaymentModal({
  player,
  defaultAmount,
  onSave,
  onClose,
}: {
  player: Player;
  defaultAmount: number;
  onSave: (amount: number, date: string, note: string) => Promise<void>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(String(Math.max(1, defaultAmount)));
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  return (
    <Modal onClose={onClose}>
      <h3>Record payment · {player.n}</h3>
      <label>Amount ($)</label>
      <input
        type="number"
        min="1"
        step="0.5"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <label>Date</label>
      <input
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <label>Note (optional)</label>
      <input value={note} onChange={(e) => setNote(e.target.value)} />
      {err ? (
        <p className="dn" style={{ marginBottom: 10 }}>
          {err}
        </p>
      ) : null}
      <button
        className="btn"
        type="button"
        disabled={saving}
        onClick={async () => {
          const val = Number(amount);
          if (!Number.isFinite(val) || val <= 0) {
            setErr('Enter a positive payment amount.');
            return;
          }
          setSaving(true);
          setErr('');
          try {
            await onSave(val, date, note.trim());
          } catch (e) {
            setErr(e instanceof Error ? e.message : 'Unable to save payment.');
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? 'Saving...' : 'Save payment'}
      </button>
    </Modal>
  );
}

export function AddExpenseModal({
  onAdd,
  onClose,
}: {
  onAdd: (n: string, c: string, a: number) => Promise<void>;
  onClose: () => void;
}) {
  const [n, setN] = useState('');
  const [c, setC] = useState('');
  const [a, setA] = useState('');
  const [saving, setSaving] = useState(false);

  return (
    <Modal onClose={onClose}>
      <h3>Add expense</h3>
      <label>Name</label>
      <input value={n} onChange={(e) => setN(e.target.value)} />
      <label>Category</label>
      <input value={c} onChange={(e) => setC(e.target.value)} />
      <label>Amount</label>
      <input type="number" value={a} onChange={(e) => setA(e.target.value)} />
      <button
        className="btn"
        type="button"
        disabled={saving}
        onClick={async () => {
          const amt = Number(a);
          if (!n.trim() || !amt) return;
          setSaving(true);
          try {
            await onAdd(n.trim(), c.trim() || 'General', amt);
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? 'Saving...' : 'Save expense'}
      </button>
    </Modal>
  );
}

export function AddPunishmentModal({
  players,
  onAdd,
  onClose,
}: {
  players: Player[];
  onAdd: (
    p: number,
    cat: string,
    why: string,
    fine: number,
    games: number
  ) => Promise<void>;
  onClose: () => void;
}) {
  const [p, setP] = useState(players[0]?.id ?? 0);
  const [cat, setCat] = useState('Money');
  const [why, setWhy] = useState('');
  const [fine, setFine] = useState('0');
  const [games, setGames] = useState('1');
  const [saving, setSaving] = useState(false);

  return (
    <Modal onClose={onClose}>
      <h3>Add punishment</h3>
      {players.length === 0 ? (
        <p className="mut">Add a player before recording a punishment.</p>
      ) : (
        <>
          <label>Player</label>
          <select value={p} onChange={(e) => setP(Number(e.target.value))}>
            {players.map((pl) => (
              <option key={pl.id} value={pl.id}>
                {pl.n}
              </option>
            ))}
          </select>
          <label>Category</label>
          <select value={cat} onChange={(e) => setCat(e.target.value)}>
            <option>Money</option>
            <option>Game</option>
            <option>Other</option>
          </select>
          <label>Reason</label>
          <input value={why} onChange={(e) => setWhy(e.target.value)} />
          <label>Fine ($)</label>
          <input
            type="number"
            min="0"
            value={fine}
            onChange={(e) => setFine(e.target.value)}
          />
          <label>Games suspended</label>
          <input
            type="number"
            min="0"
            value={games}
            onChange={(e) => setGames(e.target.value)}
          />
          <button
            className="btn"
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onAdd(
                  p,
                  cat,
                  why.trim() || 'Unspecified',
                  Number(fine) || 0,
                  Number(games) || 0
                );
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? 'Saving...' : 'Save punishment'}
          </button>
        </>
      )}
    </Modal>
  );
}

export function CreateMatchModal({
  onAdd,
  onClose,
}: {
  onAdd: (d: string, t: string) => Promise<void>;
  onClose: () => void;
}) {
  const [d, setD] = useState(new Date().toISOString().slice(0, 10));
  const [t, setT] = useState('Team A vs B');
  const [saving, setSaving] = useState(false);

  return (
    <Modal onClose={onClose}>
      <h3>Create match</h3>
      <label>Date</label>
      <input type="date" value={d} onChange={(e) => setD(e.target.value)} />
      <label>Teams</label>
      <input value={t} onChange={(e) => setT(e.target.value)} />
      <button
        className="btn"
        type="button"
        disabled={saving}
        onClick={async () => {
          if (!t.trim()) return;
          setSaving(true);
          try {
            await onAdd(d || new Date().toISOString().slice(0, 10), t.trim());
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? 'Creating...' : 'Create match'}
      </button>
    </Modal>
  );
}

export function RecordMatchResultModal({
  match,
  onSave,
  onClose,
}: {
  match: MatchItem;
  onSave: (result: string, winner: string) => Promise<void>;
  onClose: () => void;
}) {
  const [result, setResult] = useState(match.r || '');
  const [winner, setWinner] = useState(match.w || '');
  const [saving, setSaving] = useState(false);

  return (
    <Modal onClose={onClose}>
      <h3>Record result · {match.t}</h3>
      <label>Final score</label>
      <input
        placeholder="e.g. 3-2"
        value={result}
        onChange={(e) => setResult(e.target.value)}
      />
      <label>Winner</label>
      <input
        placeholder="e.g. Team A or Draw"
        value={winner}
        onChange={(e) => setWinner(e.target.value)}
      />
      <button
        className="btn"
        type="button"
        disabled={saving}
        onClick={async () => {
          if (!result.trim()) return;
          setSaving(true);
          try {
            await onSave(result.trim(), winner.trim() || 'Draw');
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? 'Saving...' : 'Save result'}
      </button>
    </Modal>
  );
}

export function PreviousGenerationsModal({
  generations,
  onClose,
}: {
  generations: SavedGeneration[];
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose}>
      <h3>Previous generations</h3>
      {generations.length ? (
        generations.map((g, i) => (
          <div key={g.id} className="row">
            Generation {generations.length - i} ({g.createdAt.slice(0, 10)})
            <span className="mut">
              {Object.values(g.teams)
                .map((l) => l.length)
                .join('/')}{' '}
              players
            </span>
          </div>
        ))
      ) : (
        <p className="mut">Nothing saved yet.</p>
      )}
    </Modal>
  );
}

export function PrintReportModal({
  clubName,
  title,
  rows,
  onClose,
}: {
  clubName: string;
  title: string;
  rows: (string | number)[][];
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose}>
      <h3>
        {title} · {clubName}
      </h3>
      <div className="tw">
        <table border={1}>
          <thead>
            <tr>
              {rows[0].map((c, i) => (
                <th key={i}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map((row, rIdx) => (
              <tr key={rIdx}>
                {row.map((c, cIdx) => (
                  <td key={cIdx}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        className="btn sm"
        type="button"
        style={{ marginTop: 10 }}
        onClick={() => window.print()}
      >
        Print / Save as PDF
      </button>
    </Modal>
  );
}

export function ConfirmDeletePlayersModal({
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState('');

  return (
    <Modal onClose={onClose}>
      <h3 style={{ color: 'var(--red)' }}>{title}</h3>
      <p style={{ marginBottom: 14 }}>{message}</p>
      {err ? (
        <p className="dn" style={{ marginBottom: 10 }}>
          {err}
        </p>
      ) : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          className="btn red"
          type="button"
          disabled={deleting}
          onClick={async () => {
            setDeleting(true);
            setErr('');
            try {
              await onConfirm();
            } catch (e) {
              setErr(
                e instanceof Error ? e.message : 'Unable to delete players.'
              );
              setDeleting(false);
            }
          }}
        >
          {deleting ? 'Deleting...' : confirmLabel}
        </button>
        <button
          className="btn ghost"
          type="button"
          disabled={deleting}
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </Modal>
  );
}

export function ConfirmTeamTransferModal({
  player,
  fromTeam,
  toTeam,
  onConfirm,
  onCancel,
}: {
  player: AssignedTeamPlayer;
  fromTeam: TeamKey;
  toTeam: TeamKey;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  return (
    <Modal
      onClose={() => {
        if (!saving) onCancel();
      }}
    >
      <h3>Confirm team change</h3>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: 12,
          borderRadius: 14,
          background: 'var(--bg2)',
          border: '1px solid var(--b)',
          marginBottom: 14,
        }}
      >
        <Avatar player={player} />
        <div>
          <b style={{ display: 'block', fontSize: 15 }}>{player.n}</b>
          <span className="mut">{player.pos}</span>
        </div>
      </div>

      <p style={{ marginBottom: 14, lineHeight: 1.5 }}>
        Move <b>{player.n}</b> from <b>Team {fromTeam}</b> to{' '}
        <b>Team {toTeam}</b>?
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          gap: 8,
          alignItems: 'center',
          textAlign: 'center',
          marginBottom: 16,
          padding: '10px 12px',
          borderRadius: 12,
          background: 'var(--bg2)',
          border: '1px solid var(--b)',
        }}
      >
        <div>
          <span className="mut" style={{ display: 'block' }}>
            Original team
          </span>
          <b>Team {fromTeam}</b>
        </div>
        <span style={{ color: 'var(--g)', fontWeight: 700, fontSize: 18 }}>
          →
        </span>
        <div>
          <span className="mut" style={{ display: 'block' }}>
            Destination team
          </span>
          <b style={{ color: 'var(--g)' }}>Team {toTeam}</b>
        </div>
      </div>

      {err ? (
        <p className="dn" style={{ marginBottom: 12 }}>
          {err}
        </p>
      ) : null}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          className="btn"
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            setErr('');
            try {
              await onConfirm();
            } catch (e) {
              setErr(
                e instanceof Error ? e.message : 'Unable to save team change.'
              );
              setSaving(false);
            }
          }}
        >
          {saving ? 'Saving...' : 'Confirm Change'}
        </button>
        <button
          className="btn ghost"
          type="button"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </Modal>
  );
}

export function ConfirmTeamSwapModal({
  playerA,
  teamA,
  playerB,
  teamB,
  onConfirm,
  onCancel,
}: {
  playerA: AssignedTeamPlayer;
  teamA: TeamKey;
  playerB: AssignedTeamPlayer;
  teamB: TeamKey;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  return (
    <Modal
      onClose={() => {
        if (!saving) onCancel();
      }}
    >
      <h3>Confirm player swap</h3>
      <p style={{ marginBottom: 14, lineHeight: 1.5 }}>
        <b>{playerA.n}</b> (Team {teamA}) and <b>{playerB.n}</b> (Team {teamB})
        will exchange teams simultaneously. Both players keep their original positions.
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          gap: 8,
          alignItems: 'center',
          marginBottom: 16,
          padding: 12,
          borderRadius: 14,
          background: 'var(--bg2)',
          border: '1px solid var(--b)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 4 }}>
          <Avatar player={playerA} />
          <b style={{ fontSize: 13 }}>{playerA.n}</b>
          <span className="mut">{playerA.pos}</span>
          <span className="mut" style={{ fontSize: 11 }}>
            Original: Team {teamA} · Destination: Team {teamB}
          </span>
          <span className="pill n">Team {teamA} → Team {teamB}</span>
        </div>

        <span style={{ color: 'var(--g)', fontWeight: 700, fontSize: 20 }}>
          ⇄
        </span>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 4 }}>
          <Avatar player={playerB} />
          <b style={{ fontSize: 13 }}>{playerB.n}</b>
          <span className="mut">{playerB.pos}</span>
          <span className="mut" style={{ fontSize: 11 }}>
            Original: Team {teamB} · Destination: Team {teamA}
          </span>
          <span className="pill n">Team {teamB} → Team {teamA}</span>
        </div>
      </div>

      {err ? (
        <p className="dn" style={{ marginBottom: 12 }}>
          {err}
        </p>
      ) : null}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          className="btn"
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            setErr('');
            try {
              await onConfirm();
            } catch (e) {
              setErr(
                e instanceof Error ? e.message : 'Unable to save player swap.'
              );
              setSaving(false);
            }
          }}
        >
          {saving ? 'Swapping...' : 'Confirm Swap'}
        </button>
        <button
          className="btn ghost"
          type="button"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </Modal>
  );
}
