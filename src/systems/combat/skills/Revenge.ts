import type { DiceDefinition, DiceInstanceState, DiceTargetingMode } from '../../../types/game';
import { getRuntimeSkillMeta, getValidSkillDefinitions, resolveSkillHookFlags, type SkillHookSource } from '../../DiceSkills';
import { getSkillLockClass } from '../../DiceSkills';
import { createSkillModule } from './SkillModule';

export function isRevengeSkill(source?: { modifiers?: SkillHookSource } & SkillHookSource): boolean {
  return resolveSkillHookFlags(source?.modifiers ?? source).hasRevenge;
}

const revengeModule = createSkillModule('revenge', 'Revenge', isRevengeSkill);

export const traceRevengeSkill = revengeModule.trace;

export function findConfiguredRevengeSkill(
  definition: DiceDefinition,
  classLevel: number
): ReturnType<typeof getValidSkillDefinitions>[number] | undefined {
  return getValidSkillDefinitions(definition).find((skill) => {
    const lockClass = getSkillLockClass(skill);
    return isRevengeSkill(skill)
      && skill.modifiers.revengeThresholdRate !== undefined
      && (lockClass === undefined || classLevel >= lockClass);
  });
}

export interface RevengeResolution {
  hits: number;
  damage: number;
  range: number;
  mode: DiceTargetingMode;
  missingHealRate?: number;
}

export function resolveRevengeResolution(
  die: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number,
  previousHealth: number,
  currentHealth: number
): RevengeResolution | undefined {
  const maxHealth = Math.max(1, die.maxHealth);
  const revengeSkill = getValidSkillDefinitions(definition).find((skill) => {
    const threshold = skill.modifiers?.revengeThresholdRate;
    const lockClass = getSkillLockClass(skill);
    return isRevengeSkill(skill)
      && typeof threshold === 'number'
      && Number.isFinite(threshold)
      && previousHealth >= maxHealth * threshold
      && currentHealth < maxHealth * threshold
      && (lockClass === undefined || classLevel >= lockClass);
  });
  if (!revengeSkill) return undefined;

  const meta = getRuntimeSkillMeta({ ...definition, skills: [revengeSkill] }, undefined, true);
  const threshold = Math.max(0, Math.min(1, meta.revengeThresholdRate ?? 0));
  const hits = Math.max(0, Math.floor(Number.isFinite(meta.revengeHits) ? meta.revengeHits! : 1));
  if (threshold <= 0 || hits <= 0) return undefined;
  return {
    hits,
    damage: Math.max(1, Math.floor(meta.revengeDamage ?? definition.attack)),
    range: Math.max(1, meta.revengeRange ?? definition.range),
    mode: meta.skillTargeting ?? meta.targetingMode ?? 'Nearest',
    missingHealRate: meta.missingHealRate === undefined
      ? undefined
      : Math.max(0, Math.min(1, meta.missingHealRate))
  };
}
