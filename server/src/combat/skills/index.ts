import type { DiceDefinition, SkillModifiers } from '../types.js';
import { createFlagSkill, hasUnlockedSkillModule } from './SkillModule.js';
import { beamSkill } from './Beam.js';
import { bubbleSkill } from './Bubble.js';
import { cardOrbitSkill } from './CardOrbit.js';
import { growthSkill } from './Growth.js';
import { holySwordSkill } from './HolySword.js';
import { meteorSkill } from './Meteor.js';
import { nuclearSkill } from './Nuclear.js';
import { pierceSkill } from './Pierce.js';
import { revengeSkill } from './Revenge.js';
import { ricochetSkill } from './Ricochet.js';
import { scopeSkill } from './Scope.js';
import { summonSkill } from './Summon.js';

export * from './Beam.js';
export * from './Bubble.js';
export * from './CardOrbit.js';
export * from './Growth.js';
export * from './HolySword.js';
export * from './Meteor.js';
export * from './Nuclear.js';
export * from './Pierce.js';
export * from './Revenge.js';
export * from './Ricochet.js';
export * from './Scope.js';
export * from './Summon.js';
export type { ServerSkillModule } from './SkillModule.js';

// Flag-only hooks: the engine owns their mechanics, so they need no module file of their own.
export const SERVER_SKILL_MODULES = {
  hasSplash: createFlagSkill('hasSplash'),
  hasHeatwave: createFlagSkill('hasHeatwave'),
  hasChain: createFlagSkill('hasChain'),
  hasRevive: createFlagSkill('hasRevive'),
  hasMeteor: meteorSkill,
  hasBeam: beamSkill,
  hasPierce: pierceSkill,
  hasHammer: createFlagSkill('hasHammer'),
  hasLock: createFlagSkill('hasLock'),
  hasGrowth: growthSkill,
  hasPlague: createFlagSkill('hasPlague'),
  hasNuclear: nuclearSkill,
  hasRicochet: ricochetSkill,
  hasRevenge: revengeSkill,
  hasBubble: bubbleSkill,
  hasSummon: summonSkill,
  hasCardOrbit: cardOrbitSkill,
  hasScope: scopeSkill,
  hasHolySword: holySwordSkill
} as const satisfies Record<string, import('./SkillModule.js').ServerSkillModule>;

export type ServerSkillHookFlag = keyof typeof SERVER_SKILL_MODULES;

export const SERVER_SKILL_HOOK_FLAGS = Object.keys(SERVER_SKILL_MODULES) as ServerSkillHookFlag[];

export function isServerSkillActive(modifiers: SkillModifiers | undefined, flag: ServerSkillHookFlag): boolean {
  return SERVER_SKILL_MODULES[flag].isActive(modifiers);
}

export function hasUnlockedSkillFlag(
  definition: DiceDefinition,
  classLevel: number,
  flag: ServerSkillHookFlag
): boolean {
  return hasUnlockedSkillModule(definition, classLevel, SERVER_SKILL_MODULES[flag]);
}
