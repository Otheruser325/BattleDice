import { getDungeonWaveSpec, type DungeonBossMinionType, type DungeonBossRole, type DungeonBossType, type DungeonCarryover, type DungeonCarryoverEnemyDie, type DungeonCarryoverView, type DungeonConfigSnapshot, type DungeonLoadoutEntry, type DungeonModifier } from './DungeonEvent';
import { createDungeonCardState, type DungeonCardState, type DungeonCardStateView } from './DungeonCards';
import type { DungeonDebuff } from './DungeonDebuffs';
import type { DungeonWavePreparation } from './DungeonWavePreparation';

export type DungeonWaveSpec = ReturnType<typeof getDungeonWaveSpec>;

interface DungeonWaveData {
  eventKey: string;
  enemyCarryover: DungeonCarryoverEnemyDie[] | null;
  hard: boolean;
  sessionSeed: string;
  saveWarningShown: boolean;
  carryover: DungeonCarryover | null;
  cardState: DungeonCardState;
  wave: number;
  boss: DungeonBossType | null;
  bossRole: DungeonBossRole | null;
  bossMinionType: DungeonBossMinionType | null;
  enemyClasses: number[];
  modifier: DungeonModifier;
  runActive: boolean;
  loadoutSnapshot: DungeonLoadoutEntry[] | null;
  configSnapshot: DungeonConfigSnapshot | null;
  debuffs: DungeonDebuff[];
  debuffsWave: number;
}

/**
 * Read-only view of the owned wave record. The values are the live objects, not
 * copies, so render and combat paths stay allocation-free; mutate only through
 * DungeonWaveState's methods.
 */
export type DungeonWaveView = Readonly<Omit<DungeonWaveData, 'cardState' | 'enemyCarryover' | 'enemyClasses' | 'loadoutSnapshot' | 'carryover' | 'debuffs'>> & {
  readonly cardState: DungeonCardStateView;
  readonly carryover: DungeonCarryoverView | null;
  readonly enemyCarryover: readonly DungeonCarryoverEnemyDie[] | null;
  readonly enemyClasses: readonly number[];
  readonly loadoutSnapshot: readonly DungeonLoadoutEntry[] | null;
  readonly debuffs: readonly DungeonDebuff[];
};

function createDungeonWaveData(): DungeonWaveData {
  return {
    eventKey: '',
    enemyCarryover: null,
    hard: false,
    sessionSeed: '',
    saveWarningShown: false,
    carryover: null,
    cardState: createDungeonCardState(),
    wave: 1,
    boss: null,
    bossRole: null,
    bossMinionType: null,
    enemyClasses: [],
    modifier: 'Classic',
    runActive: false,
    loadoutSnapshot: null,
    configSnapshot: null,
    debuffs: [],
    debuffsWave: 0
  };
}

export class DungeonWaveState {
  private data = createDungeonWaveData();

  get state(): DungeonWaveView {
    return this.data;
  }

  clone(): DungeonWaveState {
    const copy = new DungeonWaveState();
    copy.data = structuredClone(this.data);
    return copy;
  }

  copyFrom(other: DungeonWaveState): void {
    this.data = structuredClone(other.data);
  }

  reset(): void {
    this.data = createDungeonWaveData();
  }

  hydrateRun(input: {
    eventKey?: string;
    sessionSeed?: string;
    wave?: number;
    hard?: boolean;
    runActive?: boolean;
    modifier?: DungeonModifier;
    enemyClasses?: readonly number[];
    carryover?: DungeonCarryoverView | null;
    loadoutSnapshot?: DungeonLoadoutEntry[] | null;
    configSnapshot?: DungeonConfigSnapshot | null;
  }): void {
    if (input.eventKey !== undefined) this.data.eventKey = input.eventKey;
    if (input.sessionSeed !== undefined) this.data.sessionSeed = input.sessionSeed;
    if (input.wave !== undefined) this.data.wave = input.wave;
    if (input.hard !== undefined) this.data.hard = input.hard;
    if (input.runActive !== undefined) this.data.runActive = input.runActive;
    if (input.modifier !== undefined) this.data.modifier = input.modifier;
    if (input.enemyClasses !== undefined) this.data.enemyClasses = [...input.enemyClasses];
    if (input.carryover !== undefined) this.data.carryover = input.carryover ? structuredClone(input.carryover) as DungeonCarryover : null;
    if (input.loadoutSnapshot !== undefined) this.data.loadoutSnapshot = input.loadoutSnapshot ? structuredClone(input.loadoutSnapshot) : null;
    if (input.configSnapshot !== undefined) this.data.configSnapshot = input.configSnapshot ? { ...input.configSnapshot } : null;
  }

  applyPreparedWave(preparation: DungeonWavePreparation): void {
    this.data.enemyCarryover = null;
    this.data.hard = preparation.hard;
    this.data.sessionSeed = preparation.sessionSeed;
    if (preparation.resetSaveWarning) this.data.saveWarningShown = false;
    if (preparation.resetCarryover) this.data.carryover = null;
    this.data.cardState = structuredClone(preparation.cardState) as DungeonCardState;
    this.data.wave = preparation.spec.wave;
    this.data.boss = preparation.spec.boss;
    this.data.bossRole = preparation.spec.bossRole;
    this.data.bossMinionType = preparation.spec.bossMinionType;
    this.data.enemyClasses = [...preparation.spec.enemyClasses];
    this.data.modifier = preparation.modifier;
    this.data.runActive = true;
    this.data.loadoutSnapshot = preparation.loadoutSnapshot ? structuredClone(preparation.loadoutSnapshot) : null;
  }

  setCardState(value: DungeonCardStateView): void {
    this.data.cardState = structuredClone(value) as DungeonCardState;
  }

  setCarryover(value: DungeonCarryoverView | null): void {
    this.data.carryover = value ? structuredClone(value) as DungeonCarryover : null;
  }

  setEnemyCarryover(value: readonly DungeonCarryoverEnemyDie[] | null): void {
    this.data.enemyCarryover = value ? structuredClone([...value]) : null;
  }

  setLoadoutSnapshot(value: DungeonLoadoutEntry[] | null): void {
    this.data.loadoutSnapshot = value ? structuredClone(value) : null;
  }

  setConfigSnapshot(value: DungeonConfigSnapshot | null): void {
    this.data.configSnapshot = value ? { ...value } : null;
  }

  takeConfigSnapshot(): DungeonConfigSnapshot | null {
    const snapshot = this.data.configSnapshot;
    this.data.configSnapshot = null;
    return snapshot;
  }

  setDebuffs(debuffs: readonly DungeonDebuff[], wave: number): void {
    this.data.debuffs = structuredClone([...debuffs]);
    this.data.debuffsWave = wave;
  }

  clearTransientState(): void {
    this.data.debuffs = [];
    this.data.debuffsWave = 0;
    this.data.saveWarningShown = false;
  }

  setRunActive(value: boolean): void {
    this.data.runActive = value;
  }

  markSaveWarningShown(): void {
    this.data.saveWarningShown = true;
  }
}
