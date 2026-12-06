import type { DiceDefinition, DiceInstanceState, DiceOwnerId } from '../../../types/game';
import { resolveSkillHookFlags, type DiceSkillRuntimeMeta } from '../../DiceSkills';
import { getConnectedPlusPatternTiles, type ConnectedBoardTile } from '../CombatRange';
import { createSkillModule } from './SkillModule';

/** Meteor activates from its flag and a positive strike count; damage falls back to the die's attack. */
export function isMeteorSkill(meta: DiceSkillRuntimeMeta | undefined): boolean {
  return resolveSkillHookFlags(meta).hasMeteor && Math.max(0, Math.floor(meta?.meteorCount ?? 1)) >= 1;
}

const meteorModule = createSkillModule('meteor', 'Meteor', isMeteorSkill);

export const traceMeteorSkill = meteorModule.trace;

export interface MeteorStrikePlan {
  damage: number;
  poolType?: string;
  poolDuration?: number;
  poolPattern?: Array<[number, number]>;
  meteorCount: number;
  meteorRandomOrientation: boolean;
}

export function planMeteorStrike(
  meta: DiceSkillRuntimeMeta | undefined,
  definition: DiceDefinition
): MeteorStrikePlan | undefined {
  if (!isMeteorSkill(meta)) return undefined;
  return {
    damage: meta!.meteorDamage ?? definition.attack,
    poolType: meta!.meteorPoolType,
    poolDuration: meta!.meteorPoolDuration,
    poolPattern: meta!.meteorPoolPattern,
    meteorCount: Math.max(1, Math.floor(meta!.meteorCount ?? 1)),
    meteorRandomOrientation: meta!.meteorRandomOrientation ?? false
  };
}

export function resolveMeteorImpactTiles(origin: ConnectedBoardTile): ConnectedBoardTile[] {
  return getConnectedPlusPatternTiles(origin).filter((tile) => tile.boardSide === origin.boardSide);
}

export function selectMeteorImpactVictims(
  dice: readonly DiceInstanceState[],
  impactTiles: ReadonlyArray<{ row: number; col: number; boardSide: DiceOwnerId }>,
  enemyOwner: DiceOwnerId,
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId,
  footprintCellsForDie: (die: DiceInstanceState) => Array<{ row: number; col: number }>
): DiceInstanceState[] {
  const seen = new Set<string>();
  const victims: DiceInstanceState[] = [];
  for (const tile of impactTiles) {
    for (const die of dice) {
      if (die.ownerId !== enemyOwner || die.zone !== 'board' || die.isDestroyed || seen.has(die.instanceId)) continue;
      if (boardSideForDie(die) !== tile.boardSide) continue;
      if (!footprintCellsForDie(die).some((cell) => cell.row === tile.row && cell.col === tile.col)) continue;
      seen.add(die.instanceId);
      victims.push(die);
    }
  }
  return victims;
}
