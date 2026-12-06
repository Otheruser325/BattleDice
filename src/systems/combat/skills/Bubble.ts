import type { DiceInstanceState, DiceStatusEffect, DiceTargetingMode } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { DebugManager } from '../../../utils/DebugManager';
import { NEGATIVE_STATUS_EFFECTS } from '../StatusEffects';
import { createSkillModule } from './SkillModule';

export function isBubbleSkill(meta: BubbleSkillModifiers | undefined): boolean {
  return meta?.hasBubble === true;
}

const bubbleModule = createSkillModule('bubble', 'Bubble', isBubbleSkill);

export const traceBubbleSkill = bubbleModule.trace;

export function traceBubbleGrant(details: Record<string, unknown>): void {
  bubbleModule.traceEvent(details);
}

export function traceBubbleConsumption(details: Record<string, unknown>): void {
  DebugManager.log('SkillModules', 'Bubble: consumed', { module: 'bubble', enabled: true, ...details });
}

export interface BubbleDieRecord {
  instanceId: string;
  bubbleStacks?: number;
  bubbleCriticalChance?: number;
  bubbleCriticalDamage?: number;
}

export interface BubbleGrant {
  maxStacks?: number;
  criticalChanceIncrease?: number;
  criticalDamageIncrease?: number;
}

export interface BubbleGrantResult {
  stacks: number;
  maxStacks: number;
  gained: number;
  critChance: number;
  critDamage: number;
}

export interface BubbleApplication {
  count: number;
  maxStacks: number;
  criticalChanceIncrease: number;
  criticalDamageIncrease: number;
  castOnSelf: boolean;
  oncePerMatch: boolean;
  target?: DiceInstanceState;
}

export interface BubbleSkillModifiers {
  hasBubble?: boolean;
  bubbleCount?: number;
  maxBubbleStacks?: number;
  bubbleCriticalChanceIncrease?: number;
  bubbleCriticalDamageIncrease?: number;
  bubbleIsCastOnSelf?: boolean;
  triggersOncePerMatch?: boolean;
}

export interface BubbleGrantState {
  getStacks: (instanceId: string) => number;
  hasGranted: (onceKey: string) => boolean;
  markGranted: (onceKey: string) => void;
  grant: (instanceId: string, grant: BubbleGrant) => BubbleGrantResult | undefined;
}

export interface BubbleGrantAssignment {
  target: DiceInstanceState;
  grant: BubbleGrantResult;
}

/** One selection context: candidates plus the two rules needed to choose and cap a recipient. */
export interface BubbleSelection<T extends { die: DiceInstanceState }> {
  candidates: readonly T[];
  select: (candidates: T[]) => DiceInstanceState | undefined;
  getStacks: (instanceId: string) => number;
}

interface BubbleGrantSink {
  state: BubbleGrantState;
  onGrant: (source: DiceInstanceState, assignment: BubbleGrantAssignment, bubble: BubbleApplication) => void;
  onApplied?: () => void;
}

export interface PassiveBubbleContext {
  meta?: DiceSkillRuntimeMeta;
  blocked?: boolean;
  onceKey?: string;
}

/**
 * Everything the Bubble rules need from the battle. The scene supplies one host instead of a
 * separate callback per function, so selection, grants and once-per-match bookkeeping stay in this
 * module while rendering and logging stay in the scene.
 */
export interface BubbleModuleHost<T extends { die: DiceInstanceState }> {
  state: BubbleGrantState;
  selectionFor: (source: DiceInstanceState, mode?: DiceTargetingMode) => BubbleSelection<T>;
  onGrant: (source: DiceInstanceState, assignment: BubbleGrantAssignment, bubble: BubbleApplication) => void;
  onApplied?: (source?: DiceInstanceState, meta?: DiceSkillRuntimeMeta) => void;
  contextFor?: (source: DiceInstanceState) => PassiveBubbleContext;
  markOnce?: (onceKey: string) => void;
}

function getBubbleGrantKey(sourceInstanceId: string, targetInstanceId: string): string {
  return `${sourceInstanceId}:${targetInstanceId}`;
}

function getBubbleMaxStacks(maxStacks?: number): number {
  return Math.max(0, Number.isFinite(maxStacks) ? Math.floor(maxStacks!) : 1);
}

export function isActiveBubbleEligible(meta: BubbleSkillModifiers | undefined): boolean {
  return !isBubbleSkill(meta) || createBubbleApplication(meta) !== undefined;
}

