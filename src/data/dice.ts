import type Phaser from 'phaser';
import type { DiceDefinition, DiceRarity, DiceTalentDefinition, DiceTypeId, DiceFlags } from '../types/game';
import type { ChestType } from '../systems/casino/CasinoComboTypes';
import { AchievementStore } from '../systems/AchievementStore';
import { withBasePath } from '../utils/BuildEnv';
import { formatPercent } from '../utils/FormatManager';
import { getInstallRecord, readIntegrityChecked, updateInstallRecord, writeIntegrityChecked } from '../utils/SecureStorage';

export const DEFAULT_LOADOUT = ['Fire', 'Ice', 'Poison', 'Electric', 'Wind'] as const;
export const DEFAULT_LOADOUT_IDS = new Set<string>(['Fire', 'Ice', 'Poison', 'Electric', 'Wind']);
export const LOADOUT_SLOT_COUNT = 3;
export const RARITY_TEXT_COLORS: Record<string, string> = {
  Common: '#ffffff',
  Uncommon: '#3dc45d',
  Rare: '#5ba3ff',
  Epic: '#b96cff',
  Legendary: '#ffd84d',
  Mythic: '#ff4d4d'
};

export const DICE_FLAGS_CACHE_KEY = 'dice:flags';
const LOADOUT_KEY = 'dice:loadout';
const LOADOUT_SLOTS_KEY = 'dice:loadoutSlots';
const ACTIVE_LOADOUT_SLOT_KEY = 'dice:activeLoadoutSlot';
const DICE_PROGRESS_KEY = 'dice:progress';
const TALENT_STATE_KEY = 'dice:talentState';
const DICE_TOKENS_KEY = 'dice:tokens';
const DIAMONDS_KEY = 'shop:diamonds';
const SHOP_STATE_KEY = 'shop:state';


const MAX_CLASS_LEVEL = 15;
const TALENT_BASE_COST = 10_000;
export const DEFAULT_TALENT_CLASS_NEEDED = 9;
export const TALENT_SHOP_OFFER_CHANCE = 0.05;
export const RARITY_ORDER: DiceRarity[] = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];

const TALENT_COST_MULTIPLIER: Record<DiceRarity, number> = {
  Common: 1,
  Uncommon: 1.5,
  Rare: 2,
  Epic: 5,
  Legendary: 10,
  Mythic: 20
};

const CLASS_TOKEN_COST_MULTIPLIER: Record<DiceRarity, number> = {
  Common: 1,
  Uncommon: 1.5,
  Rare: 2,
  Epic: 4,
  Legendary: 10,
  Mythic: 20
};

const CLASS_TOKEN_COSTS_BY_LEVEL: Record<number, number> = {
  2: 50,
  3: 150,
  4: 300,
  5: 500,
  6: 800,
  7: 1200,
  8: 2000,
  9: 4000,
  10: 6000,
  11: 10000,
  12: 20000,
  13: 40000,
  14: 70000,
  15: 100000
};

const TALENT_DIAMOND_DROP_RATE: Record<DiceRarity, number> = {
  Common: 0.1,
  Uncommon: 0.075,
  Rare: 0.05,
  Epic: 0.025,
  Legendary: 0.0125,
  Mythic: 0.005
};

const TALENT_MASTER_DROP_RATE: Record<DiceRarity, number> = {
  Common: 0.5,
  Uncommon: 0.3,
  Rare: 0.25,
  Epic: 0.125,
  Legendary: 0.0625,
  Mythic: 0.025
};
const CLASS_COPY_COSTS_BY_RARITY: Record<number, Partial<Record<DiceRarity, number>>> = {
  2: { Common: 10, Uncommon: 8, Rare: 5, Epic: 2, Legendary: 1, Mythic: 1 },
  3: { Common: 20, Uncommon: 15, Rare: 10, Epic: 4, Legendary: 1, Mythic: 1 },
  4: { Common: 40, Uncommon: 30, Rare: 15, Epic: 6, Legendary: 2, Mythic: 1 },
  5: { Common: 80, Uncommon: 50, Rare: 25, Epic: 8, Legendary: 2, Mythic: 1 },
  6: { Common: 120, Uncommon: 80, Rare: 40, Epic: 10, Legendary: 3, Mythic: 1 },
  7: { Common: 200, Uncommon: 150, Rare: 75, Epic: 15, Legendary: 3, Mythic: 2 },
  8: { Common: 400, Uncommon: 250, Rare: 120, Epic: 20, Legendary: 4, Mythic: 2 },
  9: { Common: 700, Uncommon: 425, Rare: 200, Epic: 30, Legendary: 5, Mythic: 2 },
  10: { Common: 1000, Uncommon: 750, Rare: 500, Epic: 60, Legendary: 6, Mythic: 3 },
  11: { Common: 1500, Uncommon: 1000, Rare: 750, Epic: 100, Legendary: 8, Mythic: 3 },
  12: { Common: 2500, Uncommon: 1750, Rare: 1000, Epic: 200, Legendary: 10, Mythic: 3 },
  13: { Common: 5000, Uncommon: 3000, Rare: 2000, Epic: 400, Legendary: 12, Mythic: 4 },
  14: { Common: 7500, Uncommon: 5000, Rare: 3250, Epic: 650, Legendary: 15, Mythic: 4 },
  15: { Common: 10000, Uncommon: 7500, Rare: 5000, Epic: 1000, Legendary: 20, Mythic: 5 }
};

function normalizeClassRarity(rarity: unknown): DiceRarity {
  return typeof rarity === 'string' && (RARITY_ORDER as readonly string[]).includes(rarity)
    ? rarity as DiceRarity
    : 'Common';
}

function readNonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

export function normalizeDiceCopyCount(copies: number): number {
  return Number.isFinite(copies) ? Math.max(0, Math.round(copies)) : 0;
}

function readNonNegativeCost(value: unknown): number | undefined {
  const number = readNonNegativeNumber(value);
  return number === undefined ? undefined : Math.floor(number);
}

function readClassLevel(level: unknown): number | undefined {
  return typeof level === 'number' && Number.isInteger(level) && level >= 2 && level <= MAX_CLASS_LEVEL
    ? level
    : undefined;
}

function readClassCopyCost(level: number, rarity: string | undefined): number {
  const validLevel = readClassLevel(level);
  if (validLevel === undefined) return 0;
  const row = CLASS_COPY_COSTS_BY_RARITY[validLevel];
  if (!row || typeof row !== 'object') return 0;
  return readNonNegativeCost(row[normalizeClassRarity(rarity)])
    ?? readNonNegativeCost(row.Common)
    ?? 0;
}

export function getClassCopyCost(level: number, rarity: string | undefined): number {
  return readClassCopyCost(level, rarity);
}

