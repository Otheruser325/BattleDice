import type Phaser from 'phaser';
import { DebugManager } from '../../utils/DebugManager';
import type { ChallengeKey } from '../ChallengeStore';
import { getDiamonds, setDiamonds } from '../../data/dice';
import { AlertManager } from '../../utils/AlertManager';
import { formatCompact } from '../../utils/FormatManager';
import { applyDungeonCardSpendRefund, clearDungeonCardSpend, consumeDungeonTicket, getDungeonCardSpend, saveDungeonRun } from './DungeonStore';
import { getDungeonMaxWaves, type DungeonCarryover, type DungeonCarryoverView } from './DungeonEvent';
import type { DungeonWaveSpec, DungeonWaveState } from './DungeonWaveState';
import { buildDungeonDebuffSnapshot } from './DungeonDebuffs';
import { prepareDungeonWave, type DungeonWaveLaunchState } from './DungeonWavePreparation';

type Widen<T> = T extends string ? string : T extends number ? number : T extends boolean ? boolean : T;

// The launch literal's fields are widened to their runtime types; the scene's challenge key is wider still.
export type DungeonLaunchHost = Omit<{
  -readonly [K in keyof DungeonWaveLaunchState]: Widen<DungeonWaveLaunchState[K]>;
}, 'activeChallenge'> & { activeChallenge: ChallengeKey };

export function applyDungeonLaunchState(host: DungeonLaunchHost, state: DungeonWaveLaunchState): void {
  host.activeChallenge = state.activeChallenge;
  host.activeDailyKey = state.activeDailyKey;
  host.configRandomMode = state.configRandomMode;
  host.configRandomizeLoadoutAndClassUps = state.configRandomizeLoadoutAndClassUps;
  host.configUseLevelling = state.configUseLevelling;
  host.turnLimit = state.turnLimit;
  host.enemyDisplayName = state.enemyDisplayName;
}

export function restoreDungeonConfig(host: DungeonLaunchHost, dungeon: DungeonWaveState): void {
  const snapshot = dungeon.takeConfigSnapshot();
  if (!snapshot) return;
  host.configRandomMode = snapshot.randomMode;
  host.configRandomizeLoadoutAndClassUps = snapshot.randomizeLoadout;
  host.configUseLevelling = snapshot.useLevelling;
}

export type DungeonLaunchFailure = 'save' | 'ticket';

export interface DungeonLaunchResult {
  spec: DungeonWaveSpec;
  launch: DungeonWaveLaunchState;
  failure: DungeonLaunchFailure | null;
}

/**
 * One launch policy for both Arena and Battle: prepare the wave, persist it,
 * and only then spend a ticket when this launch is a fresh purchase.
 */
export function launchDungeonWave(
  state: DungeonWaveState,
  scene: Phaser.Scene,
  wave: number,
  options: { resuming?: boolean; ticketPurchase?: boolean; hard?: boolean } = {}
): DungeonLaunchResult {
  const { spec, launch } = prepareDungeonWave(state, scene, wave, options);
  DebugManager.log('Dungeon', 'Wave launch', {
    eventKey: state.state.eventKey,
    wave: spec.wave,
    resuming: options.resuming === true,
    ticketPurchase: options.ticketPurchase === true,
    bossRole: spec.bossRole ?? 'none',
    enemyCount: spec.enemyClasses.length,
    hard: state.state.hard === true
  });
  settleDungeonCardSpendRefund(scene, state.state.eventKey, spec.wave, state.state.carryover);
  if (options.ticketPurchase === true) {
    if (!persistDungeonWaveRun(state, scene, spec.wave)) {
      DebugManager.log('Dungeon', 'Wave launch aborted: initial save failed', { wave: spec.wave });
      return { spec, launch, failure: 'save' };
    }
    if (consumeDungeonTicket(scene) === null) {
      DebugManager.log('Dungeon', 'Wave launch aborted: ticket consumption failed', { wave: spec.wave });
      return { spec, launch, failure: 'ticket' };
    }
  } else {
    persistDungeonWaveRun(state, scene, spec.wave);
  }
  DebugManager.log('Dungeon', 'Wave entered', {
    wave: spec.wave,
    resuming: options.resuming === true,
    enemyCount: spec.enemyClasses.length
  });
  return { spec, launch, failure: null };
}

export function persistDungeonWaveRun(
  state: DungeonWaveState,
  scene: Phaser.Scene,
  wave: number,
  carryover: DungeonCarryoverView | null = state.state.carryover
): boolean {
  const configSnapshot = state.state.configSnapshot;
  const eventKey = state.state.eventKey;
  if (!configSnapshot || !eventKey) return false;
  const targetWave = Math.max(1, Math.min(getDungeonMaxWaves(state.state.hard), Math.floor(Number(wave) || 1)));
  const hardDebuffs = buildDungeonDebuffSnapshot(state.state, targetWave);
  const mutableCarryover = carryover ? structuredClone(carryover) as DungeonCarryover : null;
  const savedCarryover = mutableCarryover && hardDebuffs ? { ...mutableCarryover, hardDebuffs } : mutableCarryover;
  const saved = saveDungeonRun(scene, {
    eventKey,
    wave: targetWave,
    ...(state.state.hard ? { hard: true } : {}),
    carryover: savedCarryover,
    config: configSnapshot,
    loadout: state.state.loadoutSnapshot ? [...state.state.loadoutSnapshot] : undefined,
    sessionSeed: state.state.sessionSeed || undefined,
    savedAt: Date.now()
  });
  if (!saved && !state.state.saveWarningShown) {
    state.markSaveWarningShown();
    AlertManager.toast(scene, {
      type: 'warning',
      message: 'Dungeon progress could not be saved. Keep this tab open to avoid losing the run.'
    });
  }
  return saved;
}

export function rollbackDungeonLaunch(state: DungeonWaveState): void {
  state.setRunActive(false);
  state.setLoadoutSnapshot(null);
}

export function settleDungeonCardSpendRefund(
  scene: Phaser.Scene,
  eventKey: string,
  wave: number,
  savedCarryover: DungeonCarryoverView | null
): void {
  const spend = getDungeonCardSpend(scene);
  if (!spend) return;
  const settlement = applyDungeonCardSpendRefund({
    spend,
    eventKey,
    wave,
    savedShufflesUsed: savedCarryover?.dungeonCards?.shufflesUsed ?? 0,
    currentDiamonds: getDiamonds(scene),
    persistRefund: (nextDiamonds) => setDiamonds(scene, nextDiamonds)
  });
  if (settlement.pending) {
    AlertManager.toast(scene, { type: 'warning', message: 'A Dungeon Card shuffle refund is pending. Reopen the dungeon to retry it.' });
    return;
  }
  if (!settlement.clear) return;
  clearDungeonCardSpend(scene);
  if (settlement.refunded > 0) {
    AlertManager.toast(scene, { type: 'warning', message: `Refunded ${formatCompact(settlement.refunded)} Diamonds from an unsaved Dungeon Card shuffle.` });
  }
}
