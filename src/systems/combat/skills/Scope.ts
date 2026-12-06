import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { addScopeStack, resolveScopeVolleyDamage } from '../../DiceSkills';
import { secureChance } from '../../../utils/RandomManager';
import type { ScopeSequenceResult, ScopeShotResult } from '../../../../server/src/shared/combatContracts';
import { createSkillModule } from './SkillModule';

const scopeModule = createSkillModule('scope', 'Scope', (meta) => meta?.hasScope === true);

export const traceScopeSkill = scopeModule.trace;
export const isScopeSkill = scopeModule.isActive;

/** Client-side owner for Scope stacks and per-die marks. */
export class ScopeState {
  readonly stacks = new Map<string, number>();
  readonly marks = new Set<string>();

  getStacks(instanceId: string): number {
    return Math.max(0, Math.floor(this.stacks.get(instanceId) ?? 0));
  }

  setStacks(instanceId: string, stacks: number): void {
    const next = Math.max(0, Math.floor(stacks));
    if (next > 0) this.stacks.set(instanceId, next);
    else this.stacks.delete(instanceId);
  }

  clearStacks(): void {
    this.stacks.clear();
  }

  isMarked(instanceId: string): boolean {
    return this.marks.has(instanceId);
  }

  mark(instanceId: string): void {
    this.marks.add(instanceId);
  }

  unmark(instanceId: string): void {
    this.marks.delete(instanceId);
  }

  replaceMarks(instanceIds: Iterable<string>): void {
    this.marks.clear();
    for (const instanceId of instanceIds) this.marks.add(instanceId);
  }
}

export function addScopeKillStack(stacks: number, meta: DiceSkillRuntimeMeta | undefined): number {
  return addScopeStack(stacks, meta?.maxScopeStacks);
}

/** A scope shot is a hasScope mechanic with its own chance clamp and roll, not a scene-side check. */
export function rollScopeShot(meta: DiceSkillRuntimeMeta | undefined): boolean {
  if (!isScopeSkill(meta)) return false;
  const chance = Math.max(0, Math.min(1, meta?.scopeChance ?? 1));
  return chance > 0 && secureChance(chance);
}

export function planScopeShot<Die>(input: {
  meta: DiceSkillRuntimeMeta | undefined;
  target?: Die;
  healTarget?: Die;
}): { target: Die; meta: DiceSkillRuntimeMeta } | undefined {
  if (!input.meta || !isScopeSkill(input.meta)) return undefined;
  const target = input.meta.healOnAttack ? input.healTarget : input.target;
  if (!target || !rollScopeShot(input.meta)) return undefined;
  return { target, meta: input.meta };
}

export interface ScopeShotOutcome extends ScopeShotResult {
  stop?: boolean;
  stacks: number;
}

export interface ScopeShotExecutionHost<Die> {
  getStacks: () => number;
  setStacks: (stacks: number) => void;
  heal: (target: Die, amount: number) => { healed: number; critical: boolean; appliedHealed: number; targetFull: boolean };
  lockOn: (target: Die) => Promise<void>;
  damage: (target: Die, amount: number, proportionalDamage: number) => Promise<ScopeShotResult>;
}

export async function executeScopeShot<Die>(input: {
  attackerId: string;
  target: Die;
  targetId: string;
  basicDamage: number;
  proportionalDamage?: number;
  shots?: number;
  meta: DiceSkillRuntimeMeta;
  critical?: boolean;
  host: ScopeShotExecutionHost<Die>;
}): Promise<ScopeShotOutcome> {
  const { target, meta, host } = input;
  const currentStacks = host.getStacks();
  const volley = resolveScopeVolleyDamage({
    basicDamage: input.basicDamage,
    proportionalDamage: input.proportionalDamage,
    shots: input.shots,
    scopeDamage: meta.scopeDamage,
    scopeDamageMult: meta.scopeDamageMult,
    scopeDamageIncreasePerStack: meta.scopeDamageIncreasePerStack,
    scopeStacks: currentStacks
  });
  if (meta.healOnAttack) {
    const heal = host.heal(target, volley.damage + volley.proportional);
    traceScopeSkill(meta, { attacker: input.attackerId, target: input.targetId, stacks: currentStacks, healed: heal.healed });
    return {
      dealt: heal.healed,
      absorbed: 0,
      defeated: false,
      killed: false,
      critical: heal.critical,
      stop: heal.appliedHealed <= 0 || heal.targetFull,
      stacks: currentStacks
    };
  }
  await host.lockOn(target);
  const hit = await host.damage(target, volley.damage, volley.proportional);
  const scoredKill = hit.defeated || hit.killed;
  const nextStacks = scoredKill ? addScopeKillStack(currentStacks, meta) : currentStacks;
  traceScopeSkill(meta, { attacker: input.attackerId, target: input.targetId, stacks: nextStacks, defeated: scoredKill });
  if (nextStacks > currentStacks) host.setStacks(nextStacks);
  return {
    dealt: hit.dealt,
    absorbed: hit.absorbed,
    defeated: scoredKill,
    killed: hit.killed,
    critical: input.critical ?? hit.critical,
    stacks: nextStacks
  };
}

export interface ScopeShotSequenceInput<Die> {
  target: Die;
  /** Projectiles carried by the basic attack this scope shot replaces. */
  projectileCount: number;
  isLive: (die: Die) => boolean;
  fire: (target: Die, shots: number) => Promise<ScopeShotOutcome>;
}

/** Resolves every scope projectile as one locked volley against the pre-hit target. */
export async function fireScopeShotSequence<Die>(
  input: ScopeShotSequenceInput<Die>
): Promise<ScopeSequenceResult> {
  const shots = Number.isFinite(input.projectileCount)
    ? Math.max(1, Math.floor(input.projectileCount))
    : 1;
  if (!input.isLive(input.target)) return { dealt: 0, absorbed: 0, defeated: false, critical: false, hits: 0, stacks: 0 };
  const outcome = await input.fire(input.target, shots);
  return {
    dealt: outcome.dealt,
    absorbed: outcome.absorbed,
    defeated: outcome.defeated,
    critical: outcome.critical,
    hits: outcome.stop && outcome.dealt <= 0 ? 0 : shots,
    stacks: outcome.stacks
  };
}