export function getClassTokenCost(level: number, rarity: string | undefined): number {
  const validLevel = readClassLevel(level);
  const baseCost = validLevel === undefined ? undefined : readNonNegativeCost(CLASS_TOKEN_COSTS_BY_LEVEL[validLevel]);
  if (baseCost === undefined) return 0;
  const multiplier = readNonNegativeNumber(CLASS_TOKEN_COST_MULTIPLIER[normalizeClassRarity(rarity)]) ?? 1;
  return Math.round(baseCost * multiplier);
}


const MAX_STORED_COPIES_BY_RARITY: Record<string, number> = {
  Common: 29070,
  Uncommon: 20008,
  Rare: 12990,
  Epic: 2505,
  Legendary: 92,
  Mythic: 31
};

function getMaxStoredCopiesForType(scene: Phaser.Scene, typeId: DiceTypeId): number {
  const definition = scene.cache.json.get(`dice:${typeId}`) as { rarity?: string } | undefined;
  if (!definition?.rarity) return Number.POSITIVE_INFINITY;
  return MAX_STORED_COPIES_BY_RARITY[definition.rarity] ?? Number.POSITIVE_INFINITY;
}


function getMaxUsefulCopiesForType(scene: Phaser.Scene, typeId: DiceTypeId, classLevel: number): number {
  const definition = scene.cache.json.get(`dice:${typeId}`) as { rarity?: string } | undefined;
  const rarity = definition?.rarity;
  if (!rarity) return Number.POSITIVE_INFINITY;
  if (classLevel >= MAX_CLASS_LEVEL) return 0;
  let remaining = 0;
  for (let lvl = classLevel + 1; lvl <= MAX_CLASS_LEVEL; lvl++) {
    remaining += readClassCopyCost(lvl, rarity);
  }
  return remaining;
}

const INTEGRITY_CRITICAL_KEYS = new Set<string>([
  DICE_TOKENS_KEY,
  DIAMONDS_KEY,
  DICE_PROGRESS_KEY,
  TALENT_STATE_KEY,
  SHOP_STATE_KEY
]);

