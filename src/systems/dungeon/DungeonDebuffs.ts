import type { DiceDefinition, DiceTargetingMode } from '../../types/game';
import { DUNGEON_DEBUFF_KINDS, DUNGEON_DEBUFF_STACK_CAP } from './DungeonDebuffConstants';
import { createDungeonSeededRng, getDungeonMaxWaves, type DungeonBossType, type DungeonCarryoverDebuffs } from './DungeonEvent';

export { DUNGEON_DEBUFF_STACK_CAP } from './DungeonDebuffConstants';

export const DUNGEON_DEBUFF_FIRST_WAVE = 10;
export const DUNGEON_DEBUFF_HEALTH_RATE = 0.25;
export const DUNGEON_DEBUFF_DAMAGE_RATE = 0.25;
export const DUNGEON_DEBUFF_REGEN_RATE = 0.1;
export const DUNGEON_DEBUFF_MAX_RANGE = 9;
export const DUNGEON_DEBUFF_BERSERK_CRITICAL_CHANCE = 0.5;
export const DUNGEON_DEBUFF_BERSERK_DIE_SIDES = 20;
export const DUNGEON_DEBUFF_BERSERK_SKILL_MULTIPLIER = 1.5;

export type DungeonDebuffTarget = 'minion' | 'boss';
export type DungeonDebuffKind = (typeof DUNGEON_DEBUFF_KINDS)[number];

export interface DungeonDebuff {
  kind: DungeonDebuffKind;
  target: DungeonDebuffTarget;
  stacks: number;
  // Legacy saves tagged boss debuffs with the boss that rolled them. New rolls are untagged so the
  // same cycle-fixed set applies to whichever major boss a run brings.
  bossType?: DungeonBossType;
  fromTargeting?: DiceTargetingMode;
  toTargeting?: DiceTargetingMode;
}

export interface DungeonDebuffContext {
  eventKey: string;
  hard?: boolean;
}

export interface DungeonDebuffRollInput extends DungeonDebuffContext {
  wave: number;
}

export interface DungeonDebuffScheduleInput extends DungeonDebuffContext {
  maxWave?: number;
}

export interface DungeonDebuffScheduleEntry {
  wave: number;
  debuff: DungeonDebuff;
  stacks: number;
  capped: boolean;
}

export const DUNGEON_DEBUFF_PRECISION_PAIRS: ReadonlyArray<readonly [DiceTargetingMode, DiceTargetingMode]> = [
  ['Nearest', 'Weakest'],
  ['Furthest', 'Strongest'],
  ['Random', 'Weakest']
];

interface DungeonDebuffRollDefinition {
  kind: DungeonDebuffKind;
  target: DungeonDebuffTarget;
  minWave: number;
}

const DUNGEON_DEBUFF_ROLL_DEFINITIONS: readonly DungeonDebuffRollDefinition[] = [
  { kind: 'minion-health', target: 'minion', minWave: 10 },
  { kind: 'minion-damage', target: 'minion', minWave: 10 },
  { kind: 'minion-range', target: 'minion', minWave: 30 },
  { kind: 'minion-precision', target: 'minion', minWave: 10 },
  { kind: 'minion-mana', target: 'minion', minWave: 10 },
  { kind: 'minion-attack-count', target: 'minion', minWave: 10 },
  { kind: 'minion-projectile', target: 'minion', minWave: 50 },
  { kind: 'minion-rapid-fire', target: 'minion', minWave: 30 },
  { kind: 'minion-regen', target: 'minion', minWave: 10 },
  { kind: 'boss-berserk', target: 'boss', minWave: 10 },
  { kind: 'boss-health', target: 'boss', minWave: 10 },
  { kind: 'boss-damage', target: 'boss', minWave: 10 },
  { kind: 'boss-range', target: 'boss', minWave: 20 },
  { kind: 'boss-attack-count', target: 'boss', minWave: 10 },
  { kind: 'boss-projectile', target: 'boss', minWave: 40 },
  { kind: 'boss-rapid-fire', target: 'boss', minWave: 20 },
  // boss-mana is kept for legacy saves but no longer rolls: HARD bosses vary per run, so no
  // cycle-fixed roll can know whether the run's boss has an Active skill to spend it on.
  { kind: 'boss-precision', target: 'boss', minWave: 10 },
  { kind: 'boss-regen', target: 'boss', minWave: 10 }
];

