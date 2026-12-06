import type { DiceSkillRuntimeMeta, SkillHookSource } from '../../DiceSkills';
import { getEnabledSkillHookNames, getSkillLockClass, getValidSkillDefinitions } from '../../DiceSkills';
import { DebugManager } from '../../../utils/DebugManager';
import type { DiceDefinition, DiceSkillDefinition, DiceSkillType } from '../../../types/game';

/**
 * Logs only when this module actually resolved for the supplied trigger meta. Generic hook tracing
 * reports every flag on the die, which made an unused passive splash look like it fired during an
 * active chain; this keeps each module's debug line truthful.
 */
export interface SkillModuleBinding {
  id: string;
  label: string;
  isActive: (meta: DiceSkillRuntimeMeta | undefined) => boolean;
  trace: (meta: DiceSkillRuntimeMeta | undefined, details?: Record<string, unknown>) => boolean;
  traceEvent: (details?: Record<string, unknown>, event?: string) => void;
}

export function createSkillModule(
  id: string,
  label: string,
  isActive: (meta: DiceSkillRuntimeMeta | undefined) => boolean
): SkillModuleBinding {
  return {
    id,
    label,
    isActive,
    trace: (meta, details) => traceSkillModule({ id, label, isActive }, meta, details),
    traceEvent: (details = {}, event = 'triggered') => {
      if (!DebugManager.isEnabled()) return;
      DebugManager.log('SkillModules', `${label}: ${event}`, { module: id, enabled: true, ...details });
    }
  };
}

function traceSkillModule(
  module: Pick<SkillModuleBinding, 'id' | 'label' | 'isActive'>,
  meta: DiceSkillRuntimeMeta | undefined,
  details: Record<string, unknown> = {}
): boolean {
  const active = module.isActive(meta);
  if (!active) return false;
  DebugManager.log('SkillModules', `${module.label}: triggered`, {
    module: module.id,
    enabled: true,
    ...details
  });
  return true;
}

export interface SkillTriggerReference {
  definition: DiceDefinition;
  type: DiceSkillType;
  index?: number;
  classLevel?: number;
}

function isAvailableSkill(skill: DiceSkillDefinition, classLevel?: number): boolean {
  if (skill.adjacencyBlocked === true) return false;
  return classLevel === undefined || (getSkillLockClass(skill) ?? 1) <= classLevel;
}

function resolveTriggerIdentity(reference: SkillTriggerReference): Record<string, unknown> {
  const skills = getValidSkillDefinitions(reference.definition);
  if (reference.index !== undefined) {
    const skill = reference.index >= 0 ? skills[reference.index] : undefined;
    return skill && isAvailableSkill(skill, reference.classLevel)
      ? { skillIndex: reference.index, skillTitle: skill.title }
      : {};
  }
  const matches = skills
    .map((skill, index) => ({ skill, index }))
    .filter(({ skill }) => skill.type === reference.type && isAvailableSkill(skill, reference.classLevel));
  if (matches.length === 1) return { skillIndex: matches[0]!.index, skillTitle: matches[0]!.skill.title };
  if (matches.length > 1) {
    return {
      skillIndices: matches.map(({ index }) => index),
      skillTitles: matches.map(({ skill }) => skill.title)
    };
  }
  return {};
}

/**
 * One line per hook resolution, tagged with the skill type that produced it. The flag list is
 * capability metadata, not proof this caster used each path; module traces report actual triggers so
 * an active chain does not look like a passive splash fired too.
 */
export function traceSkillTrigger(
  trigger: string,
  meta: SkillHookSource | undefined,
  details?: Record<string, unknown>,
  skill?: SkillTriggerReference
): void {
  if (!DebugManager.isEnabled()) return;
  DebugManager.log('SkillTriggers', `${trigger}: resolved`, {
    ...details,
    trigger,
    ...(skill ? resolveTriggerIdentity(skill) : {}),
    enabledFlags: getEnabledSkillHookNames(meta)
  });
}
