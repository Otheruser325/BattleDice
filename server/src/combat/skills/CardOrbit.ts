import type { SkillModifiers } from '../types.js';
import { selectCardSwarmTarget, type CardSwarmHitResult, type CardSwarmSequenceResult } from '../../shared/combatContracts.js';
import { skillBoolean, skillNumber } from './Modifiers.js';
import { createSkillModule } from './SkillModule.js';

export { selectCardSwarmTarget };

export interface CardSwarmPlan {
  hits: number;
  damageRate: number;
}

export const cardOrbitSkill = createSkillModule((modifiers) => (
  skillBoolean(modifiers, 'hasCardOrbit') && skillBoolean(modifiers, 'unleashCardOrbit')
));

export function resolveCardSwarmPlan(modifiers: SkillModifiers | undefined): CardSwarmPlan | undefined {
  if (!cardOrbitSkill.isActive(modifiers)) return undefined;
  const hits = Math.max(0, Math.floor(skillNumber(modifiers, 'cardOrbitCount') ?? 0));
  if (hits <= 0) return undefined;
  return {
    hits,
    damageRate: Math.max(0.01, skillNumber(modifiers, 'cardOrbitDamageRate') ?? 1)
  };
}

export interface CardSwarmExecutionHost<Die> {
  liveTarget?: (target: Die) => Die | undefined;
  isFullHealth: (target: Die) => boolean;
  heal: (target: Die, amount: number) => { displayed: number; critical: boolean };
  damage: (target: Die, amount: number, hitIndex?: number, hitCount?: number) => CardSwarmHitResult;
}

export type CardSwarmExecutionResult = CardSwarmSequenceResult;

export function executeCardSwarmSequence<Die>(input: {
  target: Die;
  healing: boolean;
  hits: number;
  healAmount: number;
  damageAmount: number;
  host: CardSwarmExecutionHost<Die>;
}): CardSwarmExecutionResult {
  const result: CardSwarmExecutionResult = { totalAmount: 0, hits: 0, anyCritical: false, defeatedCount: 0 };
  for (let card = 0; card < input.hits; card += 1) {
    const current = input.host.liveTarget ? input.host.liveTarget(input.target) : input.target;
    if (!current) break;
    if (input.healing) {
      if (input.host.isFullHealth(current)) break;
      const healed = input.host.heal(current, input.healAmount);
      if (healed.displayed <= 0) break;
      result.totalAmount += healed.displayed;
      result.anyCritical = result.anyCritical || healed.critical;
      result.hits += 1;
      continue;
    }
    const hit = input.host.damage(current, input.damageAmount, card, input.hits);
    result.totalAmount += hit.dealt;
    result.anyCritical = result.anyCritical || hit.critical;
    result.hits += 1;
    if (hit.defeated || hit.killed) {
      result.defeatedCount += 1;
      break;
    }
  }
  return result;
}