export function getDungeonDebuffWave(wave: number): number {
  const bounded = Math.max(1, Math.min(getDungeonMaxWaves(true), Math.floor(Number(wave) || 1)));
  return Math.min(DUNGEON_DEBUFF_FIRST_WAVE * Math.ceil(bounded / DUNGEON_DEBUFF_FIRST_WAVE), getDungeonMaxWaves(true));
}

function dungeonDebuffKey(debuff: DungeonDebuff): string {
  const boss = debuff.target === 'boss' ? `:${debuff.bossType ?? ''}` : '';
  const precision = debuff.fromTargeting && debuff.toTargeting
    ? `:${debuff.fromTargeting}>${debuff.toTargeting}`
    : '';
  return `${debuff.kind}${boss}${precision}`;
}

function mergeDungeonDebuffs(debuffs: DungeonDebuff[]): DungeonDebuff[] {
  const merged = new Map<string, DungeonDebuff>();
  debuffs.forEach((debuff) => {
    const key = dungeonDebuffKey(debuff);
    const current = merged.get(key);
    if (current) current.stacks = Math.min(DUNGEON_DEBUFF_STACK_CAP, current.stacks + debuff.stacks);
    else merged.set(key, { ...debuff });
  });
  return [...merged.values()];
}

// HARD debuffs are a property of the event, like the weekend gamemode: the same cycle always rolls the same
// schedule, so the menu preview and every run on that cycle agree even across sessions and devices.
export function getDungeonDebuffRollSeed(eventKey: string, wave: number): string {
  return `${eventKey}:dungeon-hard-debuff:${wave}:v4`;
}

function rollDungeonDebuffForWave(context: DungeonDebuffContext, wave: number): DungeonDebuff | null {
  if (wave < DUNGEON_DEBUFF_FIRST_WAVE || wave % DUNGEON_DEBUFF_FIRST_WAVE !== 0) return null;
  const eligible = DUNGEON_DEBUFF_ROLL_DEFINITIONS.filter((definition) => definition.minWave <= wave);
  const minions = eligible.filter((definition) => definition.target === 'minion');
  const bosses = eligible.filter((definition) => definition.target === 'boss');
  if (minions.length === 0 && bosses.length === 0) return null;
  const rng = createDungeonSeededRng(getDungeonDebuffRollSeed(context.eventKey, wave));
  const target: DungeonDebuffTarget = minions.length > 0 && bosses.length > 0
    ? rng() < 0.4 ? 'boss' : 'minion'
    : bosses.length > 0 ? 'boss' : 'minion';
  const pool = target === 'boss' ? bosses : minions;
  if (pool.length === 0) return null;
  const definition = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))]!;
  const debuff: DungeonDebuff = {
    kind: definition.kind,
    target,
    stacks: 1
  };
  if (definition.kind.endsWith('precision')) {
    const pair = DUNGEON_DEBUFF_PRECISION_PAIRS[
      Math.min(DUNGEON_DEBUFF_PRECISION_PAIRS.length - 1, Math.floor(rng() * DUNGEON_DEBUFF_PRECISION_PAIRS.length))
    ]!;
    debuff.fromTargeting = pair[0];
    debuff.toTargeting = pair[1];
  }
  return debuff;
}

function collectDungeonDebuffRolls(context: DungeonDebuffContext, maxWave: number): DungeonDebuff[] {
  const rolled: DungeonDebuff[] = [];
  for (let wave = DUNGEON_DEBUFF_FIRST_WAVE; wave <= maxWave; wave += DUNGEON_DEBUFF_FIRST_WAVE) {
    const debuff = rollDungeonDebuffForWave(context, wave);
    if (debuff) rolled.push(debuff);
  }
  return rolled;
}

