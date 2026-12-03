import React, { useRef, useState } from 'react';
import {
  exportTeamImage,
  getBoxName,
  getGeneratorParticipants,
  getPlayerSessionCode,
  POS,
} from '../data';
import { validateParticipantsForGeneration } from '../teamRules';
import type {
  AnyPlayer,
  AssignedTeamPlayer,
  ClubData,
  ComparisonBox,
  GeneratedTeams,
  Position,
  TeamKey,
} from '../types';
import { Avatar } from './SharedUI';

function PitchView({ list }: { list: AssignedTeamPlayer[] }) {
  const rows: Record<string, number> = {
    Striker: 12,
    Midfielder: 42,
    Defender: 75,
  };
  let c = 0;

  return (
    <div className="pitch">
      {POS.map((pos) => {
        const g = list.filter((p) => p.pos === pos);
        return g.map((p, i) => {
          const delay = c++ * 0.08;
          return (
            <div
              key={p.id}
              className="pl"
              style={{
                left: `${((i + 1) / (g.length + 1)) * 100}%`,
                top: `${rows[pos]}%`,
                animationDelay: `${delay}s`,
              }}
            >
              {list[0] === p ? <span className="cap">C</span> : null}
              <Avatar player={p} />
              <b>{p.n.split(' ')[0]}</b>
            </div>
          );
        });
      })}
    </div>
  );
}

