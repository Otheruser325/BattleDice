import type { DiceDefinition, DiceInstanceState, DiceSkillModifier, DiceSkillType, DiceStatusEffect, DiceTargetingMode } from '../types/game';
import { CHAIN_NO_TARGET_CAP, getChainTargetLimit, getPipMappedRate, resolvePipScaledDamage, getRuntimeSkillMeta, getRuntimeSkillMetaForTrigger, getValidSkillDefinitions, getStatusEffectDuration, getSkillLockClass, resolveSkillExtraAttacks, type DiceSkillRuntimeMeta } from './DiceSkills';
import { getBoardSideCombatDistance, getConnectedBoardDistance, getGridChebyshevDistance } from './CombatRange';
import { formatCompact } from '../utils/FormatManager';
import { secureChance, securePick } from '../utils/RandomManager';
import { applyClassProgression } from './ClassProgression';
import type { StatusEffectApplication } from './StatusEffects';

export const MAX_DAMAGE_REDUCTION = 0.95;

export function clampDamageReduction(value: number): number {
  const numeric = Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(MAX_DAMAGE_REDUCTION, numeric));
}

export function combineDamageReduction(values: Iterable<number>): number {
  let remainingDamage = 1;
  for (const value of values) {
    remainingDamage *= 1 - clampDamageReduction(value);
  }
  return clampDamageReduction(1 - remainingDamage);
}

export function getMaxHealthHealAmount(maxHealth: number, rate: number): number {
  const max = Number.isFinite(maxHealth) ? Math.max(0, maxHealth) : 0;
  const normalizedRate = Number.isFinite(rate) ? Math.max(0, rate) : 0;
  if (max <= 0 || normalizedRate <= 0) return 0;
  return Math.max(1, Math.floor(max * normalizedRate));
}

export function resolveCombatEndHealAmount(maxHealth: number, currentHealth: number, rate: number): number {
  const max = Number.isFinite(maxHealth) ? Math.max(0, maxHealth) : 0;
  const current = Number.isFinite(currentHealth) ? Math.max(0, Math.min(max, currentHealth)) : 0;
  const missing = Math.max(0, max - current);
  return Math.min(getMaxHealthHealAmount(max, rate), missing);
}

export function resolveShieldGainAmount(
  baseShield: number,
  multipliers: { supportMultiplier: number; damageMultiplier: number }
): number {
  const base = Number.isFinite(baseShield) ? Math.max(0, baseShield) : 0;
  if (base <= 0) return 0;
  const support = Number.isFinite(multipliers.supportMultiplier) ? Math.max(0, multipliers.supportMultiplier) : 1;
  const damage = Number.isFinite(multipliers.damageMultiplier) ? Math.max(0, multipliers.damageMultiplier) : 1;
  return Math.max(1, Math.ceil(base * support * damage));
}

export function resolveMaxHpBasicAttackBonus(
  meta: Pick<DiceSkillRuntimeMeta, 'targetMaxHpBonusRate' | 'checkForAdjacentAllies' | 'checkForAdjacentFoes'> | undefined,
  targetMaxHealth: number,
  isBoss: boolean,
  hasAdjacentAlly: boolean,
  hasAdjacentFoe: boolean
): number {
  if (meta?.targetMaxHpBonusRate === undefined) return 0;
  const checksAllies = meta.checkForAdjacentAllies === true;
  const checksFoes = meta.checkForAdjacentFoes === true;
  if (checksAllies && hasAdjacentAlly) return 0;
  if (checksFoes && hasAdjacentFoe) return 0;
  const maxHealth = Number.isFinite(targetMaxHealth) ? Math.max(0, targetMaxHealth) : 0;
  const rate = Number.isFinite(meta.targetMaxHpBonusRate) ? Math.max(0, meta.targetMaxHpBonusRate) : 0;
  if (maxHealth <= 0 || rate <= 0) return 0;
  const bossMitigation = isBoss ? 0.25 : 1;
  return Math.max(1, Math.floor(maxHealth * rate * bossMitigation));
}

export interface SkillAdjacencyContext {
  hasAdjacentAlly: boolean;
  hasAdjacentFoe: boolean;
}

export function isSkillBlockedByAdjacency(
  modifiers: DiceSkillModifier | undefined,
  context: SkillAdjacencyContext
): boolean {
  return (modifiers?.checkForAdjacentAllies === true && context.hasAdjacentAlly)
    || (modifiers?.checkForAdjacentFoes === true && context.hasAdjacentFoe);
}

export function applySkillAdjacencyConditions(
  definition: DiceDefinition,
  context: SkillAdjacencyContext
): DiceDefinition {
  const skills = definition.skills ?? [];
  let changed = false;
  const nextSkills = skills.map((skill) => {
    if (!isSkillBlockedByAdjacency(skill.modifiers, context)) return skill;
    changed = true;
    return { ...skill, modifiers: {}, adjacencyBlocked: true };
  });
  return changed ? { ...definition, skills: nextSkills } : definition;
}

export function resolveHealingFeedback(
  maxHealth: number,
  currentHealth: number,
  amount: number
): { total: number; applied: number } {
  const max = Number.isFinite(maxHealth) ? Math.max(0, maxHealth) : 0;
  const current = Number.isFinite(currentHealth) ? Math.max(0, Math.min(max, currentHealth)) : 0;
  const total = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  return { total, applied: Math.min(total, Math.max(0, max - current)) };
}

export function resolveMaxHealthGainCurrentHealth(
  currentHealth: number,
  previousMaxHealth: number,
  nextMaxHealth: number
): number {
  const nextMax = Number.isFinite(nextMaxHealth) ? Math.max(0, nextMaxHealth) : 0;
  const previousMax = Number.isFinite(previousMaxHealth) ? Math.max(0, previousMaxHealth) : nextMax;
  const current = Number.isFinite(currentHealth) ? Math.max(0, currentHealth) : previousMax;
  return Math.min(nextMax, current + Math.max(0, nextMax - previousMax));
}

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
 * Last-resort boundary for malformed combat skill data. It records the exact
 * trigger and dice involved, then returns a safe fallback so one bad skill
 * cannot reject the combat promise and abort the whole phase.
 */
export class CombatSkillOrchestrator {
  private readonly issues: Array<{ at: string; context: CombatFlowContext; message: string; stack?: string }> = [];

