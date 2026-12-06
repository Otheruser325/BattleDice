import type { DiceInstanceState, DiceOwnerId, DiceTargetingMode, MatchBattleState } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { securePick } from '../../../utils/RandomManager';
import { BATTLE_GRID_SIZE } from '../BattleLayout';
import { createSkillModule } from './SkillModule';
import type { FootprintCell } from './Splash';

const beamModule = createSkillModule('beam', 'Beam', (meta) => meta?.hasBeam === true);


export const traceBeamSkill = beamModule.trace;
export const isBeamSkill = beamModule.isActive;

export interface BeamPattern {
  rowStep: number;
  colStep: number;
}

export function getBeamGridPosition(
  position: { row: number; col: number },
  boardSide: 'player' | 'enemy'
): { row: number; col: number } {
  return {
    row: position.row,
    col: boardSide === 'player' ? position.col : BATTLE_GRID_SIZE - 1 - position.col
  };
}

export function resolveBeamPattern(
  attackerPosition: { row: number; col: number },
  targetPosition: { row: number; col: number }
): BeamPattern | null {
  const rowDiff = targetPosition.row - attackerPosition.row;
  const colDiff = targetPosition.col - attackerPosition.col;
  if (rowDiff === 0 && colDiff === 0) return null;
  const gcd = (a: number, b: number): number => {
    let left = Math.abs(a);
    let right = Math.abs(b);
    while (right !== 0) {
      const remainder = left % right;
      left = right;
      right = remainder;
    }
    return Math.max(1, left);
  };
  const divisor = gcd(rowDiff, colDiff);
  return {
    rowStep: -Math.trunc(colDiff / divisor),
    colStep: Math.trunc(rowDiff / divisor)
  };
}

export function isOnBeamPattern(
  source: { row: number; col: number },
  target: { row: number; col: number },
  pattern: BeamPattern
): boolean {
  const rowDelta = target.row - source.row;
  const colDelta = target.col - source.col;
  const crossProduct = rowDelta * pattern.colStep - colDelta * pattern.rowStep;
  if (crossProduct === 0) return true;
  const lineLength = Math.hypot(pattern.rowStep, pattern.colStep);
  return Math.abs(crossProduct) <= lineLength * 0.5;
}

export function selectBeamVictims(
  target: DiceInstanceState,
  pattern: BeamPattern,
  dice: readonly DiceInstanceState[],
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId,
  footprintCellsForDie: (die: DiceInstanceState) => FootprintCell[]
): DiceInstanceState[] {
  if (!target.gridPosition) return [];
  const targetSide = boardSideForDie(target);
  const targetPosition = getBeamGridPosition(target.gridPosition, targetSide);
  return dice.filter((die) => (
    die.ownerId === target.ownerId
    && die.zone === 'board'
    && !die.isDestroyed
    && Boolean(die.gridPosition)
    && boardSideForDie(die) === targetSide
    && (die.instanceId === target.instanceId || footprintCellsForDie(die).some((cell) => (
      isOnBeamPattern(targetPosition, getBeamGridPosition(cell, targetSide), pattern)
    )))
  ));
}

export interface BeamTargetLine {
  target: DiceInstanceState & { gridPosition: { row: number; col: number } };
  pattern: BeamPattern;
}

export function selectBeamTargetLine(
  state: MatchBattleState,
  attacker: DiceInstanceState,
  preferredTarget: DiceInstanceState | undefined,
  mode: DiceTargetingMode,
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId,
  getAttackDistance: (attacker: DiceInstanceState, target: DiceInstanceState) => number
): BeamTargetLine | undefined {
  if (!attacker.gridPosition) return undefined;
  const enemyOwner = attacker.ownerId === 'player' ? 'enemy' : 'player';
  const attackerPosition = getBeamGridPosition(attacker.gridPosition, boardSideForDie(attacker));
  const candidates = state.dice
    .filter((die): die is DiceInstanceState & { gridPosition: { row: number; col: number } } =>
      die.ownerId === enemyOwner
      && die.zone === 'board'
      && !die.isDestroyed
      && Boolean(die.gridPosition)
    )
    .map((die) => {
      const pattern = resolveBeamPattern(attackerPosition, getBeamGridPosition(die.gridPosition!, boardSideForDie(die)));
      return pattern ? { die, pattern, distance: getAttackDistance(attacker, die) } : undefined;
    })
    .filter((entry): entry is { die: DiceInstanceState & { gridPosition: { row: number; col: number } }; pattern: BeamPattern; distance: number } => entry !== undefined);

  if (preferredTarget?.gridPosition && preferredTarget.ownerId === enemyOwner && !preferredTarget.isDestroyed) {
    const forced = candidates.find((entry) => entry.die.instanceId === preferredTarget.instanceId);
    if (forced) return { target: forced.die, pattern: forced.pattern };
  }

  const byNear = [...candidates].sort((a, b) => a.distance - b.distance || a.die.gridPosition.row - b.die.gridPosition.row || a.die.gridPosition.col - b.die.gridPosition.col);
  const byFar = [...candidates].sort((a, b) => b.distance - a.distance || b.die.gridPosition.row - a.die.gridPosition.row || b.die.gridPosition.col - a.die.gridPosition.col);
  if (mode === 'Furthest') return byFar[0] ? { target: byFar[0].die, pattern: byFar[0].pattern } : undefined;
  if (mode === 'Strongest') {
    const strongest = [...candidates].sort((a, b) => b.die.currentHealth - a.die.currentHealth || b.die.maxHealth - a.die.maxHealth || a.distance - b.distance)[0];
    return strongest ? { target: strongest.die, pattern: strongest.pattern } : undefined;
  }
  if (mode === 'Weakest') {
    const weakest = [...candidates].sort((a, b) => a.die.currentHealth - b.die.currentHealth || a.die.maxHealth - b.die.maxHealth || a.distance - b.distance)[0];
    return weakest ? { target: weakest.die, pattern: weakest.pattern } : undefined;
  }
  if (mode === 'Random') {
    const random = securePick(candidates);
    return random ? { target: random.die, pattern: random.pattern } : undefined;
  }
  return byNear[0] ? { target: byNear[0].die, pattern: byNear[0].pattern } : undefined;
}
