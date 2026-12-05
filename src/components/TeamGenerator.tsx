import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  exportTeamImage,
  formatSimpleTeamListText,
  formatWhatsAppTeamsMessage,
  getBoxName,
  getGeneratorParticipants,
  getPlayerSessionCode,
  POS,
} from '../data';
import { TEAM_KEYS, validateParticipantsForGeneration } from '../teamRules';
import type {
  AnyPlayer,
  AssignedTeamPlayer,
  ClubData,
  ComparisonBox,
  GeneratedTeams,
  Position,
  TeamKey,
} from '../types';
import { ConfirmTeamSwapModal, ConfirmTeamTransferModal } from './Modals';
import { Avatar } from './SharedUI';

interface Point {
  x: number;
  y: number;
}

interface ActiveSwapFlight {
  key: number;
  playerA: AssignedTeamPlayer;
  teamA: TeamKey;
  playerB: AssignedTeamPlayer;
  teamB: TeamKey;
  fromDocA: Point | null;
  fromDocB: Point | null;
}

function readPitchPlayerCenterDoc(team: TeamKey, playerId: number): Point | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLElement>(
    `[data-pitch-team="${team}"][data-pitch-player-id="${playerId}"]`
  );
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2 + window.scrollX,
    y: rect.top + rect.height / 2 + window.scrollY,
  };
}

function SwapFlightOverlay({
  flight,
  onComplete,
}: {
  flight: ActiveSwapFlight;
  onComplete: () => void;
}) {
  const cardARef = useRef<HTMLDivElement | null>(null);
  const cardBRef = useRef<HTMLDivElement | null>(null);
  const glowPathARef = useRef<SVGPathElement | null>(null);
  const trailPathARef = useRef<SVGPathElement | null>(null);
  const glowPathBRef = useRef<SVGPathElement | null>(null);
  const trailPathBRef = useRef<SVGPathElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useLayoutEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const toDocA = readPitchPlayerCenterDoc(flight.teamB, flight.playerA.id);
    const toDocB = readPitchPlayerCenterDoc(flight.teamA, flight.playerB.id);

    if (prefersReducedMotion || !flight.fromDocA || !flight.fromDocB || !toDocA || !toDocB) {
      const timer = window.setTimeout(() => onCompleteRef.current(), prefersReducedMotion ? 160 : 0);
      return () => window.clearTimeout(timer);
    }

    const startScrollX = window.scrollX;
    const startScrollY = window.scrollY;
    const viewH = window.visualViewport?.height || window.innerHeight;
    const clampVisY = (docY: number) => {
      const vy = docY - startScrollY;
      return Math.max(-72, Math.min(viewH + 72, vy)) + startScrollY;
    };

    const startA: Point = { x: flight.fromDocA.x, y: clampVisY(flight.fromDocA.y) };
    const endA: Point = { x: toDocA.x, y: clampVisY(toDocA.y) };
    const startB: Point = { x: flight.fromDocB.x, y: clampVisY(flight.fromDocB.y) };
    const endB: Point = { x: toDocB.x, y: clampVisY(toDocB.y) };

    const buildCurve = (from: Point, to: Point) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const arc = Math.min(90, Math.max(32, dist * 0.2));
      const nx = -dy / dist;
      const ny = dx / dist;
      return {
        x0: from.x,
        y0: from.y,
        cx: (from.x + to.x) / 2 + nx * arc,
        cy: (from.y + to.y) / 2 + ny * arc,
        x2: to.x,
        y2: to.y,
      };
    };

    const curveA = buildCurve(startA, endA);
    const curveB = buildCurve(startB, endB);

    const formatPath = (c: ReturnType<typeof buildCurve>, sx: number, sy: number) =>
      `M ${c.x0 - sx} ${c.y0 - sy} Q ${c.cx - sx} ${c.cy - sy} ${c.x2 - sx} ${c.y2 - sy}`;

    const dA = formatPath(curveA, startScrollX, startScrollY);
    const dB = formatPath(curveB, startScrollX, startScrollY);

    [glowPathARef.current, trailPathARef.current].forEach((p) => {
      if (p) p.setAttribute('d', dA);
    });
    [glowPathBRef.current, trailPathBRef.current].forEach((p) => {
      if (p) p.setAttribute('d', dB);
    });

    const lenA = trailPathARef.current?.getTotalLength?.() || 1;
    const lenB = trailPathBRef.current?.getTotalLength?.() || 1;
    if (glowPathARef.current) {
      glowPathARef.current.style.strokeDasharray = `${lenA}`;
      glowPathARef.current.style.strokeDashoffset = `${lenA}`;
    }
    if (trailPathARef.current) {
      trailPathARef.current.style.strokeDasharray = `${lenA}`;
      trailPathARef.current.style.strokeDashoffset = `${lenA}`;
    }
    if (glowPathBRef.current) {
      glowPathBRef.current.style.strokeDasharray = `${lenB}`;
      glowPathBRef.current.style.strokeDashoffset = `${lenB}`;
    }
    if (trailPathBRef.current) {
      trailPathBRef.current.style.strokeDasharray = `${lenB}`;
      trailPathBRef.current.style.strokeDashoffset = `${lenB}`;
    }

    const evalCurve = (c: ReturnType<typeof buildCurve>, e: number): Point => {
      const inv = 1 - e;
      return {
        x: inv * inv * c.x0 + 2 * inv * e * c.cx + e * e * c.x2,
        y: inv * inv * c.y0 + 2 * inv * e * c.cy + e * e * c.y2,
      };
    };

    const durationMs = 760;
    const t0 = performance.now();
    let rafId = 0;
    let finished = false;

    const placeCards = (e: number) => {
      const curScrollX = window.scrollX;
      const curScrollY = window.scrollY;
      const pA = evalCurve(curveA, e);
      const pB = evalCurve(curveB, e);
      const scale = 1 + 0.16 * Math.sin(e * Math.PI);

      if (cardARef.current) {
        cardARef.current.style.transform = `translate3d(${pA.x - curScrollX}px, ${
          pA.y - curScrollY
        }px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      }
      if (cardBRef.current) {
        cardBRef.current.style.transform = `translate3d(${pB.x - curScrollX}px, ${
          pB.y - curScrollY
        }px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      }

      if (curScrollX !== startScrollX || curScrollY !== startScrollY) {
        const nextDA = formatPath(curveA, curScrollX, curScrollY);
        const nextDB = formatPath(curveB, curScrollX, curScrollY);
        [glowPathARef.current, trailPathARef.current].forEach((p) => {
          if (p) p.setAttribute('d', nextDA);
        });
        [glowPathBRef.current, trailPathBRef.current].forEach((p) => {
          if (p) p.setAttribute('d', nextDB);
        });
      }

      if (glowPathARef.current) {
        glowPathARef.current.style.strokeDashoffset = `${lenA * (1 - e)}`;
      }
      if (trailPathARef.current) {
        trailPathARef.current.style.strokeDashoffset = `${lenA * (1 - e)}`;
      }
      if (glowPathBRef.current) {
        glowPathBRef.current.style.strokeDashoffset = `${lenB * (1 - e)}`;
      }
      if (trailPathBRef.current) {
        trailPathBRef.current.style.strokeDashoffset = `${lenB * (1 - e)}`;
      }
    };

    placeCards(0);

    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / durationMs);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      placeCards(eased);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        finished = true;
        onCompleteRef.current();
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (!finished) window.cancelAnimationFrame(rafId);
    };
  }, [flight]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="swap-flight-overlay" data-testid="swap-flight-overlay" aria-hidden="true">
      <svg className="swap-trail-svg">
        <path
          ref={glowPathARef}
          fill="none"
          stroke="#25D366"
          strokeOpacity="0.32"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          ref={trailPathARef}
          fill="none"
          stroke="#6ee7b7"
          strokeOpacity="0.92"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          ref={glowPathBRef}
          fill="none"
          stroke="#f59e0b"
          strokeOpacity="0.28"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          ref={trailPathBRef}
          fill="none"
          stroke="#fcd34d"
          strokeOpacity="0.92"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>

      <div ref={cardARef} className="pl-swap-flying" data-testid="swap-flying-a">
        <span className="swap-badge">⇄</span>
        <Avatar player={flight.playerA} />
        <b>{flight.playerA.n}</b>
        <span className="pl-pos">{flight.playerA.pos}</span>
      </div>

      <div ref={cardBRef} className="pl-swap-flying variant-b" data-testid="swap-flying-b">
        <span className="swap-badge">⇄</span>
        <Avatar player={flight.playerB} />
        <b>{flight.playerB.n}</b>
        <span className="pl-pos">{flight.playerB.pos}</span>
      </div>
    </div>,
    document.body
  );
}

