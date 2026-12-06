import type { DiceDefinition, SkillModifiers } from '../types.js';
import { skillBoolean, skillUnlocked } from './Modifiers.js';

/**
 * One `hasSkillX` activation guard. The registry key owns the flag;
 * mechanics stay in the engine and modules only add guards and shape resolution.
 */
export interface ServerSkillModule {
  isActive: (modifiers: SkillModifiers | undefined) => boolean;
}

/** A module that is active exactly when its named boolean flag is set. */
export function createFlagSkill(flag: string): ServerSkillModule {
  return { isActive: (modifiers) => skillBoolean(modifiers, flag) };
}

/** A module with its own activation rule over the skill modifiers. */
export function createSkillModule(isActive: ServerSkillModule['isActive']): ServerSkillModule {
  return { isActive };
}

export function hasUnlockedSkillModule(
  definition: DiceDefinition,
  classLevel: number,
  module: ServerSkillModule
): boolean {
  return definition.skills.some((skill) => skillUnlocked(skill, classLevel) && module.isActive(skill.modifiers));
}
