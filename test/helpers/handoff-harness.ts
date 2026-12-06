import { ArenaScene } from '../../src/scenes/ArenaScene';
import { BattleScene } from '../../src/scenes/BattleScene';
import { BattleHandoff, type BattleHandoffHost, type HandoffOverlay } from '../../src/systems/combat/BattleHandoff';
import type { BattleSetup } from '../../src/systems/combat/BattleSetup';
import { DungeonWaveState } from '../../src/systems/dungeon/DungeonWaveState';
import type { DiceDefinition } from '../../src/types/game';
import { createTestDiceCache, createTestDiceDefinitions } from './dice-cache';

export interface HandoffHarness {
  handoff: BattleHandoff;
  overlay: HandoffOverlay & { destroyed: boolean };
  calls: Array<[string, unknown]>;
  setClock(value: number): void;
  runDismiss(): void;
}

export function createHandoffHarness(): HandoffHarness {
  const calls: Array<[string, unknown]> = [];
  let clock = 1_000;
  let pendingDismiss: (() => void) | null = null;
  const overlay = {
    active: true,
    destroyed: false,
    destroy() { this.destroyed = true; this.active = false; }
  };
  const host: BattleHandoffHost = {
    now: () => clock,
    raiseScene: () => calls.push(['raise', undefined]),
    createOverlay: () => { calls.push(['overlay', undefined]); return overlay; },
    schedule: (ms, callback) => { calls.push(['delay', ms]); pendingDismiss = callback; },
    fadeOverlay: (_overlay, duration, onComplete) => {
      calls.push(['fade', duration]);
      onComplete();
    },
    sleepMenu: () => calls.push(['sleep', 'MenuScene']),
    stopArena: () => calls.push(['stop', 'ArenaScene'])
  };
  return {
    handoff: new BattleHandoff(host),
    overlay,
    calls,
    setClock: (value) => { clock = value; },
    runDismiss: () => pendingDismiss?.()
  };
}

export interface ArenaLaunchHarness {
  arena: ArenaScene;
  calls: Array<[string, unknown]>;
}

/** Uses a real ArenaScene so lobby defaults and new launch dependencies cannot drift from a mirrored fixture. */
export function createArenaLaunchHarness(): ArenaLaunchHarness {
  const calls: Array<[string, unknown]> = [];
  const arena = new ArenaScene();
  Object.assign(arena, {
    multiplayer: { match: null },
    scene: { launch: (key: unknown, setup: unknown) => calls.push(['launch', key, setup]) },
    cameras: { main: { fadeOut: (ms: number) => calls.push(['fade', ms]) } },
    scale: { width: 1280, height: 720 },
    add: {
      rectangle: () => ({ setStrokeStyle() { return this; }, setDepth() { return this; }, destroy() {} }),
      text: () => ({ setOrigin() { return this; }, setDepth() { return this; }, destroy() {} })
    },
    time: { delayedCall: () => ({ remove() {} }) },
    tweens: { add: () => undefined }
  });
  return { arena, calls };
}

export interface BattleCreateHarness {
  battle: BattleScene;
  calls: Array<[string, unknown]>;
  overlay: { depth: number; interactive: boolean; children: unknown[] };
  containers: Array<{ depth: number; destroyed: boolean }>;
  setup: BattleSetup;
  shutdown(): void;
  runTimers(ms?: number): void;
  runFades(): void;
}

export interface BattleCreateHarnessOptions {
  uiReady?: () => Promise<void>;
  definitions?: DiceDefinition[];
}

/**
 * Exercises the real create()/applyBattleSetup()/startGame()/initializeBattle()
 * chain. Only UI rendering and audio readiness are stubbed; unit creation,
 * loadout resolution, class scaling, and dungeon carryover are production code.
 */