  constructor(private readonly logger: CombatFlowLogger, private readonly maxIssues = 100) {}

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

export interface SkillContext {
  attacker: DiceInstanceState;
  target: DiceInstanceState;
  damage: number;
  isLethal: boolean;
}

export interface CombatStartManaEffect {
  selfGain: number;
  allyGain: number;
  foeGain: number;
  steal: number;
  stealType: 'ally' | 'enemy' | 'both';
  radius?: number;
}

export interface CombatStartAura {
  sourceId: string;
  extraAttacks: number;
  foeExtraAttacks: number;
  radius?: number;
  sourcePosition?: { row: number; col: number };
  sourceFootprint?: number;
}

export interface CombatStartTauntEffect {
  range: number;
  duration: number;
}

export interface InfiltratorSkillEffect {
  teleportRange?: number;
  isInfiltrator: boolean;
}

export interface InfiltratorPlacement {
  tile: { row: number; col: number };
  targetBoardSide: 'player' | 'enemy';
}

export interface SkillEffectResult {
  bonusAttacks?: number;
  summonType?: string;
  summonCount?: number;
  summonPattern?: Array<[number, number]>;
  summonAllowRoll?: boolean;
  bonusDamage?: number;
  healAmount?: number;
  shieldGain?: number;
  extraEffects?: string[];
  applyGrowth?: boolean;
  growthDelta?: number;
  missingHealRate?: number;
  grantAttacksToAlly?: number;
  grantAttacksToAllyRadius?: number;
  grantAttacksToFoe?: number;
  specialAttackDamage?: number;
  specialAttackTarget?: DiceInstanceState;
  healTarget?: DiceInstanceState;
  plague?: { typeId: string; healthRate: number; attackRate: number };
  revenge?: { hits: number; damage: number; range: number; mode: DiceTargetingMode };
  splashTargets?: DiceInstanceState[];
  heatwaveDamageAmount?: number;
  chainTarget?: DiceInstanceState;
  pierceTargets?: DiceInstanceState[];
  leonFuriousClaw?: boolean;
  statusApplications?: StatusEffectApplication[];
}

export interface CombatStartResult extends SkillEffectResult {
  combatStartAuras: CombatStartAura[];
  splashTargets?: DiceInstanceState[];
  splashDamageAmount?: number;
  chainTarget?: DiceInstanceState;
  chainDamageAmount?: number;
}

export interface CombatEndResult extends SkillEffectResult {
  grantAttacksToAlly?: number;
}

export interface OnKillResult extends SkillEffectResult {
  grantAttacksToAlly?: number;
  hammerTarget?: DiceInstanceState;
  hammerDamage?: number;
  hammerRadius?: number;
  canRetriggerSkill?: boolean;
  maxSkillRetriggers?: number;
  leonRageBonus?: number;
}

export interface OnDamagedResult extends SkillEffectResult {
  grantAttacksToAlly?: number;
}

export interface OnDeathResult extends SkillEffectResult {
  grantAttacksToAlly?: number;
}

export interface OnTransformedResult extends SkillEffectResult {
  extraAttacksTurns?: number;
  grantAttacksToAlly?: number;
}

export interface PassiveEffectResult extends SkillEffectResult {
  splashTargets?: DiceInstanceState[];
  splashDamageAmount?: number;
  chainTarget?: DiceInstanceState;
  chainDamageAmount?: number;
  pierceTargets?: DiceInstanceState[];
}

export interface ActiveEffectResult extends SkillEffectResult {
  grantAttacksToAlly?: number;
  summonType?: string;
  summonCount?: number;
  summonPattern?: Array<[number, number]>;
  summonAllowRoll?: boolean;
  activeSplashDamageAmount?: number;
  splashTargets?: DiceInstanceState[];
  splashDamageAmount?: number;
  chainTarget?: DiceInstanceState;
  chainDamageAmount?: number;
  meteorStrike?: { damage: number; poolType?: string; poolDuration?: number; poolPattern?: Array<[number, number]>; meteorCount: number; meteorRandomOrientation: boolean };
  instakill?: { damage: number; targetIsBoss: boolean; bossDamage: number };
  spearStrike?: { damage: number; pierceDamage: number; pierceRange: number };
  shieldGain?: number;
  shieldTurns?: number;
  poisonTarget?: DiceInstanceState;
  poisonDamage?: number;
  poisonTurns?: number;
  directDamage?: { target: DiceInstanceState; damage: number };
  rapidFire?: { hits: number; damage: number };
  cardSwarm?: { hits: number; damageRate: number };
  attackCountIncrease?: number;
  attackCountTurns?: number;
  projectileCountIncrease?: number;
  projectileCountTurns?: number;
  extraAttacksTurns?: number;
  armorShredTarget?: DiceInstanceState;
  armorShredRate?: number;
  armorShredTurns?: number;
  attackDeltaTarget?: DiceInstanceState;
  attackDelta?: number;
  attackDeltaTurns?: number;
  attackDeltaMaxStacks?: number;
  statusEffect?: DiceStatusEffect;
  needsMana?: boolean;
  transformToAlternateForm?: boolean;
  hitsAllFoes?: boolean;
  hitsAllAllies?: boolean;
}

function createBaseResult(): SkillEffectResult {
  return {};
}

function applyBonusAttacks(result: SkillEffectResult, bonus: number): void {
  result.bonusAttacks = (result.bonusAttacks ?? 0) + bonus;
}

function applyAllyExtraAttacks(result: SkillEffectResult, meta: DiceSkillRuntimeMeta): number {
  const { allyBonus, grantsToAlly } = resolveSkillExtraAttacks(meta);
  const total = allyBonus + grantsToAlly;
  if (total <= 0) return 0;
  applyBonusAttacks(result, total);
  result.grantAttacksToAlly = total;
  if (grantsToAlly > 0) result.grantAttacksToAllyRadius = meta.grantAttacksToAllyRadius;
  return total;
}

function applyFoeExtraAttacks(result: SkillEffectResult, meta: DiceSkillRuntimeMeta): number {
  const { foeBonus, grantsToFoe } = resolveSkillExtraAttacks(meta);
  const total = foeBonus + grantsToFoe;
  if (total <= 0) return 0;
  result.grantAttacksToFoe = total;
  return total;
}

function applyCombatStartGrants(result: SkillEffectResult, meta: DiceSkillRuntimeMeta): void {
  const { allyBonus, foeBonus, grantsToAlly, grantsToFoe } = resolveSkillExtraAttacks(meta);
  if (allyBonus + foeBonus > 0) applyBonusAttacks(result, allyBonus + foeBonus);
  if (grantsToAlly > 0) {
    result.grantAttacksToAlly = grantsToAlly;
    result.grantAttacksToAllyRadius = meta.grantAttacksToAllyRadius;
  }
  if (grantsToFoe > 0) result.grantAttacksToFoe = grantsToFoe;
}

function applyGrowth(result: SkillEffectResult, meta: DiceSkillRuntimeMeta): void {
  if (meta.missingHealRate !== undefined && Number.isFinite(meta.missingHealRate)) {
    result.missingHealRate = Math.max(0, Math.min(1, meta.missingHealRate));
  }
  if (!meta.hasGrowth) return;
  const delta = Math.max(1, Math.abs(meta.growthDelta ?? 1));
  const chance = Math.max(0, Math.min(1, meta.growthChance ?? 1));
  result.applyGrowth = true;
  result.growthDelta = secureChance(chance) ? delta : -delta;
}

function applySummon(result: SkillEffectResult, meta: DiceSkillRuntimeMeta): void {
  if (!meta.summonType) return;
  result.summonType = meta.summonType;
  result.summonCount = Math.max(1, Math.floor(meta.summonCount ?? 1));
  result.summonPattern = meta.summonPattern;
  result.summonAllowRoll = meta.allowSummonedDieToRoll;
}

function applySkillDamage(result: SkillEffectResult, meta: DiceSkillRuntimeMeta, definition: DiceDefinition, target: DiceInstanceState | undefined, pips = 1): void {
  if (meta.skillDamage === undefined && meta.skillDamageRate === undefined && meta.skillDamageRatesByPip === undefined) return;
  result.specialAttackDamage = resolvePipScaledDamage(
    meta.skillDamage,
    definition.attack,
    meta.skillDamageRate,
    meta.skillDamageRatesByPip,
    pips
  );
  if (target) result.specialAttackTarget = target;
}

function applySkillHealing(result: SkillEffectResult, meta: DiceSkillRuntimeMeta, target: DiceInstanceState | undefined): void {
  if (meta.skillHealing === undefined) return;
  result.healAmount = Math.max(1, Math.ceil(meta.skillHealing));
  if (target) result.healTarget = target;
}

export function applySkillDamageModifiers(
  damage: number,
  attacker: DiceInstanceState,
  target: DiceInstanceState,
  meta: DiceSkillRuntimeMeta
): number {
  let adjusted = Math.max(1, damage);
  if (meta.lowHpThresholdRate !== undefined
    && meta.lowHpDamageBonusRate !== undefined
    && target.maxHealth > 0
    && target.currentHealth < target.maxHealth * meta.lowHpThresholdRate) {
    adjusted = Math.floor(adjusted * (1 + meta.lowHpDamageBonusRate));
  }
  if (attacker.gridPosition && target.gridPosition) {
    const distance = getBoardSideCombatDistance(attacker, target);
    if (meta.distanceDamageBonusPerTile !== undefined) adjusted += distance * meta.distanceDamageBonusPerTile;
    if (meta.distanceDamageBonusRatePerTile !== undefined) adjusted = Math.floor(adjusted * (1 + meta.distanceDamageBonusRatePerTile * distance));
  }
  return Math.max(1, Math.floor(adjusted));
}

function selectChainTarget(
  candidates: Array<{ die: DiceInstanceState; distance: number }>,
  mode: DiceTargetingMode
): DiceInstanceState | undefined {
  if (candidates.length === 0) return undefined;
  if (mode === 'Random') return securePick(candidates)?.die;
  const sorted = [...candidates].sort((a, b) => {
    if (mode === 'Strongest') return b.die.currentHealth - a.die.currentHealth || a.distance - b.distance;
    if (mode === 'Weakest') return a.die.currentHealth - b.die.currentHealth || a.distance - b.distance;
    return mode === 'Furthest'
      ? b.distance - a.distance || a.die.instanceId.localeCompare(b.die.instanceId)
      : a.distance - b.distance || a.die.instanceId.localeCompare(b.die.instanceId);
  });
  return sorted[0]?.die;
}

function getTargetingFootprintCells(
  die: DiceInstanceState,
  footprintForDie?: (die: DiceInstanceState) => number
): Array<{ row: number; col: number }> {
  if (!die.gridPosition) return [];
  const footprint = Math.max(1, Math.floor(footprintForDie?.(die) ?? 1));
  const cells: Array<{ row: number; col: number }> = [];
  for (let rowOffset = 0; rowOffset < footprint; rowOffset++) {
    for (let colOffset = 0; colOffset < footprint; colOffset++) {
      cells.push({ row: die.gridPosition.row + rowOffset, col: die.gridPosition.col + colOffset });
    }
  }
  return cells;
}

export function selectFoeAreaTargets(
  attackerOwnerId: DiceInstanceState['ownerId'],
  source: DiceInstanceState,
  candidates: readonly DiceInstanceState[],
  radius: number,
  footprintForDie?: (die: DiceInstanceState) => number,
  boardSideForDie?: (die: DiceInstanceState) => DiceInstanceState['ownerId']
): DiceInstanceState[] {
  const maxDistance = Math.max(0, Math.floor(radius));
  return candidates.filter((candidate) =>
    candidate.instanceId !== source.instanceId
    && candidate.ownerId !== attackerOwnerId
    && candidate.zone === 'board'
    && !candidate.isDestroyed
    && Boolean(candidate.gridPosition)
    && getConnectedBoardDistance(source, candidate, boardSideForDie, footprintForDie) <= maxDistance
  );
}

export function selectHeatwaveTargets(
  caster: DiceInstanceState,
  candidates: readonly DiceInstanceState[],
  radius: number,
  footprintForDie?: (die: DiceInstanceState) => number,
  boardSideForDie?: (die: DiceInstanceState) => DiceInstanceState['ownerId']
): DiceInstanceState[] {
  if (!caster.gridPosition) return [];
  return selectFoeAreaTargets(caster.ownerId, caster, candidates, radius, footprintForDie, boardSideForDie);
}

function addStatusApplication(
  result: SkillEffectResult,
  meta: DiceSkillRuntimeMeta,
  definition: DiceDefinition,
  source: DiceInstanceState,
  target: DiceInstanceState | undefined,
  pips: number
): void {
  const allFoesTarget: DiceInstanceState = {
    ...source,
    instanceId: `${source.instanceId}:all-foes`,
    ownerId: source.ownerId === 'player' ? 'enemy' : 'player'
  };
  const applicationTarget = target ?? (meta.hitsAllFoes === true ? allFoesTarget : undefined);
  if (!applicationTarget || applicationTarget.isDestroyed) return;
  const effect = meta.activeStatusEffect ?? meta.statusEffects?.find(Boolean);
  if (!effect) return;
  const triggerDuration = meta.activeDurationTurns > 0 ? meta.activeDurationTurns : undefined;
  const duration = Math.max(1, Math.floor(getStatusEffectDuration(meta, effect) ?? triggerDuration ?? meta.statusDuration ?? 1));
  const poisonDamage = effect === 'poison'
    ? resolvePipScaledDamage(meta.poisonDamage, definition.attack, meta.poisonDamageRate, meta.poisonDamageRatesByPip, pips)
    : undefined;
  result.statusApplications = [...(result.statusApplications ?? []), {
    source,
    target: applicationTarget,
    effect,
    duration,
    damage: poisonDamage,
    delta: meta.activeAttackDelta !== 0 ? meta.activeAttackDelta : meta.attackDelta,
    rate: effect === 'ignition' ? meta.ignitionRate : meta.armorShredRate,
    maxStacks: meta.activeMaxStacks ?? meta.maxStacks,
    allFoes: meta.hitsAllFoes === true
  }];
}

interface ActiveSkillSlot {
  key: string;
  title: string;
  manaNeeded: number;
  skillIndex?: number;
}

export function executeRevengeSkillEffects(
  die: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number,
  previousHealth: number,
  currentHealth: number
): SkillEffectResult {
  const result: SkillEffectResult = {};
  const maxHealth = Math.max(1, die.maxHealth);

  const revengeSkill = getValidSkillDefinitions(definition).find((skill) => {
    const threshold = skill.modifiers?.revengeThresholdRate;
    const lockClass = getSkillLockClass(skill);
    return skill.modifiers?.hasRevenge === true
      && typeof threshold === 'number'
      && Number.isFinite(threshold)
      && previousHealth >= maxHealth * threshold
      && currentHealth < maxHealth * threshold
      && (lockClass === undefined || classLevel >= lockClass);
  });
  if (!revengeSkill) return result;

  const scopedDefinition: DiceDefinition = { ...definition, skills: [revengeSkill] };
  const meta = getRuntimeSkillMeta(scopedDefinition, undefined, true);
  const threshold = Math.max(0, Math.min(1, meta.revengeThresholdRate ?? 0));
  if (meta.hasRevenge !== true || threshold <= 0) return result;

  if (meta.missingHealRate !== undefined) result.missingHealRate = Math.max(0, Math.min(1, meta.missingHealRate));
  result.revenge = {
    hits: Math.max(1, Math.floor(meta.revengeHits ?? 1)),
    damage: Math.max(1, Math.floor(meta.revengeDamage ?? definition.attack)),
    range: Math.max(1, meta.revengeRange ?? definition.range),
    mode: meta.skillTargeting ?? meta.targetingMode ?? 'Nearest'
  };
  return result;
}

export function getCombatStartManaEffect(
  definition: DiceDefinition,
  classLevel: number
): CombatStartManaEffect | undefined {
  const skill = getValidSkillDefinitions(definition).find((candidate) => {
    if (candidate.type !== 'CombatStart' || !candidate.modifiers) return false;
    const modifiers = candidate.modifiers;
    return modifiers.manaGain !== undefined
      || modifiers.allyManaGain !== undefined
      || modifiers.foeManaGain !== undefined
      || modifiers.manaSteal !== undefined;
  });
  if (!skill || (getSkillLockClass(skill) !== undefined && classLevel < getSkillLockClass(skill)!)) return undefined;
  const meta = getRuntimeSkillMeta({ ...definition, skills: [skill] }, undefined, true);
  return {
    selfGain: Math.max(0, Math.floor(meta.manaGain ?? 0)),
    allyGain: Math.max(0, Math.floor(meta.allyManaGain ?? 0)),
    foeGain: Math.max(0, Math.floor(meta.foeManaGain ?? 0)),
    steal: Math.max(0, Math.floor(meta.manaSteal ?? 0)),
    stealType: meta.manaStealType ?? 'enemy',
    radius: meta.manaGainRadius
  };
}

export function getCombatStartTauntEffect(
  definition: DiceDefinition,
  classLevel: number
): CombatStartTauntEffect | undefined {
  const skill = getValidSkillDefinitions(definition).find((candidate) =>
    candidate.type === 'CombatStart' && (candidate.modifiers?.tauntRange ?? 0) > 0
  );
  if (!skill || (getSkillLockClass(skill) !== undefined && classLevel < getSkillLockClass(skill)!)) return undefined;
  const meta = getRuntimeSkillMetaForTrigger(definition, 'CombatStart');
  const range = meta.tauntRange ?? 0;
  if (range <= 0) return undefined;
  return {
    range,
    duration: Math.max(1, Math.floor(getStatusEffectDuration(meta, 'taunt') ?? meta.statusDuration ?? 1))
  };
}

export function getInfiltratorSkillEffect(
  definition: DiceDefinition,
  classLevel: number
): InfiltratorSkillEffect | undefined {
  const skill = getValidSkillDefinitions(definition).find((candidate) => candidate.modifiers?.isInfiltrator === true);
  if (!skill || (getSkillLockClass(skill) !== undefined && classLevel < getSkillLockClass(skill)!)) return undefined;
  const meta = getRuntimeSkillMeta({ ...definition, skills: [skill] }, undefined, true);
  return { teleportRange: meta.teleportRange, isInfiltrator: true };
}

export function canSkillStrikeFirst(definition: DiceDefinition, classLevel: number): boolean {
  const skill = getValidSkillDefinitions(definition).find((candidate) => candidate.modifiers?.strikeFirst === true);
  return Boolean(skill && (getSkillLockClass(skill) === undefined || classLevel >= getSkillLockClass(skill)!));
}

export interface BasicAttackProjectileInput {
  timedProjectiles?: number;
  passiveProjectiles?: number;
  dungeonCardProjectiles?: number;
  rapidFireIncrease?: number;
}

export function getBasicAttackProjectileCount(input: BasicAttackProjectileInput): number {
  const extra = (value: number | undefined) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  const timed = typeof input.timedProjectiles === 'number' && Number.isFinite(input.timedProjectiles)
    ? Math.max(1, Math.floor(input.timedProjectiles))
    : 1;
  return Math.max(1, timed + extra(input.passiveProjectiles) + extra(input.dungeonCardProjectiles) + extra(input.rapidFireIncrease));
}

export interface ExecutionRhythmBoost {
  multiplier: number;
  consume: boolean;
}

export function getExecutionRhythmBoost(input: { remaining?: number; damageMultiplier?: number }): ExecutionRhythmBoost {
  const remaining = typeof input.remaining === 'number' && Number.isFinite(input.remaining)
    ? Math.max(0, Math.floor(input.remaining))
    : 0;
  if (remaining <= 0) return { multiplier: 1, consume: false };
  const configured = typeof input.damageMultiplier === 'number' && Number.isFinite(input.damageMultiplier)
    ? input.damageMultiplier
    : 2;
  return { multiplier: Math.max(1, configured), consume: true };
}

export function chooseInfiltratorPlacement(
  source: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number,
  foes: DiceInstanceState[],
  occupiedTiles: Set<string>,
  gridSize: number,
  getDistance: (from: DiceInstanceState, to: DiceInstanceState) => number,
  footprintForDie?: (die: DiceInstanceState) => number
): InfiltratorPlacement | undefined {
  const infiltrator = getInfiltratorSkillEffect(definition, classLevel);
  if (!infiltrator || !source.gridPosition || foes.length === 0) return undefined;

  const positionedFoes = foes.filter((foe): foe is DiceInstanceState & { gridPosition: { row: number; col: number } } => Boolean(foe.gridPosition));
  if (positionedFoes.length === 0) return undefined;
  const footprintFor = (die: DiceInstanceState) => Math.max(1, Math.floor(footprintForDie?.(die) ?? 1));
  const cellsFor = (die: DiceInstanceState) => {
    const footprint = footprintFor(die);
    const cells: Array<{ row: number; col: number }> = [];
    for (let rowOffset = 0; rowOffset < footprint; rowOffset++) {
      for (let colOffset = 0; colOffset < footprint; colOffset++) {
        cells.push({ row: die.gridPosition!.row + rowOffset, col: die.gridPosition!.col + colOffset });
      }
    }
    return cells;
  };
  const farColumn = (die: DiceInstanceState) => {
    const columns = cellsFor(die).map((cell) => cell.col);
    return source.ownerId === 'player' ? Math.max(...columns) : Math.min(...columns);
  };
  const furthest = [...positionedFoes].sort((a, b) => {
    const columnPriority = source.ownerId === 'player'
      ? farColumn(b) - farColumn(a)
      : farColumn(a) - farColumn(b);
    return columnPriority || getDistance(source, b) - getDistance(source, a) || a.gridPosition.row - b.gridPosition.row;
  })[0];

  const targetBoardSide: 'player' | 'enemy' = source.ownerId === 'player' ? 'enemy' : 'player';
  const targetCells = cellsFor(furthest);
  const targetCellKeys = new Set(targetCells.map((cell) => `${cell.row},${cell.col}`));
  const neighborKeys = new Set<string>();
  const neighbors = targetCells
    .flatMap((cell) => [
      { row: cell.row - 1, col: cell.col },
      { row: cell.row + 1, col: cell.col },
      { row: cell.row, col: cell.col - 1 },
      { row: cell.row, col: cell.col + 1 }
    ])
    .filter((tile) => {
      const key = `${tile.row},${tile.col}`;
      if (neighborKeys.has(key)) return false;
      if (targetCellKeys.has(key) || occupiedTiles.has(key)) return false;
      if (tile.row < 0 || tile.row >= gridSize || tile.col < 0 || tile.col >= gridSize) return false;
      neighborKeys.add(key);
      return true;
    });

  const teleportRange = infiltrator.teleportRange ?? definition.range;
  const sourceFootprint = footprintFor(source);
  const fitsAt = (tile: { row: number; col: number }) => {
    for (let rowOffset = 0; rowOffset < sourceFootprint; rowOffset++) {
      for (let colOffset = 0; colOffset < sourceFootprint; colOffset++) {
        const row = tile.row + rowOffset;
        const col = tile.col + colOffset;
        if (row < 0 || row >= gridSize || col < 0 || col >= gridSize) return false;
        if (occupiedTiles.has(`${row},${col}`) || targetCellKeys.has(`${row},${col}`)) return false;
      }
    }
    return true;
  };
  let chosen: { row: number; col: number } | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const tile of neighbors) {
    if (!fitsAt(tile)) continue;
    const proxy: DiceInstanceState = { ...source, gridPosition: tile };
    const distance = getDistance(source, proxy);
    if (teleportRange >= 0 && distance > teleportRange) continue;
    const isBetter = distance < bestDistance
      || (distance === bestDistance && Math.abs(tile.col - furthest.gridPosition.col) < Math.abs((chosen?.col ?? tile.col) - furthest.gridPosition.col));
    if (isBetter) {
      bestDistance = distance;
      chosen = tile;
    }
  }

