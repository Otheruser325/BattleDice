/** Pure combat contracts shared by the browser client and the server build. */

export type CombatTargetingMode = 'Nearest' | 'Furthest' | 'Strongest' | 'Weakest' | 'Random' | string;

export interface TargetCandidate<T> {
  die: T;
  distance: number;
  row: number;
  col: number;
  instanceId: string;
  health: number;
  maxHealth?: number;
}

function nearOrder<T>(a: TargetCandidate<T>, b: TargetCandidate<T>, useDistance: boolean): number {
  return (useDistance ? a.distance - b.distance : 0)
    || a.row - b.row
    || a.col - b.col
    || a.instanceId.localeCompare(b.instanceId);
}

export interface TargetSortOptions {
  /** Range-agnostic selections have no distance to compare, so ordering falls back to board position. */
  ignoreDistance?: boolean;
}

/** One ordering policy for both runtimes; callers resolve Random before sorting. */
export function sortTargetCandidates<T>(
  candidates: readonly TargetCandidate<T>[],
  mode: CombatTargetingMode,
  options?: TargetSortOptions
): TargetCandidate<T>[] {
  const useDistance = options?.ignoreDistance !== true;
  if (mode === 'Nearest') return [...candidates].sort((a, b) => nearOrder(a, b, useDistance));
  if (mode === 'Furthest') return [...candidates].sort((a, b) => nearOrder(b, a, useDistance));
  if (mode === 'Strongest') {
    return [...candidates].sort((a, b) => b.health - a.health || nearOrder(a, b, useDistance));
  }
  if (mode === 'Weakest') {
    return [...candidates].sort((a, b) => (
      a.health - b.health
      || (a.maxHealth ?? 0) - (b.maxHealth ?? 0)
      || nearOrder(a, b, useDistance)
    ));
  }
  return [...candidates].sort((a, b) => nearOrder(a, b, useDistance));
}

export interface CardSwarmSequenceResult {
  totalAmount: number;
  hits: number;
  anyCritical: boolean;
  defeatedCount: number;
}

export function selectCardSwarmTarget<T>(foes: readonly T[], random: () => number): T | undefined {
  if (foes.length === 0) return undefined;
  const index = Math.min(foes.length - 1, Math.max(0, Math.floor(random() * foes.length)));
  return foes[index];
}

export interface ScopeShotDamageInput {
  basicDamage: number;
  scopeDamage?: number;
  scopeDamageMult?: number;
  scopeDamageIncreasePerStack?: number;
  scopeStacks?: number;
}

export function resolveScopeShotDamage(input: ScopeShotDamageInput): number {
  const basicDamage = Number.isFinite(input.basicDamage) ? Math.max(1, input.basicDamage) : 1;
  const fixedDamage = typeof input.scopeDamage === 'number' && Number.isFinite(input.scopeDamage) && input.scopeDamage > 0
    ? input.scopeDamage
    : undefined;
  const multiplier = input.scopeDamageMult === undefined
    ? 10
    : typeof input.scopeDamageMult === 'number' && Number.isFinite(input.scopeDamageMult) && input.scopeDamageMult > 0
      ? input.scopeDamageMult
      : 1;
  const baseDamage = fixedDamage ?? basicDamage * multiplier;
  const perStack = typeof input.scopeDamageIncreasePerStack === 'number' && Number.isFinite(input.scopeDamageIncreasePerStack)
    ? Math.max(0, input.scopeDamageIncreasePerStack)
    : 0;
  const stacks = typeof input.scopeStacks === 'number' && Number.isFinite(input.scopeStacks)
    ? Math.max(0, Math.floor(input.scopeStacks))
    : 0;
  return Math.max(1, Math.floor(baseDamage * (1 + stacks * perStack)));
}

export interface ScopeVolleyDamageInput extends ScopeShotDamageInput {
  shots?: number;
  proportionalDamage?: number;
}

export interface ScopeVolleyDamage {
  damage: number;
  proportional: number;
}

/** Resolves a whole scope volley once: the per-shot multiplier is floored per shot, and proportional damage rides outside it. */
export function resolveScopeVolleyDamage(input: ScopeVolleyDamageInput): ScopeVolleyDamage {
  const shots = typeof input.shots === 'number' && Number.isFinite(input.shots)
    ? Math.max(1, Math.floor(input.shots))
    : 1;
  const proportional = typeof input.proportionalDamage === 'number' && Number.isFinite(input.proportionalDamage)
    ? Math.max(0, input.proportionalDamage)
    : 0;
  return {
    damage: resolveScopeShotDamage(input) * shots,
    proportional: Math.floor(proportional * shots)
  };
}

export function addScopeStack(currentStacks: number, maxStacks?: number): number {
  const current = Number.isFinite(currentStacks) ? Math.max(0, Math.floor(currentStacks)) : 0;
  if (typeof maxStacks !== 'number' || !Number.isFinite(maxStacks)) return current + 1;
  return Math.min(Math.max(0, Math.floor(maxStacks)), current + 1);
}

export interface ScopeShotResult {
  dealt: number;
  absorbed: number;
  defeated: boolean;
  killed: boolean;
  critical: boolean;
}

export interface CardSwarmHitResult {
  dealt: number;
  critical: boolean;
  defeated: boolean;
  killed: boolean;
}

/** Aggregate shape returned by every multi-shot scope volley. */
export interface ScopeSequenceResult {
  dealt: number;
  absorbed: number;
  defeated: boolean;
  critical: boolean;
  hits: number;
  stacks: number;
}