export function createBubbleApplication(
  meta: BubbleSkillModifiers | undefined,
  target?: DiceInstanceState,
  castOnSelf?: boolean
): BubbleApplication | undefined {
  if (!isBubbleSkill(meta)) return undefined;
  const count = Math.max(0, Math.floor(Number.isFinite(meta.bubbleCount) ? meta.bubbleCount! : 1));
  const maxStacks = getBubbleMaxStacks(meta.maxBubbleStacks);
  if (count <= 0 || maxStacks <= 0) return undefined;
  return {
    count,
    maxStacks,
    criticalChanceIncrease: Math.max(0, meta.bubbleCriticalChanceIncrease ?? 0),
    criticalDamageIncrease: Math.max(0, meta.bubbleCriticalDamageIncrease ?? 0),
    castOnSelf: castOnSelf ?? meta.bubbleIsCastOnSelf === true,
    oncePerMatch: meta.triggersOncePerMatch === true,
    target
  };
}

function canReceiveBubble(
  instanceId: string,
  maxStacks: number | undefined,
  getStacks: (instanceId: string) => number
): boolean {
  return getStacks(instanceId) < getBubbleMaxStacks(maxStacks);
}

export function selectBubbleRecipient<T extends { die: DiceInstanceState }>(
  source: DiceInstanceState,
  bubble: BubbleApplication,
  selection: BubbleSelection<T>
): DiceInstanceState | undefined {
  const { candidates, select, getStacks } = selection;
  const liveSource = candidates.find(({ die }) => die.instanceId === source.instanceId && !die.isDestroyed)?.die ?? source;
  if (bubble.castOnSelf && !liveSource.isDestroyed) return liveSource;
  const hasCapacity = (die: DiceInstanceState | undefined): die is DiceInstanceState =>
    Boolean(die && die.ownerId === liveSource.ownerId && !die.isDestroyed && canReceiveBubble(die.instanceId, bubble.maxStacks, getStacks));
  if (bubble.target && bubble.target.ownerId === source.ownerId) {
    const target = candidates.find(({ die }) => die.instanceId === bubble.target!.instanceId && !die.isDestroyed)?.die;
    if (hasCapacity(target)) return target;
  }
  const eligible = candidates.filter(({ die }) =>
    die.ownerId === liveSource.ownerId
    && die.instanceId !== liveSource.instanceId
    && hasCapacity(die)
  );
  const ally = select(eligible);
  if (hasCapacity(ally)) return ally;
  return hasCapacity(liveSource) ? liveSource : undefined;
}

function allocateBubbleGrants<T extends { die: DiceInstanceState }>(
  source: DiceInstanceState,
  bubble: BubbleApplication,
  selection: BubbleSelection<T>,
  state: BubbleGrantState
): BubbleGrantAssignment[] {
  if (bubble.count <= 0) return [];
  const onceKeyFor = (targetId: string) => getBubbleGrantKey(source.instanceId, targetId);
  const getStacks = (instanceId: string) => bubble.oncePerMatch && state.hasGranted(onceKeyFor(instanceId))
    ? Number.MAX_SAFE_INTEGER
    : state.getStacks(instanceId);
  if (bubble.castOnSelf && bubble.oncePerMatch && state.hasGranted(onceKeyFor(source.instanceId))) return [];

  const scopedSelection: BubbleSelection<T> = { ...selection, getStacks };
  const assignments: BubbleGrantAssignment[] = [];
  const onceKeys = new Set<string>();
  for (let remaining = Math.floor(bubble.count); remaining > 0; remaining -= 1) {
    const target = selectBubbleRecipient(source, bubble, scopedSelection);
    if (!target) break;
    const grant = state.grant(target.instanceId, {
      maxStacks: bubble.maxStacks,
      criticalChanceIncrease: bubble.criticalChanceIncrease,
      criticalDamageIncrease: bubble.criticalDamageIncrease
    });
    if (!grant) break;
    assignments.push({ target, grant });
    if (bubble.oncePerMatch) onceKeys.add(onceKeyFor(target.instanceId));
  }
  if (assignments.length > 0) onceKeys.forEach((key) => state.markGranted(key));
  return assignments;
}

function applyBubbleApplication<T extends { die: DiceInstanceState }>(
  source: DiceInstanceState,
  bubble: BubbleApplication | undefined,
  selection: BubbleSelection<T>,
  sink: BubbleGrantSink
): boolean {
  if (!bubble || bubble.count <= 0) return false;
  const allocation = allocateBubbleGrants(source, bubble, selection, sink.state);
  if (allocation.length === 0) return false;
  allocation.forEach((assignment) => sink.onGrant(source, assignment, bubble));
  sink.onApplied?.();
  return true;
}

export class BubbleSkillModule<T extends { die: DiceInstanceState }> {
  constructor(private readonly host: BubbleModuleHost<T>) {}

  private selectionFor(source: DiceInstanceState, mode?: DiceTargetingMode): BubbleSelection<T> {
    return this.host.selectionFor(source, mode);
  }

  private sink(): BubbleGrantSink {
    return {
      state: this.host.state,
      onGrant: this.host.onGrant
    };
  }

