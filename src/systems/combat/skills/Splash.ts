import type { DiceDefinition, DiceInstanceState, DiceOwnerId } from '../../../types/game';
import { resolvePipScaledDamage, type DiceSkillRuntimeMeta } from '../../DiceSkills';
import { getConnectedBoardDistance } from '../CombatRange';
import { createSkillModule } from './SkillModule';

export interface FootprintCell {
  row: number;
  col: number;
}

const splashModule = createSkillModule('splash', 'Splash', (meta) => meta?.hasSplash === true);


export const traceSplashSkill = splashModule.trace;
export const isSplashSkill = splashModule.isActive;

function computeSplashDamage(
  meta: DiceSkillRuntimeMeta,
  definition: DiceDefinition,
  pips: number
): number {
  return resolvePipScaledDamage(meta.splashDamage, definition.attack, meta.splashDamageRate, meta.splashDamageRatesByPip, pips);
}

export function resolveSplashDamageAmount(
  meta: DiceSkillRuntimeMeta | undefined,
  definition: DiceDefinition,
  pips: number
): number | undefined {
  return isSplashSkill(meta) ? computeSplashDamage(meta!, definition, pips) : undefined;
}

export function planSplashEffect(input: {
  meta: DiceSkillRuntimeMeta | undefined;
  definition: DiceDefinition;
  attacker: DiceInstanceState;
  target: DiceInstanceState;
  foes: readonly DiceInstanceState[];
  pips: number;
  footprintForDie?: (die: DiceInstanceState) => number;
  boardSideForDie?: (die: DiceInstanceState) => DiceInstanceState['ownerId'];
}): AreaSkillPlan | undefined {
  if (!isSplashSkill(input.meta)) return undefined;
  const targets = selectFoeAreaTargets(
    input.attacker.ownerId,
    input.target,
    input.foes,
    1,
    input.footprintForDie,
    input.boardSideForDie
  );
  if (targets.length === 0) return undefined;
  return {
    targets,
    damage: computeSplashDamage(input.meta!, input.definition, input.pips)
  };
}

export function selectFoeAreaTargets(
  attackerOwnerId: DiceInstanceState['ownerId'],
  source: DiceInstanceState,
  candidates: readonly DiceInstanceState[],
  radius: number,
  footprintForDie?: (die: DiceInstanceState) => number,
  boardSideForDie?: (die: DiceInstanceState) => DiceInstanceState['ownerId']
): DiceInstanceState[] {
  const maxDistance = Math.max(0, Math.floor(radius));
  return candidates.filter((candidate) =>
    candidate.instanceId !== source.instanceId
    && candidate.ownerId !== attackerOwnerId
    && candidate.zone === 'board'
    && !candidate.isDestroyed
    && Boolean(candidate.gridPosition)
    && getConnectedBoardDistance(source, candidate, boardSideForDie, footprintForDie) <= maxDistance
  );
}

export function footprintDistance(
  first: readonly FootprintCell[],
  second: readonly FootprintCell[],
  axis: 'chebyshev' | 'row'
): number {
  let best = Number.POSITIVE_INFINITY;
  for (const firstCell of first) {
    for (const secondCell of second) {
      const rowDelta = Math.abs(firstCell.row - secondCell.row);
      const colDelta = Math.abs(firstCell.col - secondCell.col);
      best = Math.min(best, axis === 'row' ? rowDelta : Math.max(rowDelta, colDelta));
    }
  }
  return best;
}

export interface AreaSkillPlan {
  targets: DiceInstanceState[];
  damage: number;
}

function getFootprintWidth(cells: readonly FootprintCell[]): number {
  if (cells.length === 0) return 1;
  const rows = cells.map((cell) => cell.row);
  const cols = cells.map((cell) => cell.col);
  return Math.max(1, Math.max(...rows) - Math.min(...rows) + 1, Math.max(...cols) - Math.min(...cols) + 1);
}

/** The one radius-1 area rule shared by splash, active areas and copied plans. */
export function resolveAreaTargets(
  attackerOwnerId: DiceOwnerId,
  source: DiceInstanceState,
  dice: readonly DiceInstanceState[],
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId,
  footprintCellsForDie: (die: DiceInstanceState) => FootprintCell[]
): DiceInstanceState[] {
  return selectFoeAreaTargets(
    attackerOwnerId,
    source,
    dice,
    1,
    (die) => getFootprintWidth(footprintCellsForDie(die)),
    boardSideForDie
  );
}

export function resolveSplashPlan(
  attacker: DiceInstanceState,
  target: DiceInstanceState,
  dice: readonly DiceInstanceState[],
  damage: number,
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId,
  footprintCellsForDie: (die: DiceInstanceState) => FootprintCell[]
): AreaSkillPlan {
  return {
    targets: resolveAreaTargets(attacker.ownerId, target, dice, boardSideForDie, footprintCellsForDie),
    damage: Math.max(1, Math.floor(damage))
  };
}

export function resolveActiveAreaPlan(
  target: DiceInstanceState,
  dice: readonly DiceInstanceState[],
  damage: number,
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId,
  footprintCellsForDie: (die: DiceInstanceState) => FootprintCell[],
  attacker?: DiceInstanceState
): AreaSkillPlan {
  const attackerOwner = attacker?.ownerId ?? (target.ownerId === 'player' ? 'enemy' : 'player');
  return {
    targets: resolveAreaTargets(attackerOwner, target, dice, boardSideForDie, footprintCellsForDie),
    damage
  };
}