  return chosen ? { tile: chosen, targetBoardSide } : undefined;
}

function getUnlockedSkillMeta(
  definition: DiceDefinition,
  classLevel: number,
  trigger: DiceSkillType,
  skillIndex?: number
): DiceSkillRuntimeMeta | undefined {
  const skills = getValidSkillDefinitions(definition);
  const eligible = skills.filter((skill, index) => {
    if (skill.adjacencyBlocked === true) return false;
    if (index !== skillIndex && skillIndex !== undefined) return false;
    if (skill.type !== trigger) return false;
    const lockClass = getSkillLockClass(skill);
    return lockClass === undefined || classLevel >= lockClass;
  });
  if (eligible.length === 0) return undefined;
  const scoped = { ...definition, skills: eligible };
  return getRuntimeSkillMetaForTrigger(scoped, trigger, trigger === 'Active' ? 0 : undefined);
}

export function executeOnDamagedSkillEffects(
  target: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number,
  attacker: DiceInstanceState,
  damage: number,
  isLethal: boolean
): OnDamagedResult {
  const result: OnDamagedResult = {};
  const meta = getUnlockedSkillMeta(definition, classLevel, 'OnDamaged');
  if (!meta) return result;
  addStatusApplication(result, meta, definition, attacker, target, 1);
  applyGrowth(result, meta);
  applySummon(result, meta);
  applySkillDamage(result, meta, definition, attacker);
  applySkillHealing(result, meta, target);

  const allyBonus = applyAllyExtraAttacks(result, meta);
  if (allyBonus > 0) result.extraEffects = [`OnDamaged grants +${allyBonus} attacks to ally`];
  const foeBonus = applyFoeExtraAttacks(result, meta);
  if (foeBonus > 0) result.extraEffects = [...(result.extraEffects ?? []), `OnDamaged grants +${foeBonus} attacks to the opposing side`];

  if ((meta.shield ?? 0) > 0) {
    result.shieldGain = Math.max(1, Math.ceil(meta.shield ?? 0));
  }

  return result;
}