export function TeamGeneratorPage({
  club,
  sessionDate,
  selectedChipId,
  teams,
  gv,
  generating,
  generationErrors,
  onSelectChip,
  onMoveChip,
  onCreateBox,
  onRenameBox,
  onDeleteBox,
  onToggleBackup,
  onOpenAddBackup,
  onGenerate,
  onChangeGv,
  onChangeCaptain,
  onSaveGeneration,
  onOpenHistory,
  onToast,
}: {
  club: ClubData;
  sessionDate: string;
  selectedChipId: number | null;
  teams: GeneratedTeams | null;
  gv: 'pitch' | 'list';
  generating: boolean;
  generationErrors: string[];
  onSelectChip: (id: number | null) => void;
  onMoveChip: (boxId: string | 'abs') => Promise<void>;
  onCreateBox: (name: string, pos: Position) => Promise<void>;
  onRenameBox: (boxId: string, name: string, pos: Position) => Promise<void>;
  onDeleteBox: (boxId: string) => Promise<void>;
  onToggleBackup: (id: number, nextInc: boolean) => Promise<void>;
  onOpenAddBackup: () => void;
  onGenerate: () => Promise<boolean>;
  onChangeGv: (gv: 'pitch' | 'list') => void;
  onChangeCaptain: (team: TeamKey, playerIdx: number) => void;
  onSaveGeneration: () => Promise<void>;
  onOpenHistory: () => void;
  onToast: (msg: string) => void;
}) {
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [newBoxName, setNewBoxName] = useState('');
  const [newBoxPos, setNewBoxPos] = useState<Position>('Defender');
  const [creatingBox, setCreatingBox] = useState(false);
  const [boxActionErr, setBoxActionErr] = useState('');

  const [editingBoxId, setEditingBoxId] = useState<string | null>(null);
  const [editBoxName, setEditBoxName] = useState('');
  const [editBoxPos, setEditBoxPos] = useState<Position>('Defender');
  const [savingBoxId, setSavingBoxId] = useState<string | null>(null);

  const resRef = useRef<HTMLDivElement | null>(null);

  const pt = getGeneratorParticipants(club, sessionDate);
  const n = pt.length;
  const validation = validateParticipantsForGeneration(pt, club.comparisonBoxes);

  const absentPlayers = club.players.filter((p) => {
    const code = getPlayerSessionCode(club, p.id, sessionDate);
    return code === 'A' || code === 'E';
  });
  const activeRegular = club.players.filter((p) => {
    const code = getPlayerSessionCode(club, p.id, sessionDate);
    return code !== 'A' && code !== 'E';
  });
  const activeBackups = club.backups.filter((bk) => bk.inc);
  const participatingAll: AnyPlayer[] = [...activeRegular, ...activeBackups];

  const boxIdSet = new Set(club.comparisonBoxes.map((b) => b.id));
  const unassignedParticipants = participatingAll.filter(
    (p) => !p.boxId || !boxIdSet.has(p.boxId)
  );
  const mismatchedParticipants = validation.mismatchedPlayers;

  const summary = [
    ['Regular', club.players.length],
    ['Absent', absentPlayers.length],
    ['Backups chosen', activeBackups.length],
    ['Participants', n],
    ['Required boxes', n > 0 && n % 3 === 0 ? n / 3 : '–'],
    ['Ready boxes', `${validation.readyBoxCount}/${validation.requiredBoxCount || club.comparisonBoxes.length}`],
    ['Team size', validation.teamSize ?? '–'],
  ];

  const handleCreateBoxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newBoxName.trim();
    if (!trimmed) {
      setBoxActionErr('Enter a comparison box name.');
      return;
    }
    setBoxActionErr('');
    setCreatingBox(true);
    try {
      await onCreateBox(trimmed, newBoxPos);
      setNewBoxName('');
      onToast(`Created box "${trimmed}"`);
    } catch (err) {
      setBoxActionErr(err instanceof Error ? err.message : 'Unable to create box.');
    } finally {
      setCreatingBox(false);
    }
  };

  const startEditBox = (b: ComparisonBox) => {
    setEditingBoxId(b.id);
    setEditBoxName(b.name);
    setEditBoxPos(b.pos);
    setBoxActionErr('');
  };

  const handleSaveEditBox = async (boxId: string) => {
    const trimmed = editBoxName.trim();
    if (!trimmed) {
      setBoxActionErr('Box name cannot be empty.');
      return;
    }
    setSavingBoxId(boxId);
    setBoxActionErr('');
    try {
      await onRenameBox(boxId, trimmed, editBoxPos);
      setEditingBoxId(null);
      onToast(`Updated box "${trimmed}"`);
    } catch (err) {
      setBoxActionErr(err instanceof Error ? err.message : 'Unable to update box.');
    } finally {
      setSavingBoxId(null);
    }
  };

  const handleDeleteBoxClick = async (b: ComparisonBox) => {
    setBoxActionErr('');
    setSavingBoxId(b.id);
    try {
      await onDeleteBox(b.id);
      if (editingBoxId === b.id) setEditingBoxId(null);
      onToast(`Deleted box "${b.name}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete box.';
      setBoxActionErr(msg);
      onToast(msg);
    } finally {
      setSavingBoxId(null);
    }
  };

  const handleGenerateClick = async () => {
    const success = await onGenerate();
    if (!success) {
      onToast('Cannot generate: fix comparison box assignments.');
      return;
    }
    onToast('Fair teams generated');
    setTimeout(() => {
      resRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 30);
  };

  const handleCopyWhatsApp = () => {
    if (!teams) return;
    const text = (Object.entries(teams) as [TeamKey, AssignedTeamPlayer[]][])
      .map(
        ([k, L]) =>
          `*TEAM ${k}*\nCaptain: ${L[0]?.n || ''}\n` +
          L.map((p, i) => `${i + 1}. ${p.n} — ${p.pos}`).join('\n')
      )
      .join('\n\n');
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(
        () => onToast('Copied for WhatsApp'),
        () => onToast('Copy blocked by browser')
      );
    } else {
      onToast('Copy blocked by browser');
    }
  };

  const teamKeys = teams ? (Object.keys(teams) as TeamKey[]) : [];
  const allErrors = generationErrors.length > 0 ? generationErrors : validation.errors;

  return (
    <>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        {summary.map(([label, val]) => (
          <div key={String(label)} className="card">
            <span className="mut">{label}</span>
            <div className="big-n">{val}</div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <div>
            <h3 style={{ marginBottom: 4 }}>
              Dynamic comparison boxes · {club.comparisonBoxes.length} box(es)
            </h3>
            <p className="mut">
              Drag players between boxes, or tap a player then tap a box title. Every active box needs exactly 3 players (1 goes to each team).
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleCreateBoxSubmit(e)}
          style={{
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: 14,
            padding: 12,
            borderRadius: 12,
            background: 'var(--bg2)',
            border: '1px solid var(--b)',
          }}
        >
          <select
            value={newBoxPos}
            onChange={(e) => setNewBoxPos(e.target.value as Position)}
            style={{ width: 'auto', margin: 0, minWidth: 140 }}
          >
            {POS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <input
            placeholder="New box name (e.g. Defender 4)"
            value={newBoxName}
            onChange={(e) => setNewBoxName(e.target.value)}
            style={{ flex: 1, margin: 0, minWidth: 180 }}
          />
          <button className="btn sm" type="submit" disabled={creatingBox}>
            {creatingBox ? 'Creating...' : '+ Add box'}
          </button>
        </form>

        {boxActionErr ? (
          <p className="dn" style={{ marginBottom: 12 }}>
            {boxActionErr}
          </p>
        ) : null}

        {unassignedParticipants.length > 0 ? (
          <div style={{ marginBottom: 16 }}>
            <b style={{ display: 'block', marginBottom: 6 }}>
              Unassigned participants{' '}
              <span className="pill a">{unassignedParticipants.length}</span>
            </b>
            <div className="box" style={{ borderColor: 'var(--amb)', minHeight: 72 }}>
              {unassignedParticipants.map((p) => (
                <span
                  key={p.id}
                  className={`chip ${selectedChipId === p.id ? 'sel' : ''}`}
                  draggable
                  onDragStart={() => onSelectChip(p.id)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectChip(selectedChipId === p.id ? null : p.id);
                  }}
                >
                  <Avatar player={p} />
                  {p.n} ({p.pos.slice(0, 3)})
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {mismatchedParticipants.length > 0 ? (
          <div style={{ marginBottom: 16 }}>
            <p className="dn">
              Position mismatch:{' '}
              {mismatchedParticipants
                .map((m) => `${m.player.n} (${m.player.pos}) is in ${m.box.name} (${m.box.pos})`)
                .join(', ')}
              . Move them or update their position before generating.
            </p>
          </div>
        ) : null}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {POS.map((pos) => {
            const posBoxes = club.comparisonBoxes.filter((b) => b.pos === pos);
            const posPlayerCount = participatingAll.filter((p) =>
              posBoxes.some((b) => b.id === p.boxId)
            ).length;

            return (
              <div key={pos}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 8,
                  }}
                >
                  <b>
                    {pos}s · {posBoxes.length} box(es)
                  </b>
                  <span className="mut">{posPlayerCount} participating player(s)</span>
                </div>

                {posBoxes.length === 0 ? (
                  <p className="mut">No {pos.toLowerCase()} comparison boxes yet.</p>
                ) : (
                  <div className="grid g3">
                    {posBoxes.map((b) => {
                      const members = participatingAll.filter((p) => p.boxId === b.id);
                      const info = validation.boxInfos.find((x) => x.box.id === b.id);
                      const statusCls =
                        info?.status === 'ready'
                          ? ''
                          : info?.status === 'over'
                          ? 'r'
                          : info?.status === 'under'
                          ? 'a'
                          : 'n';
                      const isEditing = editingBoxId === b.id;

                      return (
                        <div key={b.id}>
                          {isEditing ? (
                            <div
                              style={{
                                display: 'flex',
                                gap: 6,
                                flexWrap: 'wrap',
                                marginBottom: 6,
                                alignItems: 'center',
                              }}
                            >
                              <input
                                value={editBoxName}
                                onChange={(e) => setEditBoxName(e.target.value)}
                                style={{ flex: 1, margin: 0, padding: '6px 9px', minWidth: 110 }}
                              />
                              <select
                                value={editBoxPos}
                                onChange={(e) => setEditBoxPos(e.target.value as Position)}
                                style={{ width: 'auto', margin: 0, padding: '6px 9px' }}
                              >
                                {POS.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                              <button
                                className="btn sm"
                                type="button"
                                disabled={savingBoxId === b.id}
                                onClick={() => void handleSaveEditBox(b.id)}
                              >
                                Save
                              </button>
                              <button
                                className="btn ghost sm"
                                type="button"
                                onClick={() => setEditingBoxId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 6,
                                marginBottom: 6,
                              }}
                            >
                              <b
                                style={{ cursor: 'pointer', flex: 1 }}
                                onClick={() => void onMoveChip(b.id)}
                                title="Tap to move selected player into this box"
                              >
                                {b.name}{' '}
                                <span className={`pill ${statusCls}`}>
                                  {info?.message || `${members.length}/3`}
                                </span>
                              </b>
                              <button
                                className="btn ghost sm"
                                type="button"
                                title="Rename or edit box"
                                onClick={() => startEditBox(b)}
                              >
                                ✎
                              </button>
                              <button
                                className="btn ghost sm"
                                type="button"
                                title="Delete empty box"
                                disabled={savingBoxId === b.id}
                                onClick={() => void handleDeleteBoxClick(b)}
                              >
                                ✕
                              </button>
                            </div>
                          )}

                          <div
                            className={`box ${dragOver === b.id ? 'ov' : ''}`}
                            style={{
                              borderColor:
                                info?.status === 'ready'
                                  ? 'var(--g2)'
                                  : info?.status === 'over'
                                  ? 'var(--red)'
                                  : info?.status === 'under'
                                  ? 'var(--amb)'
                                  : undefined,
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDragOver(b.id);
                            }}
                            onDragLeave={() => setDragOver(null)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDragOver(null);
                              void onMoveChip(b.id);
                            }}
                          >
                            {members.length ? (
                              members.map((p) => (
                                <span
                                  key={p.id}
                                  className={`chip ${selectedChipId === p.id ? 'sel' : ''}`}
                                  draggable
                                  onDragStart={() => onSelectChip(p.id)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectChip(selectedChipId === p.id ? null : p.id);
                                  }}
                                >
                                  <Avatar player={p} />
                                  {p.n}
                                </span>
                              ))
                            ) : (
                              <span className="mut">Drop or tap players here</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 16 }}>
          <b
            style={{ cursor: 'pointer' }}
            onClick={() => void onMoveChip('abs')}
          >
            Absent box <span className="pill r">{absentPlayers.length}</span>
          </b>
          <div
            className={`box ${dragOver === 'abs' ? 'ov' : ''}`}
            style={{ borderColor: 'var(--red)', marginTop: 6 }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver('abs');
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(null);
              void onMoveChip('abs');
            }}
          >
            {absentPlayers.length ? (
              absentPlayers.map((p) => (
                <span
                  key={p.id}
                  className={`chip ${selectedChipId === p.id ? 'sel' : ''}`}
                  draggable
                  onDragStart={() => onSelectChip(p.id)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectChip(selectedChipId === p.id ? null : p.id);
                  }}
                >
                  <Avatar player={p} />
                  {p.n}
                </span>
              ))
            ) : (
              <span className="mut">
                Drop absent players here, then pick backups below.
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>
          Backup players · pick manually, nobody is replaced automatically{' '}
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
              <button
                className={`btn ${b.inc ? '' : 'ghost'} sm`}
                type="button"
                onClick={() => void onToggleBackup(b.id, !b.inc)}
              >
                {b.inc ? 'Selected' : 'Select'}
              </button>
            </div>
          ))
        ) : (
          <p className="mut">No backup players added yet.</p>
        )}
      </div>

      <div
        className="card"
        style={{
          marginBottom: 14,
          borderColor: validation.valid && generationErrors.length === 0 ? 'var(--g2)' : 'var(--red)',
        }}
      >
        <h3>
          Generation readiness{' '}
          <span className={`pill ${validation.valid && generationErrors.length === 0 ? '' : 'r'}`}>
            {validation.valid && generationErrors.length === 0 ? 'Ready' : 'Action required'}
          </span>
        </h3>
        {validation.valid && generationErrors.length === 0 ? (
          <p className="up">
            All {validation.activeBoxCount} active comparison boxes contain 3 players ({n} total → 3 teams of {validation.teamSize}, max 1 player per box per team).
          </p>
        ) : (
          <ul style={{ paddingLeft: 18, margin: 0 }}>
            {allErrors.map((err, i) => (
              <li key={i} className="dn" style={{ marginBottom: 4 }}>
                {err}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div style={{ textAlign: 'center', margin: '20px 0' }}>
        <button
          className="btn gen"
          type="button"
          disabled={generating}
          onClick={() => void handleGenerateClick()}
        >
          {generating ? 'GENERATING...' : 'GENERATE FAIR TEAMS'}
        </button>
        <p className="mut" style={{ marginTop: 10 }}>
          {validation.valid
            ? `${n} participants · ${validation.activeBoxCount} comparison boxes → 3 teams of ${validation.teamSize}`
            : 'Fix the comparison box validation items above before generating teams.'}
        </p>
      </div>

      <div ref={resRef}>
        {teams ? (
          <>
            <div className="tabs">
              <button
                type="button"
                className={gv === 'pitch' ? 'on' : ''}
                onClick={() => onChangeGv('pitch')}
              >
                Pitch lineup
              </button>
              <button
                type="button"
                className={gv === 'list' ? 'on' : ''}
                onClick={() => onChangeGv('list')}
              >
                Long list
              </button>
            </div>{' '}
            <button
              className="btn sm"
              type="button"
              onClick={() => void onSaveGeneration()}
            >
              Save generation
            </button>{' '}
            <button
              className="btn ghost sm"
              type="button"
              onClick={handleCopyWhatsApp}
            >
              Copy WhatsApp text
            </button>{' '}
            <button
              className="btn ghost sm"
              type="button"
              onClick={() =>
                exportTeamImage(club.name, teams, ['A', 'B', 'C'], gv)
              }
            >
              Image: all teams
            </button>{' '}
            <button
              className="btn ghost sm"
              type="button"
              onClick={() =>
                exportTeamImage(club.name, teams, ['A', 'B', 'C'], 'pitch')
              }
            >
              Pitch image
            </button>
            <div style={{ marginTop: 8 }}>
              {teamKeys.map((t) => (
                <button
                  key={t}
                  className="btn ghost sm"
                  type="button"
                  style={{ marginRight: 6 }}
                  onClick={() => exportTeamImage(club.name, teams, [t], gv)}
                >
                  Image: Team {t}
                </button>
              ))}{' '}
              <button
                className="btn ghost sm"
                type="button"
                onClick={onOpenHistory}
              >
                History ({club.generations.length})
              </button>
            </div>

            <div className="grid g3" style={{ marginTop: 12 }}>
              {teamKeys.map((t, idx) => {
                const list = teams[t];
                return (
                  <div
                    key={t}
                    className="card"
                    style={{ animation: `pg .6s ${idx * 0.25}s both` }}
                  >
                    <h3>
                      Team {t} ({list.length}) · captain:{' '}
                      <select
                        value={0}
                        style={{ width: 'auto', margin: 0, padding: 3 }}
                        onChange={(e) =>
                          onChangeCaptain(t, Number(e.target.value))
                        }
                      >
                        {list.map((p, i) => (
                          <option key={p.id} value={i}>
                            {p.n}
                          </option>
                        ))}
                      </select>
                    </h3>
                    {gv === 'pitch' ? (
                      <PitchView list={list} />
                    ) : (
                      list.map((p, i) => (
                        <div
                          key={p.id}
                          className="row"
                          style={{ animation: `pg .4s ${i * 0.06}s both` }}
                        >
                          {i + 1}. {p.n}
                          <span className="mut" style={{ marginLeft: 'auto' }}>
                            {p.pos} · {p.boxName || getBoxName(club.comparisonBoxes, p.boxId)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
