import type { DiceInstanceState } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { getClassMultiplier } from '../../ClassProgression';
import { createSkillModule } from './SkillModule';

const soulModule = createSkillModule('soul', 'Soul', (meta) => meta?.canConjureSouls === true);
export const traceSoulSkill = soulModule.trace;

export type SoulCaptureKind = 'ally' | 'enemy';
export type SoulCaptureForm = 'conjured' | 'death-form';

export interface SoulCapture {
  source: DiceInstanceState;
  meta: DiceSkillRuntimeMeta;
  form: SoulCaptureForm;
  kind: SoulCaptureKind;
  souls: number;
  cap?: number;
  soulCapReached: boolean;
}

export interface SoulCaptureSource {
  getConjuredMeta: (die: DiceInstanceState) => DiceSkillRuntimeMeta | undefined;
  getDeathFormMeta: (die: DiceInstanceState) => DiceSkillRuntimeMeta | undefined;
  getSoulCount: (die: DiceInstanceState, meta: DiceSkillRuntimeMeta) => number;
  hasTransform: (instanceId: string) => boolean;
  isTimedTransform: (instanceId: string) => boolean;
}

export function canConjureSoulFromDefeat(
  conjurer: DiceInstanceState,
  meta: Pick<DiceSkillRuntimeMeta, 'canConjureSouls' | 'conjureType'>,
  defeated: DiceInstanceState
): boolean {
  if (!meta.canConjureSouls || conjurer.instanceId === defeated.instanceId) return false;
  const conjureType = meta.conjureType ?? 'ally';
  if (conjureType === 'both') return true;
  if (conjureType === 'ally') return conjurer.ownerId === defeated.ownerId;
  return conjurer.ownerId !== defeated.ownerId;
}

export function getSoulCaptureKind(conjurer: DiceInstanceState, defeated: DiceInstanceState): SoulCaptureKind {
  return conjurer.ownerId === defeated.ownerId ? 'ally' : 'enemy';
}

export function getSoulCaptureCap(meta: Pick<DiceSkillRuntimeMeta, 'transformSoulCount' | 'maxSouls'>): number {
  const cap = meta.transformSoulCount ?? meta.maxSouls ?? 2;
  return Number.isFinite(cap) ? Math.max(1, Math.floor(cap)) : 2;
}

/**
 * Soul captures are a battle rule: this resolves which dice claim a defeated
 * die and how many souls each ends up with. Scenes only apply the result.
 */
export function resolveSoulCaptures(
  defeated: DiceInstanceState,
  dice: readonly DiceInstanceState[],
  source: SoulCaptureSource
): SoulCapture[] {
  const captures: SoulCapture[] = [];
  for (const die of dice) {
    if (die.isDestroyed) continue;
    const conjuredMeta = source.getConjuredMeta(die);
    if (
      conjuredMeta?.canConjureSouls === true
      && conjuredMeta.transformSoulCount === undefined
      && canConjureSoulFromDefeat(die, conjuredMeta, defeated)
    ) {
      const previousSouls = source.getSoulCount(die, conjuredMeta);
      captures.push({
        source: die,
        meta: conjuredMeta,
        form: 'conjured',
        kind: getSoulCaptureKind(die, defeated),
        souls: previousSouls + 1,
        soulCapReached: false
      });
      continue;
    }

    if (source.hasTransform(die.instanceId) && !source.isTimedTransform(die.instanceId)) continue;
    const deathFormMeta = source.getDeathFormMeta(die);
    if (deathFormMeta?.transformSoulCount === undefined) continue;
    if (!canConjureSoulFromDefeat(die, deathFormMeta, defeated)) continue;
    const previousSouls = source.getSoulCount(die, deathFormMeta);
    const cap = getSoulCaptureCap(deathFormMeta);
    const souls = Math.min(cap, previousSouls + 1);
    captures.push({
      source: die,
      meta: deathFormMeta,
      form: 'death-form',
      kind: getSoulCaptureKind(die, defeated),
      souls,
      cap,
      soulCapReached: souls >= cap
    });
  }
  return captures;
}