export function executeOnDeathSkillEffects(
  defeated: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number,
  attacker: DiceInstanceState
): OnDeathResult {
  const result: OnDeathResult = {};
  const meta = getUnlockedSkillMeta(definition, classLevel, 'OnDeath');
  if (!meta) return result;
  addStatusApplication(result, meta, definition, attacker, defeated, 1);
  applyGrowth(result, meta);
  applySummon(result, meta);
  applySkillDamage(result, meta, definition, attacker);
  applySkillHealing(result, meta, defeated);

  const allyBonus = applyAllyExtraAttacks(result, meta);
  if (allyBonus > 0) result.extraEffects = [`OnDeath grants +${allyBonus} attacks to ally`];
  const foeBonus = applyFoeExtraAttacks(result, meta);
  if (foeBonus > 0) result.extraEffects = [...(result.extraEffects ?? []), `OnDeath grants +${foeBonus} attacks to the opposing side`];

  return result;
}

export interface ReviveStatsInput {
  maxHealth: number;
  baseAttack?: number;
  healthRate?: number;
  attackRate?: number;
}

export interface ReviveStats {
  maxHealth: number;
  currentHealth: number;
  attack: number;
}

export function resolveReviveStats(input: ReviveStatsInput): ReviveStats {
  const maxHealth = Math.max(1, Math.round(Number.isFinite(input.maxHealth) ? input.maxHealth : 1));
  const baseAttack = Number.isFinite(input.baseAttack) ? input.baseAttack! : 1;
  const healthRate = Number.isFinite(input.healthRate) ? Math.max(0, Math.min(1, input.healthRate!)) : 1;
  const attackRate = Number.isFinite(input.attackRate) ? Math.max(0, Math.min(1, input.attackRate!)) : 1;
  return {
    maxHealth,
    currentHealth: Math.max(1, Math.round(maxHealth * healthRate)),
    attack: Math.max(1, Math.round(baseAttack * attackRate))
  };
}

