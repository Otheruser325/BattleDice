import type { DiceDefinition, TargetingMode } from '../types.js';
import { skillNumber, skillString, skillUnlocked } from './Modifiers.js';
import { createFlagSkill } from './SkillModule.js';

export interface RevengePlan {
  hits: number;
  damage: number;
  range: number;
  mode: TargetingMode;
}

export const revengeSkill = createFlagSkill('hasRevenge');

export function resolveRevengePlan(
  definition: DiceDefinition,
  classLevel: number,
  maxHealth: number,
  previousHealth: number,
  currentHealth: number
): RevengePlan | undefined {
  const skill = definition.skills.find((candidate) => (
    skillUnlocked(candidate, classLevel)
    && revengeSkill.isActive(candidate.modifiers)
    && skillNumber(candidate.modifiers, 'revengeThresholdRate') !== undefined
  ));
  if (!skill) return undefined;
  const threshold = Math.max(0, Math.min(1, skillNumber(skill.modifiers, 'revengeThresholdRate') ?? 0));
  if (threshold <= 0 || previousHealth < maxHealth * threshold || currentHealth >= maxHealth * threshold) {
    return undefined;
  }
  const hits = Math.max(0, Math.floor(skillNumber(skill.modifiers, 'revengeHits') ?? 1));
  if (hits <= 0) return undefined;
  return {
    hits,
    damage: skillNumber(skill.modifiers, 'revengeDamage') ?? definition.attack,
    range: Math.max(1, Math.floor(skillNumber(skill.modifiers, 'revengeRange') ?? definition.range)),
    mode: (skillString(skill.modifiers, 'skillTargeting') ?? definition.targetingMode) as TargetingMode
  };
}
