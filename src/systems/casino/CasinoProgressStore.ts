import type Phaser from 'phaser';
import type { ChestType } from './CasinoComboTypes';
import { getInstallRecord, readIntegrityChecked, updateInstallRecord, writeIntegrityChecked } from '../../utils/SecureStorage';

export interface FivesHandState {
  dice: number[];
  locks: boolean[];
  rollsLeft: number;
  tableActive: boolean;
}

export interface CasinoProgress {
  chips: number;
  chests: Record<ChestType, number>;
  fivesHand: FivesHandState | null;
  fivesGauge: number;
}

const STORAGE_KEY = 'battle-dice-autoroller:casino';
const DEFAULT_CHESTS: Record<ChestType, number> = { Bronze: 0, Silver: 0, Gold: 0, Diamond: 0, Master: 0 };
const STARTER_CHIPS = 30;
const DEFAULT_PROGRESS: CasinoProgress = { chips: STARTER_CHIPS, chests: DEFAULT_CHESTS, fivesHand: null, fivesGauge: 0 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveStarterChips(parsed: Partial<CasinoProgress> | undefined): number {
  if (typeof parsed?.chips === 'number') return parsed.chips;
  return getInstallRecord()?.starterChipsPersisted ? 0 : STARTER_CHIPS;
}

function normalizeFivesHand(value: unknown): FivesHandState | null {
  if (!value || typeof value !== 'object') return null;
  const hand = value as Partial<FivesHandState>;
  if (!Array.isArray(hand.dice) || !Array.isArray(hand.locks)) return null;

  const dice = hand.dice.slice(0, 5).map((pip) => clamp(Math.floor(Number(pip) || 1), 1, 6));
  const locks = hand.locks.slice(0, 5).map(Boolean);
  if (dice.length !== 5 || locks.length !== 5) return null;

  return {
    dice,
    locks,
    rollsLeft: clamp(Math.floor(Number(hand.rollsLeft) || 0), 0, 3),
    tableActive: Boolean(hand.tableActive)
  };
}

export function resolveCasinoProgress(parsed: Partial<CasinoProgress> | null | undefined): CasinoProgress {
  return normalizeProgress({ ...DEFAULT_PROGRESS, ...(parsed ?? {}), chips: resolveStarterChips(parsed ?? undefined) });
}

function normalizeProgress(value: Partial<CasinoProgress> | null | undefined): CasinoProgress {
  return {
    chips: Math.max(0, Math.floor(Number(value?.chips ?? 0) || 0)),
    chests: { ...DEFAULT_CHESTS, ...(value?.chests ?? {}) },
    fivesHand: normalizeFivesHand(value?.fivesHand),
    fivesGauge: clamp(Math.floor(Number(value?.fivesGauge ?? DEFAULT_PROGRESS.fivesGauge) || 0), 0, 1000)
  };
}

export class CasinoProgressStore {
  static get(scene: Phaser.Scene): CasinoProgress {
    const current = scene.registry.get('casinoProgress') as CasinoProgress | undefined;
    if (current) return current;
    const loaded = this.load();
    scene.registry.set('casinoProgress', loaded);
    return loaded;
  }

  static set(scene: Phaser.Scene, next: CasinoProgress): CasinoProgress {
    const normalized = normalizeProgress(next);
    scene.registry.set('casinoProgress', normalized);
    writeIntegrityChecked(STORAGE_KEY, normalized);
    return normalized;
  }

  static mutate(scene: Phaser.Scene, fn: (curr: CasinoProgress) => CasinoProgress): CasinoProgress {
    const next = fn(this.get(scene));
    return this.set(scene, next);
  }

  static load(): CasinoProgress {
    let parsed: Partial<CasinoProgress> | undefined;
    try {
      parsed = readIntegrityChecked<Partial<CasinoProgress>>(STORAGE_KEY);
    } catch {
      parsed = undefined;
    }
    const progress = resolveCasinoProgress(parsed);
    if (typeof parsed?.chips !== 'number' || !getInstallRecord()?.starterChipsPersisted) {
      writeIntegrityChecked(STORAGE_KEY, progress);
      updateInstallRecord({ starterChips: true, starterChipsPersisted: true });
    }
    return progress;
  }
}
