import type {
  DiceDefinition,
  DiceInstanceState,
  DiceOwnerId,
  DiceSkillType,
  DiceStatusEffect,
  DiceTargetingMode,
  MatchBattleState
} from '../../types/game';
import { CHAIN_NO_TARGET_CAP, getChainTargetLimit, getRuntimeSkillMeta, getRuntimeSkillMetaForTrigger, resolveDamage, resolveNuclearStrikeDamage, resolveSkillHookFlags, type DiceSkillRuntimeMeta, type SkillHookFlags, type SkillHookSource } from '../DiceSkills';
export { resolveSkillHookFlags, type SkillHookFlags, type SkillHookSource };
import { resolveHitScope, resolveReviveStats, type HitScope, type HitScopeFlags } from './CombatSkills.ts';
import { canReviveFromSkill, resolveReviveChance } from './skills/Revive';
export { resolveHitScope };
export type { HitScope, HitScopeFlags };
import { getClosestConnectedBoardOffset, getCombatDistance, getConnectedPlusPatternTiles, getFootprintAdjustedRange, type ConnectedBoardTile } from './CombatRange.ts';
import { resolveActiveAreaPlan, resolveSplashPlan, type AreaSkillPlan } from './skills/Splash';
import { resolveHeatwavePlan } from './skills/Heatwave';
import { resolveMeteorImpactTiles, selectMeteorImpactVictims } from './skills/Meteor';
import { planNuclearStrike, resolveNuclearStrikePlan, type NuclearStrikePlan } from './skills/Nuclear';
import { selectPierceTargets } from './skills/Pierce';
import { selectJudgmentHammerPlan, type JudgmentHammerPlan } from './skills/Hammer';
import { BattleChainController, type BattleChainHost } from './skills/Chain';
import { getBeamGridPosition, isOnBeamPattern, resolveBeamPattern, selectBeamTargetLine, type BeamPattern, type BeamTargetLine } from './skills/Beam';
import { planSkillLocks, registerLockTarget, selectLockCandidates, type LockPlanHost, type LockUnlockEffect, type SkillLockPlan } from './skills/Lock';
export { resolveActiveAreaPlan, resolveSplashPlan, resolveHeatwavePlan };
export { resolveMeteorImpactTiles, selectMeteorImpactVictims, selectPierceTargets, selectJudgmentHammerPlan };
export { BattleChainController, getBeamGridPosition, isOnBeamPattern, resolveBeamPattern, selectBeamTargetLine };
export { registerLockTarget, selectLockCandidates, planSkillLocks };
export { planNuclearStrike, resolveNuclearStrikePlan };
export type { AreaSkillPlan, JudgmentHammerPlan, BattleChainHost, BeamPattern, BeamTargetLine, LockUnlockEffect, SkillLockPlan, LockPlanHost };
export type { NuclearStrikePlan };
import {
  StatusEffectStore,
  type StatusEffectAnimation,
  type StatusEffectApplication,
  type StatusEffectHooks,
  type ScopedStatusEffectApplication,
  type StatusEffectTick,
  type TauntEffectTarget,
  type TimeStatusStack
} from './StatusEffects';
import { secureChance, securePick } from '../../utils/RandomManager';

export type { MatchBattleState };

export type CombatFlowPhase = DiceSkillType | 'Attack';

export interface CombatFlowContext {
  phase: CombatFlowPhase;
  turn?: number;
  sourceInstanceId?: string;
  sourceTypeId?: string;
  targetInstanceId?: string;
  targetTypeId?: string;
  skillType?: string;
  skillTitle?: string;
}

export interface CombatFlowLogger {
  error: (...details: unknown[]) => void;
  warn: (...details: unknown[]) => void;
}

/**
 * Battle-state boundary for combat skill and auto-battle hooks. BattleScene
 * owns the instance and Arena delegates execution details into it.
 */
export class BattleCombatController {
  private readonly issues: Array<{ at: string; context: CombatFlowContext; message: string; stack?: string }> = [];

  constructor(
    private readonly logger: CombatFlowLogger,
    private readonly getState: () => MatchBattleState | undefined = () => undefined,
    private readonly maxIssues = 100
  ) {}

  context(
    phase: CombatFlowPhase,
    source?: DiceInstanceState,
    target?: DiceInstanceState,
    skillType?: string,
    skillTitle?: string
  ): CombatFlowContext {
    const state = this.getState();
    return {
      phase,
      turn: state?.turn,
      sourceInstanceId: source?.instanceId,
      sourceTypeId: source?.typeId,
      targetInstanceId: target?.instanceId,
      targetTypeId: target?.typeId,
      skillType,
      skillTitle
    };
  }