// One debuff is rolled per tenth wave. Minion debuffs apply on every wave from wave 10 onward; boss
// debuffs only apply on tenth waves, to whichever major boss that run meets.
export function getDungeonDebuffs(input: DungeonDebuffRollInput): DungeonDebuff[] {
  const wave = Math.max(1, Math.min(getDungeonMaxWaves(true), Math.floor(Number(input.wave) || 1)));
  if (input.hard !== true || wave < DUNGEON_DEBUFF_FIRST_WAVE) return [];
  const hasMajorBoss = wave % DUNGEON_DEBUFF_FIRST_WAVE === 0;
  return mergeDungeonDebuffs(collectDungeonDebuffRolls(input, wave).filter((debuff) =>
    debuff.target === 'minion' || (hasMajorBoss && debuff.target === 'boss')
  ));
}

export interface DungeonDebuffSnapshot {
  wave: number;
  entries: readonly DungeonDebuff[];
}

export interface DungeonDebuffResolution {
  debuffs: DungeonDebuff[];
  fromSnapshot: boolean;
}

export interface DungeonDebuffResolutionInput extends DungeonDebuffRollInput {
  snapshot?: DungeonDebuffSnapshot | null;
  majorBossIndex?: number | null;
  bossType?: DungeonBossType | null;
}

export interface DungeonDebuffSnapshotInput extends DungeonDebuffRollInput {
  saved?: DungeonDebuffSnapshot | null;
  liveWave?: number;
  liveDebuffs?: readonly DungeonDebuff[];
}

// The save-side companion to resolveDungeonDebuffs: reuse the snapshot already saved for this wave, else the
// live set when this is a mid-wave save, else roll the wave from the event cycle.
export function resolveDungeonDebuffSnapshot(
  input: DungeonDebuffSnapshotInput
): { wave: number; entries: DungeonDebuff[] } | undefined {
  if (input.hard !== true) return undefined;
  const wave = Math.max(1, Math.min(getDungeonMaxWaves(true), Math.floor(Number(input.wave) || 1)));
  const entries = input.saved?.wave === wave
    ? input.saved.entries
    : input.liveWave === wave
      ? input.liveDebuffs ?? []
      : getDungeonDebuffs({
        eventKey: input.eventKey,
        wave,
        hard: true
      });
  return { wave, entries: entries.map((debuff) => ({ ...debuff })) };
}

export interface DungeonDebuffSnapshotSource {
  hard: boolean;
  eventKey: string;
  carryover: { hardDebuffs?: DungeonCarryoverDebuffs | null } | null;
  debuffsWave: number;
  debuffs: readonly DungeonDebuff[];
}

/** Save-side debuff snapshot for a wave, built from the live record instead of owning policy on the state. */
export function buildDungeonDebuffSnapshot(
  source: DungeonDebuffSnapshotSource,
  wave: number
): DungeonCarryoverDebuffs | undefined {
  if (!source.hard) return undefined;
  return resolveDungeonDebuffSnapshot({
    eventKey: source.eventKey,
    wave,
    hard: true,
    saved: source.carryover?.hardDebuffs ?? null,
    liveWave: source.debuffsWave,
    liveDebuffs: source.debuffs
  });
}

// A saved run carries the exact debuff set it applied, so a resume must reuse it instead of re-rolling
// from the event cycle. New untagged boss entries apply to the current major boss; a legacy tagged
// entry only survives when its boss is the one the run is facing.
export function resolveDungeonDebuffs(input: DungeonDebuffResolutionInput): DungeonDebuffResolution {
  const wave = Math.max(1, Math.min(getDungeonMaxWaves(true), Math.floor(Number(input.wave) || 1)));
  if (input.hard !== true) return { debuffs: [], fromSnapshot: false };
  if (input.snapshot && input.snapshot.wave === wave) {
    return {
      fromSnapshot: true,
      debuffs: input.snapshot.entries
        .filter((debuff) => debuff.target === 'minion'
          || (input.majorBossIndex === 0 && (!debuff.bossType || debuff.bossType === input.bossType)))
        .map((debuff) => ({
          ...debuff,
          stacks: Math.max(1, Math.min(DUNGEON_DEBUFF_STACK_CAP, Math.floor(Number(debuff.stacks) || 1)))
        }))
    };
  }
  return {
    fromSnapshot: false,
    debuffs: getDungeonDebuffs({
      eventKey: input.eventKey,
      wave,
      hard: true
    })
  };
}

