import type { SkillModifiers } from '../types.js';
import { skillBoolean, skillNumber } from './Modifiers.js';
import { createSkillModule } from './SkillModule.js';

export interface RicochetShape {
  count: number;
  range: number;
  dropOff: number;
}

export const ricochetSkill = createSkillModule((modifiers) => {
  const count = skillNumber(modifiers, 'ricochetCount');
  return skillBoolean(modifiers, 'hasRicochet') && (count === undefined || count > 0);
});

export function resolveRicochetShape(
  modifiers: SkillModifiers | undefined,
  healing = false
): RicochetShape | undefined {
  if (!ricochetSkill.isActive(modifiers)) return undefined;
  if (healing && !skillBoolean(modifiers, 'healOnAttack')) return undefined;
  const count = Math.max(0, Math.floor(skillNumber(modifiers, 'ricochetCount') ?? 1));
  if (count <= 0) return undefined;
  const rawDropOff = skillNumber(modifiers, 'ricochetDropOff');
  return {
    count,
    range: Math.max(1, Math.floor(skillNumber(modifiers, 'ricochetRange') ?? 2)),
    dropOff: rawDropOff === undefined ? 1 : Math.max(0, Math.min(1, rawDropOff))
  };
}