export function executeOnTransformedSkillEffects(
  transformed: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number
): OnTransformedResult {
  const result: OnTransformedResult = {};
  const meta = getUnlockedSkillMeta(definition, classLevel, 'OnTransformed');
  if (!meta) return result;
  addStatusApplication(result, meta, definition, transformed, transformed, 1);
  applyGrowth(result, meta);
  applySummon(result, meta);
  applySkillDamage(result, meta, definition, undefined);
  applySkillHealing(result, meta, transformed);

  const allyBonus = applyAllyExtraAttacks(result, meta);
  const foeBonus = applyFoeExtraAttacks(result, meta);
  if (allyBonus > 0 || foeBonus > 0) {
    result.extraAttacksTurns = meta.onTransformedDurationTurns ?? 1;
    const effects: string[] = [];
    if (allyBonus > 0) effects.push(`OnTransformed grants +${allyBonus} attacks`);
    if (foeBonus > 0) effects.push(`OnTransformed grants +${foeBonus} attacks to the opposing side`);
    result.extraEffects = effects;
  }

  void transformed;
  return result;
}

export function executeOnKillSkillEffects(
  attacker: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number,
  defeated: DiceInstanceState
): OnKillResult {
  const result: OnKillResult = {};
  const meta = getUnlockedSkillMeta(definition, classLevel, 'OnKill');
  if (!meta) return result;
  applyGrowth(result, meta);
  applySummon(result, meta);
  applySkillDamage(result, meta, definition, undefined);
  applySkillHealing(result, meta, attacker);
  if (meta.hasPlague === true) {
    const configuredType = meta.plaguedDieType?.trim();
    const typeId = !configuredType || configuredType === '{instanceId}' ? attacker.typeId : configuredType;
    result.plague = {
      typeId,
      healthRate: Math.max(0, Math.min(1, meta.plaguedDieHealth ?? 1)),
      attackRate: Math.max(0, meta.plaguedDieAttack ?? 1)
    };
  }

  const allyBonus = applyAllyExtraAttacks(result, meta);
  if (allyBonus > 0) result.extraEffects = [`OnKill grants +${allyBonus} attacks to ally`];
  const foeBonus = applyFoeExtraAttacks(result, meta);
  if (foeBonus > 0) result.extraEffects = [...(result.extraEffects ?? []), `OnKill grants +${foeBonus} attacks to the opposing side`];

  if (meta.hasHammer === true) {
    result.hammerTarget = defeated;
    result.hammerDamage = meta.hammerDamage ?? definition.attack;
    result.hammerRadius = Math.max(0, Math.floor(meta.hammerRadius ?? 1));
    result.canRetriggerSkill = meta.canRetriggerSkill === true;
    result.maxSkillRetriggers = Math.max(0, Math.floor(meta.maxSkillRetriggers ?? 10));
  }

  if ((meta.leonRageRate ?? 0) > 0) {
    const bonusDamage = Math.max(1, Math.floor(definition.attack * (meta.leonRageRate ?? 0)));
    result.bonusDamage = bonusDamage;
    result.leonRageBonus = Math.ceil((meta.leonRageRate ?? 0) * 100);
    result.extraEffects = result.extraEffects ?? [];
    result.extraEffects.push(`Leon Rage grants +${formatCompact(bonusDamage)} damage`);
  }

  return result;
}