  async run<T>(context: CombatFlowContext, operation: () => T | Promise<T>, fallback: T): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      this.record(context, error);
      return fallback;
    }
  }

  runSync<T>(context: CombatFlowContext, operation: () => T, fallback: T): T {
    try {
      return operation();
    } catch (error) {
      this.record(context, error);
      return fallback;
    }
  }

  clear() {
    this.issues.length = 0;
  }

  getIssues() {
    return [...this.issues];
  }

  private record(context: CombatFlowContext, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    this.issues.push({ at: new Date().toISOString(), context, message, stack });
    if (this.issues.length > Math.max(1, this.maxIssues)) this.issues.shift();
    this.logger.error('Combat skill data failure', { context, message, stack });
  }
}

export interface PipAttackAura {
  sourceId: string;
  pips: number;
  allyDelta: number;
  foeDelta: number;
}

export interface CombatStartStatusTimingInput {
  dice: readonly DiceInstanceState[];
  pipsFor: (die: DiceInstanceState) => number;
  allyAurasFor: (die: DiceInstanceState) => readonly PipAttackAura[];
  foeAurasFor: (die: DiceInstanceState) => readonly PipAttackAura[];
}

export interface CombatStartStatusTiming {
  incapacitatedIds: Set<string>;
  timeStatusEvents: Array<{
    sourceInstanceId: string;
    target: DiceInstanceState;
    effect: 'acceleration' | 'dilation';
    turns: number;
  }>;
}

export interface BattleStatusHost {
  consumeBubbleShield?(target: DiceInstanceState, effect: DiceStatusEffect): boolean;
  absorbStatusEffect?(target: DiceInstanceState, effect: DiceStatusEffect): boolean;
  isStatusImmune?(target: DiceInstanceState, effect: DiceStatusEffect): boolean;
  getState(): MatchBattleState;
  getDuration(rawDuration: number): number | undefined;
  getDamageMultiplier(source: DiceInstanceState): number;
  animate(animation: StatusEffectAnimation, source: DiceInstanceState, target: DiceInstanceState): void;
  onApplied(source: DiceInstanceState, target: DiceInstanceState, effect: DiceStatusEffect, duration: number): void;
  onAttackDelta(target: DiceInstanceState, delta: number): void;
  onAttackCountLoss(target: DiceInstanceState, amount: number): void;
  resolveIgnitionDamage(target: DiceInstanceState, rate: number, isBoss: boolean): number;
  isBoss(target: DiceInstanceState): boolean;
  runTick(tick: StatusEffectTick): Promise<void>;
}

/** BattleState owns status storage, application and tick hooks; scenes provide only presentation and damage callbacks. */
export class BattleStatusController {
  private readonly store = new StatusEffectStore();

  constructor(private readonly host: BattleStatusHost) {}

  get effects(): StatusEffectStore {
    return this.store;
  }

  apply(applications: ScopedStatusEffectApplication[] | undefined) {
    if (!applications?.length) return;
    const state = this.host.getState();
    const expanded = applications.flatMap((application) => {
      const scope = resolveHitScope({ hitsAllFoes: application.allFoes, hitsAllAllies: application.allAllies });
      if (scope === 'single') return [application];
      return selectHitScopeTargets(state.dice, application.source, scope)
        .map((target) => ({ ...application, target, allFoes: false, allAllies: false }));
    });
    const allowed = expanded.filter((application) =>
      !this.absorbed(application.target, application.effect)
      && !this.host.consumeBubbleShield?.(application.target, application.effect)
    );
    this.store.apply(allowed, this.hooks());
  }

  tickPoison() {
    return this.store.tickPoison(this.hooks());
  }

  tickIgnition() {
    return this.store.tickIgnition(this.hooks());
  }

  clear() {
    this.store.clear();
  }

  consumeStunTurn(instanceId: string): boolean {
    return this.store.consumeStunTurn(instanceId);
  }

  consumeHibernationTurn(instanceId: string): boolean {
    return this.store.consumeHibernationTurn(instanceId);
  }

  private getLiveDie(instanceId: string): DiceInstanceState | undefined {
    return this.host.getState().dice.find((die) => die.instanceId === instanceId && !die.isDestroyed);
  }

  private blockedByBubble(instanceId: string, effect: DiceStatusEffect): boolean {
    const target = this.getLiveDie(instanceId);
    return target ? this.host.consumeBubbleShield?.(target, effect) === true : false;
  }

  private blockedByAbsorption(instanceId: string, effect: DiceStatusEffect): boolean {
    const target = this.getLiveDie(instanceId);
    return target ? this.absorbed(target, effect) : false;
  }

  private absorbed(target: DiceInstanceState, effect: DiceStatusEffect): boolean {
    return this.host.absorbStatusEffect?.(target, effect) === true;
  }

  applyDisorientation(instanceId: string, turns: number): boolean {
    if (this.blockedByAbsorption(instanceId, 'disorientation') || this.blockedByBubble(instanceId, 'disorientation')) return false;
    this.store.applyDisorientation(instanceId, turns);
    return true;
  }

  applyStun(instanceId: string, turns: number): boolean {
    if (this.blockedByAbsorption(instanceId, 'stun') || this.blockedByBubble(instanceId, 'stun')) return false;
    this.store.applyStun(instanceId, turns);
    return true;
  }