function PitchView({
  teamKey,
  list,
  captainId,
  draggingPlayerId,
  pendingPlayerIds,
  selectedSwapPlayerIds,
  hiddenSwapPlayerIds,
  landedSwapPlayerIds,
  swapTargetPlayerId,
  onPlayerPointerDown,
  onPlayerLostCapture,
}: {
  teamKey: TeamKey;
  list: AssignedTeamPlayer[];
  captainId: number | null;
  draggingPlayerId: number | null;
  pendingPlayerIds: number[];
  selectedSwapPlayerIds: number[];
  hiddenSwapPlayerIds: number[];
  landedSwapPlayerIds: number[];
  swapTargetPlayerId: number | null;
  onPlayerPointerDown: (
    e: React.PointerEvent<HTMLDivElement>,
    player: AssignedTeamPlayer,
    fromTeam: TeamKey
  ) => void;
  onPlayerLostCapture: (e: React.PointerEvent<HTMLDivElement>) => void;
}) {
  const rows: Record<Position, number> = {
    Striker: 16,
    Midfielder: 48,
    Defender: 80,
  };
  let c = 0;

  return (
    <div className="pitch">
      <div className="pitch-circle" />
      <div className="pitch-box-top" />
      <div className="pitch-box-bot" />
      {POS.map((pos) => {
        const g = list.filter((p) => p.pos === pos);
        const topCount = g.length > 4 ? Math.ceil(g.length / 2) : g.length;

        return g.map((p, i) => {
          const delay = c++ * 0.06;
          const isSecondRow = g.length > 4 && i >= topCount;
          const rowLength = isSecondRow ? g.length - topCount : topCount;
          const rowIndex = isSecondRow ? i - topCount : i;
          const topPct =
            g.length > 4
              ? isSecondRow
                ? rows[pos] + 8.5
                : rows[pos] - 8.5
              : rows[pos];
          const isDragging = draggingPlayerId === p.id;
          const isPending = pendingPlayerIds.includes(p.id);
          const isSwapSelected = selectedSwapPlayerIds.includes(p.id);
          const isSwapHidden = hiddenSwapPlayerIds.includes(p.id);
          const isSwapLanded = landedSwapPlayerIds.includes(p.id);
          const isSwapTarget = swapTargetPlayerId === p.id;

          return (
            <div
              key={p.id}
              data-pitch-player-id={p.id}
              data-pitch-team={teamKey}
              draggable={false}
              className={`pl ${isDragging ? 'dragging-src' : ''} ${
                isPending ? 'pl-pending' : ''
              } ${isSwapTarget ? 'pl-swap-target' : ''} ${
                isSwapSelected ? 'pl-swap-selected' : ''
              } ${isSwapHidden ? 'pl-swapping-hidden' : ''} ${
                isSwapLanded ? 'pl-swap-landed' : ''
              }`}
              style={{
                left: `${((rowIndex + 1) / (rowLength + 1)) * 100}%`,
                top: `${topPct}%`,
                animationDelay: `${delay}s`,
              }}
              title={`${p.n} (${p.pos}) · Drag onto a player in another team to swap, or onto open pitch to move`}
              onDragStart={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => onPlayerPointerDown(e, p, teamKey)}
              onLostPointerCapture={onPlayerLostCapture}
            >
              {isSwapSelected ? <span className="swap-badge">⇄</span> : null}
              {captainId === p.id ? <span className="cap">C</span> : null}
              <Avatar player={p} />
              <b>{p.n}</b>
              <span className="pl-pos">{p.pos}</span>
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
  onConfirmTeamTransfer,
  onConfirmTeamSwap,
  onChangeCaptain,
  onOpenHistory,
  onToast,
}: {
  club: ClubData;
  sessionDate: string;
  selectedChipId: number | null;
  teams: GeneratedTeams | null;
  generating: boolean;
  generationErrors: string[];
  onSelectChip: (id: number | null) => void;
  onMoveChip: (boxId: string | 'abs', playerId?: number) => Promise<void>;
  onCreateBox: (name: string, pos: Position) => Promise<void>;
  onRenameBox: (boxId: string, name: string, pos: Position) => Promise<void>;
  onDeleteBox: (boxId: string) => Promise<void>;
  onToggleBackup: (id: number, nextInc: boolean) => Promise<void>;
  onOpenAddBackup: () => void;
  onGenerate: () => Promise<boolean>;
  onConfirmTeamTransfer: (
    playerId: number,
    fromTeam: TeamKey,
    toTeam: TeamKey
  ) => Promise<void>;
  onConfirmTeamSwap: (
    playerAId: number,
    teamA: TeamKey,
    playerBId: number,
    teamB: TeamKey
  ) => Promise<void>;
  onChangeCaptain: (team: TeamKey, playerIdx: number) => void;
  onOpenHistory: () => void;
  onToast: (msg: string) => void;
}) {
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [activeDrag, setActiveDrag] = useState<{
    player: AnyPlayer;
    x: number;
    y: number;
    isTouch: boolean;
  } | null>(null);
  const [pitchDragOver, setPitchDragOver] = useState<TeamKey | null>(null);
  const [hoverSwapPlayerId, setHoverSwapPlayerId] = useState<number | null>(null);
  const [activePitchDrag, setActivePitchDrag] = useState<{
    player: AssignedTeamPlayer;
    x: number;
    y: number;
    isTouch: boolean;
  } | null>(null);
  const [pendingTransfer, setPendingTransfer] = useState<{
    player: AssignedTeamPlayer;
    fromTeam: TeamKey;
    toTeam: TeamKey;
  } | null>(null);
  const [pendingSwap, setPendingSwap] = useState<{
    playerA: AssignedTeamPlayer;
    teamA: TeamKey;
    playerB: AssignedTeamPlayer;
    teamB: TeamKey;
  } | null>(null);
  const [swapFlight, setSwapFlight] = useState<ActiveSwapFlight | null>(null);
  const [landedSwapIds, setLandedSwapIds] = useState<number[]>([]);
  const [newBoxName, setNewBoxName] = useState('');
  const [newBoxPos, setNewBoxPos] = useState<Position>('Defender');
  const [creatingBox, setCreatingBox] = useState(false);
  const [boxActionErr, setBoxActionErr] = useState('');

  const [editingBoxId, setEditingBoxId] = useState<string | null>(null);
  const [editBoxName, setEditBoxName] = useState('');
  const [editBoxPos, setEditBoxPos] = useState<Position>('Defender');
  const [savingBoxId, setSavingBoxId] = useState<string | null>(null);

  const resRef = useRef<HTMLDivElement | null>(null);
  const boxesContainerRef = useRef<HTMLDivElement | null>(null);
  const pitchesContainerRef = useRef<HTMLDivElement | null>(null);
  const ghostRef = useRef<HTMLSpanElement | null>(null);
  const pitchGhostRef = useRef<HTMLDivElement | null>(null);
  const landedTimerRef = useRef<number | null>(null);
  const onMoveChipRef = useRef(onMoveChip);
  onMoveChipRef.current = onMoveChip;

  const suppressClickUntilRef = useRef(0);
  const dragSessionRef = useRef<{
    pointerId: number;
    isTouch: boolean;
    sourceEl: HTMLElement;
    player: AnyPlayer;
    sourceBox: string | 'abs' | null;
    startX: number;
    startY: number;
    x: number;
    y: number;
    started: boolean;
    dropTarget: string | 'abs' | null;
    scrollTarget: Window | HTMLElement;
    scrollCarryY: number;
    rafId: number | null;
    lastTime: number;
    detachListeners: (() => void) | null;
  } | null>(null);

  const formatGhostTransform = useCallback(
    (x: number, y: number, isTouch: boolean) =>
      `translate3d(${x}px, ${y}px, 0) translate(-50%, ${isTouch ? '-115%' : '-65%'}) scale(1.06)`,
    []
  );

  const findScrollContainer = useCallback((el: HTMLElement | null): Window | HTMLElement => {
    let cur = el?.parentElement || null;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const style = window.getComputedStyle(cur);
      const oy = style.overflowY;
      if (
        (oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
        cur.scrollHeight > cur.clientHeight + 2
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return window;
  }, []);

  const findDropBoxAt = useCallback((x: number, y: number): string | null => {
    if (typeof document.elementsFromPoint !== 'function') return null;
    const els = document.elementsFromPoint(x, y);
    for (const el of els) {
      const target = (el as HTMLElement).closest?.('[data-drop-box]') as HTMLElement | null;
      if (target?.dataset.dropBox) {
        return target.dataset.dropBox;
      }
    }
    return null;
  }, []);

  const computeAutoScrollSpeed = useCallback(
    (y: number, scrollTarget: Window | HTMLElement, isTouch: boolean): number => {
      let topBound = 0;
      let bottomBound = window.innerHeight;

      if (scrollTarget === window) {
        const vv = window.visualViewport;
        const viewTop = vv ? vv.offsetTop : 0;
        const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
        const bnEl = document.querySelector('.bn') as HTMLElement | null;
        const bnRect = bnEl ? bnEl.getBoundingClientRect() : null;
        const navTop =
          bnRect && bnRect.height > 0 && bnRect.top > viewTop + 120
            ? bnRect.top
            : viewBottom;
        topBound = viewTop;
        bottomBound = Math.min(viewBottom, navTop);
      } else {
        const rect = (scrollTarget as HTMLElement).getBoundingClientRect();
        topBound = Math.max(0, rect.top);
        bottomBound = Math.min(window.innerHeight, rect.bottom);
      }

      const viewH = Math.max(200, bottomBound - topBound);
      const topZone = isTouch
        ? Math.min(115, Math.round(viewH * 0.19))
        : Math.min(105, Math.round(viewH * 0.16));
      const bottomZone = isTouch
        ? Math.min(130, Math.round(viewH * 0.22))
        : Math.min(115, Math.round(viewH * 0.17));

      if (y < topBound + topZone) {
        const ratio = Math.min(1, Math.max(0, (topBound + topZone - y) / topZone));
        return -(5 + 17 * ratio * ratio);
      }
      if (y > bottomBound - bottomZone) {
        const ratio = Math.min(1, Math.max(0, (y - (bottomBound - bottomZone)) / bottomZone));
        return 5 + 17 * ratio * ratio;
      }
      return 0;
    },
    []
  );

  const scrollSessionBy = useCallback(
    (
      session: { scrollTarget: Window | HTMLElement; scrollCarryY: number },
      deltaY: number
    ) => {
      const { scrollTarget } = session;
      if (scrollTarget === window) {
        const root = document.scrollingElement || document.documentElement;
        const viewH = window.visualViewport?.height || window.innerHeight;
        const maxScroll = Math.max(0, root.scrollHeight - viewH);
        if (
          (deltaY < 0 && root.scrollTop <= 0) ||
          (deltaY > 0 && root.scrollTop >= maxScroll - 1)
        ) {
          session.scrollCarryY = 0;
          return;
        }
        session.scrollCarryY += deltaY;
        const step = Math.trunc(session.scrollCarryY);
        session.scrollCarryY -= step;
        if (step !== 0) {
          const beforeY = window.scrollY;
          window.scrollBy(0, step);
          if (window.scrollY === beforeY) {
            root.scrollTop += step;
          }
        }
      } else {
        const el = scrollTarget as HTMLElement;
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        if (
          (deltaY < 0 && el.scrollTop <= 0) ||
          (deltaY > 0 && el.scrollTop >= maxScroll - 1)
        ) {
          session.scrollCarryY = 0;
          return;
        }
        session.scrollCarryY += deltaY;
        const step = Math.trunc(session.scrollCarryY);
        session.scrollCarryY -= step;
        if (step !== 0) {
          el.scrollTop += step;
        }
      }
    },
    []
  );

  const cleanupDragGlobals = useCallback(() => {
    const session = dragSessionRef.current;
    dragSessionRef.current = null;
    if (session) {
      if (session.rafId !== null) {
        window.cancelAnimationFrame(session.rafId);
      }
      if (session.detachListeners) {
        session.detachListeners();
        session.detachListeners = null;
      }
      try {
        if (session.sourceEl.hasPointerCapture?.(session.pointerId)) {
          session.sourceEl.releasePointerCapture(session.pointerId);
        }
      } catch {
        // Ignore if element is no longer capturing
      }
    }
    document.documentElement.classList.remove('dragging-player', 'dragging-touch-lock');
    document.body.classList.remove('dragging-player', 'dragging-touch-lock');
    setDragOver(null);
    setActiveDrag(null);
  }, []);

  const finishDrag = useCallback(
    (e?: PointerEvent, commitDrop = false) => {
      const session = dragSessionRef.current;
      if (!session) return;
      if (e && e.pointerId !== session.pointerId) return;

      const finalX = e ? e.clientX : session.x;
      const finalY = e ? e.clientY : session.y;
      const wasStarted = session.started;
      const targetBox = wasStarted ? findDropBoxAt(finalX, finalY) : null;
      const sourceBox = session.sourceBox;
      const draggedPlayerId = session.player.id;

      cleanupDragGlobals();

      if (wasStarted) {
        suppressClickUntilRef.current = Date.now() + 350;
        if (commitDrop && targetBox && targetBox !== sourceBox) {
          void onMoveChipRef.current(targetBox, draggedPlayerId);
        }
      }
    },
    [cleanupDragGlobals, findDropBoxAt]
  );

  const pitchDragSessionRef = useRef<{
    pointerId: number;
    isTouch: boolean;
    sourceEl: HTMLElement;
    player: AssignedTeamPlayer;
    sourceTeam: TeamKey;
    startX: number;
    startY: number;
    x: number;
    y: number;
    started: boolean;
    dropTargetTeam: TeamKey | null;
    dropTargetPlayerId: number | null;
    scrollTarget: Window | HTMLElement;
    scrollCarryY: number;
    rafId: number | null;
    lastTime: number;
    detachListeners: (() => void) | null;
  } | null>(null);

  const findPitchDropTargetAt = useCallback(
    (
      x: number,
      y: number,
      sourceTeam: TeamKey,
      draggedPlayerId: number
    ): { team: TeamKey | null; targetPlayerId: number | null } => {
      if (typeof document.elementsFromPoint !== 'function') {
        return { team: null, targetPlayerId: null };
      }
      const els = document.elementsFromPoint(x, y);
      let teamHit: TeamKey | null = null;
      let teamContainer: HTMLElement | null = null;

      for (const el of els) {
        const playerEl = (el as HTMLElement).closest?.(
          '[data-pitch-player-id]'
        ) as HTMLElement | null;
        if (playerEl?.dataset.pitchPlayerId && playerEl.dataset.pitchTeam) {
          const pId = Number(playerEl.dataset.pitchPlayerId);
          const pTeam = playerEl.dataset.pitchTeam as TeamKey;
          if (
            (pTeam === 'A' || pTeam === 'B' || pTeam === 'C') &&
            pTeam !== sourceTeam &&
            pId !== draggedPlayerId
          ) {
            return { team: pTeam, targetPlayerId: pId };
          }
        }
        if (!teamContainer) {
          const target = (el as HTMLElement).closest?.(
            '[data-team-pitch]'
          ) as HTMLElement | null;
          const team = target?.dataset.teamPitch;
          if (team === 'A' || team === 'B' || team === 'C') {
            teamHit = team;
            teamContainer = target;
          }
        }
      }

      // Secondary proximity check inside the hovered pitch container for comfortable touch swaps
      if (teamContainer && teamHit && teamHit !== sourceTeam) {
        const candidates = teamContainer.querySelectorAll<HTMLElement>(
          '[data-pitch-player-id]'
        );
        let bestId: number | null = null;
        let bestDist = Infinity;
        const pad = 6;
        candidates.forEach((cand) => {
          const pId = Number(cand.dataset.pitchPlayerId);
          if (!Number.isInteger(pId) || pId === draggedPlayerId) return;
          const rect = cand.getBoundingClientRect();
          if (
            x >= rect.left - pad &&
            x <= rect.right + pad &&
            y >= rect.top - pad &&
            y <= rect.bottom + pad
          ) {
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dist = Math.hypot(x - cx, y - cy);
            if (dist < bestDist) {
              bestDist = dist;
              bestId = pId;
            }
          }
        });
        if (bestId !== null) {
          return { team: teamHit, targetPlayerId: bestId };
        }
      }

      return { team: teamHit, targetPlayerId: null };
    },
    []
  );

  const cleanupPitchDragGlobals = useCallback(() => {
    const session = pitchDragSessionRef.current;
    pitchDragSessionRef.current = null;
    if (session) {
      if (session.rafId !== null) {
        window.cancelAnimationFrame(session.rafId);
      }
      if (session.detachListeners) {
        session.detachListeners();
        session.detachListeners = null;
      }
      try {
        if (session.sourceEl.hasPointerCapture?.(session.pointerId)) {
          session.sourceEl.releasePointerCapture(session.pointerId);
        }
      } catch {
        // Ignore if element is no longer capturing
      }
    }
    document.documentElement.classList.remove('dragging-player', 'dragging-touch-lock');
    document.body.classList.remove('dragging-player', 'dragging-touch-lock');
    setPitchDragOver(null);
    setHoverSwapPlayerId(null);
    setActivePitchDrag(null);
  }, []);

  const finishPitchDrag = useCallback(
    (e?: PointerEvent, commitDrop = false) => {
      const session = pitchDragSessionRef.current;
      if (!session) return;
      if (e && e.pointerId !== session.pointerId) return;

      const finalX = e ? e.clientX : session.x;
      const finalY = e ? e.clientY : session.y;
      const wasStarted = session.started;
      const sourceTeam = session.sourceTeam;
      const draggedPlayer = session.player;
      const hit = wasStarted
        ? findPitchDropTargetAt(finalX, finalY, sourceTeam, draggedPlayer.id)
        : { team: null, targetPlayerId: null };

      cleanupPitchDragGlobals();

      if (wasStarted && commitDrop && hit.team && hit.team !== sourceTeam) {
        if (hit.targetPlayerId !== null && teams) {
          const targetPlayer = teams[hit.team].find(
            (p) => p.id === hit.targetPlayerId
          );
          if (targetPlayer) {
            setPendingSwap({
              playerA: draggedPlayer,
              teamA: sourceTeam,
              playerB: targetPlayer,
              teamB: hit.team,
            });
            return;
          }
        }
        setPendingTransfer({
          player: draggedPlayer,
          fromTeam: sourceTeam,
          toTeam: hit.team,
        });
      }
    },
    [cleanupPitchDragGlobals, findPitchDropTargetAt, teams]
  );

  useEffect(() => {
    return () => {
      cleanupDragGlobals();
      cleanupPitchDragGlobals();
      if (landedTimerRef.current) {
        window.clearTimeout(landedTimerRef.current);
      }
    };
  }, [cleanupDragGlobals, cleanupPitchDragGlobals]);

  const startChipPointerDrag = (
    e: React.PointerEvent<HTMLSpanElement>,
    player: AnyPlayer,
    sourceBox: string | 'abs' | null
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (dragSessionRef.current) {
      cleanupDragGlobals();
    }

    const sourceEl = e.currentTarget;
    const isTouch = e.pointerType !== 'mouse';
    const dragThreshold = isTouch ? 8 : 6;

    try {
      sourceEl.setPointerCapture(e.pointerId);
    } catch {
      // Fallback to window listeners if capture is unavailable
    }

    if (isTouch) {
      document.documentElement.classList.add('dragging-touch-lock');
      document.body.classList.add('dragging-touch-lock');
    }

    const handlePointerMove = (ev: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session || ev.pointerId !== session.pointerId) return;

      session.x = ev.clientX;
      session.y = ev.clientY;

      if (!session.started) {
        const dist = Math.hypot(ev.clientX - session.startX, ev.clientY - session.startY);
        if (dist < dragThreshold) return;
        session.started = true;
        document.documentElement.classList.add('dragging-player');
        document.body.classList.add('dragging-player');
        setActiveDrag({
          player: session.player,
          x: ev.clientX,
          y: ev.clientY,
          isTouch: session.isTouch,
        });
      }

      if (ev.cancelable) ev.preventDefault();

      if (ghostRef.current) {
        ghostRef.current.style.transform = formatGhostTransform(
          ev.clientX,
          ev.clientY,
          session.isTouch
        );
      }

      const hit = findDropBoxAt(ev.clientX, ev.clientY);
      if (hit !== session.dropTarget) {
        session.dropTarget = hit;
        setDragOver(hit);
      }

      const speed = computeAutoScrollSpeed(ev.clientY, session.scrollTarget, session.isTouch);
      if (speed !== 0 && session.rafId === null) {
        session.lastTime = performance.now();
        const tick = (now: number) => {
          const cur = dragSessionRef.current;
          if (!cur || !cur.started) return;
          const dt = Math.min(32, Math.max(8, now - cur.lastTime));
          cur.lastTime = now;

          const curSpeed = computeAutoScrollSpeed(cur.y, cur.scrollTarget, cur.isTouch);
          if (curSpeed === 0) {
            cur.rafId = null;
            return;
          }
          scrollSessionBy(cur, curSpeed * (dt / 16.67));

          const nextHit = findDropBoxAt(cur.x, cur.y);
          if (nextHit !== cur.dropTarget) {
            cur.dropTarget = nextHit;
            setDragOver(nextHit);
          }
          cur.rafId = window.requestAnimationFrame(tick);
        };
        session.rafId = window.requestAnimationFrame(tick);
      } else if (speed === 0 && session.rafId !== null) {
        window.cancelAnimationFrame(session.rafId);
        session.rafId = null;
      }
    };

    const handleTouchMove = (ev: TouchEvent) => {
      if (dragSessionRef.current && ev.cancelable) {
        ev.preventDefault();
      }
    };

    const handlePreventDefault = (ev: Event) => {
      if (dragSessionRef.current && ev.cancelable) {
        ev.preventDefault();
      }
    };

    const handlePointerUp = (ev: PointerEvent) => finishDrag(ev, true);
    const handlePointerCancel = (ev: PointerEvent) => finishDrag(ev, false);
    const handleBlur = () => finishDrag(undefined, false);
    const handleVisibilityChange = () => {
      if (document.hidden) finishDrag(undefined, false);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('contextmenu', handlePreventDefault);
    window.addEventListener('selectstart', handlePreventDefault);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    dragSessionRef.current = {
      pointerId: e.pointerId,
      isTouch,
      sourceEl,
      player,
      sourceBox,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      started: false,
      dropTarget: null,
      scrollTarget: findScrollContainer(boxesContainerRef.current),
      scrollCarryY: 0,
      rafId: null,
      lastTime: performance.now(),
      detachListeners: () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerCancel);
        window.removeEventListener('touchmove', handleTouchMove);
        window.removeEventListener('contextmenu', handlePreventDefault);
        window.removeEventListener('selectstart', handlePreventDefault);
        window.removeEventListener('blur', handleBlur);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      },
    };
  };

  const handleChipLostPointerCapture = (e: React.PointerEvent<HTMLSpanElement>) => {
    const session = dragSessionRef.current;
    if (session && session.pointerId === e.pointerId) {
      finishDrag(undefined, false);
    }
  };

  const startPitchPlayerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    player: AssignedTeamPlayer,
    sourceTeam: TeamKey
  ) => {
    if (pendingTransfer || pendingSwap || swapFlight) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (pitchDragSessionRef.current) {
      cleanupPitchDragGlobals();
    }

    const sourceEl = e.currentTarget;
    const isTouch = e.pointerType !== 'mouse';
    const dragThreshold = isTouch ? 8 : 6;

    try {
      sourceEl.setPointerCapture(e.pointerId);
    } catch {
      // Fallback to window listeners if capture is unavailable
    }

    if (isTouch) {
      document.documentElement.classList.add('dragging-touch-lock');
      document.body.classList.add('dragging-touch-lock');
    }

    const handlePointerMove = (ev: PointerEvent) => {
      const session = pitchDragSessionRef.current;
      if (!session || ev.pointerId !== session.pointerId) return;

      session.x = ev.clientX;
      session.y = ev.clientY;

      if (!session.started) {
        const dist = Math.hypot(ev.clientX - session.startX, ev.clientY - session.startY);
        if (dist < dragThreshold) return;
        session.started = true;
        document.documentElement.classList.add('dragging-player');
        document.body.classList.add('dragging-player');
        setActivePitchDrag({
          player: session.player,
          x: ev.clientX,
          y: ev.clientY,
          isTouch: session.isTouch,
        });
      }

      if (ev.cancelable) ev.preventDefault();

      if (pitchGhostRef.current) {
        pitchGhostRef.current.style.transform = formatGhostTransform(
          ev.clientX,
          ev.clientY,
          session.isTouch
        );
      }

      const hit = findPitchDropTargetAt(
        ev.clientX,
        ev.clientY,
        session.sourceTeam,
        session.player.id
      );
      if (hit.team !== session.dropTargetTeam) {
        session.dropTargetTeam = hit.team;
        setPitchDragOver(hit.team);
      }
      if (hit.targetPlayerId !== session.dropTargetPlayerId) {
        session.dropTargetPlayerId = hit.targetPlayerId;
        setHoverSwapPlayerId(hit.targetPlayerId);
      }

      const speed = computeAutoScrollSpeed(ev.clientY, session.scrollTarget, session.isTouch);
      if (speed !== 0 && session.rafId === null) {
        session.lastTime = performance.now();
        const tick = (now: number) => {
          const cur = pitchDragSessionRef.current;
          if (!cur || !cur.started) return;
          const dt = Math.min(32, Math.max(8, now - cur.lastTime));
          cur.lastTime = now;

          const curSpeed = computeAutoScrollSpeed(cur.y, cur.scrollTarget, cur.isTouch);
          if (curSpeed === 0) {
            cur.rafId = null;
            return;
          }
          scrollSessionBy(cur, curSpeed * (dt / 16.67));

          const nextHit = findPitchDropTargetAt(
            cur.x,
            cur.y,
            cur.sourceTeam,
            cur.player.id
          );
          if (nextHit.team !== cur.dropTargetTeam) {
            cur.dropTargetTeam = nextHit.team;
            setPitchDragOver(nextHit.team);
          }
          if (nextHit.targetPlayerId !== cur.dropTargetPlayerId) {
            cur.dropTargetPlayerId = nextHit.targetPlayerId;
            setHoverSwapPlayerId(nextHit.targetPlayerId);
          }
          cur.rafId = window.requestAnimationFrame(tick);
        };
        session.rafId = window.requestAnimationFrame(tick);
      } else if (speed === 0 && session.rafId !== null) {
        window.cancelAnimationFrame(session.rafId);
        session.rafId = null;
      }
    };

    const handleTouchMove = (ev: TouchEvent) => {
      if (pitchDragSessionRef.current && ev.cancelable) {
        ev.preventDefault();
      }
    };

    const handlePreventDefault = (ev: Event) => {
      if (pitchDragSessionRef.current && ev.cancelable) {
        ev.preventDefault();
      }
    };

    const handlePointerUp = (ev: PointerEvent) => finishPitchDrag(ev, true);
    const handlePointerCancel = (ev: PointerEvent) => finishPitchDrag(ev, false);
    const handleBlur = () => finishPitchDrag(undefined, false);
    const handleVisibilityChange = () => {
      if (document.hidden) finishPitchDrag(undefined, false);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('contextmenu', handlePreventDefault);
    window.addEventListener('selectstart', handlePreventDefault);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    pitchDragSessionRef.current = {
      pointerId: e.pointerId,
      isTouch,
      sourceEl,
      player,
      sourceTeam,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      started: false,
      dropTargetTeam: null,
      dropTargetPlayerId: null,
      scrollTarget: findScrollContainer(pitchesContainerRef.current),
      scrollCarryY: 0,
      rafId: null,
      lastTime: performance.now(),
      detachListeners: () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerCancel);
        window.removeEventListener('touchmove', handleTouchMove);
        window.removeEventListener('contextmenu', handlePreventDefault);
        window.removeEventListener('selectstart', handlePreventDefault);
        window.removeEventListener('blur', handleBlur);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      },
    };
  };

  const handlePitchLostPointerCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const session = pitchDragSessionRef.current;
    if (session && session.pointerId === e.pointerId) {
      finishPitchDrag(undefined, false);
    }
  };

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
    setPendingTransfer(null);
    setPendingSwap(null);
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

  const pitchTeams = useMemo<GeneratedTeams | null>(() => {
    if (!teams) return null;
    if (!pendingTransfer) return teams;
    const next: GeneratedTeams = {
      A: [...teams.A],
      B: [...teams.B],
      C: [...teams.C],
    };
    next[pendingTransfer.fromTeam] = next[pendingTransfer.fromTeam].filter(
      (p) => p.id !== pendingTransfer.player.id
    );
    next[pendingTransfer.toTeam] = [
      ...next[pendingTransfer.toTeam].filter(
        (p) => p.id !== pendingTransfer.player.id
      ),
      pendingTransfer.player,
    ];
    return next;
  }, [teams, pendingTransfer]);

  const isSwapping = swapFlight !== null;

  const simpleListText = useMemo(
    () => (teams ? formatSimpleTeamListText(teams) : ''),
    [teams]
  );

  const whatsappUrl = useMemo(() => {
    if (!teams) return 'https://wa.me/';
    const msg = formatWhatsAppTeamsMessage(teams);
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }, [teams]);

  const handleCopySimpleList = async () => {
    if (!simpleListText) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(simpleListText);
        onToast('Team list copied');
        return;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = simpleListText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      onToast('Team list copied');
    } catch {
      onToast('Copy blocked by browser');
    }
  };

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

      <div ref={boxesContainerRef} className="card" style={{ marginBottom: 14 }}>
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
              {unassignedParticipants.map((p) => {
                const isDraggingThis = activeDrag?.player.id === p.id;
                return (
                  <span
                    key={p.id}
                    draggable={false}
                    className={`chip ${selectedChipId === p.id ? 'sel' : ''} ${
                      isDraggingThis ? 'dragging-src' : ''
                    }`}
                    onDragStart={(e) => e.preventDefault()}
                    onContextMenu={(e) => e.preventDefault()}
                    onPointerDown={(e) => startChipPointerDrag(e, p, null)}
                    onLostPointerCapture={handleChipLostPointerCapture}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (Date.now() < suppressClickUntilRef.current) return;
                      onSelectChip(selectedChipId === p.id ? null : p.id);
                    }}
                  >
                    <Avatar player={p} />
                    {p.n} ({p.pos.slice(0, 3)})
                  </span>
                );
              })}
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
                        <div key={b.id} data-drop-box={b.id}>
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
                                dragOver === b.id
                                  ? 'var(--g)'
                                  : info?.status === 'ready'
                                  ? 'var(--g2)'
                                  : info?.status === 'over'
                                  ? 'var(--red)'
                                  : info?.status === 'under'
                                  ? 'var(--amb)'
                                  : undefined,
                            }}
                            onClick={() => {
                              if (selectedChipId !== null) {
                                void onMoveChip(b.id);
                              }
                            }}
                          >
                            {members.length ? (
                              members.map((p) => {
                                const isDraggingThis = activeDrag?.player.id === p.id;
                                return (
                                  <span
                                    key={p.id}
                                    draggable={false}
                                    className={`chip ${selectedChipId === p.id ? 'sel' : ''} ${
                                      isDraggingThis ? 'dragging-src' : ''
                                    }`}
                                    onDragStart={(e) => e.preventDefault()}
                                    onContextMenu={(e) => e.preventDefault()}
                                    onPointerDown={(e) => startChipPointerDrag(e, p, b.id)}
                                    onLostPointerCapture={handleChipLostPointerCapture}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (Date.now() < suppressClickUntilRef.current) return;
                                      onSelectChip(selectedChipId === p.id ? null : p.id);
                                    }}
                                  >
                                    <Avatar player={p} />
                                    {p.n}
                                  </span>
                                );
                              })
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

        <div style={{ marginTop: 16 }} data-drop-box="abs">
          <b
            style={{ cursor: 'pointer' }}
            onClick={() => void onMoveChip('abs')}
          >
            Absent box <span className="pill r">{absentPlayers.length}</span>
          </b>
          <div
            className={`box ${dragOver === 'abs' ? 'ov' : ''}`}
            style={{
              borderColor: dragOver === 'abs' ? 'var(--g)' : 'var(--red)',
              marginTop: 6,
            }}
            onClick={() => {
              if (selectedChipId !== null) {
                void onMoveChip('abs');
              }
            }}
          >
            {absentPlayers.length ? (
              absentPlayers.map((p) => {
                const isDraggingThis = activeDrag?.player.id === p.id;
                return (
                  <span
                    key={p.id}
                    draggable={false}
                    className={`chip ${selectedChipId === p.id ? 'sel' : ''} ${
                      isDraggingThis ? 'dragging-src' : ''
                    }`}
                    onDragStart={(e) => e.preventDefault()}
                    onContextMenu={(e) => e.preventDefault()}
                    onPointerDown={(e) => startChipPointerDrag(e, p, 'abs')}
                    onLostPointerCapture={handleChipLostPointerCapture}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (Date.now() < suppressClickUntilRef.current) return;
                      onSelectChip(selectedChipId === p.id ? null : p.id);
                    }}
                  >
                    <Avatar player={p} />
                    {p.n}
                  </span>
                );
              })
            ) : (
              <span className="mut">
                Drop absent players here, then pick backups below.
              </span>
            )}
          </div>
        </div>
      </div>

      {activeDrag ? (
        <span
          ref={ghostRef}
          className="chip chip-ghost"
          style={{
            transform: formatGhostTransform(
              activeDrag.x,
              activeDrag.y,
              activeDrag.isTouch
            ),
          }}
        >
          <Avatar player={activeDrag.player} />
          {activeDrag.player.n}
        </span>
      ) : null}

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
          disabled={generating || isSwapping}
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
        {teams && pitchTeams ? (
          <>
            <div
              ref={pitchesContainerRef}
              className="card"
              data-testid="pitch-results"
              style={{ marginTop: 12 }}
            >
              <div className="simple-teams-head">
                <div>
                  <h3 style={{ marginBottom: 4 }}>
                    A. Pitch Results · Drag players between teams
                  </h3>
                  <p className="mut">
                    Drag a player onto another team&apos;s player to swap them, or onto open pitch to move teams. Each change requires confirmation.
                  </p>
                </div>
                <div className="simple-teams-actions">
                  <button
                    className="btn ghost sm"
                    type="button"
                    onClick={() =>
                      exportTeamImage(club.name, teams, ['A', 'B', 'C'], 'pitch')
                    }
                  >
                    Pitch image
                  </button>
                  {TEAM_KEYS.map((t) => (
                    <button
                      key={t}
                      className="btn ghost sm"
                      type="button"
                      onClick={() =>
                        exportTeamImage(club.name, teams, [t], 'pitch')
                      }
                    >
                      Image: Team {t}
                    </button>
                  ))}
                  <button
                    className="btn ghost sm"
                    type="button"
                    onClick={onOpenHistory}
                  >
                    History ({club.generations.length})
                  </button>
                </div>
              </div>

              {isSwapping && swapFlight ? (
                <div
                  className="swap-status-banner"
                  data-testid="swapping-indicator"
                  role="status"
                  aria-live="polite"
                >
                  <div className="swap-status-left">
                    <span className="swap-status-dot" />
                    <span>Swapping players...</span>
                  </div>
                  <span>
                    {swapFlight.playerA.n} (Team {swapFlight.teamA}) ⇄{' '}
                    {swapFlight.playerB.n} (Team {swapFlight.teamB})
                  </span>
                </div>
              ) : null}

              <div className="grid g3">
                {TEAM_KEYS.map((t, idx) => {
                  const list = pitchTeams[t];
                  const confirmedList = teams[t];
                  const captainId = confirmedList[0]?.id ?? null;
                  const pendingIdsForTeam: number[] = [];
                  if (pendingTransfer && pendingTransfer.toTeam === t) {
                    pendingIdsForTeam.push(pendingTransfer.player.id);
                  }
                  const selectedSwapIdsForTeam: number[] = [];
                  if (pendingSwap) {
                    if (pendingSwap.teamA === t) selectedSwapIdsForTeam.push(pendingSwap.playerA.id);
                    if (pendingSwap.teamB === t) selectedSwapIdsForTeam.push(pendingSwap.playerB.id);
                  }
                  const hiddenSwapIdsForTeam: number[] = [];
                  if (swapFlight) {
                    if (swapFlight.teamB === t) hiddenSwapIdsForTeam.push(swapFlight.playerA.id);
                    if (swapFlight.teamA === t) hiddenSwapIdsForTeam.push(swapFlight.playerB.id);
                  }

                  return (
                    <div
                      key={t}
                      data-team-pitch={t}
                      className={`card pitch-card ${
                        pitchDragOver === t ? 'pitch-ov' : ''
                      } ${isSwapping ? 'pitch-swapping' : ''}`}
                      style={{ animation: `pg .5s ${idx * 0.15}s both` }}
                    >
                      <h3>
                        Team {t} ({list.length}) · captain:{' '}
                        <select
                          value={0}
                          disabled={
                            pendingTransfer !== null ||
                            pendingSwap !== null ||
                            isSwapping
                          }
                          style={{ width: 'auto', margin: 0, padding: 3 }}
                          onChange={(e) =>
                            onChangeCaptain(t, Number(e.target.value))
                          }
                        >
                          {confirmedList.map((p, i) => (
                            <option key={p.id} value={i}>
                              {p.n}
                            </option>
                          ))}
                        </select>
                      </h3>
                      <PitchView
                        teamKey={t}
                        list={list}
                        captainId={captainId}
                        draggingPlayerId={activePitchDrag?.player.id ?? null}
                        pendingPlayerIds={pendingIdsForTeam}
                        selectedSwapPlayerIds={selectedSwapIdsForTeam}
                        hiddenSwapPlayerIds={hiddenSwapIdsForTeam}
                        landedSwapPlayerIds={landedSwapIds}
                        swapTargetPlayerId={hoverSwapPlayerId}
                        onPlayerPointerDown={startPitchPlayerDrag}
                        onPlayerLostCapture={handlePitchLostPointerCapture}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              className="card simple-teams-card"
              data-testid="simple-team-list"
            >
              <div className="simple-teams-head">
                <div>
                  <h3 style={{ marginBottom: 4 }}>
                    B. Simple Copyable Team List
                  </h3>
                  <p className="mut">
                    Names only from the latest confirmed teams — ready to copy or share on WhatsApp.
                  </p>
                </div>
                <div className="simple-teams-actions">
                  <button
                    className="btn ghost sm"
                    type="button"
                    onClick={() => void handleCopySimpleList()}
                  >
                    Copy team list
                  </button>
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn wa-btn sm"
                  >
                    Share on WhatsApp
                  </a>
                </div>
              </div>

              <div className="simple-teams-grid">
                {TEAM_KEYS.map((t) => (
                  <div
                    key={t}
                    className="simple-team-box"
                    data-simple-team={t}
                  >
                    <div className="simple-team-title">TEAM {t}</div>
                    <ol className="simple-team-list">
                      {teams[t].map((p) => (
                        <li key={p.id}>{p.n}</li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </div>

      {activePitchDrag ? (
        <div
          ref={pitchGhostRef}
          className="pl-ghost"
          style={{
            transform: formatGhostTransform(
              activePitchDrag.x,
              activePitchDrag.y,
              activePitchDrag.isTouch
            ),
          }}
        >
          <Avatar player={activePitchDrag.player} />
          <b>{activePitchDrag.player.n}</b>
          <span className="pl-pos">{activePitchDrag.player.pos}</span>
        </div>
      ) : null}

      {swapFlight ? (
        <SwapFlightOverlay
          flight={swapFlight}
          onComplete={() => {
            const ids = [swapFlight.playerA.id, swapFlight.playerB.id];
            setSwapFlight(null);
            setLandedSwapIds(ids);
            if (landedTimerRef.current) {
              window.clearTimeout(landedTimerRef.current);
            }
            landedTimerRef.current = window.setTimeout(() => {
              setLandedSwapIds([]);
            }, 550);
          }}
        />
      ) : null}

      {pendingSwap ? (
        <ConfirmTeamSwapModal
          playerA={pendingSwap.playerA}
          teamA={pendingSwap.teamA}
          playerB={pendingSwap.playerB}
          teamB={pendingSwap.teamB}
          onConfirm={async () => {
            const snap = pendingSwap;
            const fromDocA = readPitchPlayerCenterDoc(snap.teamA, snap.playerA.id);
            const fromDocB = readPitchPlayerCenterDoc(snap.teamB, snap.playerB.id);
            await onConfirmTeamSwap(
              snap.playerA.id,
              snap.teamA,
              snap.playerB.id,
              snap.teamB
            );
            if (landedTimerRef.current) {
              window.clearTimeout(landedTimerRef.current);
              landedTimerRef.current = null;
            }
            setLandedSwapIds([]);
            setPendingSwap(null);
            setSwapFlight({
              key: Date.now(),
              playerA: snap.playerA,
              teamA: snap.teamA,
              playerB: snap.playerB,
              teamB: snap.teamB,
              fromDocA,
              fromDocB,
            });
          }}
          onCancel={() => setPendingSwap(null)}
        />
      ) : null}

      {pendingTransfer ? (
        <ConfirmTeamTransferModal
          player={pendingTransfer.player}
          fromTeam={pendingTransfer.fromTeam}
          toTeam={pendingTransfer.toTeam}
          onConfirm={async () => {
            await onConfirmTeamTransfer(
              pendingTransfer.player.id,
              pendingTransfer.fromTeam,
              pendingTransfer.toTeam
            );
            setPendingTransfer(null);
          }}
          onCancel={() => setPendingTransfer(null)}
        />
      ) : null}
    </>
  );
}
