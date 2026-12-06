import type { DiceInstanceState, DiceOwnerId } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { resolveRicochetHits, selectRicochetVictims, type RicochetHit } from '../BattleState';
import { createSkillModule } from './SkillModule';

const ricochetModule = createSkillModule('ricochet', 'Ricochet', (meta) => meta?.hasRicochet === true);

export const traceRicochetSkill = ricochetModule.trace;
export const isRicochetSkill = ricochetModule.isActive;

export interface RicochetPlan {
  victims: DiceInstanceState[];
  hits: RicochetHit[];
}

export interface RicochetPlanInput {
  attacker: DiceInstanceState;
  target: DiceInstanceState;
  dice: readonly DiceInstanceState[];
  meta: DiceSkillRuntimeMeta | undefined;
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId;
  sameSideDistance: (first: DiceInstanceState, second: DiceInstanceState) => number;
  crossBoardDistance: (first: DiceInstanceState, second: DiceInstanceState) => number;
  baseDamage: number;
}

function resolveRicochetShape(meta: DiceSkillRuntimeMeta | undefined): { count: number; range: number; dropOff: number } | undefined {
  if (!isRicochetSkill(meta)) return undefined;
  const count = Math.max(0, Math.floor(meta?.ricochetCount ?? 1));
  if (count <= 0) return undefined;
  return {
    count,
    range: Math.max(1, meta?.ricochetRange ?? 2),
    dropOff: Math.min(1, Math.max(0, meta?.ricochetDropOff ?? 1))
  };
}

export function planRicochet(input: RicochetPlanInput): RicochetPlan | undefined {
  const shape = resolveRicochetShape(input.meta);
  if (!shape) return undefined;
  const victims = selectRicochetVictims(
    input.attacker,
    input.target,
    input.dice,
    shape.count,
    shape.range,
    input.boardSideForDie,
    input.sameSideDistance,
    input.crossBoardDistance
  );
  if (victims.length === 0) return undefined;
  return { victims, hits: resolveRicochetHits(victims, input.baseDamage, shape.dropOff) };
}

export interface RicochetHealPlan {
  die: DiceInstanceState;
  amount: number;
}

export interface RicochetHealInput {
  meta: DiceSkillRuntimeMeta | undefined;
  healAmount: number;
  primary: DiceInstanceState;
  dice: readonly DiceInstanceState[];
  distance: (first: DiceInstanceState, second: DiceInstanceState) => number;
}

/** Healing ricochet uses the same flag/count/range/drop-off rules as damage ricochet. */
export function planRicochetHeal(input: RicochetHealInput): RicochetHealPlan[] {
  if (input.meta?.healOnAttack !== true) return [];
  const shape = resolveRicochetShape(input.meta);
  if (!shape) return [];
  return input.dice
    .filter((die) =>
      die.ownerId === input.primary.ownerId
      && die.zone === 'board'
      && !die.isDestroyed
      && Boolean(die.gridPosition)
      && die.instanceId !== input.primary.instanceId
      && die.currentHealth < die.maxHealth
    )
    .map((die) => ({ die, distance: input.distance(input.primary, die) }))
    .filter(({ distance }) => distance <= shape.range)
    .sort((a, b) =>
      (a.die.currentHealth / a.die.maxHealth) - (b.die.currentHealth / b.die.maxHealth)
      || a.distance - b.distance
      || a.die.instanceId.localeCompare(b.die.instanceId)
    )
    .slice(0, shape.count)
    .map(({ die }, index) => ({
      die,
      amount: Math.max(1, Math.floor(input.healAmount * Math.pow(shape.dropOff, index + 1)))
    }));
}