export function getDungeonDebuffSchedule(input: DungeonDebuffScheduleInput): DungeonDebuffScheduleEntry[] {
  if (input.hard !== true) return [];
  const maxWave = Math.max(
    DUNGEON_DEBUFF_FIRST_WAVE,
    Math.min(getDungeonMaxWaves(true), Math.floor(Number(input.maxWave) || getDungeonMaxWaves(true)))
  );
  const stacksByKey = new Map<string, number>();
  const entries: DungeonDebuffScheduleEntry[] = [];
  for (let wave = DUNGEON_DEBUFF_FIRST_WAVE; wave <= maxWave; wave += DUNGEON_DEBUFF_FIRST_WAVE) {
    const debuff = rollDungeonDebuffForWave(input, wave);
    if (!debuff) continue;
    const key = dungeonDebuffKey(debuff);
    const before = stacksByKey.get(key) ?? 0;
    const stacks = getDungeonDebuffs({
      eventKey: input.eventKey,
      hard: true,
      wave
    }).find((candidate) => dungeonDebuffKey(candidate) === key)?.stacks
      ?? Math.min(DUNGEON_DEBUFF_STACK_CAP, before + 1);
    stacksByKey.set(key, stacks);
    entries.push({
      wave,
      debuff: { ...debuff, stacks },
      stacks,
      capped: before >= DUNGEON_DEBUFF_STACK_CAP
    });
  }
  return entries;
}

export interface DungeonDebuffStatTotals {
  healthRate: number;
  damageRate: number;
  rangeBonus: number;
  attackCount: number;
  projectileCount: number;
  rapidFireCount: number;
  manaCharge: number;
  regenRate: number;
  berserk: boolean;
  targeting: Array<{ from: DiceTargetingMode; to: DiceTargetingMode }>;
}

export function summarizeDungeonDebuffs(
  debuffs: readonly DungeonDebuff[],
  target: DungeonDebuffTarget
): DungeonDebuffStatTotals {
  const totals: DungeonDebuffStatTotals = {
    healthRate: 0,
    damageRate: 0,
    rangeBonus: 0,
    attackCount: 0,
    projectileCount: 0,
    rapidFireCount: 0,
    manaCharge: 0,
    regenRate: 0,
    berserk: false,
    targeting: []
  };
  debuffs.filter((debuff) => debuff.target === target).forEach((debuff) => {
    const stacks = Math.max(1, Math.min(DUNGEON_DEBUFF_STACK_CAP, Math.floor(debuff.stacks)));
    switch (debuff.kind) {
      case 'minion-health':
      case 'boss-health':
        totals.healthRate += DUNGEON_DEBUFF_HEALTH_RATE * stacks;
        break;
      case 'minion-damage':
      case 'boss-damage':
        totals.damageRate += DUNGEON_DEBUFF_DAMAGE_RATE * stacks;
        break;
      case 'minion-range':
      case 'boss-range':
        totals.rangeBonus += stacks;
        break;
      case 'minion-attack-count':
      case 'boss-attack-count':
        totals.attackCount += stacks;
        break;
      case 'minion-projectile':
      case 'boss-projectile':
        totals.projectileCount += stacks;
        break;
      case 'minion-rapid-fire':
      case 'boss-rapid-fire':
        totals.rapidFireCount += stacks;
        break;
      case 'minion-mana':
      case 'boss-mana':
        totals.manaCharge += stacks;
        break;
      case 'minion-regen':
      case 'boss-regen':
        totals.regenRate += DUNGEON_DEBUFF_REGEN_RATE * stacks;
        break;
      case 'minion-precision':
      case 'boss-precision':
        if (debuff.fromTargeting && debuff.toTargeting) {
          totals.targeting.push({ from: debuff.fromTargeting, to: debuff.toTargeting });
        }
        break;
      case 'boss-berserk':
        totals.berserk = true;
        break;
    }
  });
  return totals;
}

