import type { DiceDefinition, DiceInstanceState, DiceOwnerId } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { createSkillModule } from './SkillModule';

const pierceModule = createSkillModule('pierce', 'Pierce', (meta) => meta?.hasPierce === true);


export const tracePierceSkill = pierceModule.trace;
export const isPierceSkill = pierceModule.isActive;

export interface PierceStrikePlan {
  damage: number;
  pierceDamage: number;
  pierceRange: number;
}

export function planPierceStrike(meta: DiceSkillRuntimeMeta | undefined, definition: DiceDefinition): PierceStrikePlan | undefined {
  if (!isPierceSkill(meta)) return undefined;
  return {
    damage: meta?.skillDamage ?? definition.attack,
    pierceDamage: meta?.pierceBehindDamage ?? definition.attack,
    pierceRange: Math.max(1, Math.floor(meta?.pierceBehindRange ?? 1))
  };
}

export function selectPierceTargets(
  attacker: DiceInstanceState,
  target: DiceInstanceState,
  dice: readonly DiceInstanceState[],
  range: number,
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId,
  footprintCellsForDie: (die: DiceInstanceState) => Array<{ row: number; col: number }>,
  footprintForDie?: (die: DiceInstanceState) => number
): DiceInstanceState[] {
  if (!attacker.gridPosition || !target.gridPosition || range <= 0) return [];
  const rowStep = Math.sign(target.gridPosition.row - attacker.gridPosition.row);
  const colStep = boardSideForDie(attacker) === 'player' ? 1 : -1;
  const targetBoardSide = boardSideForDie(target);
  const targetFootprint = Math.max(1, footprintForDie?.(target) ?? Math.round(Math.sqrt(footprintCellsForDie(target).length)));
  const enemies = dice.filter((die) =>
    die.ownerId === target.ownerId
    && die.zone === 'board'
    && !die.isDestroyed
    && Boolean(die.gridPosition)
    && boardSideForDie(die) === targetBoardSide
  );
  const targets: DiceInstanceState[] = [];
  const hitIds = new Set<string>();
  for (let index = targetFootprint; index < targetFootprint + range; index++) {
    const row = target.gridPosition.row + rowStep * index;
    const col = target.gridPosition.col + colStep * index;
    for (const die of enemies) {
      if (die.instanceId === target.instanceId || hitIds.has(die.instanceId)) continue;
      if (!footprintCellsForDie(die).some((cell) => cell.row === row && cell.col === col)) continue;
      hitIds.add(die.instanceId);
      targets.push(die);
    }
  }
  return targets;
}
