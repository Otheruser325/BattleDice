import type { SkillModifiers } from '../types.js';
import { skillBoolean, skillNumber } from './Modifiers.js';
import { createSkillModule } from './SkillModule.js';
import { addScopeStack, resolveScopeShotDamage as resolveSharedScopeShotDamage, resolveScopeVolleyDamage, type ScopeSequenceResult, type ScopeShotDamageInput as SharedScopeShotDamageInput, type ScopeShotResult } from '../../shared/combatContracts.js';

export { addScopeStack };

export const scopeSkill = createSkillModule((modifiers) => skillBoolean(modifiers, 'hasScope'));

export function scopeShotChance(modifiers: SkillModifiers | undefined): number {
  if (!scopeSkill.isActive(modifiers)) return 0;
  return Math.max(0, Math.min(1, skillNumber(modifiers, 'scopeChance') ?? 1));
}

export function rollScopeShot(modifiers: SkillModifiers | undefined, random: () => number): boolean {
  const chance = scopeShotChance(modifiers);
  return chance > 0 && random() < chance;
}

export interface ScopeShotDamageInput extends SharedScopeShotDamageInput {
  modifiers: SkillModifiers | undefined;
  stacks?: number;
}

export function resolveScopeShotDamage(input: ScopeShotDamageInput): number {
  if (!scopeSkill.isActive(input.modifiers)) return 0;
  return resolveSharedScopeShotDamage({
    basicDamage: input.basicDamage,
    scopeDamage: skillNumber(input.modifiers, 'scopeDamage'),
    scopeDamageMult: skillNumber(input.modifiers, 'scopeDamageMult'),
    scopeDamageIncreasePerStack: skillNumber(input.modifiers, 'scopeDamageIncreasePerStack'),
    scopeStacks: input.stacks
  });
}

export interface ScopeShotSequenceHost<T> {
  fire(target: T, damage: number, proportionalDamage: number): ScopeShotResult & { stop?: boolean };
}


export interface ScopeStateOwner {
  mana: Record<string, number>;
}

/** Scope stack state has one accessor pair; the die's mana record is its storage. */
export function readScopeStacks(die: ScopeStateOwner): number {
  return Math.max(0, Math.floor(die.mana['scopeStacks'] ?? 0));
}

export function writeScopeStacks(die: ScopeStateOwner, stacks: number): void {
  die.mana['scopeStacks'] = Math.max(0, Math.floor(stacks));
}

export function hasScopeMark(die: ScopeStateOwner): boolean {
  return die.mana['scopeMarked'] === 1;
}

export function executeScopeShotSequence<T>(input: {
  firstTarget: T;
  projectiles: number;
  basicDamage: number;
  proportionalDamage?: number;
  modifiers: SkillModifiers | undefined;
  stacks?: number;
  maxStacks?: number;
  host: ScopeShotSequenceHost<T>;
}): ScopeSequenceResult {
  const target = input.firstTarget;
  let stacks = Math.max(0, Math.floor(input.stacks ?? 0));
  if (!scopeSkill.isActive(input.modifiers)) {
    return { dealt: 0, absorbed: 0, defeated: false, critical: false, hits: 0, stacks };
  }
  const shots = Number.isFinite(input.projectiles) ? Math.max(1, Math.floor(input.projectiles)) : 1;
  const volley = resolveScopeVolleyDamage({
    basicDamage: input.basicDamage,
    proportionalDamage: input.proportionalDamage,
    shots,
    scopeDamage: skillNumber(input.modifiers, 'scopeDamage'),
    scopeDamageMult: skillNumber(input.modifiers, 'scopeDamageMult'),
    scopeDamageIncreasePerStack: skillNumber(input.modifiers, 'scopeDamageIncreasePerStack'),
    scopeStacks: stacks
  });
  const hit = input.host.fire(target, volley.damage, volley.proportional);
  const defeated = hit.defeated || hit.killed;
  if (defeated) stacks = addScopeStack(stacks, input.maxStacks);
  return {
    dealt: hit.dealt,
    absorbed: hit.absorbed,
    defeated,
    critical: hit.critical,
    hits: hit.stop && hit.dealt <= 0 ? 0 : shots,
    stacks
  };
}