function readStored<T>(key: string): T | undefined {
  if (INTEGRITY_CRITICAL_KEYS.has(key)) return readIntegrityChecked<T>(key);
  try {
    if (typeof localStorage === 'undefined') return undefined;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function writeStored<T>(key: string, value: T): boolean {
  if (INTEGRITY_CRITICAL_KEYS.has(key)) return writeIntegrityChecked(key, value);
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export type DefaultLoadoutTypeId = (typeof DEFAULT_LOADOUT)[number];

export function getDiceFlags(scene: Phaser.Scene): DiceFlags {
  const flags = scene.cache.json.get(DICE_FLAGS_CACHE_KEY) as DiceFlags | undefined;

  if (!flags) {
    throw new Error('Dice flags were not loaded into cache.');
  }

  return flags;
}

export function getDiceDefinitions(scene: Phaser.Scene): DiceDefinition[] {
  const loadout = getSelectedLoadout(scene);
  const definitions: DiceDefinition[] = [];
  for (const typeId of loadout) {
    const definition = scene.cache.json.get(`dice:${typeId}`) as DiceDefinition | undefined;
    if (definition) {
      definitions.push(definition);
    } else {
      const fallback = scene.cache.json.get(`dice:${DEFAULT_LOADOUT[definitions.length % DEFAULT_LOADOUT.length]}`) as DiceDefinition | undefined;
      if (fallback) {
        definitions.push(fallback);
      }
    }
  }
  if (definitions.length === 0) {
    throw new Error('No valid dice definitions available for the selected loadout.');
  }
  return definitions;
}

export function getAllDiceDefinitions(scene: Phaser.Scene): DiceDefinition[] {
  const flags = getDiceFlags(scene);
  const definitions: DiceDefinition[] = [];
  const missingTypeIds: DiceTypeId[] = [];
  for (const typeId of flags.fetchableTypeIds) {
    const cached = scene.cache.json.get(`dice:${typeId}`) as DiceDefinition | undefined;
    if (cached) definitions.push(cached);
    else missingTypeIds.push(typeId);
  }
  if (missingTypeIds.length > 0) {
    void hydrateMissingDiceDefinitions(scene, missingTypeIds);
  }
  return definitions;
}

const pendingDiceDefinitionLoads = new Set<DiceTypeId>();

async function hydrateMissingDiceDefinitions(scene: Phaser.Scene, typeIds: DiceTypeId[]): Promise<void> {
  await Promise.all(typeIds.map(async (typeId) => {
    if (scene.cache.json.exists(`dice:${typeId}`) || pendingDiceDefinitionLoads.has(typeId)) return;
    pendingDiceDefinitionLoads.add(typeId);
    try {
      const path = withBasePath(`gamedata/DiceDefinitions/${typeId}.dice`);
      const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return;
      const definition = await res.json() as DiceDefinition;
	  if (definition && definition.typeId === typeId) {
        scene.cache.json.add(`dice:${typeId}`, definition);
      }
    } catch {
    return;
    } finally {
      pendingDiceDefinitionLoads.delete(typeId);
    }
  }));
}

export function getExclusiveDiceDefinitions(scene: Phaser.Scene): DiceDefinition[] {
  return (getDiceFlags(scene).exclusiveTypeIds ?? [])
    .map((typeId) => scene.cache.json.get(`dice:${typeId}`) as DiceDefinition | undefined)
    .filter((definition): definition is DiceDefinition => Boolean(definition));
}

function sanitizeLoadout(scene: Phaser.Scene, loadout: unknown): DiceTypeId[] {
  if (Array.isArray(loadout) && loadout.length === 5) {
    const sanitized = loadout.filter((typeId): typeId is DiceTypeId => typeof typeId === 'string' && isTypeIdFetchable(scene, typeId));
    if (sanitized.length === 5) return sanitized;
  }
  return [...DEFAULT_LOADOUT];
}

function getStoredActiveLoadout(scene: Phaser.Scene): DiceTypeId[] {
  const stored = scene.registry.get(LOADOUT_KEY) as DiceTypeId[] | undefined;
  const storedLoadout = sanitizeLoadout(scene, stored);
  if (stored?.length === 5 && storedLoadout.length === 5) return storedLoadout;

  const saved = readStored<DiceTypeId[]>(LOADOUT_KEY);
  const savedLoadout = sanitizeLoadout(scene, saved);
  if (saved?.length === 5 && savedLoadout.length === 5) {
    scene.registry.set(LOADOUT_KEY, savedLoadout);
    return savedLoadout;
  }
  return [...DEFAULT_LOADOUT];
}

export function getActiveLoadoutSlot(scene: Phaser.Scene): number {
  const stored = scene.registry.get(ACTIVE_LOADOUT_SLOT_KEY) as number | undefined;
  if (Number.isInteger(stored) && stored >= 0 && stored < LOADOUT_SLOT_COUNT) return stored;
  const saved = readStored<number>(ACTIVE_LOADOUT_SLOT_KEY);
  const slot = Number.isInteger(saved) && (saved as number) >= 0 && (saved as number) < LOADOUT_SLOT_COUNT ? saved as number : 0;
  scene.registry.set(ACTIVE_LOADOUT_SLOT_KEY, slot);
  writeStored(ACTIVE_LOADOUT_SLOT_KEY, slot);
  return slot;
}

export function getLoadoutSlots(scene: Phaser.Scene): DiceTypeId[][] {
  const fallback = Array.from({ length: LOADOUT_SLOT_COUNT }, () => [...DEFAULT_LOADOUT] as DiceTypeId[]);
  const hydrate = (value: unknown): DiceTypeId[][] | null => {
    if (!Array.isArray(value) || value.length !== LOADOUT_SLOT_COUNT) return null;
    return value.map((slot) => sanitizeLoadout(scene, slot));
  };

  const stored = hydrate(scene.registry.get(LOADOUT_SLOTS_KEY));
  if (stored) return stored;

  const saved = hydrate(readStored<unknown>(LOADOUT_SLOTS_KEY));
  const slots = saved ?? fallback;

  if (!saved) {
    const legacyLoadout = getStoredActiveLoadout(scene);
    slots[getActiveLoadoutSlot(scene)] = legacyLoadout;
  }

  scene.registry.set(LOADOUT_SLOTS_KEY, slots);
  writeStored(LOADOUT_SLOTS_KEY, slots);
  return slots;
}

export function setActiveLoadoutSlot(scene: Phaser.Scene, slot: number) {
  const bounded = Math.max(0, Math.min(LOADOUT_SLOT_COUNT - 1, Math.floor(slot)));
  scene.registry.set(ACTIVE_LOADOUT_SLOT_KEY, bounded);
  writeStored(ACTIVE_LOADOUT_SLOT_KEY, bounded);
  const activeLoadout = getLoadoutSlots(scene)[bounded] ?? [...DEFAULT_LOADOUT];
  scene.registry.set(LOADOUT_KEY, activeLoadout);
  writeStored(LOADOUT_KEY, activeLoadout);
}

export function getSelectedLoadout(scene: Phaser.Scene): DiceTypeId[] {
  const slots = getLoadoutSlots(scene);
  const activeSlot = getActiveLoadoutSlot(scene);
  const loadout = sanitizeLoadout(scene, slots[activeSlot]);
  scene.registry.set(LOADOUT_KEY, loadout);
  writeStored(LOADOUT_KEY, loadout);
  return loadout;
}

export function setSelectedLoadout(scene: Phaser.Scene, loadout: DiceTypeId[]) {
  const next = sanitizeLoadout(scene, loadout);
  const slots = getLoadoutSlots(scene);
  slots[getActiveLoadoutSlot(scene)] = next;
  scene.registry.set(LOADOUT_SLOTS_KEY, slots);
  writeStored(LOADOUT_SLOTS_KEY, slots);
  scene.registry.set(LOADOUT_KEY, next);
  writeStored(LOADOUT_KEY, next);
}

export interface DiceProgressState {
  classLevel: number;
  copies: number;
  unlocked?: boolean;
}

const STARTER_TOKENS = 5000;
const STARTER_DIAMONDS = 100;

function resolveStarterTokens(saved: number | undefined): number {
  if (typeof saved === 'number') return saved;
  return getInstallRecord()?.starterTokensPersisted ? 0 : STARTER_TOKENS;
}

function resolveStarterDiamonds(saved: number | undefined): number {
  if (typeof saved === 'number') return saved;
  return getInstallRecord()?.starterDiamondsPersisted ? 0 : STARTER_DIAMONDS;
}

export function getDiceTokens(scene: Phaser.Scene): number {
  const stored = scene.registry.get(DICE_TOKENS_KEY) as number | undefined;
  if (stored !== undefined) return stored;
  const saved = readStored<number>(DICE_TOKENS_KEY);
  const tokens = resolveStarterTokens(saved);
  scene.registry.set(DICE_TOKENS_KEY, tokens);
  if (saved === undefined) writeStored(DICE_TOKENS_KEY, tokens);
  if (!getInstallRecord()?.starterTokensPersisted) {
    updateInstallRecord({ starterTokens: true, starterTokensPersisted: true });
  }
  return tokens;
}

export function setDiceTokens(scene: Phaser.Scene, tokens: number) {
  const next = Math.max(0, Math.floor(tokens));
  scene.registry.set(DICE_TOKENS_KEY, next);
  writeStored(DICE_TOKENS_KEY, next);
}

export function getDiceProgress(scene: Phaser.Scene, typeId: DiceTypeId): DiceProgressState {
  let store = scene.registry.get(DICE_PROGRESS_KEY) as Record<string, DiceProgressState> | undefined;
  if (!store) {
    store = readStored<Record<string, DiceProgressState>>(DICE_PROGRESS_KEY) ?? {};
    store = sanitizeDiceProgressStore(scene, store);
    scene.registry.set(DICE_PROGRESS_KEY, store);
  }
  const defaultCopies = 0;
  if (!isTypeIdFetchable(scene, typeId)) return { classLevel: 1, copies: defaultCopies, unlocked: false };
  const progress = store[typeId];
  if (!progress) return { classLevel: 1, copies: defaultCopies, unlocked: DEFAULT_LOADOUT_IDS.has(typeId) };
  const copies = normalizeDiceCopyCount(progress.copies);
  return {
    classLevel: progress.classLevel,
    copies,
    unlocked: progress.unlocked === true || DEFAULT_LOADOUT_IDS.has(typeId) || copies > 0
  };
}

function sanitizeDiceProgressStore(scene: Phaser.Scene, store: Record<string, DiceProgressState>): Record<string, DiceProgressState> {
  let changed = false;
  const sanitized = { ...store };
  Object.entries(store).forEach(([key, value]) => {
    const typeId = key as DiceTypeId;
    if (!isTypeIdFetchable(scene, typeId) || !value || typeof value !== 'object') {
      delete sanitized[key];
      changed = true;
      return;
    }
    const classLevel = Math.max(1, Math.min(MAX_CLASS_LEVEL, value.classLevel || 1));
    const maxCopies = Math.min(getMaxStoredCopiesForType(scene, typeId), getMaxUsefulCopiesForType(scene, typeId, classLevel));
    const copies = Math.max(0, Math.min(normalizeDiceCopyCount(value.copies || 0), maxCopies));
    const unlocked = value.unlocked === true || DEFAULT_LOADOUT_IDS.has(typeId) || copies > 0;
    if (classLevel !== value.classLevel || copies !== value.copies || unlocked !== value.unlocked) {
      changed = true;
      sanitized[key] = { classLevel, copies, unlocked };
    }
  });
  if (changed) writeStored(DICE_PROGRESS_KEY, sanitized);
  return sanitized;
}

export interface DiceTalentState {
  owned: Record<DiceTypeId, number[]>;
  equipped: Record<DiceTypeId, number>;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafeKey(key: string): boolean {
  return key.length > 0 && !UNSAFE_KEYS.has(key);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeTalentIndex(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function normalizeTalentState(value: unknown): DiceTalentState {
  if (!isPlainRecord(value)) return { owned: {}, equipped: {} };
  const owned: Record<DiceTypeId, number[]> = {};
  if (isPlainRecord(value.owned)) {
    Object.entries(value.owned).forEach(([typeId, indices]) => {
      if (!isSafeKey(typeId) || !Array.isArray(indices)) return;
      const unique = [...new Set(indices.map(normalizeTalentIndex).filter((index): index is number => index !== null))]
        .sort((a, b) => a - b);
      if (unique.length > 0) owned[typeId] = unique;
    });
  }
  const equipped: Record<DiceTypeId, number> = {};
  if (isPlainRecord(value.equipped)) {
    Object.entries(value.equipped).forEach(([typeId, raw]) => {
      if (!isSafeKey(typeId)) return;
      const candidates = Array.isArray(raw) ? raw : [raw];
      const selected = candidates
        .map(normalizeTalentIndex)
        .find((index): index is number => index !== null && owned[typeId]?.includes(index) === true);
      if (selected !== undefined) equipped[typeId] = selected;
    });
  }
  return { owned, equipped };
}

export function getTalentState(scene: Phaser.Scene): DiceTalentState {
  const stored = scene.registry.get(TALENT_STATE_KEY) as DiceTalentState | undefined;
  if (stored) return stored;
  const loaded = normalizeTalentState(readStored<unknown>(TALENT_STATE_KEY));
  scene.registry.set(TALENT_STATE_KEY, loaded);
  return loaded;
}

function writeTalentState(scene: Phaser.Scene, state: DiceTalentState) {
  const normalized = normalizeTalentState(state);
  scene.registry.set(TALENT_STATE_KEY, normalized);
  writeStored(TALENT_STATE_KEY, normalized);
}

export function getTalents(definition: DiceDefinition | undefined): DiceTalentDefinition[] {
  return Array.isArray(definition?.talents) ? definition.talents : [];
}

export function getTalentByIndex(definition: DiceDefinition, talentIndex: number | null | undefined): DiceTalentDefinition | undefined {
  if (talentIndex === null || talentIndex === undefined || !Number.isInteger(talentIndex) || talentIndex < 0) return undefined;
  const talent = getTalents(definition)[talentIndex];
  return talent && typeof talent === 'object' && !Array.isArray(talent) ? talent : undefined;
}

export function getTalentClassNeeded(talent: DiceTalentDefinition): number {
  const value = talent.classNeeded;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_CLASS_LEVEL
    ? value
    : DEFAULT_TALENT_CLASS_NEEDED;
}

export function isTalentObtainable(talent: DiceTalentDefinition): boolean {
  return talent.isObtainable !== false;
}

export function isTalentComingSoon(talent: DiceTalentDefinition | undefined): boolean {
  return talent?.comingSoon === true;
}

export function isSafeTalentTypeId(typeId: string | undefined): typeId is DiceTypeId {
  return typeof typeId === 'string' && isSafeKey(typeId);
}

export function getTalentCost(rarity: DiceRarity | string): number {
  return Math.round(TALENT_BASE_COST * (TALENT_COST_MULTIPLIER[rarity as DiceRarity] ?? 1));
}

export function getTalentDropRate(chestType: ChestType, rarity: DiceRarity | string): number {
  if (chestType === 'Diamond') return TALENT_DIAMOND_DROP_RATE[rarity as DiceRarity] ?? 0;
  if (chestType === 'Master') return TALENT_MASTER_DROP_RATE[rarity as DiceRarity] ?? 0;
  return 0;
}

export function isTalentChest(chestType: ChestType): boolean {
  return chestType === 'Diamond' || chestType === 'Master';
}

export function getTalentDropRateText(chestType: ChestType): string {
  if (!isTalentChest(chestType)) return '';
  return RARITY_ORDER
    .map((rarity) => `${rarity}: ${formatPercent(getTalentDropRate(chestType, rarity), 2)}`)
    .join('  •  ');
}

export function isTalentOwned(scene: Phaser.Scene, typeId: DiceTypeId, talentIndex: number): boolean {
  if (!isSafeTalentTypeId(typeId)) return false;
  const state = getTalentState(scene);
  if (!Object.prototype.hasOwnProperty.call(state.owned, typeId)) return false;
  return state.owned[typeId]?.includes(talentIndex) === true;
}

export function getOwnedTalentIndices(scene: Phaser.Scene, definition: DiceDefinition, classLevel?: number): number[] {
  if (definition.talentsComingSoon || !isSafeTalentTypeId(definition.typeId)) return [];
  return getTalents(definition)
    .map((talent, index) => ({ talent, index }))
    .filter(({ talent, index }) =>
      Boolean(talent)
      && typeof talent === 'object'
      && !isTalentComingSoon(talent)
      && (classLevel === undefined || classLevel >= getTalentClassNeeded(talent))
      && isTalentOwned(scene, definition.typeId, index)
    )
    .map(({ index }) => index);
}

export function getUnobtainableTalentReason(
  scene: Phaser.Scene,
  definition: DiceDefinition,
  talentIndex: number
): 'invalid' | 'coming-soon' | 'locked' | 'class' | 'owned' | null {
  if (definition.talentsComingSoon || !isSafeTalentTypeId(definition.typeId)) return 'coming-soon';
  const talent = getTalentByIndex(definition, talentIndex);
  if (!talent || !isTalentObtainable(talent)) return 'invalid';
  if (isTalentComingSoon(talent)) return 'coming-soon';
  if (!getDiceProgress(scene, definition.typeId).unlocked) return 'locked';
  if (isTalentOwned(scene, definition.typeId, talentIndex)) return 'owned';
  const classLevel = getDiceProgress(scene, definition.typeId).classLevel;
  if (classLevel < getTalentClassNeeded(talent)) return 'class';
  return null;
}

export function getAcquirableTalentIndices(scene: Phaser.Scene, definition: DiceDefinition, classLevel?: number): number[] {
  if (definition.talentsComingSoon || !isSafeTalentTypeId(definition.typeId)) return [];
  const progress = getDiceProgress(scene, definition.typeId);
  const level = typeof classLevel === 'number' ? classLevel : progress.classLevel;
  if (!progress.unlocked) return [];
  return getTalents(definition)
    .map((talent, index) => ({ talent, index }))
    .filter(({ talent, index }) =>
      Boolean(talent)
      && typeof talent === 'object'
      && isTalentObtainable(talent)
      && !isTalentComingSoon(talent)
      && level >= getTalentClassNeeded(talent)
      && !isTalentOwned(scene, definition.typeId, index)
    )
    .map(({ index }) => index);
}

export function grantTalent(scene: Phaser.Scene, definition: DiceDefinition, talentIndex: number): boolean {
  const reason = getUnobtainableTalentReason(scene, definition, talentIndex);
  if (reason !== null && reason !== 'owned') return false;
  const state = getTalentState(scene);
  const existing = state.owned[definition.typeId] ?? [];
  if (existing.includes(talentIndex)) return false;
  writeTalentState(scene, {
    ...state,
    owned: {
      ...state.owned,
      [definition.typeId]: [...existing, talentIndex].sort((a, b) => a - b)
    }
  });
  return true;
}

export function getEquippedTalentIndex(scene: Phaser.Scene, definition: DiceDefinition, classLevel?: number): number | null {
  if (!isSafeTalentTypeId(definition.typeId)) return null;
  const talentIndex = getTalentState(scene).equipped[definition.typeId];
  if (talentIndex === undefined) return null;
  const talent = getTalentByIndex(definition, talentIndex);
  if (definition.talentsComingSoon || !talent || isTalentComingSoon(talent)) return null;
  const effectiveClassLevel = typeof classLevel === 'number' && Number.isFinite(classLevel)
    ? classLevel
    : getDiceProgress(scene, definition.typeId).classLevel;
  if (effectiveClassLevel < getTalentClassNeeded(talent)) return null;
  return isTalentOwned(scene, definition.typeId, talentIndex) ? talentIndex : null;
}

export function setEquippedTalentIndex(scene: Phaser.Scene, definition: DiceDefinition, talentIndex: number | null) {
  if (!isSafeTalentTypeId(definition.typeId)) return;
  const state = getTalentState(scene);
  if (talentIndex === null) {
    const equipped = { ...state.equipped };
    delete equipped[definition.typeId];
    writeTalentState(scene, { ...state, equipped });
    return;
  }
  const talent = getTalentByIndex(definition, talentIndex);
  if (!talent || definition.talentsComingSoon || isTalentComingSoon(talent)) return;
  if (getDiceProgress(scene, definition.typeId).classLevel < getTalentClassNeeded(talent)) return;
  if (!isTalentOwned(scene, definition.typeId, talentIndex)) return;
  writeTalentState(scene, { ...state, equipped: { ...state.equipped, [definition.typeId]: talentIndex } });
}

export function setDiceProgress(scene: Phaser.Scene, typeId: DiceTypeId, next: DiceProgressState) {
  if (!isTypeIdFetchable(scene, typeId)) return;
  const store = (scene.registry.get(DICE_PROGRESS_KEY) as Record<string, DiceProgressState> | undefined) ?? {};
  const existing = store[typeId];
  const classLevel = Math.max(1, Math.min(15, next.classLevel));
  const copies = normalizeDiceCopyCount(next.copies);
  const updated = {
    ...store,
    [typeId]: {
      classLevel,
      copies: Math.max(0, Math.min(copies, Math.min(getMaxStoredCopiesForType(scene, typeId), getMaxUsefulCopiesForType(scene, typeId, classLevel)))),
      unlocked: next.unlocked === true || existing?.unlocked === true || DEFAULT_LOADOUT_IDS.has(typeId) || copies > 0
    }
  };
  scene.registry.set(DICE_PROGRESS_KEY, updated);
  writeStored(DICE_PROGRESS_KEY, updated);
}


export function canReceiveUsefulCopies(scene: Phaser.Scene, typeId: DiceTypeId): boolean {
  if (!isTypeIdFetchable(scene, typeId)) return false;
  const progress = getDiceProgress(scene, typeId);
  if (progress.classLevel >= MAX_CLASS_LEVEL) return false;
  return progress.copies < getMaxUsefulCopiesForType(scene, typeId, progress.classLevel);
}

export function getRemainingUsefulCopies(scene: Phaser.Scene, typeId: DiceTypeId): number {
  const progress = getDiceProgress(scene, typeId);
  if (progress.classLevel >= MAX_CLASS_LEVEL) return 0;
  return Math.max(0, getMaxUsefulCopiesForType(scene, typeId, progress.classLevel) - progress.copies);
}

export function grantDiceCopies(scene: Phaser.Scene, typeId: DiceTypeId, copies: number) {
  const amount = normalizeDiceCopyCount(copies);
  if (amount <= 0) return;
  if (!isTypeIdFetchable(scene, typeId)) return;
  const definition = scene.cache.json.get(`dice:${typeId}`) as DiceDefinition | undefined;
  const progress = getDiceProgress(scene, typeId);
  if (DEFAULT_LOADOUT_IDS.has(typeId) || progress.unlocked) {
    const maxUseful = getMaxUsefulCopiesForType(scene, typeId, progress.classLevel);
    setDiceProgress(scene, typeId, { ...progress, copies: Math.min(progress.copies + amount, Math.min(getMaxStoredCopiesForType(scene, typeId), maxUseful)) });
  } else {
    const spendForUnlock = 1;
    const remainder = Math.max(0, amount - spendForUnlock);
    const maxUseful = getMaxUsefulCopiesForType(scene, typeId, progress.classLevel);
    setDiceProgress(scene, typeId, { classLevel: progress.classLevel, copies: Math.min(progress.copies + remainder, Math.min(getMaxStoredCopiesForType(scene, typeId), maxUseful)), unlocked: true });
    if (definition?.rarity === 'Legendary') AchievementStore.unlock(scene, 'darkest_hour');
  }
  checkDiceCollectionAchievements(scene);
}

export function checkDiceCollectionAchievements(scene: Phaser.Scene) {
  const definitions = getAllDiceDefinitions(scene);
  let owned = 0;
  let copiesObtained = 0;
  definitions.forEach((definition) => {
    const progress = getDiceProgress(scene, definition.typeId);
    if (progress.unlocked) owned += 1;
    copiesObtained += progress.copies;
    if (progress.unlocked && !DEFAULT_LOADOUT_IDS.has(definition.typeId)) copiesObtained += 1;
    for (let level = 2; level <= progress.classLevel; level++) {
      copiesObtained += readClassCopyCost(level, definition.rarity);
    }
  });
  if (owned >= 10) AchievementStore.unlock(scene, 'dice_collector');
  if (owned >= 25) AchievementStore.unlock(scene, 'dice_lover');
  if (copiesObtained > 1_000) AchievementStore.unlock(scene, 'endless_printing');
  if (copiesObtained > 5_000) AchievementStore.unlock(scene, 'universal_printing');
}

export function getRangeLabel(range: number): string {
  if (range <= 0) return 'None';
  if (range <= 2) return 'Small';
  if (range <= 4) return 'Medium';
  if (range <= 6) return 'Long';
  return 'Very Long';
}

export function isTypeIdFetchable(scene: Phaser.Scene, typeId: DiceTypeId): boolean {
  return getDiceFlags(scene).fetchableTypeIds.includes(typeId);
}

export function getPrimarySkill(definition: DiceDefinition) {
  return definition.skills[0] ?? null;
}

export function getDiamonds(scene: Phaser.Scene): number {
  const stored = scene.registry.get(DIAMONDS_KEY) as number | undefined;
  if (stored !== undefined) return stored;
  const saved = readStored<number>(DIAMONDS_KEY);
  const diamonds = resolveStarterDiamonds(saved);
  scene.registry.set(DIAMONDS_KEY, diamonds);
  if (saved === undefined) writeStored(DIAMONDS_KEY, diamonds);
  if (!getInstallRecord()?.starterDiamondsPersisted) {
    updateInstallRecord({ starterDiamonds: true, starterDiamondsPersisted: true });
  }
  return diamonds;
}

export function setDiamonds(scene: Phaser.Scene, amount: number): boolean {
  const next = Math.max(0, Math.floor(amount));
  scene.registry.set(DIAMONDS_KEY, next);
  try {
    if (!writeStored(DIAMONDS_KEY, next)) return false;
    return readIntegrityChecked<number>(DIAMONDS_KEY) === next;
  } catch {
    return false;
  }
}

export interface ShopOffer {
  id: string;
  typeId: string;
  isCoinOffer: boolean;
  copies: number;
  coinAmount: number;
  diamondCost: number;
  diceTokenCost?: number;
  rarity: string;
  isFreebie: boolean;
  isDiceTokenOffer?: boolean;
  isCasinoChipOffer?: boolean;
  isDiamondFreebie?: boolean;
  isRefreshOffer?: boolean;
  isTalentOffer?: boolean;
  talentIndex?: number;
  purchased: boolean;
}

export const DICE_TOKEN_DIAMOND_OFFERS = [
  { id: 'dice-tokens-1k', coinAmount: 1_000, diamondCost: 50 },
  { id: 'dice-tokens-10k', coinAmount: 10_000, diamondCost: 450 },
  { id: 'dice-tokens-100k', coinAmount: 100_000, diamondCost: 4_000 }
] as const;

export const CASINO_CHIP_DIAMOND_OFFERS = [
  { id: 'casino-chips-10', coinAmount: 10, diamondCost: 50 },
  { id: 'casino-chips-100', coinAmount: 100, diamondCost: 450 },
  { id: 'casino-chips-1000', coinAmount: 1_000, diamondCost: 4_000 }
] as const;

export interface ShopState {
  offers: ShopOffer[];
  generatedDay: number;
  freebieClaimedThisSession: boolean;
  freebieClaimedAt: number | null;
  claimedFreebieIds: string[];
  diceTokenFirstPurchaseIds: string[];
  casinoChipFirstPurchaseIds: string[];
  offerRefreshDay: number;
  offerRefreshCount: number;
  offerRefreshNonce: number;
}

function getDayNumber(): number {
  return Math.floor(Date.now() / (24 * 60 * 60 * 1000));
}

export const SHOP_REFRESH_COSTS = [1_000, 5_000, 25_000] as const;

export function getShopRefreshInfo(scene: Phaser.Scene): { used: number; remaining: number; cost: number | null } {
  const state = getShopState(scene);
  const currentDay = getDayNumber();
  const used = state.offerRefreshDay === currentDay ? Math.min(SHOP_REFRESH_COSTS.length, state.offerRefreshCount) : 0;
  return { used, remaining: SHOP_REFRESH_COSTS.length - used, cost: SHOP_REFRESH_COSTS[used] ?? null };
}

export function getShopState(scene: Phaser.Scene): ShopState {
  let state = scene.registry.get(SHOP_STATE_KEY) as Partial<ShopState> | undefined;
  if (!state) {
    state = readStored<Partial<ShopState>>(SHOP_STATE_KEY) ?? {};
    scene.registry.set(SHOP_STATE_KEY, state);
  }
  return {
    offers: state.offers ?? [],
    generatedDay: state.generatedDay ?? -1,
    freebieClaimedThisSession: state.freebieClaimedThisSession ?? false,
    freebieClaimedAt: state.freebieClaimedAt ?? null,
    claimedFreebieIds: state.claimedFreebieIds ?? [],
    diceTokenFirstPurchaseIds: state.diceTokenFirstPurchaseIds ?? [],
    casinoChipFirstPurchaseIds: state.casinoChipFirstPurchaseIds ?? [],
    offerRefreshDay: state.offerRefreshDay ?? -1,
    offerRefreshCount: state.offerRefreshCount ?? 0,
    offerRefreshNonce: state.offerRefreshNonce ?? 0
  };
}

export function setShopState(scene: Phaser.Scene, state: ShopState) {
  scene.registry.set(SHOP_STATE_KEY, state);
  writeStored(SHOP_STATE_KEY, state);
}

export function refreshShopOffers(scene: Phaser.Scene): ShopState | null {
  const currentDay = getDayNumber();
  const existing = getShopState(scene);
  const used = existing.offerRefreshDay === currentDay ? Math.min(SHOP_REFRESH_COSTS.length, existing.offerRefreshCount) : 0;
  const cost = SHOP_REFRESH_COSTS[used];
  if (cost === undefined || getDiceTokens(scene) < cost) return null;

  setDiceTokens(scene, getDiceTokens(scene) - cost);
  setShopState(scene, {
    ...existing,
    offerRefreshDay: currentDay,
    offerRefreshCount: used + 1,
    offerRefreshNonce: (existing.offerRefreshNonce ?? 0) + 1
  });
  return generateOrGetShopOffers(scene, true);
}

const DIAMOND_COST_BY_RARITY: Record<string, number> = {
  Common: 10,
  Uncommon: 20,
  Rare: 50,
  Epic: 150,
  Legendary: 250,
  Mythic: 500
};

const COPIES_BY_RARITY: Record<string, number> = {
  Common: 20,
  Uncommon: 15,
  Rare: 10,
  Epic: 3,
  Legendary: 1,
  Mythic: 1
};

const DICE_TOKEN_COPY_COST_BY_RARITY: Record<string, number> = {
  Common: 10,
  Uncommon: 50,
  Rare: 250,
  Epic: 1_000,
  Legendary: 20_000
};

export function generateOrGetShopOffers(scene: Phaser.Scene, forceRegenerate = false): ShopState {
  const existing = getShopState(scene);
  const currentDay = getDayNumber();
  const allDefs = getAllDiceDefinitions(scene);
  const eligible = allDefs.filter((d) => canReceiveUsefulCopies(scene, d.typeId));
  const freebieCopiesByRarity: Record<string, number> = { Common: 20, Uncommon: 10, Rare: 5 };
  const fallbackFreebieTokenAmount = 1_000;
  const diamondFreebieAmount = 10;
  const isCurrentDiceFreebie = (offer: ShopOffer) => Boolean(
    offer.isFreebie &&
    !offer.isCoinOffer &&
    !offer.isDiceTokenOffer &&
    !offer.isCasinoChipOffer &&
    !offer.isDiamondFreebie &&
    offer.typeId &&
    isTypeIdFetchable(scene, offer.typeId) &&
    offer.rarity in freebieCopiesByRarity &&
    offer.copies > 0 &&
    offer.copies <= freebieCopiesByRarity[offer.rarity]
  );
  const isCurrentTokenFreebie = (offer: ShopOffer) => Boolean(
    offer.isFreebie && offer.isCoinOffer && !offer.isDiceTokenOffer && !offer.isCasinoChipOffer
      && !offer.isDiamondFreebie && !offer.typeId && offer.coinAmount === fallbackFreebieTokenAmount
  );
  const isCurrentChipFreebie = (offer: ShopOffer) => Boolean(
    offer.isFreebie && offer.isCoinOffer && offer.isCasinoChipOffer && offer.coinAmount > 0
  );
  const isCurrentDiamondFreebie = (offer: ShopOffer) => Boolean(
    offer.isFreebie &&
    offer.isCoinOffer &&
    !offer.isDiceTokenOffer &&
    !offer.isCasinoChipOffer &&
    offer.isDiamondFreebie &&
    !offer.typeId &&
    offer.coinAmount === diamondFreebieAmount
  );
  const isSterileTalentOffer = (offer: ShopOffer) => {
    if (!offer.isTalentOffer) return false;
    const def = allDefs.find((candidate) => candidate.typeId === offer.typeId);
    if (!def || offer.talentIndex === undefined) return true;
    return getAcquirableTalentIndices(scene, def, getDiceProgress(scene, def.typeId).classLevel).length === 0;
  };
  const hadSterileDiceCopyOffer = existing.offers.some((offer) =>
    (!offer.isRefreshOffer && !offer.isCoinOffer && Boolean(offer.typeId) && !canReceiveUsefulCopies(scene, offer.typeId))
    || isSterileTalentOffer(offer)
  );
  const sanitizedExistingOffers = existing.offers.filter((offer) => {
    if (offer.isRefreshOffer) return true;
    if (offer.isFreebie) return isCurrentTokenFreebie(offer) || isCurrentChipFreebie(offer) || isCurrentDiamondFreebie(offer) || isCurrentDiceFreebie(offer);
    if (offer.isDiceTokenOffer || offer.isCasinoChipOffer) return true;
    if (offer.isTalentOffer) return !isSterileTalentOffer(offer);
    if (!offer.typeId || !isTypeIdFetchable(scene, offer.typeId)) return false;
    return offer.purchased || canReceiveUsefulCopies(scene, offer.typeId);
  });
  const sanitizedExisting: ShopState = sanitizedExistingOffers.length === existing.offers.length
    ? existing
    : { ...existing, offers: sanitizedExistingOffers };
  if (sanitizedExisting !== existing) setShopState(scene, sanitizedExisting);

  const existingFreebies = sanitizedExisting.offers.filter((offer) => offer.isFreebie);
  const claimedFreebieIds = new Set(sanitizedExisting.claimedFreebieIds ?? []);
  const existingFreebieUsesCurrentRules = existingFreebies.length === 1
    && (isCurrentTokenFreebie(existingFreebies[0]) || isCurrentChipFreebie(existingFreebies[0]) || isCurrentDiamondFreebie(existingFreebies[0]) || isCurrentDiceFreebie(existingFreebies[0]));

  if (!forceRegenerate && !hadSterileDiceCopyOffer && sanitizedExisting.generatedDay === currentDay && existingFreebieUsesCurrentRules && sanitizedExisting.offers.some((offer) => offer.isRefreshOffer) && sanitizedExisting.offers.some((offer) => offer.isDiceTokenOffer) && sanitizedExisting.offers.some((offer) => offer.isCasinoChipOffer)) {
    return sanitizedExisting;
  }

  const refreshNonce = sanitizedExisting.offerRefreshNonce ?? 0;
  const seed = currentDay * 7919 + refreshNonce * 104729;
  const seededRandom = (() => {
    let s = seed;
    return () => {
      s = (s * 1664525 + 1013904223) & 0xffffffff;
      return ((s >>> 0) / 0xffffffff);
    };
  })();

  const shuffled = [...eligible].sort(() => seededRandom() - 0.5);

  const offers: ShopOffer[] = [];

  const freebieRoll = seededRandom();
  const freebieRarity = freebieRoll < 0.4 ? 'Common' : (freebieRoll < 0.7 ? 'Uncommon' : 'Rare');
  const freebieDef = shuffled.find((def) => def.rarity === freebieRarity) ?? shuffled.find((def) => ['Common', 'Uncommon', 'Rare'].includes(def.rarity));
  const freebieKind = freebieRoll < 0.55 && freebieDef
    ? 'dice'
    : freebieRoll < 0.70 ? 'tokens' : freebieRoll < 0.85 ? 'chips' : 'diamonds';
  // A shop refresh exposes one clear freebie slot. Its reward rotates between
  // dice copies, Dice Tokens, Casino Chips, and the natural +10 Diamond gift.
  if (freebieKind === 'dice' && freebieDef) {
    offers.push({
      id: `freebie-dice-${refreshNonce}`,
      typeId: freebieDef.typeId,
      isCoinOffer: false,
      copies: Math.min(freebieCopiesByRarity[freebieDef.rarity] ?? 20, getRemainingUsefulCopies(scene, freebieDef.typeId)),
      coinAmount: 0,
      diamondCost: 0,
      rarity: freebieDef.rarity,
      isFreebie: true,
      purchased: false
    });
  } else if (freebieKind === 'tokens') {
    offers.push({ id: `freebie-tokens-${refreshNonce}`, typeId: '', isCoinOffer: true, copies: 0, coinAmount: fallbackFreebieTokenAmount, diamondCost: 0, rarity: 'Token', isFreebie: true, purchased: false });
  } else if (freebieKind === 'chips') {
    offers.push({ id: `freebie-chips-${refreshNonce}`, typeId: '', isCoinOffer: true, copies: 0, coinAmount: 10, diamondCost: 0, rarity: 'Casino', isFreebie: true, isCasinoChipOffer: true, purchased: false });
  } else {
    offers.push({ id: `freebie-diamonds-${refreshNonce}`, typeId: '', isCoinOffer: true, copies: 0, coinAmount: diamondFreebieAmount, diamondCost: 0, rarity: 'Diamond', isFreebie: true, isDiamondFreebie: true, purchased: false });
  }

  const slotDefs = shuffled.filter((def) => freebieKind !== 'dice' || def.typeId !== freebieDef?.typeId).slice(0, 5);
  while (slotDefs.length < 5 && shuffled.length > 0) {
    const fallback = shuffled[Math.floor(seededRandom() * shuffled.length)];
    if (fallback && !slotDefs.some((def) => def.typeId === fallback.typeId) && fallback.typeId !== freebieDef?.typeId) slotDefs.push(fallback);
    else break;
  }

  const talentPool: Array<{ def: DiceDefinition; talentIndex: number }> = [];
  allDefs.forEach((def) => {
    const classLevel = getDiceProgress(scene, def.typeId).classLevel;
    getAcquirableTalentIndices(scene, def, classLevel).forEach((talentIndex) => talentPool.push({ def, talentIndex }));
  });
  const offeredTalentKeys = new Set<string>();
  const takeTalentOffer = (i: number): ShopOffer | null => {
    const available = talentPool.filter((entry) => !offeredTalentKeys.has(`${entry.def.typeId}:${entry.talentIndex}`));
    if (available.length === 0) return null;
    const pick = available[Math.floor(seededRandom() * available.length)];
    offeredTalentKeys.add(`${pick.def.typeId}:${pick.talentIndex}`);
    return {
      id: `slot-${i}`,
      typeId: pick.def.typeId,
      isCoinOffer: false,
      copies: 0,
      coinAmount: 0,
      diamondCost: 0,
      diceTokenCost: getTalentCost(pick.def.rarity),
      rarity: pick.def.rarity,
      isFreebie: false,
      isTalentOffer: true,
      talentIndex: pick.talentIndex,
      purchased: false
    };
  };

  slotDefs.slice(0, 5).forEach((def, i) => {
    if (seededRandom() < TALENT_SHOP_OFFER_CHANCE) {
      const talentOffer = takeTalentOffer(i);
      if (talentOffer) {
        offers.push(talentOffer);
        return;
      }
    }
    const copyMultiplier = 1 + Math.floor(seededRandom() * 10);
    const baseCopies = COPIES_BY_RARITY[def.rarity] ?? 1;
    const copies = baseCopies * copyMultiplier;
    const baseDiamondCost = DIAMOND_COST_BY_RARITY[def.rarity] ?? 10;
    const tokenCostPerCopy = DICE_TOKEN_COPY_COST_BY_RARITY[def.rarity];
    const useDiceTokens = tokenCostPerCopy !== undefined && seededRandom() < 0.5;
    offers.push({
      id: `slot-${i}`,
      typeId: def.typeId,
      isCoinOffer: false,
      copies,
      coinAmount: 0,
      diamondCost: useDiceTokens ? 0 : baseDiamondCost * copyMultiplier,
      diceTokenCost: useDiceTokens ? tokenCostPerCopy * copies : undefined,
      rarity: def.rarity,
      isFreebie: false,
      purchased: false
    });
  });

  const refreshUsed = sanitizedExisting.offerRefreshDay === currentDay ? Math.min(SHOP_REFRESH_COSTS.length, sanitizedExisting.offerRefreshCount) : 0;
  const refreshCost = SHOP_REFRESH_COSTS[refreshUsed];
  offers.push({
    id: 'shop-offer-refresh',
    typeId: '',
    isCoinOffer: true,
    copies: 0,
    coinAmount: 0,
    diamondCost: 0,
    diceTokenCost: refreshCost,
    rarity: 'Refresh',
    isFreebie: false,
    isRefreshOffer: true,
    purchased: false
  });

  DICE_TOKEN_DIAMOND_OFFERS.forEach((tokenOffer) => {
    offers.push({
      id: tokenOffer.id,
      typeId: '',
      isCoinOffer: true,
      copies: 0,
      coinAmount: tokenOffer.coinAmount,
      diamondCost: tokenOffer.diamondCost,
      rarity: 'Diamond',
      isFreebie: false,
      isDiceTokenOffer: true,
      purchased: false
    });
  });

  CASINO_CHIP_DIAMOND_OFFERS.forEach((chipOffer) => {
    offers.push({
      id: chipOffer.id,
      typeId: '',
      isCoinOffer: true,
      copies: 0,
      coinAmount: chipOffer.coinAmount,
      diamondCost: chipOffer.diamondCost,
      rarity: 'Casino',
      isFreebie: false,
      isCasinoChipOffer: true,
      purchased: false
    });
  });

  const dailyFreebieClaimed = (() => {
    if (existing.generatedDay === currentDay) return existing.freebieClaimedThisSession;
    if (existing.freebieClaimedAt) {
      const hoursSinceClaim = (Date.now() - existing.freebieClaimedAt) / (1000 * 60 * 60);
      if (hoursSinceClaim < 24) return true;
    }
    return false;
  })();
  const nextClaimedFreebieIds = existing.generatedDay === currentDay
    ? [...claimedFreebieIds].filter((id) => offers.some((offer) => offer.id === id))
    : [];
  if (dailyFreebieClaimed) {
    for (const offer of offers) {
      if (!offer.isFreebie) continue;
      offer.purchased = true;
      if (!nextClaimedFreebieIds.includes(offer.id)) nextClaimedFreebieIds.push(offer.id);
    }
  }

  const newState: ShopState = {
    offers,
    generatedDay: currentDay,
    freebieClaimedThisSession: dailyFreebieClaimed,
    freebieClaimedAt: existing.freebieClaimedAt ?? null,
    claimedFreebieIds: nextClaimedFreebieIds,
    diceTokenFirstPurchaseIds: existing.diceTokenFirstPurchaseIds ?? [],
    casinoChipFirstPurchaseIds: existing.casinoChipFirstPurchaseIds ?? [],
    offerRefreshDay: existing.offerRefreshDay === currentDay ? existing.offerRefreshDay : currentDay,
    offerRefreshCount: existing.offerRefreshDay === currentDay ? existing.offerRefreshCount : 0,
    offerRefreshNonce: existing.offerRefreshNonce ?? 0
  };

  setShopState(scene, newState);
  return newState;
}
