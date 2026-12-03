import type {
  AnyPlayer,
  AssignedTeamPlayer,
  ComparisonBox,
  GeneratedTeams,
  Position,
  TeamKey,
} from './types.ts';

export const VALID_POSITIONS: Position[] = ['Defender', 'Midfielder', 'Striker'];
export const TEAM_KEYS: TeamKey[] = ['A', 'B', 'C'];

export type BoxReadinessStatus = 'ready' | 'empty' | 'under' | 'over';

export interface BoxSummaryInfo {
  box: ComparisonBox;
  count: number;
  status: BoxReadinessStatus;
  message: string;
}

export interface GenerationValidationResult {
  valid: boolean;
  participantCount: number;
  requiredBoxCount: number;
  activeBoxCount: number;
  readyBoxCount: number;
  teamSize: number | null;
  unassignedPlayers: AnyPlayer[];
  mismatchedPlayers: Array<{ player: AnyPlayer; box: ComparisonBox }>;
  boxInfos: BoxSummaryInfo[];
  errors: string[];
}

export function getBoxName(
  boxes: ComparisonBox[],
  boxId: string | null | undefined
): string {
  if (!boxId) return 'Unassigned';
  return boxes.find((b) => b.id === boxId)?.name || 'Unassigned';
}

export function validateParticipantsForGeneration(
  participants: AnyPlayer[],
  boxes: ComparisonBox[]
): GenerationValidationResult {
  const boxMap = new Map(boxes.map((b) => [b.id, b]));
  const countByBox = new Map<string, number>();
  for (const b of boxes) countByBox.set(b.id, 0);

  const unassignedPlayers: AnyPlayer[] = [];
  const invalidPosPlayers: AnyPlayer[] = [];
  const mismatchedPlayers: Array<{ player: AnyPlayer; box: ComparisonBox }> = [];
  const seenIds = new Set<number>();
  const duplicateNames: string[] = [];

  for (const p of participants) {
    if (seenIds.has(p.id)) {
      duplicateNames.push(p.n);
    }
    seenIds.add(p.id);

    if (!VALID_POSITIONS.includes(p.pos)) {
      invalidPosPlayers.push(p);
    }

    const box = p.boxId ? boxMap.get(p.boxId) : undefined;
    if (!box) {
      unassignedPlayers.push(p);
      continue;
    }

    if (box.pos !== p.pos) {
      mismatchedPlayers.push({ player: p, box });
    }

    countByBox.set(box.id, (countByBox.get(box.id) || 0) + 1);
  }

  const boxInfos: BoxSummaryInfo[] = boxes.map((box) => {
    const count = countByBox.get(box.id) || 0;
    if (count === 0) {
      return { box, count, status: 'empty', message: 'Empty (0/3)' };
    }
    if (count === 3) {
      return { box, count, status: 'ready', message: 'Ready (3/3)' };
    }
    if (count < 3) {
      return {
        box,
        count,
        status: 'under',
        message: `Needs ${3 - count} more (${count}/3)`,
      };
    }
    return {
      box,
      count,
      status: 'over',
      message: `Remove ${count - 3} (${count}/3)`,
    };
  });

  const participantCount = participants.length;
  const isMultipleOfThree = participantCount > 0 && participantCount % 3 === 0;
  const requiredBoxCount = isMultipleOfThree ? participantCount / 3 : Math.ceil(participantCount / 3);
  const activeBoxes = boxInfos.filter((info) => info.count > 0);
  const readyBoxes = boxInfos.filter((info) => info.status === 'ready');

  const errors: string[] = [];

  if (participantCount === 0) {
    errors.push('No participating players selected. Mark attendance or include backup players first.');
  } else if (!isMultipleOfThree) {
    const rem = participantCount % 3;
    errors.push(
      `${participantCount} participating player(s) cannot split into 3 equal teams (27 players = 9 boxes of 3; 30 players = 10 boxes of 3). Add ${3 - rem} or exclude ${rem} player(s).`
    );
  }

  if (duplicateNames.length > 0) {
    errors.push(
      `Duplicate participant detected: ${duplicateNames.join(', ')}. Each player may only participate once.`
    );
  }

  if (invalidPosPlayers.length > 0) {
    errors.push(
      `Invalid position for: ${invalidPosPlayers.map((p) => p.n).join(', ')}. Permitted positions are Defender, Midfielder, and Striker.`
    );
  }

  if (unassignedPlayers.length > 0) {
    errors.push(
      `Unassigned player(s): ${unassignedPlayers.map((p) => p.n).join(', ')}. Assign every participating player to a comparison box.`
    );
  }

  if (mismatchedPlayers.length > 0) {
    errors.push(
      mismatchedPlayers
        .map(
          ({ player, box }) =>
            `${player.n} has position ${player.pos} but is in ${box.name} (${box.pos}). Align their position or move them to a ${player.pos} box.`
        )
        .join(' ')
    );
  }

  for (const info of boxInfos) {
    if (info.status === 'under') {
      errors.push(
        `${info.box.name} (${info.box.pos}) has ${info.count} player(s); every active box must have exactly 3 (add ${3 - info.count} more or move players out).`
      );
    } else if (info.status === 'over') {
      errors.push(
        `${info.box.name} (${info.box.pos}) has ${info.count} players; every active box must have exactly 3 (create a new box or move ${info.count - 3} player(s) out).`
      );
    }
  }

  if (isMultipleOfThree && activeBoxes.length !== requiredBoxCount) {
    errors.push(
      `${participantCount} participating players require ${requiredBoxCount} active comparison boxes with 3 players each, but currently ${activeBoxes.length} box(es) have players.`
    );
  }

  const valid =
    errors.length === 0 &&
    isMultipleOfThree &&
    readyBoxes.length === requiredBoxCount &&
    activeBoxes.length === requiredBoxCount;

  return {
    valid,
    participantCount,
    requiredBoxCount,
    activeBoxCount: activeBoxes.length,
    readyBoxCount: readyBoxes.length,
    teamSize: isMultipleOfThree ? participantCount / 3 : null,
    unassignedPlayers,
    mismatchedPlayers,
    boxInfos,
    errors,
  };
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function validateGeneratedTeams(
  teams: GeneratedTeams,
  expectedParticipants: AnyPlayer[],
  boxes: ComparisonBox[]
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const boxMap = new Map(boxes.map((b) => [b.id, b]));
  const participantMap = new Map(expectedParticipants.map((p) => [p.id, p]));

  if (!teams || !Array.isArray(teams.A) || !Array.isArray(teams.B) || !Array.isArray(teams.C)) {
    return { valid: false, errors: ['Teams A, B, and C must all be present.'] };
  }

  const expectedTeamSize = expectedParticipants.length / 3;
  if (expectedParticipants.length === 0 || expectedParticipants.length % 3 !== 0) {
    return {
      valid: false,
      errors: ['Participating player count must be a positive multiple of 3.'],
    };
  }

  for (const k of TEAM_KEYS) {
    if (teams[k].length !== expectedTeamSize) {
      errors.push(
        `Team ${k} has ${teams[k].length} player(s); expected ${expectedTeamSize}.`
      );
    }
  }

  const assignedCounts = new Map<number, number>();
  const boxesUsedAcrossTeams = new Map<string, Record<TeamKey, number>>();

  for (const k of TEAM_KEYS) {
    const seenBoxesInTeam = new Set<string>();
    for (const p of teams[k]) {
      assignedCounts.set(p.id, (assignedCounts.get(p.id) || 0) + 1);

      const original = participantMap.get(p.id);
      if (!original) {
        errors.push(`Player "${p.n}" (#${p.id}) is not in the club roster.`);
        continue;
      }

      if (p.pos !== original.pos || p.boxId !== original.boxId) {
        errors.push(
          `Original position/box assignment for ${original.n} was not preserved.`
        );
      }

      if (!original.boxId || !boxMap.has(original.boxId)) {
        errors.push(`${original.n} is not assigned to a valid comparison box.`);
        continue;
      }

      if (seenBoxesInTeam.has(original.boxId)) {
        const boxName = boxMap.get(original.boxId)!.name;
        errors.push(
          `Team ${k} contains more than one player from comparison box "${boxName}".`
        );
      }
      seenBoxesInTeam.add(original.boxId);

      const entry = boxesUsedAcrossTeams.get(original.boxId) || { A: 0, B: 0, C: 0 };
      entry[k] += 1;
      boxesUsedAcrossTeams.set(original.boxId, entry);
    }
  }

  for (const p of expectedParticipants) {
    const count = assignedCounts.get(p.id) || 0;
    if (count !== 1) {
      errors.push(
        count === 0
          ? `Player "${p.n}" was omitted from the generated teams.`
          : `Player "${p.n}" was assigned ${count} times.`
      );
    }
  }

  for (const [boxId, counts] of boxesUsedAcrossTeams.entries()) {
    if (counts.A !== 1 || counts.B !== 1 || counts.C !== 1) {
      const boxName = boxMap.get(boxId)?.name || boxId;
      errors.push(
        `Comparison box "${boxName}" must contribute 1 player to each team (got A:${counts.A}, B:${counts.B}, C:${counts.C}).`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

export function generateStrictFairTeams(
  participants: AnyPlayer[],
  boxes: ComparisonBox[]
):
  | { ok: true; teams: GeneratedTeams; validation: GenerationValidationResult }
  | { ok: false; errors: string[]; validation: GenerationValidationResult } {
  const validation = validateParticipantsForGeneration(participants, boxes);
  if (!validation.valid) {
    return { ok: false, errors: validation.errors, validation };
  }

  const boxMap = new Map(boxes.map((b) => [b.id, b]));
  const activeBoxIds = validation.boxInfos
    .filter((info) => info.status === 'ready')
    .map((info) => info.box.id);

  const teams: GeneratedTeams = { A: [], B: [], C: [] };

  for (const boxId of activeBoxIds) {
    const boxName = boxMap.get(boxId)?.name || '';
    const boxMembers = shuffleInPlace(
      participants.filter((p) => p.boxId === boxId)
    );
    const teamOrder = shuffleInPlace<TeamKey>(['A', 'B', 'C']);

    if (boxMembers.length !== 3) {
      return {
        ok: false,
        errors: [`Comparison box "${boxName}" does not contain exactly 3 players.`],
        validation,
      };
    }

    teamOrder.forEach((teamKey, idx) => {
      const member = boxMembers[idx];
      const assigned: AssignedTeamPlayer = {
        id: member.id,
        n: member.n,
        pos: member.pos,
        boxId: member.boxId,
        boxName,
        photo: member.photo,
        ...('inc' in member ? { inc: member.inc } : {}),
        ...('createdAt' in member ? { createdAt: member.createdAt } : {}),
      };
      teams[teamKey].push(assigned);
    });
  }

  const postCheck = validateGeneratedTeams(teams, participants, boxes);
  if (!postCheck.valid) {
    return { ok: false, errors: postCheck.errors, validation };
  }

  return { ok: true, teams, validation };
}

export function validateTeamsPayloadForSave(
  teams: GeneratedTeams,
  clubRoster: AnyPlayer[],
  boxes: ComparisonBox[]
): { valid: boolean; errors: string[]; sanitizedTeams?: GeneratedTeams } {
  if (!teams || !Array.isArray(teams.A) || !Array.isArray(teams.B) || !Array.isArray(teams.C)) {
    return { valid: false, errors: ['Teams A, B, and C are required.'] };
  }

  const rosterMap = new Map(clubRoster.map((p) => [p.id, p]));
  const seenIds = new Set<number>();
  const participatingFromRoster: AnyPlayer[] = [];
  const errors: string[] = [];

  for (const k of TEAM_KEYS) {
    for (const item of teams[k]) {
      if (!item || typeof item.id !== 'number') {
        errors.push(`Invalid player entry in Team ${k}.`);
        continue;
      }
      if (seenIds.has(item.id)) {
        errors.push(`Player #${item.id} appears more than once across teams.`);
        continue;
      }
      seenIds.add(item.id);
      const rosterPlayer = rosterMap.get(item.id);
      if (!rosterPlayer) {
        errors.push(`Player "${item.n || item.id}" does not belong to this club.`);
        continue;
      }
      participatingFromRoster.push(rosterPlayer);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const preCheck = validateParticipantsForGeneration(participatingFromRoster, boxes);
  if (!preCheck.valid) {
    return { valid: false, errors: preCheck.errors };
  }

  const postCheck = validateGeneratedTeams(teams, participatingFromRoster, boxes);
  if (!postCheck.valid) {
    return { valid: false, errors: postCheck.errors };
  }

  const boxMap = new Map(boxes.map((b) => [b.id, b]));
  const sanitizedTeams: GeneratedTeams = { A: [], B: [], C: [] };
  for (const k of TEAM_KEYS) {
    sanitizedTeams[k] = teams[k].map((item) => {
      const rosterPlayer = rosterMap.get(item.id)!;
      return {
        id: rosterPlayer.id,
        n: rosterPlayer.n,
        pos: rosterPlayer.pos,
        boxId: rosterPlayer.boxId,
        boxName: rosterPlayer.boxId ? boxMap.get(rosterPlayer.boxId)?.name : undefined,
        photo: rosterPlayer.photo,
      };
    });
  }

  return { valid: true, errors: [], sanitizedTeams };
}
