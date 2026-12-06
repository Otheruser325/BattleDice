import type { SkillModifiers } from '../types.js';
import { skillBoolean, skillNumber, skillString } from './Modifiers.js';
import { createSkillModule } from './SkillModule.js';

const HOLY_SWORD_BOSS_EFFECTIVENESS = 0.25;

export const holySwordSkill = createSkillModule((modifiers) => skillBoolean(modifiers, 'hasHolySword'));

export function holySwordChance(modifiers: SkillModifiers | undefined): number {
  if (!holySwordSkill.isActive(modifiers)) return 0;
  return Math.max(0, Math.min(1, skillNumber(modifiers, 'holySwordChance') ?? 0));
}

export interface HolySwordTarget {
  currentHealth: number;
  maxHealth: number;
  isBoss: boolean;
}

export interface HolySwordPlan {
  damage: number;
  heal: boolean;
}

export function resolveHolySwordDamage(input: HolySwordTarget & { modifiers: SkillModifiers | undefined }): number {
  if (!holySwordSkill.isActive(input.modifiers)) return 0;
  const reference = skillString(input.modifiers, 'holySwordProportionalType') === 'max'
    ? input.maxHealth
    : input.currentHealth;
  const health = Number.isFinite(reference) ? Math.max(0, reference) : 0;
  const rate = Math.max(0, skillNumber(input.modifiers, 'holySwordProportionalAmount') ?? 0);
  if (health <= 0 || rate <= 0) return 0;
  const effectiveness = input.isBoss ? HOLY_SWORD_BOSS_EFFECTIVENESS : 1;
  return Math.max(1, Math.floor(health * rate * effectiveness));
}

export function resolveHolySwordPlan(
  modifiers: SkillModifiers | undefined,
  target: HolySwordTarget
): HolySwordPlan | undefined {
  const damage = resolveHolySwordDamage({ ...target, modifiers });
  if (damage <= 0) return undefined;
  return { damage, heal: skillBoolean(modifiers, 'healOnAttack') };
}

export interface HolySwordSequenceHost<T> {
  getLiveTarget(target: T): T | undefined;
  plan(target: T): HolySwordPlan | undefined;
  fire(target: T, damage: number): { dealt: number; critical: boolean; defeated: boolean; killed: boolean };
  heal(target: T, amount: number): { displayed: number; critical: boolean };
}

export interface HolySwordSequenceResult<T> {
  hits: number;
  total: number;
  critical: boolean;
  lastTarget: T | undefined;
}

export function executeHolySwordSequence<T>(input: {
  target: T;
  projectiles: number;
  rapidFireIncrease?: number;
  host: HolySwordSequenceHost<T>;
}): HolySwordSequenceResult<T> {
  const liveTarget = input.host.getLiveTarget(input.target);
  if (!liveTarget) return { hits: 0, total: 0, critical: false, lastTarget: undefined };
  const plan = input.host.plan(liveTarget);
  if (!plan) return { hits: 0, total: 0, critical: false, lastTarget: liveTarget };
  const shots = (Number.isFinite(input.projectiles) ? Math.max(1, Math.floor(input.projectiles)) : 1)
    + (Number.isFinite(input.rapidFireIncrease) ? Math.max(0, Math.floor(input.rapidFireIncrease ?? 0)) : 0);
  const volleyDamage = Math.max(1, plan.damage * shots);
  if (plan.heal) {
    const healResult = input.host.heal(liveTarget, volleyDamage);
    if (healResult.displayed <= 0) return { hits: 0, total: 0, critical: false, lastTarget: liveTarget };
    return { hits: shots, total: healResult.displayed, critical: healResult.critical, lastTarget: liveTarget };
  }
  const hit = input.host.fire(liveTarget, volleyDamage);
  return { hits: shots, total: hit.dealt, critical: hit.critical, lastTarget: liveTarget };
}