  selectActiveTarget(
    source: DiceInstanceState,
    meta: BubbleSkillModifiers | undefined,
    mode?: DiceTargetingMode
  ): DiceInstanceState | undefined {
    const bubble = createBubbleApplication(meta);
    if (!bubble) return undefined;
    return selectBubbleRecipient(source, bubble, this.selectionFor(source, mode));
  }

  apply(source: DiceInstanceState, bubble: BubbleApplication | undefined, meta?: DiceSkillRuntimeMeta): boolean {
    const sink = this.sink();
    sink.onApplied = () => this.host.onApplied?.(source, meta);
    return applyBubbleApplication(source, bubble, this.selectionFor(source), sink);
  }

  grantPassiveAtCombatStart(boardDice: readonly DiceInstanceState[]): void {
    const contextFor = this.host.contextFor;
    if (!contextFor) return;
    boardDice.forEach((source) => {
      const context = contextFor(source);
      if (context.blocked) return;
      const bubble = createBubbleApplication(context.meta, source, true);
      const applied = bubble ? this.apply(source, bubble, context.meta) : false;
      if (applied && context.onceKey) this.host.markOnce?.(context.onceKey);
    });
  }
}

/**
 * Bubble stacks and their crit bonuses. The scene owns rendering and persistence; this owns the stack
 * clamping and once-per-match bookkeeping so grants cannot drift between the maps and the die record.
 */
export class BubbleState {
  private readonly stacksByInstance = new Map<string, number>();
  private readonly critChanceByInstance = new Map<string, number>();
  private readonly critDamageByInstance = new Map<string, number>();
  private readonly appliedOnce = new Set<string>();

  reset(): void {
    this.stacksByInstance.clear();
    this.critChanceByInstance.clear();
    this.critDamageByInstance.clear();
    this.appliedOnce.clear();
  }

  syncFromDice(dice: readonly BubbleDieRecord[]): void {
    this.stacksByInstance.clear();
    this.critChanceByInstance.clear();
    this.critDamageByInstance.clear();
    dice.forEach((die) => {
      if ((die.bubbleStacks ?? 0) <= 0) return;
      this.stacksByInstance.set(die.instanceId, die.bubbleStacks!);
      this.critChanceByInstance.set(die.instanceId, die.bubbleCriticalChance ?? 0);
      this.critDamageByInstance.set(die.instanceId, die.bubbleCriticalDamage ?? 0);
    });
  }

  getStacks(instanceId: string): number {
    return this.stacksByInstance.get(instanceId) ?? 0;
  }

  getCritChance(instanceId: string): number {
    return this.critChanceByInstance.get(instanceId) ?? 0;
  }

  getCritDamage(instanceId: string): number {
    return this.critDamageByInstance.get(instanceId) ?? 0;
  }

  set(instanceId: string, stacks: number, critChance: number, critDamage: number): void {
    if (stacks > 0) {
      this.stacksByInstance.set(instanceId, stacks);
      this.critChanceByInstance.set(instanceId, critChance);
      this.critDamageByInstance.set(instanceId, critDamage);
      return;
    }
    this.stacksByInstance.delete(instanceId);
    this.critChanceByInstance.delete(instanceId);
    this.critDamageByInstance.delete(instanceId);
  }

  hasGranted(onceKey: string): boolean {
    return this.appliedOnce.has(onceKey);
  }

  markGranted(onceKey: string): void {
    this.appliedOnce.add(onceKey);
  }

  consume(instanceId: string, effect: DiceStatusEffect): { stacks: number; critChance: number; critDamage: number } | undefined {
    if (!NEGATIVE_STATUS_EFFECTS.has(effect)) return undefined;
    const stacks = this.getStacks(instanceId);
    if (stacks <= 0) return undefined;
    const remaining = stacks - 1;
    const critChance = remaining > 0 ? this.getCritChance(instanceId) : 0;
    const critDamage = remaining > 0 ? this.getCritDamage(instanceId) : 0;
    this.set(instanceId, remaining, critChance, critDamage);
    return { stacks: remaining, critChance, critDamage };
  }

  /** Adds exactly one stack; callers own batch allocation and stack caps. */
  grant(instanceId: string, bubble: BubbleGrant): BubbleGrantResult | undefined {
    const current = this.getStacks(instanceId);
    const maxStacks = getBubbleMaxStacks(bubble.maxStacks);
    const next = Math.min(maxStacks, current + 1);
    if (next <= current) return undefined;
    const critChance = Math.max(this.getCritChance(instanceId), bubble.criticalChanceIncrease ?? 0);
    const critDamage = Math.max(this.getCritDamage(instanceId), bubble.criticalDamageIncrease ?? 0);
    this.set(instanceId, next, critChance, critDamage);
    return { stacks: next, maxStacks, gained: next - current, critChance, critDamage };
  }
}