export function applyDungeonDebuffToDefinition(
  definition: DiceDefinition,
  totals: DungeonDebuffStatTotals
): DiceDefinition {
  if (totals.healthRate === 0 && totals.damageRate === 0 && totals.rangeBonus === 0 && totals.targeting.length === 0) {
    return definition;
  }
  let targetingMode = definition.targetingMode;
  totals.targeting.forEach((pair) => {
    if (targetingMode === pair.from) targetingMode = pair.to;
  });
  return {
    ...definition,
    health: Math.max(1, Math.round(definition.health * (1 + totals.healthRate))),
    attack: Math.max(1, Math.round(definition.attack * (1 + totals.damageRate))),
    range: Math.max(1, Math.min(DUNGEON_DEBUFF_MAX_RANGE, definition.range + totals.rangeBonus)),
    targetingMode
  };
}

export function applyDungeonDebuffsToEnemyDefinitions(
  definitions: readonly DiceDefinition[],
  debuffs: readonly DungeonDebuff[],
  bossIndex: number | null
): DiceDefinition[] {
  const bossTotals = summarizeDungeonDebuffs(debuffs, 'boss');
  const minionTotals = summarizeDungeonDebuffs(debuffs, 'minion');
  return definitions.map((definition, index) =>
    applyDungeonDebuffToDefinition(definition, index === bossIndex ? bossTotals : minionTotals)
  );
}

export function describeDungeonDebuff(debuff: DungeonDebuff, bossName?: string): string {
  const stacks = Math.max(1, Math.min(DUNGEON_DEBUFF_STACK_CAP, Math.floor(debuff.stacks)));
  const boss = bossName ?? debuff.bossType ?? 'Boss';
  const rate = (base: number) => `${Math.round(base * stacks * 100)}%`;
  const amount = (base: number, singular: string, plural = `${singular}s`) => `${base * stacks} ${stacks === 1 ? singular : plural}`;
  switch (debuff.kind) {
    case 'minion-health': return `Minions gain +${rate(DUNGEON_DEBUFF_HEALTH_RATE)} max HP`;
    case 'minion-damage': return `Minions gain +${rate(DUNGEON_DEBUFF_DAMAGE_RATE)} damage`;
    case 'minion-range': return `Minions gain +${amount(1, 'range', 'range')} (max ${DUNGEON_DEBUFF_MAX_RANGE})`;
    case 'minion-precision': return `Minions with ${debuff.fromTargeting} targeting now target ${debuff.toTargeting}`;
    case 'minion-mana': return `Minions gain +${amount(1, 'starting mana', 'starting mana')}`;
    case 'minion-attack-count': return `Minions gain +${amount(1, 'attack count')}`;
    case 'minion-projectile': return `Minions gain +${amount(1, 'projectile')}`;
    case 'minion-rapid-fire': return `Minions gain +${amount(1, 'rapid-fire shot')}`;
    case 'minion-regen': return `Minions heal ${rate(DUNGEON_DEBUFF_REGEN_RATE)} max HP at combat end`;
    case 'boss-berserk': return `${boss} appears in berserk state (50% crit, D20 pips, +50% skills)`;
    case 'boss-health': return `${boss} gains +${rate(DUNGEON_DEBUFF_HEALTH_RATE)} max HP`;
    case 'boss-damage': return `${boss} gains +${rate(DUNGEON_DEBUFF_DAMAGE_RATE)} damage`;
    case 'boss-range': return `${boss} gains +${amount(1, 'range', 'range')} (max ${DUNGEON_DEBUFF_MAX_RANGE})`;
    case 'boss-attack-count': return `${boss} gains +${amount(1, 'attack count')}`;
    case 'boss-projectile': return `${boss} gains +${amount(1, 'projectile')}`;
    case 'boss-rapid-fire': return `${boss} gains +${amount(1, 'rapid-fire shot')}`;
    case 'boss-mana': return `${boss} gains +${amount(1, 'starting mana', 'starting mana')}`;
    case 'boss-precision': return `${boss} with ${debuff.fromTargeting} targeting now targets ${debuff.toTargeting}`;
    case 'boss-regen': return `${boss} heals ${rate(DUNGEON_DEBUFF_REGEN_RATE)} max HP at combat end`;
  }
}
