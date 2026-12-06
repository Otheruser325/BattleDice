import type { DiceDefinition, DiceInstanceState, DiceOwnerId } from '../../../types/game';
import { resolvePipScaledDamage, type DiceSkillRuntimeMeta } from '../../DiceSkills';
import { createSkillModule } from './SkillModule';
import { footprintDistance, selectFoeAreaTargets, type AreaSkillPlan, type FootprintCell } from './Splash';

const heatwaveModule = createSkillModule('heatwave', 'Heatwave', (meta) => meta?.hasHeatwave === true);


export const traceHeatwaveSkill = heatwaveModule.trace;
export const isHeatwaveSkill = heatwaveModule.isActive;

export function resolveHeatwaveDamageAmount(
  meta: DiceSkillRuntimeMeta | undefined,
  definition: DiceDefinition,
  pips: number
): number | undefined {
  if (!isHeatwaveSkill(meta)) return undefined;
  return resolvePipScaledDamage(meta!.heatwaveDamage, definition.attack, meta!.heatwaveDamageRate, meta!.heatwaveDamageRatesByPip, pips);
}

export function selectHeatwaveTargets(
  caster: DiceInstanceState,
  candidates: readonly DiceInstanceState[],
  radius: number,
  footprintForDie?: (die: DiceInstanceState) => number,
  boardSideForDie?: (die: DiceInstanceState) => DiceInstanceState['ownerId']
): DiceInstanceState[] {
  if (!caster.gridPosition) return [];
  return selectFoeAreaTargets(caster.ownerId, caster, candidates, radius, footprintForDie, boardSideForDie);
}

export function resolveHeatwavePlan(
  attacker: DiceInstanceState,
  dice: readonly DiceInstanceState[],
  radius: number,
  damage: number,
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId,
  footprintCellsForDie: (die: DiceInstanceState) => FootprintCell[],
  distanceWithBoardSides: (first: DiceInstanceState, second: DiceInstanceState) => number
): AreaSkillPlan {
  const maxDistance = Math.max(0, Math.floor(radius));
  const enemyOwner = attacker.ownerId === 'player' ? 'enemy' : 'player';
  const attackerSide = boardSideForDie(attacker);
  const attackerCells = footprintCellsForDie(attacker);
  const targets = !attacker.gridPosition ? [] : dice.filter((die) =>
    die.ownerId === enemyOwner
    && die.zone === 'board'
    && !die.isDestroyed
    && Boolean(die.gridPosition)
    && footprintDistance(attackerCells, footprintCellsForDie(die), 'row') <= maxDistance
    && (boardSideForDie(die) === attackerSide
      ? footprintDistance(attackerCells, footprintCellsForDie(die), 'chebyshev') <= maxDistance
      : distanceWithBoardSides(attacker, die) <= maxDistance)
  );
  return { targets, damage: Math.max(1, Math.floor(damage)) };
}