  beginCombatTurnStatuses(input: CombatStartStatusTimingInput): CombatStartStatusTiming {
    const timing: CombatStartStatusTiming = {
      incapacitatedIds: new Set<string>(),
      timeStatusEvents: []
    };
    input.dice.forEach((die) => {
      if (die.zone !== 'board' || die.isDestroyed) return;
      if (this.store.getStunTurns(die.instanceId) > 0) {
        timing.incapacitatedIds.add(die.instanceId);
        this.store.consumeStunTurn(die.instanceId);
      }
      if (this.store.getHibernationTurns(die.instanceId) > 0) {
        timing.incapacitatedIds.add(die.instanceId);
        this.store.consumeHibernationTurn(die.instanceId);
      }
    });
    input.dice.forEach((die) => {
      if (die.zone !== 'board' || die.isDestroyed) return;
      const pips = input.pipsFor(die);
      const allyAuras = input.allyAurasFor(die).filter((aura) =>
        aura.sourceId !== die.instanceId && aura.pips === pips && aura.allyDelta > 0
      );
      const foeAuras = input.foeAurasFor(die).filter((aura) =>
        aura.sourceId !== die.instanceId && aura.pips === pips && aura.foeDelta < 0
      );
      const stacks: TimeStatusStack[] = [
        ...allyAuras.map((aura) => ({ effect: 'acceleration' as const, turns: 1, sourceInstanceId: aura.sourceId })),
        ...foeAuras.map((aura) => ({ effect: 'dilation' as const, turns: 1, sourceInstanceId: aura.sourceId }))
      ];
      const allowedStacks = stacks.filter((stack) =>
        stack.effect === 'acceleration'
          ? this.host.isStatusImmune?.(die, stack.effect) !== true
          : (!this.blockedByAbsorption(die.instanceId, stack.effect) && !this.blockedByBubble(die.instanceId, stack.effect))
      );
      if (allowedStacks.length === 0) return;
      this.store.setTimeStatuses(die.instanceId, allowedStacks);
      allowedStacks.forEach((stack) => {
        timing.timeStatusEvents.push({
          sourceInstanceId: stack.sourceInstanceId,
          target: die,
          effect: stack.effect,
          turns: stack.turns
        });
      });
    });
    return timing;
  }

  consumeDisorientationTurn(instanceId: string): boolean {
    return this.store.consumeDisorientationTurn(instanceId);
  }

  setTimeStatuses(instanceId: string, statuses: TimeStatusStack[]) {
    const target = this.getLiveDie(instanceId);
    const allowed = statuses.filter((stack) =>
      stack.effect === 'acceleration'
        ? !target || this.host.isStatusImmune?.(target, stack.effect) !== true
        : (!this.blockedByAbsorption(instanceId, stack.effect) && !this.blockedByBubble(instanceId, stack.effect))
    );
    this.store.setTimeStatuses(instanceId, allowed);
  }

  applyTauntEffects(
    sources: readonly DiceInstanceState[],
    resolveTargets: (source: DiceInstanceState) => readonly TauntEffectTarget[]
  ) {
    this.store.applyTauntEffects(sources, (source) =>
      resolveTargets(source).filter(({ target }) =>
        !this.absorbed(target, 'taunt') && !this.host.consumeBubbleShield?.(target, 'taunt')
      ), {
      onApplied: (source, target, effect, duration) => this.host.onApplied(source, target, effect, duration)
    });
  }

  decayRound() {
    this.store.decayRoundStatuses();
  }

  decayFracture() {
    this.store.decayFracture();
  }

  clearTaunts() {
    this.store.clearTaunts();
  }

  private hooks(): StatusEffectHooks {
    return {
      getLiveDie: (instanceId) => this.host.getState().dice.find((die) => die.instanceId === instanceId && !die.isDestroyed),
      getSourceDie: (instanceId) => this.host.getState().dice.find((die) => die.instanceId === instanceId),
      getDuration: (rawDuration) => this.host.getDuration(rawDuration),
      getDamageMultiplier: (source) => this.host.getDamageMultiplier(source),
      animate: (animation, source, target) => this.host.animate(animation, source, target),
      onApplied: (source, target, effect, duration) => this.host.onApplied(source, target, effect, duration),
      onAttackDelta: (target, delta) => this.host.onAttackDelta(target, delta),
      onAttackCountLoss: (target, amount) => this.host.onAttackCountLoss(target, amount),
      resolveIgnitionDamage: (target, rate, isBoss) => this.host.resolveIgnitionDamage(target, rate, isBoss),
      isBoss: (target) => this.host.isBoss(target),
      runTick: (tick) => this.host.runTick(tick)
    };
  }
}

export function selectHitScopeTargets(
  dice: readonly DiceInstanceState[],
  attacker: DiceInstanceState,
  scope: HitScope,
  primary?: DiceInstanceState
): DiceInstanceState[] {
  if (scope === 'single') return primary ? [primary] : [];
  return dice.filter((die) =>
    die.zone === 'board'
    && !die.isDestroyed
    && (scope === 'all-foes' ? die.ownerId !== attacker.ownerId : die.ownerId === attacker.ownerId)
  );
}

