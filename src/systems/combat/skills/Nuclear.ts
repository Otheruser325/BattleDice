import type { DiceInstanceState, DiceOwnerId } from '../../../types/game';
import type { DiceSkillRuntimeMeta, SkillHookSource } from '../../DiceSkills';
import { getNuclearAreaDimensions, resolveSkillHookFlags } from '../../DiceSkills';
import { createSkillModule } from './SkillModule';

export function isNuclearSkill(meta: SkillHookSource | undefined): boolean {
  return resolveSkillHookFlags(meta).hasNuclear;
}

const nuclearModule = createSkillModule('nuclear', 'Nuclear', isNuclearSkill);

export const traceNuclearSkill = nuclearModule.trace;

export interface NuclearStrikePlan {
  origin: { row: number; col: number };
  top: number;
  left: number;
  rows: number;
  cols: number;
  victims: DiceInstanceState[];
}

export function resolveNuclearStrikePlan(
  source: DiceInstanceState,
  dice: readonly DiceInstanceState[],
  nuclearArea: number[] | string | undefined,
  footprintCells: (die: DiceInstanceState) => Array<{ row: number; col: number }>,
  gridSize = 5
): NuclearStrikePlan | undefined {
  if (!source.gridPosition) return undefined;
  const origin = { row: source.gridPosition.row, col: gridSize - 1 - source.gridPosition.col };
  const { rows, cols } = getNuclearAreaDimensions(nuclearArea);
  const top = origin.row - Math.floor(rows / 2);
  const left = origin.col - Math.floor(cols / 2);
  const enemyOwner: DiceOwnerId = source.ownerId === 'player' ? 'enemy' : 'player';
  const victims = dice.filter((die) =>
    die.ownerId === enemyOwner && die.zone === 'board' && !die.isDestroyed && die.gridPosition
    && footprintCells(die).some((cell) => cell.row >= top && cell.row < top + rows && cell.col >= left && cell.col < left + cols)
  );
  return { origin, top, left, rows, cols, victims };
}

export interface NuclearStrikeContext {
  used: ReadonlySet<string>;
  allowRepeat?: boolean;
  footprintCells: (die: DiceInstanceState) => Array<{ row: number; col: number }>;
  gridSize?: number;
}

/** The hasNuclear gate, once-per-match guard and blast geometry all live here. */
export function planNuclearStrike(
  source: DiceInstanceState,
  dice: readonly DiceInstanceState[],
  meta: DiceSkillRuntimeMeta,
  context: NuclearStrikeContext
): NuclearStrikePlan | undefined {
  if (!isNuclearSkill(meta)) return undefined;
  if (!context.allowRepeat && context.used.has(source.instanceId)) return undefined;
  if (!source.gridPosition) return undefined;
  return resolveNuclearStrikePlan(source, dice, meta.nuclearArea, context.footprintCells, context.gridSize);
}
