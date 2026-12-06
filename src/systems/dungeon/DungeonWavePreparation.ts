import type Phaser from 'phaser';
import { getDiceDefinitions, getDiceProgress } from '../../data/dice';
import { createDungeonSessionSeed } from './DungeonStore';
import {
  DUNGEON_MAX_CLASS_LEVEL,
  ensureDungeonSessionSeed,
  getDungeonModifier,
  getDungeonWaveSpec,
  resolveDungeonWaveLoadout,
  type DungeonLoadoutEntry,
  type DungeonModifier
} from './DungeonEvent';
import { cloneDungeonCardState, createDungeonCardState, ensureDungeonScopeMarks, getDungeonScopeMarkRng, normalizeDungeonCardState, type DungeonCardState } from './DungeonCards';
import type { DungeonWaveSpec, DungeonWaveState } from './DungeonWaveState';

export interface DungeonWavePreparation {
  spec: DungeonWaveSpec;
  hard: boolean;
  sessionSeed: string;
  cardState: DungeonCardState;
  loadoutSnapshot: DungeonLoadoutEntry[] | null;
  modifier: DungeonModifier;
  resetCarryover: boolean;
  resetSaveWarning: boolean;
}

export interface DungeonWavePreparationOptions {
  resuming?: boolean;
  hard?: boolean;
}

export function createDungeonWaveLaunchState() {
  return {
    activeChallenge: 'dungeon',
    activeDailyKey: '',
    configRandomMode: true,
    configRandomizeLoadoutAndClassUps: false,
    configUseLevelling: true,
    turnLimit: -1,
    enemyDisplayName: 'Dungeon Keeper'
  } as const;
}

export type DungeonWaveLaunchState = ReturnType<typeof createDungeonWaveLaunchState>;

export function captureDungeonLoadoutSnapshot(scene: Phaser.Scene): DungeonLoadoutEntry[] {
  return getDiceDefinitions(scene).slice(0, 5).map((definition) => {
    const progress = getDiceProgress(scene, definition.typeId);
    const classLevel = Math.max(1, Math.min(DUNGEON_MAX_CLASS_LEVEL, Math.floor(progress.classLevel || 1)));
    return {
      typeId: definition.typeId,
      classLevel,
      talentIndex: null
    };
  });
}

function resolveDungeonWavePreparation(
  state: DungeonWaveState,
  wave: number,
  options: DungeonWavePreparationOptions,
  captureLoadout: () => DungeonLoadoutEntry[]
): DungeonWavePreparation {
  const view = state.state;
  const resuming = options.resuming === true;
  const hard = options.hard ?? view.hard;
  const isFirstWave = wave <= 1;
  const isFreshRun = isFirstWave && !resuming;
  const sessionSeed = resuming
    ? view.sessionSeed
    : ensureDungeonSessionSeed(view.sessionSeed, () => createDungeonSessionSeed());
  let cardState: DungeonCardState;
  if (isFirstWave) {
    if (resuming) {
      cardState = view.carryover?.dungeonCards
        ? normalizeDungeonCardState(view.carryover.dungeonCards)
        : createDungeonCardState();
    } else {
      cardState = createDungeonCardState();
    }
  } else {
    cardState = view.carryover?.dungeonCards
      ? normalizeDungeonCardState(view.carryover.dungeonCards)
      : cloneDungeonCardState(view.cardState);
  }
  const spec = getDungeonWaveSpec(wave, view.eventKey, sessionSeed, hard);
  const markedCardState = ensureDungeonScopeMarks(
    cardState,
    getDungeonScopeMarkRng(view.eventKey, spec.wave, cardState)
  );
  return {
    spec,
    hard,
    sessionSeed,
    cardState: markedCardState,
    loadoutSnapshot: resolveDungeonWaveLoadout({
      wave,
      resuming,
      currentLoadout: isFreshRun ? captureLoadout() : [],
      savedLoadout: view.loadoutSnapshot ? [...view.loadoutSnapshot] : null
    }),
    modifier: getDungeonModifier(view.eventKey),
    resetCarryover: isFreshRun,
    resetSaveWarning: isFreshRun
  };
}

export function prepareDungeonWave(
  state: DungeonWaveState,
  scene: Phaser.Scene,
  wave: number,
  options: DungeonWavePreparationOptions = {}
): { spec: DungeonWaveSpec; launch: DungeonWaveLaunchState } {
  const preparation = resolveDungeonWavePreparation(state, wave, options, () => captureDungeonLoadoutSnapshot(scene));
  state.applyPreparedWave(preparation);
  return { spec: preparation.spec, launch: createDungeonWaveLaunchState() };
}
