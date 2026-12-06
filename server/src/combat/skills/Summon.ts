import type { SkillModifiers } from '../types.js';
import { skillBoolean, skillNumber, skillString } from './Modifiers.js';
import { createSkillModule } from './SkillModule.js';

export interface SummonShape {
  type: string;
  count: number;
  pattern?: Array<[number, number]>;
  allowRoll: boolean;
  selfTransform: boolean;
}

export const summonSkill = createSkillModule((modifiers) => (
  Boolean(skillString(modifiers, 'summonType'))
));

function normalizeSummonPattern(value: unknown): Array<[number, number]> | undefined {
  if (!Array.isArray(value)) return undefined;
  const pattern = value.flatMap((entry): Array<[number, number]> => (
    Array.isArray(entry) && entry.length >= 2 && typeof entry[0] === 'number' && typeof entry[1] === 'number'
      ? [[Math.trunc(entry[0]), Math.trunc(entry[1])]]
      : []
  ));
  return pattern.length > 0 ? pattern : undefined;
}

export function resolveSummonShape(modifiers: SkillModifiers | undefined): SummonShape | undefined {
  if (!summonSkill.isActive(modifiers)) return undefined;
  const type = skillString(modifiers, 'summonType')!;
  return {
    type,
    count: Math.max(1, Math.floor(skillNumber(modifiers, 'summonCount') ?? 1)),
    pattern: normalizeSummonPattern(modifiers?.summonPattern),
    allowRoll: skillBoolean(modifiers, 'allowSummonedDieToRoll'),
    selfTransform: skillBoolean(modifiers, 'summonSelfTransform')
  };
}