export interface PlagueSpawnInput {
  baseDefinition: DiceDefinition;
  classLevel: number;
  healthRate: number;
  attackRate: number;
  defeatedPips: number;
  defeatedPosition?: { row: number; col: number };
  defeatedBoardSide: 'player' | 'enemy';
  footprint: number;
  gridSize: number;
  isAvailable?: (row: number, col: number) => boolean;
}

export interface PlagueSpawnResult {
  definition: DiceDefinition;
  maxHealth: number;
  currentHealth: number;
  pips: number;
  position: { row: number; col: number };
  boardSide: 'player' | 'enemy';
}

export function resolvePlagueSpawn(input: PlagueSpawnInput): PlagueSpawnResult | undefined {
  const gridSize = Math.max(1, Math.floor(input.gridSize));
  const footprint = Math.max(1, Math.min(gridSize, Math.floor(input.footprint)));
  const classLevel = Number.isFinite(input.classLevel) ? Math.floor(input.classLevel) : 1;
  const healthRate = Number.isFinite(input.healthRate) ? Math.max(0, Math.min(1, input.healthRate)) : 1;
  const attackRate = Number.isFinite(input.attackRate) ? Math.max(0, input.attackRate) : 1;
  const pips = Number.isFinite(input.defeatedPips) ? Math.max(1, Math.floor(input.defeatedPips)) : 1;
  const position = input.defeatedPosition;
  if (!position) return undefined;
  const row = Math.floor(position.row);
  const col = Math.floor(position.col);
  if (row < 0 || col < 0 || row + footprint > gridSize || col + footprint > gridSize) return undefined;
  if (input.isAvailable && !input.isAvailable(row, col)) return undefined;

  const base = applyClassProgression(input.baseDefinition, classLevel);
  const maxHealth = Math.max(1, Math.round(Number.isFinite(base.health) ? base.health : 1));
  const currentHealth = Math.max(1, Math.round(maxHealth * healthRate));

  return {
    definition: {
      ...base,
      attack: Math.max(1, Math.round(base.attack * attackRate)),
      health: maxHealth
    },
    maxHealth,
    currentHealth,
    pips,
    position: { row, col },
    boardSide: input.defeatedBoardSide
  };
}

export function executeCombatStartSkillEffects(
  die: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number,
  target?: DiceInstanceState,
  foeTargets: DiceInstanceState[] = [],
  pips = 1,
  footprintForDie?: (die: DiceInstanceState) => number,
  boardSideForDie?: (die: DiceInstanceState) => DiceInstanceState['ownerId']
): CombatStartResult {
  const result: CombatStartResult = { combatStartAuras: [] };
  const meta = getUnlockedSkillMeta(definition, classLevel, 'CombatStart');
  if (!meta) return result;
  addStatusApplication(result, meta, definition, die, target, pips);
  applyGrowth(result, meta);
  applySummon(result, meta);
  applySkillDamage(result, meta, definition, target, pips);
  applySkillHealing(result, meta, die);

  applyCombatStartGrants(result, meta);
  if (!target?.gridPosition) return result;

  if (meta.hasSplash === true) {
    const targets = foeTargets.filter((candidate) => candidate.instanceId !== target.instanceId && candidate.gridPosition
      && getConnectedBoardDistance(target, candidate, boardSideForDie, footprintForDie) <= 1);
    if (targets.length > 0) {
      result.splashTargets = targets;
      result.splashDamageAmount = resolvePipScaledDamage(meta.splashDamage, definition.attack, meta.splashDamageRate, meta.splashDamageRatesByPip, pips);
    }
  }
  if (meta.hasHeatwave === true) {
    result.heatwaveDamageAmount = resolvePipScaledDamage(meta.heatwaveDamage, definition.attack, meta.heatwaveDamageRate, meta.heatwaveDamageRatesByPip, pips);
  }

  if (meta.hasChain === true) {
    const chainRange = Math.max(1, Math.floor(
      typeof meta.chainRange === 'number' && Number.isFinite(meta.chainRange)
        ? meta.chainRange
        : (typeof definition.range === 'number' && Number.isFinite(definition.range) ? definition.range : 1)
    ));
    const chainCandidates = foeTargets
      .filter((candidate) => candidate.instanceId !== target.instanceId && Boolean(candidate.gridPosition))
      .map((candidate) => ({
        die: candidate,
        distance: getConnectedBoardDistance(target, candidate, boardSideForDie, footprintForDie)
      }))
      .filter(({ distance }) => distance <= chainRange);
    const chainTarget = selectChainTarget(chainCandidates, meta.skillTargeting ?? meta.targetingMode ?? 'Nearest');
    if (chainTarget) {
      result.chainTarget = chainTarget;
      result.chainDamageAmount = resolvePipScaledDamage(meta.chainDamage, definition.attack, meta.chainDamageRate, meta.chainDamageRatesByPip, pips);
    }
  }
  void die;
  return result;
}

export function collectCombatStartAuras(
  dice: DiceInstanceState[],
  getDefinition: (die: DiceInstanceState) => DiceDefinition | undefined,
  getClassLevel?: (die: DiceInstanceState) => number
): CombatStartAura[] {
  return dice
    .map((die) => {
      const definition = getDefinition(die);
      if (!definition) return null;
      const classLevel = getClassLevel?.(die);
      const combatStartSkills = getValidSkillDefinitions(definition).filter((skill) =>
        skill.type === 'CombatStart'
        && (classLevel === undefined || getSkillLockClass(skill) === undefined || classLevel >= getSkillLockClass(skill)!)
      );
      if (combatStartSkills.length === 0) return null;
      const startMeta = getRuntimeSkillMetaForTrigger(
        classLevel === undefined ? definition : { ...definition, skills: combatStartSkills },
        'CombatStart'
      );
      const extraAttacks = startMeta.allyExtraAttacks ?? 0;
      const foeExtraAttacks = startMeta.foeExtraAttacks ?? 0;
      if (extraAttacks <= 0 && foeExtraAttacks <= 0) return null;
      const radius = startMeta.allyExtraAttacksRadius;
      return {
        sourceId: die.instanceId,
        extraAttacks,
        foeExtraAttacks,
        radius,
        sourcePosition: die.gridPosition ? { ...die.gridPosition } : undefined,
        sourceFootprint: Math.max(1, Math.floor(definition.footprint ?? 1))
      };
    })
    .filter((aura): aura is NonNullable<typeof aura> => aura !== null);
}