export function selectActiveSkillHitTargets(
  attacker: DiceInstanceState,
  result: HitScopeFlags & { directDamage?: { target: DiceInstanceState } },
  dice: readonly DiceInstanceState[]
): DiceInstanceState[] {
  return selectHitScopeTargets(dice, attacker, resolveHitScope(result), result.directDamage?.target);
}

export function resolveAreaSkillDamage(
  baseDamage: number,
  mode: 'combat-start' | 'passive' | 'active',
  kind: 'splash' | 'heatwave' | 'pierce',
  combanityMultiplier: number,
  diceCardMultiplier: number
): number {
  const includeCombanity = !(kind === 'heatwave' && mode === 'combat-start');
  const scaled = baseDamage
    * (includeCombanity ? combanityMultiplier : 1)
    * diceCardMultiplier;
  return Math.max(1, kind === 'splash' && mode === 'passive' ? Math.ceil(scaled) : Math.floor(scaled));
}

export function resolveActiveSkillHitDamage(
  adjustedSkillDamage: number,
  combanityMultiplier: number,
  diceCardMultiplier: number,
  giantHunterBonus: number
): { damage: number; proportionalDamage: number } {
  const proportionalDamage = Math.max(0, giantHunterBonus);
  return {
    damage: Math.max(1, Math.floor(adjustedSkillDamage * combanityMultiplier * diceCardMultiplier) + proportionalDamage),
    proportionalDamage
  };
}

export function selectRicochetVictims(
  attacker: DiceInstanceState,
  target: DiceInstanceState,
  dice: readonly DiceInstanceState[],
  count: number,
  range: number,
  boardSideForDie: (die: DiceInstanceState) => DiceOwnerId,
  sameSideDistance: (first: DiceInstanceState, second: DiceInstanceState) => number,
  crossBoardDistance: (first: DiceInstanceState, second: DiceInstanceState) => number
): DiceInstanceState[] {
  if (count <= 0 || !attacker.gridPosition || !target.gridPosition) return [];
  return dice
    .filter((die) => die.ownerId !== attacker.ownerId && die.zone === 'board' && !die.isDestroyed && die.gridPosition && die.instanceId !== target.instanceId)
    .map((die) => ({
      die,
      distance: boardSideForDie(target) === boardSideForDie(die)
        ? sameSideDistance(target, die)
        : crossBoardDistance(target, die)
    }))
    .filter(({ distance }) => distance <= range)
    .sort((a, b) => a.distance - b.distance || a.die.instanceId.localeCompare(b.die.instanceId))
    .slice(0, count)
    .map(({ die }) => die);
}

export interface RicochetHit {
  victim: DiceInstanceState;
  damage: number;
}

export function resolveRicochetHits(victims: readonly DiceInstanceState[], baseDamage: number, dropOff: number): RicochetHit[] {
  const clampedDropOff = Math.min(1, Math.max(0, dropOff));
  return victims.map((victim, index) => ({
    victim,
    damage: Math.max(1, Math.floor(baseDamage * Math.pow(clampedDropOff, index + 1)))
  }));
}

export function resolveTimedProjectileBuff(increase: number | undefined, turns: number | undefined): { count: number; turns: number } | undefined {
  if (increase === undefined || turns === undefined) return undefined;
  const normalizedIncrease = Number.isFinite(increase) ? Math.max(0, increase) : 0;
  return {
    count: Math.max(1, 1 + normalizedIncrease),
    turns: Number.isFinite(turns) ? Math.max(1, turns) : 1
  };
}

export function resolveTimedAttackBuff(increase: number | undefined, turns: number | undefined): { increase: number; turns: number } | undefined {
  if (increase === undefined || turns === undefined) return undefined;
  return {
    increase: Number.isFinite(increase) ? Math.max(0, increase) : 0,
    turns: Number.isFinite(turns) ? Math.max(1, turns) : 1
  };
}

export interface TimedBuffCarryover {
  attackCountBuff?: { extra: number; turns: number };
  projectileCountBuff?: { count: number; turns: number };
}

export class BattleTimedBuffState {
  readonly extraAttackTurnsByInstance = new Map<string, { extra: number; turns: number }>();
  readonly basicAttacksPerAttackByInstance = new Map<string, { count: number; turns: number }>();

  clear(): void {
    this.extraAttackTurnsByInstance.clear();
    this.basicAttacksPerAttackByInstance.clear();
  }

  addAttackBuff(instanceId: string, extra: number, turns: number): void {
    const current = this.extraAttackTurnsByInstance.get(instanceId);
    this.extraAttackTurnsByInstance.set(instanceId, {
      extra: (current?.extra ?? 0) + extra,
      turns: Math.max(current?.turns ?? 0, turns)
    });
  }

  setProjectileBuff(instanceId: string, count: number, turns: number): void {
    this.basicAttacksPerAttackByInstance.set(instanceId, { count, turns });
  }

