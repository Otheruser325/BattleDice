import type { DiceSkillDefinition, SkillModifiers } from '../types.js';

export function skillNumber(modifiers: SkillModifiers | undefined, key: string): number | undefined {
  const raw = modifiers?.[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
}

export function skillString(modifiers: SkillModifiers | undefined, key: string): string | undefined {
  const raw = modifiers?.[key];
  return typeof raw === 'string' ? raw : undefined;
}

export function skillBoolean(modifiers: SkillModifiers | undefined, key: string): boolean {
  return modifiers?.[key] === true;
}

export function skillUnlocked(skill: DiceSkillDefinition, classLevel: number): boolean {
  const unlock = skillNumber(skill.modifiers, 'unlockAtClass');
  return unlock === undefined || classLevel >= unlock;
}