export function createBattleCreateHarness(options: BattleCreateHarnessOptions = {}): BattleCreateHarness {
  const calls: Array<[string, unknown]> = [];
  const battle = new BattleScene();
  const listeners = new Map<string, () => void>();
  const timers: Array<{ cancelled: boolean; ms: number; callback: () => void }> = [];
  const fades: Array<() => void> = [];
  const containers: Array<{ depth: number; destroyed: boolean }> = [];
  let containersCreated = 0;
  const setup: BattleSetup = {
    multiplayerMatch: null,
    turnLimit: 20,
    challenge: null,
    dailyKey: '',
    dailyHard: false,
    enemyDisplayName: 'Opponent',
    playerDisplayName: 'Player',
    bossfightBoss: 'Magician',
    bossfightLevel: 1,
    dungeon: new DungeonWaveState(),
    config: {
      difficulty: 'Medium',
      useLevelling: true,
      randomMode: false,
      randomizeLoadoutAndClassUps: false,
      turnCount: 20
    },
    handoff: true
  };
  const overlay = {
    depth: 0,
    interactive: false,
    active: true,
    destroyed: false,
    children: [] as unknown[],
    setDepth(value: number) { this.depth = value; return this; },
    add(child: unknown) { this.children.push(child); return this; },
    destroy() { this.active = false; this.destroyed = true; }
  };
  const backdrop = {
    interactive: false,
    setOrigin() { return this; },
    setStrokeStyle() { return this; },
    setFillStyle() { return this; },
    setDepth() { return this; },
    on() { return this; },
    destroy() {},
    setInteractive() { this.interactive = true; overlay.interactive = true; return this; }
  };
  const label = {
    setOrigin() { return this; },
    setDepth() { return this; },
    setInteractive() { return this; },
    setStrokeStyle() { return this; },
    setFillStyle() { return this; },
    on() { return this; },
    destroy() {}
  };
  const turnText = {
    text: 'TURN 1',
    setVisible() { return this; },
    setText(value: string) { this.text = value; return this; }
  };
  Object.assign(battle, {
    add: {
      container: () => {
        containersCreated += 1;
        if (containersCreated === 1) {
          containers.push(overlay);
          return overlay;
        }
        const container = {
          depth: 0,
          destroyed: false,
          children: [] as unknown[],
          add(child: unknown) { this.children.push(child); return this; },
          setDepth(value: number) { this.depth = value; return this; },
          destroy() { this.destroyed = true; }
        };
        containers.push(container);
        return container;
      },
      rectangle: () => backdrop,
      text: () => label
    },
    scale: { width: 1280, height: 720 },
    cameras: { main: { fadeIn: (ms: number) => calls.push(['fadeIn', ms]) } },
    scene: {
      bringToTop: (key?: unknown) => calls.push(['bringToTop', key]),
      sleep: (key: unknown) => calls.push(['sleep', key]),
      stop: (key: unknown) => calls.push(['stop', key]),
      start: (key: unknown) => calls.push(['start', key]),
      wake: (key: unknown) => calls.push(['wake', key]),
      isActive: () => true
    },
    sys: { isActive: () => true },
    time: {
      now: 0,
      delayedCall: (ms: number, callback: () => void) => {
        const timer = { cancelled: false, ms, callback };
        timers.push(timer);
        calls.push(['delay', ms]);
        return { remove: () => { timer.cancelled = true; } };
      },
      removeAllEvents: () => { timers.forEach((timer) => { timer.cancelled = true; }); }
    },
    tweens: {
      add: (config: { onComplete?: () => void }) => { if (config.onComplete) fades.push(config.onComplete); },
      killAll: () => undefined
    },
    events: {
      once: (event: string, callback: () => void) => { listeners.set(event, callback); },
      emit: (event: string) => { listeners.get(event)?.(); }
    },
    registry: {
      get: (key: string) => {
        if (key === 'player:profile') return { username: 'Tester' };
        if (key === 'dice:progress' || key === 'dice:talentState') {
          return key === 'dice:progress' ? {} : { owned: {}, equipped: {} };
        }
        return undefined;
      },
      set: () => undefined
    },
    cache: {
      json: createTestDiceCache(options.definitions ?? createTestDiceDefinitions()),
      audio: { exists: () => false }
    },
    sound: { getAll: () => [] },
    multiplayer: {
      setHandlers: () => undefined,
      resetSession: () => undefined,
      disconnect: () => undefined,
      beginMatch: () => undefined
    },
    refreshDisplayNameReplacements: () => undefined,
    setupCombatHost: () => undefined,
    ensureGameUi: options.uiReady ?? (() => Promise.resolve()),
    turnText,
    createHandArea: () => undefined,
    setupGridDropZones: () => undefined,
    updateCombatButtonState: () => undefined,
    renderDice: () => undefined,
    renderDiceCardInfoPanel: () => undefined,
    renderPools: () => undefined
  });
  battle.init(setup);
  return {
    battle,
    calls,
    overlay,
    containers,
    setup,
    shutdown: () => listeners.get('shutdown')?.(),
    runTimers: (ms) => timers.forEach((timer) => { if (!timer.cancelled && (ms === undefined || timer.ms === ms)) timer.callback(); }),
    runFades: () => fades.splice(0).forEach((callback) => callback())
  };
}