  setAttackBuff(instanceId: string, extra: number, turns: number): void {
    this.extraAttackTurnsByInstance.set(instanceId, { extra, turns });
  }

  addProjectileBuff(instanceId: string, count: number, turns: number): void {
    const current = this.basicAttacksPerAttackByInstance.get(instanceId);
    this.basicAttacksPerAttackByInstance.set(instanceId, {
      count: Math.max(current?.count ?? 1, count),
      turns: Math.max(current?.turns ?? 0, turns)
    });
  }

  decayTurn(): void {
    for (const [instanceId, buff] of [...this.extraAttackTurnsByInstance.entries()]) {
      if (buff.turns <= 1) this.extraAttackTurnsByInstance.delete(instanceId);
      else this.extraAttackTurnsByInstance.set(instanceId, { ...buff, turns: buff.turns - 1 });
    }
    for (const [instanceId, buff] of [...this.basicAttacksPerAttackByInstance.entries()]) {
      if (buff.turns <= 1) this.basicAttacksPerAttackByInstance.delete(instanceId);
      else this.basicAttacksPerAttackByInstance.set(instanceId, { ...buff, turns: buff.turns - 1 });
    }
  }
}

export function* resolveNuclearStrikeHits(
  victims: readonly DiceInstanceState[],
  baseDamage: number,
  getCardMultiplier: () => number,
  getCombanityMultiplier: (victim: DiceInstanceState) => number
): Generator<RicochetHit> {
  for (const victim of victims) {
    yield {
      victim,
      damage: Math.max(1, Math.floor(baseDamage * getCardMultiplier() * getCombanityMultiplier(victim)))
    };
  }
}

export class DefeatLedger {
  private nextEventId = 1;
  private readonly activeEventIds = new Map<string, number>();
  private readonly processedEventIds = new Set<number>();

  reserve(instanceId: string): number {
    return this.activeEventIds.get(instanceId) ?? this.allocate(instanceId);
  }

  begin(instanceId: string): { id: number; fresh: boolean } {
    const eventId = this.activeEventIds.get(instanceId) ?? this.allocate(instanceId);
    if (this.processedEventIds.has(eventId)) return { id: eventId, fresh: false };
    this.processedEventIds.add(eventId);
    return { id: eventId, fresh: true };
  }

  release(instanceId: string): void {
    const eventId = this.activeEventIds.get(instanceId);
    if (eventId !== undefined) this.processedEventIds.delete(eventId);
    this.activeEventIds.delete(instanceId);
  }

  reset(): void {
    this.nextEventId = 1;
    this.activeEventIds.clear();
    this.processedEventIds.clear();
  }

  private allocate(instanceId: string): number {
    const eventId = this.nextEventId++;
    this.activeEventIds.set(instanceId, eventId);
    return eventId;
  }
}

function makeInstanceId(ownerId: DiceOwnerId, typeId: string, index: number) {
  return `${ownerId}-${typeId}-${index + 1}`;
}

export function createLoadoutInstances(
  ownerId: DiceOwnerId,
  definitions: DiceDefinition[]
): DiceInstanceState[] {
  return definitions.map((definition, index) => ({
    instanceId: makeInstanceId(ownerId, definition.typeId, index),
    typeId: definition.typeId,
    ownerId,
    zone: 'hand',
    maxHealth: definition.health,
    currentHealth: definition.health,
    isDestroyed: false,
    hasFinishedAttacking: true,
    attacksRemaining: 0
  }));
}

export function createMatchBattleState(
  playerDefinitions: DiceDefinition[],
  enemyDefinitions: DiceDefinition[]
): MatchBattleState {
  return {
    turn: 1,
    combatPhase: 'idle',
    reviveCounts: {},
    dice: [
      ...createLoadoutInstances('player', playerDefinitions),
      ...createLoadoutInstances('enemy', enemyDefinitions)
    ]
  };
}

const GRID_LIMIT = 5;
const MAX_SERVER_HEALTH = 1_000_000;
const MAX_SERVER_SHIELD_TURNS = 1_000;
const MAX_SERVER_REVIVES = 100;
const MAX_SERVER_ATTACKS = 100;
const MAX_SERVER_TURN = 1_000_000;
const OWNER_IDS: DiceOwnerId[] = ['player', 'enemy'];
const ZONES: DiceInstanceState['zone'][] = ['hand', 'board', 'eliminated'];

