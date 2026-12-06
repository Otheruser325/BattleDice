import type { SkillModifiers } from '../types.js';
import { skillNumber } from './Modifiers.js';
import { createFlagSkill } from './SkillModule.js';

export const growthSkill = createFlagSkill('hasGrowth');

export function resolveGrowthDelta(
  modifiers: SkillModifiers | undefined,
  random: () => number
): number | undefined {
  if (!growthSkill.isActive(modifiers)) return undefined;
  const delta = Math.max(1, Math.abs(skillNumber(modifiers, 'growthDelta') ?? 1));
  const chance = Math.max(0, Math.min(1, skillNumber(modifiers, 'growthChance') ?? 1));
  return random() < chance ? delta : -delta;
}