export function computeCombatStartBonus(
  die: DiceInstanceState,
  playerAuras: CombatStartAura[],
  enemyAuras: CombatStartAura[],
  footprintForDie?: (die: DiceInstanceState) => number
): number {
  const auras = die.ownerId === 'player' ? playerAuras : enemyAuras;
  return auras.reduce((sum, aura) => {
    if (aura.sourceId === die.instanceId) return sum;
    if (aura.radius === undefined) return sum + aura.extraAttacks;
    if (!aura.sourcePosition) return sum;
    const distance = getGridChebyshevDistance(
      { gridPosition: aura.sourcePosition },
      die,
      aura.sourceFootprint ?? 1,
      footprintForDie?.(die) ?? 1
    );
    return distance <= aura.radius ? sum + aura.extraAttacks : sum;
  }, 0);
}

// A foeExtraAttacks combat-start aura buffs the caster's opponents: it lands on this die when the
// aura came from the opposing side, mirroring the ally aura on the same die.
export function computeCombatStartFoeBonus(
  die: DiceInstanceState,
  playerAuras: CombatStartAura[],
  enemyAuras: CombatStartAura[]
): number {
  const opposingAuras = die.ownerId === 'player' ? enemyAuras : playerAuras;
  return opposingAuras.reduce((sum, aura) => sum + (aura.sourceId === die.instanceId ? 0 : aura.foeExtraAttacks), 0);
}

export function executeCombatEndSkillEffects(
  die: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number
): CombatEndResult {
  const result: CombatEndResult = {};
  const meta = getUnlockedSkillMeta(definition, classLevel, 'CombatEnd');
  if (!meta) return result;
  if (meta.statusToOpposingHand !== true) addStatusApplication(result, meta, definition, die, die, 1);
  applyGrowth(result, meta);
  applySummon(result, meta);
  applySkillDamage(result, meta, definition, undefined);
  applySkillHealing(result, meta, die);

  applyAllyExtraAttacks(result, meta);
  applyFoeExtraAttacks(result, meta);

  return result;
}

export function executePassiveSkillEffects(
  attacker: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number,
  target: DiceInstanceState | undefined,
  foeTargets: DiceInstanceState[],
  pips = 1,
  passiveSkillIndex?: number,
  footprintForDie?: (die: DiceInstanceState) => number,
  boardSideForDie?: (die: DiceInstanceState) => DiceInstanceState['ownerId']
): PassiveEffectResult {
  const result: PassiveEffectResult = {};
  const meta = getUnlockedSkillMeta(definition, classLevel, 'Passive', passiveSkillIndex);

  if (!meta) return result;
  applySummon(result, meta);
  if (!target?.gridPosition && !meta.canFireWithNoTargets) return result;
  applyGrowth(result, meta);
  applyAllyExtraAttacks(result, meta);
  applyFoeExtraAttacks(result, meta);

  if (!target?.gridPosition) return result;
  addStatusApplication(result, meta, definition, attacker, target, pips);

  if (meta.hasSplash === true) {
    const splashTargets = foeTargets.filter((die) =>
      die.instanceId !== target.instanceId
      && die.gridPosition
      && getConnectedBoardDistance(target, die, boardSideForDie, footprintForDie) <= 1
    );
    if (splashTargets.length > 0) {
      result.splashTargets = splashTargets;
      result.splashDamageAmount = resolvePipScaledDamage(meta.splashDamage, definition.attack, meta.splashDamageRate, meta.splashDamageRatesByPip, pips);
    }
  }

  if (meta.hasChain === true) {
    const chainRange = Math.max(1, Math.floor(
      typeof meta.chainRange === 'number' && Number.isFinite(meta.chainRange)
        ? meta.chainRange
        : (typeof definition.range === 'number' && Number.isFinite(definition.range) ? definition.range : 1)
    ));
    const chainMode = meta.skillTargeting ?? meta.targetingMode ?? 'Nearest';
    const chainCandidates = foeTargets
      .filter((die) => die.instanceId !== target.instanceId && Boolean(die.gridPosition) && Boolean(target.gridPosition))
      .map((die) => ({
        die,
        distance: getConnectedBoardDistance(target, die, boardSideForDie, footprintForDie)
      }))
      .filter(({ distance }) => distance <= chainRange);
    const chainTarget = selectChainTarget(chainCandidates, chainMode);
    if (chainTarget) {
      result.chainTarget = chainTarget;
      result.chainDamageAmount = resolvePipScaledDamage(meta.chainDamage, definition.attack, meta.chainDamageRate, meta.chainDamageRatesByPip, pips);
    }
  }

  if (meta.hasHeatwave === true) {
    result.heatwaveDamageAmount = resolvePipScaledDamage(meta.heatwaveDamage, definition.attack, meta.heatwaveDamageRate, meta.heatwaveDamageRatesByPip, pips);
  }

  if (meta.hasPierce === true && attacker.gridPosition) {
    const pierceRange = Math.max(1, Math.floor(meta.pierceBehindRange ?? 1));
    const pierceTargets: DiceInstanceState[] = [];
    const attackerBoardSide = attacker.ownerId === 'player' ? 0 : 4;
    const rowStep = Math.sign(target.gridPosition.row - attacker.gridPosition.row);
    const colStep = attackerBoardSide === 0 ? 1 : -1;
    const targetFootprint = Math.max(1, Math.floor(footprintForDie?.(target) ?? 1));
    const hitIds = new Set<string>();
    for (let i = targetFootprint; i < targetFootprint + pierceRange; i++) {
      const row = target.gridPosition.row + rowStep * i;
      const col = target.gridPosition.col + colStep * i;
      const hit = foeTargets.find((die) =>
        die.instanceId !== target.instanceId
        && !hitIds.has(die.instanceId)
        && getTargetingFootprintCells(die, footprintForDie).some((cell) => cell.row === row && cell.col === col)
      );
      if (hit) {
        hitIds.add(hit.instanceId);
        pierceTargets.push(hit);
      }
    }
    if (pierceTargets.length > 0) {
      result.pierceTargets = pierceTargets;
    }
  }

  if ((meta.attackCount ?? 0) > 0 && meta.skillRangeThreshold !== undefined) {
    result.leonFuriousClaw = true;
  }

  return result;
}