function boundedInteger(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function isOwnerId(value: unknown): value is DiceOwnerId {
  return typeof value === 'string' && (OWNER_IDS as string[]).includes(value);
}

function isZone(value: unknown): value is DiceInstanceState['zone'] {
  return typeof value === 'string' && (ZONES as string[]).includes(value);
}

function sanitizeGridPosition(value: unknown): DiceInstanceState['gridPosition'] {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as { row?: unknown; col?: unknown };
  const row = Math.floor(Number(candidate.row));
  const col = Math.floor(Number(candidate.col));
  if (!Number.isInteger(row) || !Number.isInteger(col)) return undefined;
  if (row < 0 || col < 0 || row >= GRID_LIMIT || col >= GRID_LIMIT) return undefined;
  return { row, col };
}

function sanitizeServerDie(value: unknown, knownInstanceIds: Set<string>, allowNewInstances: boolean): DiceInstanceState | null {
  if (!value || typeof value !== 'object') return null;
  const die = value as Partial<DiceInstanceState>;
  if (typeof die.instanceId !== 'string' || (!allowNewInstances && !knownInstanceIds.has(die.instanceId))) return null;
  if (allowNewInstances && !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/.test(die.instanceId)) return null;
  if (typeof die.typeId !== 'string' || die.typeId.length === 0) return null;
  if (!isOwnerId(die.ownerId)) return null;
  if (!isZone(die.zone)) return null;
  if (die.zone === 'board' && sanitizeGridPosition(die.gridPosition) === undefined) return null;

  const maxHealth = boundedInteger(die.maxHealth, 1, MAX_SERVER_HEALTH);
  const currentHealth = boundedInteger(die.currentHealth, 0, maxHealth ?? 0);
  if (maxHealth === undefined || currentHealth === undefined) return null;
  const isDestroyed = die.isDestroyed === true || currentHealth === 0;
  const zone = isDestroyed ? 'eliminated' : die.zone;
  const attacksRemaining = boundedInteger(die.attacksRemaining, 0, MAX_SERVER_ATTACKS) ?? 0;
  const transformIndex = boundedInteger(die.transformIndex, 0, 20);
  const shieldHp = boundedInteger(die.shieldHp, 0, MAX_SERVER_HEALTH);
  const shieldTurns = boundedInteger(die.shieldTurns, 0, MAX_SERVER_SHIELD_TURNS);
  const bubbleStacks = boundedInteger(die.bubbleStacks, 0, 20);
  const bubbleCriticalChance = boundedInteger(die.bubbleCriticalChance, 0, 1);
  const bubbleCriticalDamage = boundedInteger(die.bubbleCriticalDamage, 0, 10);

  return {
    instanceId: die.instanceId,
    typeId: die.typeId as DiceInstanceState['typeId'],
    ownerId: die.ownerId,
    zone,
    maxHealth,
    currentHealth: isDestroyed ? 0 : currentHealth,
    isDestroyed,
    hasFinishedAttacking: die.hasFinishedAttacking === true || attacksRemaining === 0,
    attacksRemaining,
    gridPosition: zone === 'board' ? sanitizeGridPosition(die.gridPosition) : undefined,
    ...(transformIndex !== undefined ? { transformIndex } : {}),
    ...(shieldHp !== undefined && shieldHp > 0 ? { shieldHp, shieldTurns: shieldTurns ?? 1 } : {}),
    ...(bubbleStacks !== undefined && bubbleStacks > 0
      ? { bubbleStacks, bubbleCriticalChance: bubbleCriticalChance ?? 0, bubbleCriticalDamage: bubbleCriticalDamage ?? 0 }
      : {})
  };
}

function sanitizeReviveCounts(value: unknown, knownInstanceIds: Set<string>, fallback: Record<string, number> = {}): Record<string, number> | undefined {
  if (value === undefined) return { ...fallback };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;

  const source = value as Record<string, unknown>;
  const sanitized: Record<string, number> = {};
  for (const instanceId of knownInstanceIds) {
    if (source[instanceId] === undefined) continue;
    const count = boundedInteger(source[instanceId], 0, MAX_SERVER_REVIVES);
    if (count === undefined) return undefined;
    sanitized[instanceId] = count;
  }
  return sanitized;
}

export function sanitizeServerBattleState(value: unknown, current: MatchBattleState, allowNewInstances = false): MatchBattleState | null {
  if (!value || typeof value !== 'object') return null;
  const incoming = value as Partial<MatchBattleState>;
  if (!Array.isArray(incoming.dice)) return null;

  const knownInstanceIds = new Set(current.dice.map((die) => die.instanceId));
  const sanitized: DiceInstanceState[] = [];
  for (const entry of incoming.dice) {
    const die = sanitizeServerDie(entry, knownInstanceIds, allowNewInstances);
    if (!die) return null;
    sanitized.push(die);
  }
  if (!allowNewInstances && sanitized.length !== current.dice.length) return null;
  if (new Set(sanitized.map((die) => die.instanceId)).size !== sanitized.length) return null;

  const turn = boundedInteger(incoming.turn, 1, MAX_SERVER_TURN);
  if (turn === undefined) return null;

  const combatPhase: MatchBattleState['combatPhase'] =
    incoming.combatPhase === 'attacking' || incoming.combatPhase === 'resolved' ? incoming.combatPhase : 'idle';
  const reviveCounts = sanitizeReviveCounts(incoming.reviveCounts, knownInstanceIds, current.reviveCounts);
  if (!reviveCounts) return null;

  return {
    turn,
    combatPhase,
    dice: sanitized,
    reviveCounts
  };
}

export function beginCombatPhase(state: MatchBattleState, attacksPerDie = 1): MatchBattleState {
  return {
    ...state,
    combatPhase: 'attacking',
    dice: state.dice.map((die) => (
      die.zone === 'board' && !die.isDestroyed
        ? {
            ...die,
            hasFinishedAttacking: true,
            attacksRemaining: attacksPerDie
          }
        : die
    ))
  };
}

export function spendAttack(state: MatchBattleState, instanceId: string): MatchBattleState {
  return {
    ...state,
    dice: state.dice.map((die) => {
      if (die.instanceId !== instanceId || die.isDestroyed || die.zone !== 'board') {
        return die;
      }

      const attacksRemaining = Math.max(0, die.attacksRemaining - 1);
      return {
        ...die,
        attacksRemaining,
        hasFinishedAttacking: attacksRemaining === 0
      };
    })
  };
}

export function applyDamage(state: MatchBattleState, instanceId: string, damage: number): MatchBattleState {
  return {
    ...state,
    dice: state.dice.map((die) => {
      if (die.instanceId !== instanceId || die.isDestroyed) {
        return die;
      }

      const currentHealth = Math.max(0, die.currentHealth - damage);
      const isDestroyed = currentHealth === 0;

      return {
        ...die,
        currentHealth,
        isDestroyed,
        zone: isDestroyed ? 'eliminated' : die.zone,
        attacksRemaining: isDestroyed ? 0 : die.attacksRemaining,
        hasFinishedAttacking: isDestroyed ? true : die.hasFinishedAttacking,
        gridPosition: isDestroyed ? undefined : die.gridPosition
      };
    })
  };
}

export function placeDieOnBoard(
  state: MatchBattleState,
  instanceId: string,
  row: number,
  col: number
): MatchBattleState {
  return {
    ...state,
    dice: state.dice.map((die) => (
      die.instanceId === instanceId && !die.isDestroyed
        ? {
            ...die,
            zone: 'board',
            gridPosition: { row, col }
          }
        : die
    ))
  };
}

export function resolveCombatPhase(state: MatchBattleState): MatchBattleState {
  const allBoardDiceFinished = state.dice
    .filter((die) => die.zone === 'board' && !die.isDestroyed)
    .every((die) => die.hasFinishedAttacking);

  if (!allBoardDiceFinished) {
    return state;
  }

  return {
    ...state,
    combatPhase: 'resolved',
    dice: state.dice.map((die) => (
      die.zone === 'board' && !die.isDestroyed
        ? {
            ...die,
            zone: 'hand',
            gridPosition: undefined,
            attacksRemaining: 0
          }
        : die
    ))
  };
}

export function getAvailableHandDice(state: MatchBattleState, ownerId: DiceOwnerId): DiceInstanceState[] {
  return state.dice.filter((die) => (
    die.ownerId === ownerId &&
    die.zone === 'hand' &&
    !die.isDestroyed
  ));
}

export function getBoardDice(state: MatchBattleState, ownerId: DiceOwnerId): DiceInstanceState[] {
  return state.dice.filter((die) => (
    die.ownerId === ownerId &&
    die.zone === 'board' &&
    !die.isDestroyed
  ));
}

export function getLivingDiceCount(state: MatchBattleState, ownerId: DiceOwnerId): number {
  return state.dice.filter((die) => die.ownerId === ownerId && !die.isDestroyed).length;
}

export type TerminalBattleOwner = 'player' | 'enemy' | 'mutual' | null;

export function getTerminalBattleOwner(playerLiving: number, enemyLiving: number): TerminalBattleOwner {
  const player = Math.max(0, Math.floor(Number(playerLiving) || 0));
  const enemy = Math.max(0, Math.floor(Number(enemyLiving) || 0));
  if (player === 0 && enemy === 0) return 'mutual';
  if (enemy === 0) return 'player';
  if (player === 0) return 'enemy';
  return null;
}

function hasOtherLivingDie(state: MatchBattleState, ownerId: DiceOwnerId, instanceId: string): boolean {
  return state.dice.some((die) =>
    die.ownerId === ownerId &&
    die.instanceId !== instanceId &&
    !die.isDestroyed &&
    (die.zone === 'board' || die.zone === 'hand')
  );
}

export function endTurn(state: MatchBattleState): MatchBattleState {
  return {
    ...state,
    turn: state.turn + 1,
    combatPhase: 'idle'
  };
}

export function getNextAttacker(state: MatchBattleState, ownerId: DiceOwnerId): DiceInstanceState | undefined {
  const boardDice = state.dice
    .filter((die): die is DiceInstanceState & { gridPosition: { row: number; col: number } } =>
      die.ownerId === ownerId &&
      die.zone === 'board' &&
      !die.isDestroyed &&
      !die.hasFinishedAttacking &&
      die.attacksRemaining > 0 &&
      die.gridPosition !== undefined
    )
    .sort((a, b) => b.gridPosition.row - a.gridPosition.row);

  return boardDice[0];
}

export function findAttackTarget(
  state: MatchBattleState,
  attacker: DiceInstanceState,
  definitions: Map<string, DiceDefinition>
): DiceInstanceState | undefined {
  const enemyId = attacker.ownerId === 'player' ? 'enemy' : 'player';

  const enemyDice = state.dice
    .filter((die): die is DiceInstanceState & { gridPosition: { row: number; col: number } } =>
      die.ownerId === enemyId &&
      die.zone === 'board' &&
      !die.isDestroyed &&
      die.gridPosition !== undefined
    );

  if (enemyDice.length === 0) return undefined;

  const attackerDef = definitions.get(attacker.typeId);
  if (!attackerDef) return undefined;

  if (!attacker.gridPosition) return undefined;
  const mode = getRuntimeSkillMeta(attackerDef).targetingMode ?? 'Nearest';

  const footprintForDie = (die: DiceInstanceState) => definitions.get(die.typeId)?.footprint ?? 1;
  const attackRange = getFootprintAdjustedRange(attackerDef.range, footprintForDie(attacker));

  const reachable = enemyDice
    .map((die) => ({ die, distance: getCombatDistance(attacker, die, footprintForDie) }))
    .filter(({ distance }) => distance <= attackRange);

  if (reachable.length === 0) return undefined;

  const sortedByDistance = [...reachable].sort((a, b) => a.distance - b.distance || a.die.gridPosition.row - b.die.gridPosition.row || a.die.gridPosition.col - b.die.gridPosition.col);
  if (mode === 'Nearest') return sortedByDistance[0]?.die;
  if (mode === 'Furthest') return sortedByDistance[sortedByDistance.length - 1]?.die;

  if (mode === 'Strongest') {
    return [...reachable]
      .sort((a, b) => b.die.currentHealth - a.die.currentHealth || b.die.maxHealth - a.die.maxHealth || a.distance - b.distance)[0]?.die;
  }
  if (mode === 'Weakest') {
    return [...reachable]
      .sort((a, b) => a.die.currentHealth - b.die.currentHealth || a.die.maxHealth - b.die.maxHealth || a.distance - b.distance)[0]?.die;
  }
  if (mode === 'Random') return securePick(reachable)?.die;
  return sortedByDistance[0]?.die;
}

export function executeAttack(
  state: MatchBattleState,
  attackerId: string,
  targetId: string,
  definitions: Map<string, DiceDefinition>,
  definitionOverrides?: { attacker?: DiceDefinition; target?: DiceDefinition }
): { newState: MatchBattleState; damage: number; targetDestroyed: boolean } {
  const attacker = state.dice.find((die) => die.instanceId === attackerId);
  const target = state.dice.find((die) => die.instanceId === targetId);

  if (!attacker || !target) {
    return { newState: state, damage: 0, targetDestroyed: false };
  }

  const damage = resolveDamage(
    attacker,
    target,
    definitions,
    definitionOverrides?.attacker
  );
  const targetPosition = target.gridPosition;

  let newState = spendAttack(state, attackerId);
  newState = applyDamage(newState, targetId, damage);

  let updatedTarget = newState.dice.find((die) => die.instanceId === targetId);
  const targetDefinition = definitionOverrides?.target ?? definitions.get(target.typeId);
  const runtimeMeta = targetDefinition ? getRuntimeSkillMetaForTrigger(targetDefinition, 'OnDeath') : undefined;
  const previousRevives = state.reviveCounts?.[targetId] ?? 0;
  const reviveChance = resolveReviveChance(runtimeMeta, previousRevives);
  const hasOtherLiving = hasOtherLivingDie(state, target.ownerId, targetId);
  const canRevive = canReviveFromSkill(runtimeMeta, previousRevives, hasOtherLiving);
  if (updatedTarget?.isDestroyed && canRevive && secureChance(reviveChance!)) {
    const reviveStats = resolveReviveStats({
      maxHealth: target.maxHealth,
      baseAttack: targetDefinition?.attack ?? 1,
      healthRate: runtimeMeta.reviveHealth,
      attackRate: runtimeMeta.reviveAttack
    });
    if (targetDefinition) {
      definitions.set(targetId, {
        ...targetDefinition,
        attack: reviveStats.attack,
        health: reviveStats.maxHealth
      });
    }
    newState = {
      ...newState,
      reviveCounts: { ...state.reviveCounts, [targetId]: previousRevives + 1 },
      dice: newState.dice.map((die) => (
        die.instanceId === targetId
          ? {
              ...die,
              isDestroyed: false,
              zone: 'board',
              maxHealth: reviveStats.maxHealth,
              currentHealth: reviveStats.currentHealth,
              attacksRemaining: target.attacksRemaining,
              hasFinishedAttacking: target.hasFinishedAttacking,
              gridPosition: targetPosition
            }
          : die
      ))
    };
    updatedTarget = newState.dice.find((die) => die.instanceId === targetId);
  }

  return {
    newState,
    damage,
    targetDestroyed: updatedTarget?.isDestroyed ?? false
  };
}