/**
 * Soul counters are battle state, not scene UI state; transformations, carryover
 * and the die panel all read the same two maps.
 */
export class SoulState {
  private readonly soulDiceSoulsConjured = new Map<string, number>();
  private readonly deathAlliesDefeatedCount = new Map<string, number>();

  clear() {
    this.soulDiceSoulsConjured.clear();
    this.deathAlliesDefeatedCount.clear();
  }

  restore(instanceId: string, count: number) {
    const souls = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    this.soulDiceSoulsConjured.set(instanceId, souls);
    this.deathAlliesDefeatedCount.set(instanceId, souls);
  }

  getCount(die: DiceInstanceState, meta: Pick<DiceSkillRuntimeMeta, 'noMaxSouls' | 'soulBoostPercent'>): number {
    if (meta.noMaxSouls || meta.soulBoostPercent !== undefined) {
      return this.soulDiceSoulsConjured.get(die.instanceId) ?? 0;
    }
    return this.deathAlliesDefeatedCount.get(die.instanceId) ?? 0;
  }

  setCount(
    die: DiceInstanceState,
    meta: Pick<DiceSkillRuntimeMeta, 'noMaxSouls' | 'soulBoostPercent'>,
    count: number
  ) {
    const souls = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    if (meta.noMaxSouls || meta.soulBoostPercent !== undefined) {
      this.soulDiceSoulsConjured.set(die.instanceId, souls);
      return;
    }
    this.deathAlliesDefeatedCount.set(die.instanceId, souls);
  }
}

export function resolveSoulBoostedStats(input: {
  baseAttack: number;
  baseHealth: number;
  classLevel: number;
  soulBoostPercent: number;
  soulBonusMultiplier?: number;
  souls: number;
}): { attack: number; maxHealth: number } {
  const souls = Number.isFinite(input.souls) ? Math.max(0, Math.floor(input.souls)) : 0;
  const soulRate = Number.isFinite(input.soulBoostPercent) ? Math.max(0, input.soulBoostPercent) : 0;
  const soulFest = Number.isFinite(input.soulBonusMultiplier) ? Math.max(1, input.soulBonusMultiplier!) : 1;
  const classMultiplier = getClassMultiplier(Number.isFinite(input.classLevel) ? input.classLevel : 1);
  const boost = 1 + soulRate * soulFest * souls;
  const baseAttack = Number.isFinite(input.baseAttack) ? Math.max(1, input.baseAttack) : 1;
  const baseHealth = Number.isFinite(input.baseHealth) ? Math.max(1, input.baseHealth) : 1;
  return {
    attack: Math.max(1, Math.round(baseAttack * boost * classMultiplier)),
    maxHealth: Math.max(1, Math.round(baseHealth * boost * classMultiplier))
  };
}

export function resolveDungeonSoulCarryoverStats(input: {
  baseAttack: number;
  baseHealth: number;
  classLevel: number;
  soulBoostPercent: number;
  soulBonusMultiplier?: number;
  souls: number;
  healthBonusRate?: number;
  savedMaxHealth: number;
  savedCurrentHealth: number;
  isDestroyed: boolean;
}): { attack: number; health: number; maxHealth: number; currentHealth: number } {
  const stats = resolveSoulBoostedStats(input);
  const healthBonusRate = input.healthBonusRate;
  const rate = Number.isFinite(healthBonusRate) ? Math.max(0, healthBonusRate as number) : 0;
  const maxHealth = Math.max(1, Math.round(stats.maxHealth * (1 + rate)));
  const hasSavedMax = Number.isFinite(input.savedMaxHealth) && input.savedMaxHealth > 0;
  const previousMaxHealth = hasSavedMax ? Math.max(1, input.savedMaxHealth) : maxHealth;
  const savedCurrentHealth = Number.isFinite(input.savedCurrentHealth)
    ? Math.max(0, input.savedCurrentHealth)
    : previousMaxHealth;
  return {
    attack: stats.attack,
    health: stats.maxHealth,
    maxHealth,
    currentHealth: input.isDestroyed
      ? 0
      : Math.min(maxHealth, savedCurrentHealth + Math.max(0, maxHealth - previousMaxHealth))
  };
}