export function executeActiveSkillEffects(
  attacker: DiceInstanceState,
  definition: DiceDefinition,
  classLevel: number,
  target: DiceInstanceState | undefined,
  currentMana: number,
  activeSlot: ActiveSkillSlot | undefined,
  pips = 1
): ActiveEffectResult {
  const result: ActiveEffectResult = {};
  const meta = getUnlockedSkillMeta(definition, classLevel, 'Active', activeSlot?.skillIndex);
  if (!meta) return result;

  const manaNeeded = activeSlot?.manaNeeded ?? (meta.manaNeeded ?? 0);
  const canCastActive = manaNeeded > 0 && currentMana >= manaNeeded;
  if (!canCastActive) {
    result.needsMana = manaNeeded > 0;
    return result;
  }

  addStatusApplication(result, meta, definition, attacker, target, pips);
  applyGrowth(result, meta);
  applySummon(result, meta);

  if (meta.unleashCardOrbit === true) {
    const orbitMeta = getRuntimeSkillMeta(definition, activeSlot?.skillIndex);
    const hits = Math.max(0, Math.floor(orbitMeta.cardOrbitCount ?? 0));
    if (orbitMeta.hasCardOrbit === true && hits > 0) {
      result.cardSwarm = {
        hits,
        damageRate: Math.max(0.01, orbitMeta.cardOrbitDamageRate ?? 1)
      };
    }
    return result;
  }

  if (meta.hasSplash === true) {
    result.activeSplashDamageAmount = resolvePipScaledDamage(meta.splashDamage, definition.attack, meta.splashDamageRate, meta.splashDamageRatesByPip, pips);
  }

  if (meta.hasHeatwave === true) {
    result.heatwaveDamageAmount = resolvePipScaledDamage(meta.heatwaveDamage, definition.attack, meta.heatwaveDamageRate, meta.heatwaveDamageRatesByPip, pips);
  }

  if (meta.hasChain === true) {
    const chainTarget = target && !target.isDestroyed ? target : undefined;
    if (chainTarget) {
      result.chainTarget = chainTarget;
      result.chainDamageAmount = resolvePipScaledDamage(meta.chainDamage, definition.attack, meta.chainDamageRate, meta.chainDamageRatesByPip, pips);
    }
  }

  if (meta.summonType) {
    return result;
  }

  if (meta.hasMeteor === true && (meta.meteorDamage !== undefined || meta.meteorCount !== undefined)) {
    const meteorManaNeeded = activeSlot?.manaNeeded ?? (meta.manaNeeded ?? 7);
    if (currentMana >= meteorManaNeeded) {
      result.meteorStrike = {
        damage: meta.meteorDamage ?? 60,
        poolType: meta.meteorPoolType,
        poolDuration: meta.meteorPoolDuration,
        poolPattern: meta.meteorPoolPattern,
        meteorCount: Math.max(1, Math.floor(meta.meteorCount ?? 1)),
        meteorRandomOrientation: meta.meteorRandomOrientation ?? false
      };
      return result;
    }
    result.needsMana = true;
    return result;
  }

  if (meta.instakill) {
    const instakillMana = activeSlot?.manaNeeded ?? 12;
    if (currentMana >= instakillMana && target) {
      result.instakill = {
        damage: 0,
        targetIsBoss: false,
        bossDamage: resolvePipScaledDamage(meta.bossDamage, definition.attack, meta.bossDamageRate, meta.bossDamageRatesByPip, pips)
      };
      return result;
    }
    result.needsMana = true;
    return result;
  }

  if (meta.transformToNextForm) {
    if (canCastActive) {
      result.transformToAlternateForm = true;
      return result;
    }
    if (manaNeeded > 0) result.needsMana = true;
    return result;
  }

  if (meta.hasPierce === true) {
    if (canCastActive && target) {
      result.spearStrike = {
        damage: meta.skillDamage ?? definition.attack,
        pierceDamage: meta.pierceBehindDamage ?? definition.attack,
        pierceRange: Math.max(1, Math.floor(meta.pierceBehindRange ?? 1))
      };
    } else if (manaNeeded > 0) {
      result.needsMana = true;
    }
    return result;
  }

  if (meta.skillHealing !== undefined) {
    if (canCastActive && target) {
      result.healTarget = target;
      result.healAmount = Math.max(1, Math.ceil(meta.skillHealing));
    } else if (manaNeeded > 0) {
      result.needsMana = true;
    }
    return result;
  }

  if ((meta.shield ?? 0) > 0) {
    if (canCastActive) {
      result.shieldGain = Math.max(1, Math.ceil(meta.shield ?? 0));
      result.shieldTurns = meta.activeDurationTurns;
    } else if (manaNeeded > 0) {
      result.needsMana = true;
    }
    return result;
  }

  if (!canCastActive) {
    if (manaNeeded > 0) {
      result.needsMana = true;
    }
    return result;
  }

  result.statusEffect = meta.activeStatusEffect;

  if ((meta.rapidFireCount ?? 0) > 0) {
    const rapidFireIncrease = getRuntimeSkillMeta(definition, activeSlot?.skillIndex).rapidFireIncrease ?? 0;
    result.rapidFire = {
      hits: Math.max(1, Math.floor((meta.rapidFireCount ?? 1) + rapidFireIncrease)),
      damage: resolvePipScaledDamage(meta.skillDamage, definition.attack, meta.skillDamageRate, meta.skillDamageRatesByPip, pips)
    };
    return result;
  }

  if ((meta.skillDamage !== undefined || meta.skillDamageRate !== undefined || meta.skillDamageRatesByPip !== undefined)
    && meta.meteorDamage === undefined && !meta.instakill
    && (target !== undefined || meta.hitsAllFoes === true || meta.hitsAllAllies === true)) {
    result.directDamage = {
      target: target ?? attacker,
      damage: resolvePipScaledDamage(meta.skillDamage, definition.attack, meta.skillDamageRate, meta.skillDamageRatesByPip, pips)
    };
    result.hitsAllFoes = meta.hitsAllFoes;
    result.hitsAllAllies = meta.hitsAllAllies;
  }

  if ((meta.projectileCountIncrease ?? 0) > 0 && (meta.skillDuration ?? 0) > 0) {
    result.projectileCountIncrease = meta.projectileCountIncrease;
    result.projectileCountTurns = meta.skillDuration;
  }

  if ((meta.attackCountIncrease ?? 0) > 0 && (meta.skillDuration ?? 0) > 0) {
    result.attackCountIncrease = meta.attackCountIncrease;
    result.attackCountTurns = meta.skillDuration;
  }

  const allyBonus = applyAllyExtraAttacks(result, meta);
  if (allyBonus > 0) result.extraAttacksTurns = meta.activeDurationTurns;
  const foeBonus = applyFoeExtraAttacks(result, meta);
  if (foeBonus > 0) result.extraAttacksTurns = meta.activeDurationTurns;

  if ((meta.armorShredRate ?? 0) > 0 && meta.activeDurationTurns !== undefined && target && (meta.activeStatusEffect === 'fracture' || meta.activeStatusEffect === undefined)) {
    if (target) result.armorShredTarget = target;
    result.armorShredRate = meta.armorShredRate!;
    result.armorShredTurns = meta.activeDurationTurns;
  }

  if (meta.activeStatusEffect === 'poison' && target) {
    if (target) result.poisonTarget = target;
    result.poisonDamage = resolvePipScaledDamage(meta.poisonDamage, definition.attack, meta.poisonDamageRate, meta.poisonDamageRatesByPip, pips);
    result.poisonTurns = meta.activeDurationTurns ?? 1;
  }

  if ((meta.activeAttackDelta ?? 0) !== 0 && meta.activeDurationTurns !== undefined && target) {
    if (target) result.attackDeltaTarget = target;
    result.attackDelta = meta.activeAttackDelta!;
    result.attackDeltaTurns = meta.activeDurationTurns;
    result.attackDeltaMaxStacks = meta.activeMaxStacks;
  }

  return result;
}