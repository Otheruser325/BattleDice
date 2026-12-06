import type { SkillModifiers } from '../types.js';
import { skillBoolean, skillNumber, skillString } from './Modifiers.js';
import { createSkillModule } from './SkillModule.js';

export interface MeteorShape {
  damage: number;
  count: number;
  randomOrientation: boolean;
  poolType?: string;
  poolDuration?: number;
  poolPattern: Array<[number, number]>;
}

export const meteorSkill = createSkillModule((modifiers) => (
  skillBoolean(modifiers, 'hasMeteor')
  && Math.max(0, Math.floor(skillNumber(modifiers, 'meteorCount') ?? 1)) >= 1
));

export function resolveMeteorShape(
  modifiers: SkillModifiers | undefined,
  fallbackDamage: number
): MeteorShape | undefined {
  if (!meteorSkill.isActive(modifiers)) return undefined;
  return {
    damage: skillNumber(modifiers, 'meteorDamage') ?? fallbackDamage,
    count: Math.max(1, Math.floor(skillNumber(modifiers, 'meteorCount') ?? 1)),
    randomOrientation: skillBoolean(modifiers, 'meteorRandomOrientation'),
    poolType: skillString(modifiers, 'meteorPoolType'),
    poolDuration: skillNumber(modifiers, 'meteorPoolDuration'),
    poolPattern: resolvePoolPattern(modifiers?.meteorPoolPattern)
  };
}

function resolvePoolPattern(value: unknown): Array<[number, number]> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is [number, number] => Array.isArray(entry)
      && entry.length >= 2
      && typeof entry[0] === 'number'
      && typeof entry[1] === 'number')
    .map((entry) => [Math.floor(entry[0]), Math.floor(entry[1])]);
}
