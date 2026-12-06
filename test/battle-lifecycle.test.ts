import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleScene } from '../src/scenes/BattleScene';
import { applyTransformStats } from '../src/systems/ClassProgression';
import type { BattleSetup } from '../src/systems/combat/BattleSetup';
import { getDiamonds, getDiceProgress, getDiceTokens, setDiamonds } from '../src/data/dice';
import { CasinoProgressStore } from '../src/systems/casino/CasinoProgressStore';
import { getDungeonRewardText, grantDungeonReward } from '../src/systems/dungeon/DungeonRewards';
import { beginDungeonCardSpend, getDungeonCardSpend, getDungeonProgress, getDungeonRun, markDungeonCardSpendDebited } from '../src/systems/dungeon/DungeonStore';
import { applyDungeonLaunchState, launchDungeonWave, persistDungeonWaveRun, restoreDungeonConfig, rollbackDungeonLaunch } from '../src/systems/dungeon/DungeonLaunch';
import { prepareDungeonWave } from '../src/systems/dungeon/DungeonWavePreparation';
import { DUNGEON_DAILY_TICKETS } from '../src/systems/dungeon/DungeonEvent';
import { createDungeonCard, createDungeonCardState, pickDungeonCard } from '../src/systems/dungeon/DungeonCards';
import { installDungeonTestCache } from './helpers/dungeon-cache';
import { createArenaLaunchHarness, createBattleCreateHarness, createHandoffHarness } from './helpers/handoff-harness';
import { createRewardScene } from './helpers/reward-scene';
import { createTransformedDeathPopupHarness } from './helpers/death-popup';
import { ensureTestSecureStorage } from './helpers/secure-storage';
import { installFakeLocalStorage } from './helpers/local-storage';
import { createDungeonLaunchFixture } from './helpers/launch-fixture';
import { TEST_LOADOUT_IDS } from './helpers/dice-cache';
import type { DiceDefinition } from '../src/types/game';

test('BattleHandoff raises the loading stage and tears down the lobby only after setup resolves', () => {
  const harness = createHandoffHarness();
  harness.handoff.begin();
  assert.equal(harness.handoff.isActive, true);
  assert.deepEqual(harness.calls.slice(0, 2), [['raise', undefined], ['overlay', undefined]]);
  assert.equal(harness.calls.some(([call]) => call === 'sleep' || call === 'stop'), false);

  harness.handoff.complete();
  assert.equal(harness.handoff.isActive, false);
  assert.deepEqual(harness.calls.filter(([call]) => call === 'sleep' || call === 'stop'), [
    ['sleep', 'MenuScene'],
    ['stop', 'ArenaScene']
  ]);
  assert.equal(harness.overlay.destroyed, false);

  let dismissed = 0;
  harness.handoff.dismiss(() => { dismissed += 1; });
  assert.deepEqual(harness.calls.find(([call]) => call === 'delay'), ['delay', 250]);
  assert.equal(dismissed, 0, 'the dismissal callback must wait for the stage fade');
  harness.setClock(1_250);
  harness.runDismiss();
  assert.deepEqual(harness.calls.find(([call]) => call === 'fade'), ['fade', 260]);
  assert.equal(harness.overlay.destroyed, true);
  assert.equal(dismissed, 1);
});

test('PvP readiness submits placed dice and accepts a partial placement response', async () => {
  const scene = new BattleScene();
  const submitted: Array<{ dice?: Array<{ instanceId: string }> }> = [];
  const serverState = { turn: 2, combatPhase: 'placement', reviveCounts: {}, dice: [] };
  const multiplayer = {
    isActive: true,
    match: { matchId: 'm1' },
    ready: false,
    submitting: false,
    setReady(value: boolean) { this.ready = value; },
    setSubmitting(value: boolean) { this.submitting = value; },
    setDeadline(value: number) { this.deadline = value; },
    submitTurn: async (payload: { dice: Array<{ instanceId: string }> }) => {
      submitted.push(payload);
      return { accepted: true, status: 'waiting', selfReady: true, deadlineAt: Date.now() + 30_000 };
    }
  };
  const host = scene as unknown as {
    readyForMultiplayerCombat: () => Promise<void>;
    handleMultiplayerCombat: (event: unknown) => void;
    multiplayerReady: boolean;
    applyServerAuthoritativeState: (state: unknown) => void;
  };
  Object.assign(scene, {
    multiplayerSubmitting: false,
    diceRolled: true,
    currentHandOrder: ['a', 'b', 'c', 'd', 'e'],
    gameState: {
      turn: 2,
      combatPhase: 'placement',
      reviveCounts: {},
      dice: [
        { instanceId: 'a', ownerId: 'player', typeId: 'Fire', zone: 'board', isDestroyed: false, gridPosition: { row: 0, col: 0 } },
        { instanceId: 'b', ownerId: 'player', typeId: 'Fire', zone: 'board', isDestroyed: false, gridPosition: { row: 0, col: 1 } },
        { instanceId: 'c', ownerId: 'player', typeId: 'Fire', zone: 'board', isDestroyed: false, gridPosition: { row: 0, col: 2 } },
        { instanceId: 'd', ownerId: 'player', typeId: 'Fire', zone: 'board', isDestroyed: false, gridPosition: { row: 0, col: 3 } },
        { instanceId: 'e', ownerId: 'player', typeId: 'Fire', zone: 'hand', isDestroyed: false }
      ]
    },
    multiplayer,
    hud: { setStartAction() {}, log() {} },
    handContainer: { setVisible() {} },
    getHandPlacedDiceCount: () => 4,
    hasPlaceableHandDice: () => false,
    updateCombatButtonState: () => {},
    updateMultiplayerTimerUi: () => {},
    sys: { isActive: () => true }
  });

  await host.readyForMultiplayerCombat();
  assert.equal(submitted.length, 1);
  assert.deepEqual(submitted[0].dice?.map((die) => die.instanceId), ['a', 'b', 'c', 'd']);
  assert.equal(host.multiplayerReady, true);

  let applied = false;
  host.applyServerAuthoritativeState = () => { applied = true; };
  host.handleMultiplayerCombat({
    matchId: 'm1',
    status: 'waiting',
    selfReady: true,
    state: serverState
  });
  assert.equal(applied, true, 'the waiting response must apply the server authoritative board');
});

test('dungeon startup defers card drafting until the handoff stage is dismissed', async () => {
  const harness = createBattleCreateHarness();
  harness.setup.challenge = 'dungeon';
  const draftCalls: boolean[] = [];
  const host = harness.battle as unknown as {
    pendingDungeonCardDraft: boolean;
    maybeRunDiceCardDraft: (render?: boolean) => Promise<void>;
  };
  host.maybeRunDiceCardDraft = async (render = true) => { draftCalls.push(render); };
  harness.battle.create();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(host.pendingDungeonCardDraft, true, 'a resumed draw must not open behind the loading stage');
  assert.deepEqual(draftCalls, [], 'the modal stays closed while the loading stage is still visible');

    const dismissDelay = Math.max(...harness.calls.filter(([call]) => call === 'delay').map(([, ms]) => Number(ms)).filter((ms) => ms <= 250));
  harness.runTimers(dismissDelay);
  assert.deepEqual(draftCalls, [], 'the modal waits for the stage fade, not just the minimum beat');
  harness.runFades();
  assert.deepEqual(draftCalls, [true], 'the resumed draft runs after the stage is destroyed');
  assert.equal(host.pendingDungeonCardDraft, false);
});

test('a resumed dungeon draw opens the real picker only after the handoff stage is destroyed', async () => {
  await ensureTestSecureStorage();
  const storage = installFakeLocalStorage();
  try {
    const harness = createBattleCreateHarness();
    harness.setup.challenge = 'dungeon';
    harness.setup.dungeon.setCardState({
      ...createDungeonCardState(),
      pendingDraws: 1,
      draftOffer: [createDungeonCard('Dice Range', 'Epic', 'Death')]
    });
    harness.battle.create();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(harness.overlay.depth, 1000);
    assert.equal(harness.containers.some((container) => container.depth === 500), false, 'no picker exists while the stage is up');

    const dismissDelay = Math.max(...harness.calls.filter(([call]) => call === 'delay').map(([, ms]) => Number(ms)).filter((ms) => ms <= 250));
    harness.runTimers(dismissDelay);
    assert.equal(harness.containers.some((container) => container.depth === 500), false, 'the stage fade has not finished yet');
    harness.runFades();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const stageIndex = harness.containers.indexOf(harness.overlay);
    const pickerIndex = harness.containers.findIndex((container) => container.depth === 500);
    assert.equal(harness.overlay.destroyed, true, 'the depth-1000 stage is gone before the picker is built');
    assert.ok(pickerIndex > stageIndex, 'the real dungeon picker is created after the stage');
  } finally {
    storage.restore();
  }
});

test('dungeon startup without a handoff offers pending cards immediately', async () => {
  const harness = createBattleCreateHarness();
  harness.setup.challenge = 'dungeon';
  harness.setup.handoff = false;
  const draftCalls: boolean[] = [];
  const host = harness.battle as unknown as {
    maybeRunDiceCardDraft: (render?: boolean) => Promise<void>;
  };
  host.maybeRunDiceCardDraft = async (render = true) => { draftCalls.push(render); };
  harness.battle.create();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(draftCalls, [false], 'a visible battle offers its resumed cards without waiting for a stage');
});

test('BattleScene.create applies the real battle setup and completes the real beginBattle path', async () => {
  const harness = createBattleCreateHarness();
  harness.battle.create();
  assert.equal(harness.overlay.depth, 1000);
  assert.equal(harness.overlay.interactive, true, 'the stage must block clicks on the lobby');
  assert.equal(harness.battle.battleSetup, null);
  assert.equal(harness.battle.dungeon.state.wave, 1, 'applyBattleSetup and startGame both ran');
  assert.equal(harness.setup.handoff, true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    harness.calls.filter(([call]) => call === 'bringToTop' || call === 'sleep' || call === 'stop'),
    [['bringToTop', undefined], ['sleep', 'MenuScene'], ['stop', 'ArenaScene']]
  );
});

test('a real missing-loadout initialization failure returns to the Arena without completing the handoff', async () => {
  const sniper: DiceDefinition = {
    typeId: 'Sniper',
    title: 'Sniper Dice',
    attack: 10,
    health: 10,
    range: 3,
    rarity: 'Common',
    accent: '#ffffff',
    targetingMode: 'Nearest',
    skills: []
  };
  const harness = createBattleCreateHarness({ definitions: [sniper] });
  harness.battle.create();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(harness.battle.handoff.isActive, false);
  assert.equal(harness.calls.some(([call, key]) => call === 'start' && key === 'ArenaScene'), true);
  assert.deepEqual(
    harness.calls.filter(([call]) => call === 'sleep' || call === 'stop'),
    [],
    'the lobby must stay available when battle initialization fails'
  );
  const dismissalDelay = harness.calls.find(([call]) => call === 'delay')?.[1] as number;
  assert.ok(dismissalDelay > 0 && dismissalDelay <= 250, 'the aborted stage still dismisses after the minimum beat');
});

test('BattleScene.create preserves prepared run, card, and loadout state through the real initializer', async () => {
  await ensureTestSecureStorage();
  let releaseUi!: () => void;
  const uiReady = new Promise<void>((resolve) => { releaseUi = resolve; });
  const harness = createBattleCreateHarness({ uiReady: () => uiReady });
  harness.setup.challenge = 'dungeon';
  const cardState = pickDungeonCard(
    createDungeonCardState(),
    createDungeonCard('Dice Range', 'Epic', 'Death')
  );
  harness.setup.dungeon.hydrateRun({
    wave: 3,
    hard: true,
    eventKey: 'dungeon-event',
    sessionSeed: 'session-seed',
    carryover: {
      turn: 4,
      dice: [{
        instanceId: 'player-Death-1',
        typeId: 'Death',
        classLevel: 2,
        currentHealth: 12,
        maxHealth: 12,
        isDestroyed: false,
        mana: 0,
        activeMana: [],
        statuses: {}
      }],
      dungeonCards: cardState
    },
    configSnapshot: { randomMode: true, randomizeLoadout: false, useLevelling: true },
    loadoutSnapshot: [{ typeId: 'Death', classLevel: 2, talentIndex: null }]
  });
  harness.setup.dungeon.setEnemyCarryover([{
    instanceId: 'enemy-Fire-1',
    typeId: 'Fire',
    currentHealth: 12,
    maxHealth: 12,
    isDestroyed: false
  }]);
  harness.setup.dungeon.setCardState(cardState);
  harness.battle.create();
  assert.equal(harness.battle.dungeon.state.carryover?.turn, 4, 'startGame must leave the saved carryover for the initializer');
  assert.equal(harness.battle.dungeon.state.carryover?.dice[0]?.instanceId, 'player-Death-1');
  assert.deepEqual(harness.battle.dungeon.state.configSnapshot, { randomMode: true, randomizeLoadout: false, useLevelling: true });
  assert.deepEqual(harness.battle.dungeon.state.loadoutSnapshot, [{ typeId: 'Death', classLevel: 2, talentIndex: null }]);
  assert.equal(harness.battle.dungeon.state.enemyCarryover?.[0]?.instanceId, 'enemy-Fire-1');
  assert.equal(harness.battle.dungeon.state.cardState.cards[0]?.kind, 'Dice Range');

  releaseUi();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(harness.battle.dungeon.state.carryover, null, 'the real initializer consumes the saved carryover');
  const restoredDie = harness.battle.gameState.dice.find((die) => die.ownerId === 'player' && die.instanceId === 'player-Death-1');
  assert.ok(restoredDie, 'the real initializer restores the prepared player die');
  assert.equal(restoredDie.isDestroyed, false);
  assert.equal(harness.battle.dungeon.state.cardState.cards[0]?.kind, 'Dice Range');
  assert.deepEqual(harness.battle.dungeon.state.loadoutSnapshot, [{ typeId: 'Death', classLevel: 2, talentIndex: null }]);

  const fakeStorage = installFakeLocalStorage();
  try {
    assert.equal(harness.battle.persistDungeonCardState(), true, 'the initialized battle must persist the prepared state');
    const saved = getDungeonRun(harness.battle);
    assert.equal(saved?.wave, 3);
    assert.equal(saved?.carryover?.dungeonCards?.cards[0]?.kind, 'Dice Range');
    assert.equal(saved?.carryover?.dice[0]?.instanceId, 'player-Death-1');
    assert.deepEqual(saved?.loadout, [{ typeId: 'Death', classLevel: 2, talentIndex: null }]);
  } finally {
    fakeStorage.restore();
  }
});

test('scene shutdown cancels a pending handoff dismissal before it fades the lobby stage', async () => {
  await ensureTestSecureStorage();
  const harness = createBattleCreateHarness();
  harness.battle.create();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(harness.calls.some(([call]) => call === 'delay'), true);
  harness.shutdown();
  harness.runTimers();
  assert.deepEqual(
    harness.calls.filter(([call]) => call === 'fade'),
    [],
    'the shutdown must clear the scene timer before it can fade a destroyed stage'
  );
});

test('BattleHandoff honors the minimum visible beat and ignores a stage torn down with the scene', () => {
  const harness = createHandoffHarness();
  harness.handoff.begin();
  harness.setClock(1_100);
  harness.handoff.complete();
  harness.handoff.dismiss();
  assert.deepEqual(harness.calls.find(([call]) => call === 'delay'), ['delay', 150]);

  harness.overlay.active = false;
  harness.runDismiss();
  assert.equal(harness.calls.some(([call]) => call === 'fade'), false);
  assert.equal(harness.overlay.destroyed, false);
});

test('BattleHandoff reset cancels a pending dismissal before a reused scene fades the old stage', () => {
  const harness = createHandoffHarness();
  harness.handoff.begin();
  harness.handoff.dismiss();
  harness.handoff.reset();
  harness.setClock(1_250);
  harness.runDismiss();
  assert.equal(harness.calls.some(([call]) => call === 'fade'), false);
  assert.equal(harness.overlay.destroyed, false);
});

test('BattleHandoff failure dismisses the stage without sleeping or stopping the lobby', () => {
  const harness = createHandoffHarness();
  harness.handoff.begin();
  harness.handoff.abort();
  assert.equal(harness.handoff.isActive, false);
  assert.equal(harness.calls.some(([call]) => call === 'sleep' || call === 'stop'), false);
  assert.equal(harness.calls.some(([call]) => call === 'delay'), true);
});

test('ArenaScene launches Battle with the handoff flag and lets Battle own the lobby teardown', () => {
  const { arena, calls } = createArenaLaunchHarness();
  arena.startGame();
  const setup = calls[0]?.[2] as { handoff?: boolean } | undefined;
  assert.deepEqual(calls.map(([call, value]) => [call, typeof value === 'string' ? value : undefined]), [['launch', 'BattleScene'], ['fade', undefined]]);
  assert.equal(setup?.handoff, true, 'Battle needs the handoff flag to keep the loading stage above the lobby');
  assert.equal(arena.handingOffToBattle, true);

  arena.startGame();
  assert.equal(calls.length, 2, 'a second start must not launch another Battle');
});

test('ArenaScene ignores a duplicate launch and can launch again after a reset', () => {
  const { arena, calls } = createArenaLaunchHarness();
  arena.startGame();
  assert.deepEqual(calls.map(([call]) => call), ['launch', 'fade']);
  assert.equal(arena.handoffInProgress, true);

  arena.startGame();
  assert.equal(calls.length, 2, 'a stale handoff must keep the lobby inert');

  arena.resetHandoffState();
  arena.startGame();
  assert.deepEqual(calls.map(([call]) => call), ['launch', 'fade', 'launch', 'fade']);
  assert.equal(arena.handoffInProgress, true);
});

test('the owned dungeon state and battle setup factory preserve launch data without shared state', () => {
  const { arena, calls } = createArenaLaunchHarness();
  arena.dungeon.hydrateRun({ wave: 7, enemyClasses: [3, 4] });
  arena.dungeon.setCardState(pickDungeonCard(
    createDungeonCardState(),
    createDungeonCard('Dice Range', 'Epic', 'Death')
  ));
  applyDungeonLaunchState(arena, {
    activeChallenge: 'dungeon',
    activeDailyKey: '',
    configRandomMode: true,
    configRandomizeLoadoutAndClassUps: false,
    configUseLevelling: true,
    turnLimit: -1,
    enemyDisplayName: 'Dungeon Keeper'
  });
  arena.startGame();
  const setup = calls.find(([call]) => call === 'launch')?.[2] as BattleSetup;
  assert.equal(setup.challenge, 'dungeon');
  assert.equal(setup.dungeon.state.wave, 7);
  assert.deepEqual(setup.dungeon.state.enemyClasses, [3, 4]);
  assert.notEqual(setup.dungeon.state.enemyClasses, arena.dungeon.state.enemyClasses);
  assert.notEqual(setup.dungeon.state.cardState, arena.dungeon.state.cardState);

  const inputClasses = [9];
  arena.dungeon.hydrateRun({ enemyClasses: inputClasses });
  inputClasses.push(10);
  assert.deepEqual(arena.dungeon.state.enemyClasses, [9], 'the setter owns a copy of its input');
  const inputCards = createDungeonCardState();
  arena.dungeon.setCardState(inputCards);
  inputCards.cards.push(createDungeonCard('Dice Health', 'Common', 'Death'));
  assert.equal(arena.dungeon.state.cardState.cards.length, 0, 'the setter owns a copy of its input');
  assert.deepEqual(setup.dungeon.state.enemyClasses, [3, 4], 'the launch setup owns its own arrays');
  assert.notEqual(setup.dungeon.state.cardState, arena.dungeon.state.cardState);
});

test('a non-dungeon start clears stale dungeon state on a reused Battle scene', async () => {
  const harness = createBattleCreateHarness();
  harness.setup.challenge = null;
  const staleCard = pickDungeonCard(
    createDungeonCardState(),
    createDungeonCard('Dice Range', 'Epic', 'Death')
  );
  harness.setup.dungeon.hydrateRun({ wave: 9, eventKey: 'stale-event' });
  harness.setup.dungeon.setRunActive(true);
  harness.setup.dungeon.hydrateRun({ enemyClasses: [3] });
  harness.setup.dungeon.setCardState(staleCard);
  harness.battle.create();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(harness.battle.dungeon.state.wave, 1);
  assert.equal(harness.battle.dungeon.state.eventKey, '');
  assert.equal(harness.battle.dungeon.state.runActive, false);
  assert.deepEqual(harness.battle.dungeon.state.enemyClasses, []);
  assert.equal(harness.battle.dungeon.state.cardState.cards.length, 0);
});

test('a failed fresh dungeon purchase saves first and spends no ticket', async () => {
  await ensureTestSecureStorage();
  const { arena } = createDungeonLaunchFixture();
  const result = launchDungeonWave(arena.dungeon, arena, 1, { ticketPurchase: true });
  assert.equal(result.failure, 'save', 'a run that cannot be saved must fail before the ticket is spent');
  assert.equal(arena.dungeon.state.saveWarningShown, true);
  assert.equal(getDungeonProgress(arena).ticketsRemaining, DUNGEON_DAILY_TICKETS, 'no ticket may be spent for an unresumable run');
  rollbackDungeonLaunch(arena.dungeon);
  assert.equal(arena.dungeon.state.runActive, false);
  assert.equal(arena.dungeon.state.loadoutSnapshot, null);
});

test('a failed dungeon ticket keeps the saved run for the caller to clear', async () => {
  await ensureTestSecureStorage();
  const fakeStorage = installFakeLocalStorage();
  try {
    const { arena, registry } = createDungeonLaunchFixture();
    registry.set('arena:dungeonProgress', {
      ticketDate: new Date().toISOString().slice(0, 10),
      ticketsRemaining: 0,
      bestWave: 0,
      bestHardWave: 0
    });
    const result = launchDungeonWave(arena.dungeon, arena, 1, { ticketPurchase: true });
    assert.equal(result.failure, 'ticket');
    assert.equal(getDungeonRun(arena)?.wave, 1, 'the run save must land before the ticket is attempted');
  } finally {
    fakeStorage.restore();
  }
});

test('launching a dungeon wave settles an unsaved shuffle escrow', async () => {
  await ensureTestSecureStorage();
  const fakeStorage = installFakeLocalStorage();
  try {
    const { arena } = createDungeonLaunchFixture('refund-event');
    setDiamonds(arena, 10);
    const spend = beginDungeonCardSpend(arena, {
      eventKey: 'refund-event',
      wave: 1,
      turn: 1,
      cost: 10,
      shufflesUsed: 1,
      walletBefore: 20,
      walletAfter: 10
    });
    assert.ok(spend);
    assert.ok(markDungeonCardSpendDebited(arena, spend));
    const result = launchDungeonWave(arena.dungeon, arena, 1);
    assert.equal(result.failure, null);
    assert.equal(getDiamonds(arena), 20, 'an escrow with no saved shuffle must be refunded at launch');
    assert.equal(getDungeonCardSpend(arena), null);
  } finally {
    fakeStorage.restore();
  }
});

test('a resumed run whose saved shuffle count paid for the escrow is not refunded', async () => {
  await ensureTestSecureStorage();
  const fakeStorage = installFakeLocalStorage();
  try {
    const { arena } = createDungeonLaunchFixture('refund-event');
    setDiamonds(arena, 10);
    const spend = beginDungeonCardSpend(arena, {
      eventKey: 'refund-event',
      wave: 1,
      turn: 1,
      cost: 10,
      shufflesUsed: 1,
      walletBefore: 20,
      walletAfter: 10
    });
    assert.ok(spend);
    assert.ok(markDungeonCardSpendDebited(arena, spend));
    arena.dungeon.setCarryover({
      turn: 1,
      dice: [],
      dungeonCards: { ...createDungeonCardState(), shufflesUsed: 1 }
    });
    const result = launchDungeonWave(arena.dungeon, arena, 1, { resuming: true });
    assert.equal(result.failure, null);
    assert.equal(getDiamonds(arena), 10, 'a saved shuffle count proves the charge and must not refund it');
    assert.equal(getDungeonCardSpend(arena), null, 'a settled escrow is cleared either way');
  } finally {
    fakeStorage.restore();
  }
});

test('real initializeBattle creates the full default loadout and enemy roster', async () => {
  const harness = createBattleCreateHarness();
  harness.battle.create();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const dice = harness.battle.gameState.dice;
  const playerDice = dice.filter((die) => die.ownerId === 'player');
  assert.equal(playerDice.length, 5);
  assert.deepEqual(playerDice.map((die) => die.typeId), [...TEST_LOADOUT_IDS]);
  const enemyDice = dice.filter((die) => die.ownerId === 'enemy');
  assert.equal(enemyDice.length, 5);
  assert.ok(enemyDice.every((die) => die.zone === 'board' && die.gridPosition), 'the real initializer places the enemy board');
  const host = harness.battle as unknown as {
    instanceDefinitionOverrides: Map<string, unknown>;
    gamePhase: { stage: string };
  };
  assert.equal(host.instanceDefinitionOverrides.size, 10, 'every created unit gets its resolved definition');
  assert.equal(host.gamePhase.stage, 'placement');
});

test('prepareDungeonWave updates the scene-owned dungeon state', () => {
  const { arena } = createArenaLaunchHarness();
  installDungeonTestCache(arena);
  const { spec } = prepareDungeonWave(arena.dungeon, arena, 1, { resuming: false });
  const state = arena.dungeon.state;
  assert.equal(spec.wave, 1);
  assert.equal(state.wave, 1);
  assert.equal(state.runActive, true);
  assert.ok(state.sessionSeed.length > 0, 'the real helper persists the generated session seed');
});

test('a resumed dungeon wave keeps its seed, card counters and saved loadout', async () => {
  await ensureTestSecureStorage();
  const { arena } = createArenaLaunchHarness();
  installDungeonTestCache(arena);
  arena.dungeon.setCardState({ ...createDungeonCardState(), cardsPicked: 5, shufflesUsed: 1 });
  arena.dungeon.hydrateRun({
    eventKey: 'manual-test',
    sessionSeed: 'seed-1',
    wave: 7,
    hard: false,
    runActive: true,
    loadoutSnapshot: [{ typeId: 'Fire', classLevel: 3, talentIndex: null }]
  });
  const { spec, launch } = prepareDungeonWave(arena.dungeon, arena, 8, { resuming: true });
  const state = arena.dungeon.state;
  assert.equal(spec.wave, 8);
  assert.equal(state.wave, 8);
  assert.equal(state.sessionSeed, 'seed-1', 'resuming must not mint a new session seed');
  assert.equal(state.cardState.cardsPicked, 5);
  assert.equal(state.cardState.shufflesUsed, 1);
  assert.deepEqual(state.loadoutSnapshot, [{ typeId: 'Fire', classLevel: 3, talentIndex: null }]);
  assert.equal(launch.activeChallenge, 'dungeon');
  assert.equal(launch.enemyDisplayName, 'Dungeon Keeper');
});

test('advancing a dungeon wave keeps the card counters and loadout snapshot', async () => {
  await ensureTestSecureStorage();
  const { arena } = createArenaLaunchHarness();
  installDungeonTestCache(arena);
  prepareDungeonWave(arena.dungeon, arena, 1, { resuming: false });
  arena.dungeon.setCardState({ ...arena.dungeon.state.cardState, cardsPicked: 3 });
  const loadout = [{ typeId: 'Ice', classLevel: 2, talentIndex: null }];
  arena.dungeon.setLoadoutSnapshot(loadout);
  const seed = arena.dungeon.state.sessionSeed;
  const { spec } = prepareDungeonWave(arena.dungeon, arena, 2, { resuming: false });
  assert.equal(spec.wave, 2);
  assert.equal(arena.dungeon.state.sessionSeed, seed);
  assert.equal(arena.dungeon.state.cardState.cardsPicked, 3);
  assert.deepEqual(arena.dungeon.state.loadoutSnapshot, loadout);
});

test('restoreDungeonConfig consumes the saved config and restores the launch host', () => {
  const { arena } = createDungeonLaunchFixture();
  arena.configRandomMode = false;
  arena.configRandomizeLoadoutAndClassUps = true;
  arena.configUseLevelling = false;
  restoreDungeonConfig(arena, arena.dungeon);
  assert.equal(arena.configRandomMode, true);
  assert.equal(arena.configRandomizeLoadoutAndClassUps, false);
  assert.equal(arena.configUseLevelling, true);
  assert.equal(arena.dungeon.state.configSnapshot, null, 'the snapshot is consumed exactly once');
  arena.configRandomMode = false;
  restoreDungeonConfig(arena, arena.dungeon);
  assert.equal(arena.configRandomMode, false, 'a consumed snapshot leaves the host untouched');
});

test('a fresh wave-1 launch captures the selected loadout with class levels', async () => {
  await ensureTestSecureStorage();
  const { arena } = createArenaLaunchHarness();
  const registry = installDungeonTestCache(arena);
  registry.set('dice:progress', {
    Fire: { classLevel: 4, copies: 1 },
    Ice: { classLevel: 2, copies: 1 }
  });
  prepareDungeonWave(arena.dungeon, arena, 1, { resuming: false });
  const snapshot = arena.dungeon.state.loadoutSnapshot;
  assert.deepEqual(snapshot?.map((entry) => entry.typeId), [...TEST_LOADOUT_IDS]);
  assert.equal(snapshot?.[0]?.classLevel, 4, 'the captured snapshot keeps the current class level');
  assert.equal(snapshot?.[1]?.classLevel, 2);
  assert.equal(snapshot?.every((entry) => entry.talentIndex === null), true, 'dungeon talents stay suppressed in the snapshot');
});

test('a failed dungeon save writes only the warning flag on the owned state', async () => {
  await ensureTestSecureStorage();
  const { arena } = createArenaLaunchHarness();
  installDungeonTestCache(arena);
  prepareDungeonWave(arena.dungeon, arena, 1, { resuming: false });
  arena.dungeon.hydrateRun({
    eventKey: 'manual-test',
    configSnapshot: { randomMode: true, randomizeLoadout: false, useLevelling: true }
  });
  const beforeSeed = arena.dungeon.state.sessionSeed;
  const beforeCards = structuredClone(arena.dungeon.state.cardState);
  assert.equal(persistDungeonWaveRun(arena.dungeon, arena, 1, null), false, 'localStorage is intentionally absent in this test');
  assert.equal(arena.dungeon.state.saveWarningShown, true);
  assert.equal(arena.dungeon.state.sessionSeed, beforeSeed, 'a save failure must not rewrite unrelated state');
  assert.deepEqual(arena.dungeon.state.cardState, beforeCards, 'a save failure must not rewrite the card state');
});

test('persistDungeonWaveRun saves a real dungeon run without raising the save warning', async () => {
  await ensureTestSecureStorage();
  const { arena } = createArenaLaunchHarness();
  installDungeonTestCache(arena);
  const fakeStorage = installFakeLocalStorage();
  try {
    prepareDungeonWave(arena.dungeon, arena, 1, { resuming: false });
    arena.dungeon.hydrateRun({
      eventKey: 'manual-test',
      configSnapshot: { randomMode: true, randomizeLoadout: false, useLevelling: true }
    });
    assert.equal(persistDungeonWaveRun(arena.dungeon, arena, 1, null), true, 'the real persistence path should save when storage is available');
    assert.equal(arena.dungeon.state.saveWarningShown, false, 'a successful save must not raise the warning');
    assert.equal(getDungeonRun(arena)?.wave, 1);
  } finally {
    fakeStorage.restore();
  }
});

test('dungeon rewards unlock a locked die with a copy', async () => {
  await ensureTestSecureStorage();
  const { scene } = createRewardScene();
  const text = grantDungeonReward(scene, {
    wave: 5,
    parts: [{ kind: 'copies', amount: 1, rarity: 'Common' }]
  }, 'reward-unlock');
  assert.equal(text, 'Unlocks Sniper');
  assert.equal(getDiceProgress(scene, 'Sniper').unlocked, true, 'a successful copy reward unlocks the die');
});

test('dungeon rewards add copies to an already-unlocked die', async () => {
  await ensureTestSecureStorage();
  const { scene } = createRewardScene({
    progress: { Sniper: { classLevel: 1, copies: 0, unlocked: true } }
  });
  const text = grantDungeonReward(scene, {
    wave: 5,
    parts: [{ kind: 'copies', amount: 2, rarity: 'Common' }]
  }, 'reward-repeat');
  assert.equal(text, '2 Common Sniper Copies');
  assert.equal(getDiceProgress(scene, 'Sniper').copies, 2, 'an unlocked die receives the copy count instead of the unlock');
});

test('dungeon rewards pay currencies and fall back for an unavailable copy', async () => {
  await ensureTestSecureStorage();
  const { scene } = createRewardScene();
  const reward = {
    wave: 5,
    parts: [
      { kind: 'tokens', amount: 12 },
      { kind: 'chips', amount: 7 },
      { kind: 'diamonds', amount: 3 },
      { kind: 'copies', amount: 5, rarity: 'Rare' }
    ]
  } as const;
  assert.equal(
    getDungeonRewardText(scene, reward, 'reward-fallback'),
    '12 Tokens + 7 Casino Chips + 3 Diamonds + 5 Diamonds (copy pool full)',
    'preview and grant must use the same resolved reward plan'
  );
  const text = grantDungeonReward(scene, reward, 'reward-fallback');
  assert.equal(text, '12 Tokens + 7 Casino Chips + 3 Diamonds + 5 Diamonds (copy pool full)');
  assert.equal(getDiceTokens(scene), 112);
  assert.equal(getDiamonds(scene), 28);
  assert.equal(CasinoProgressStore.get(scene).chips, 57);
});

test('the die info popup displays a transformed range-card bonus', () => {
  const { textObjects, render } = createTransformedDeathPopupHarness();
  render();
  assert.ok(
    textObjects.some((entry) => entry.text?.includes('Death Dice — Instakill Form') && entry.text.includes('RNG 5')),
    'the popup must render the transformed definition with the carded range'
  );
  assert.ok(
    textObjects.some((entry) => entry.text?.includes("Reaper's Touch 10/10")),
    'the popup must cap a 12-mana charge at the reduced 10-mana cost'
  );
  assert.equal(
    textObjects.some((entry) => entry.text?.includes("Reaper's Touch 12/")),
    false,
    'the popup must never render an overcharged 12/10 active'
  );
});

test('picking a Reaper Grace dungeon card caps charged active mana at the reduced cost', () => {
  const death: DiceDefinition = applyTransformStats({
    typeId: 'Death',
    title: 'Death Dice',
    attack: 24,
    health: 640,
    range: 4,
    rarity: 'Epic',
    accent: '#000000',
    targetingMode: 'Nearest',
    skills: [{ type: 'Passive', title: 'Death Incarnate', description: '', modifiers: { canConjureSouls: true } }],
    transformStats: [{
      title: 'Death Dice — Instakill Form',
      skills: [{ type: 'Active', title: "Reaper's Touch", description: '', manaNeeded: 12, modifiers: { instakill: true } }]
    }],
    transformFlags: ['instakillForm']
  }, 0);
  const activeKey = "Reaper's Touch:0";
  const scene = new BattleScene();
  Object.assign(scene, {
    activeChallenge: 'dungeon',
    gameState: {
      turn: 5,
      combatPhase: 'idle',
      reviveCounts: {},
      dice: [{
        instanceId: 'player-Death-1',
        typeId: 'Death',
        ownerId: 'player',
        zone: 'board',
        maxHealth: 640,
        currentHealth: 640,
        isDestroyed: false,
        hasFinishedAttacking: false,
        attacksRemaining: 1,
        gridPosition: { row: 0, col: 0 }
      }]
    },
    definitions: new Map([['Death', death]]),
    instanceDefinitionOverrides: new Map([['player-Death-1', death]]),
    instanceClassLevels: new Map([['player-Death-1', 1]]),
    instanceTalentIndices: new Map([['player-Death-1', null]]),
    activeManaByInstance: new Map([['player-Death-1', new Map([[activeKey, 12]])]]),
    manaByInstance: new Map([['player-Death-1', 12]]),
    cache: { audio: { exists: () => false } },
    registry: { get: () => undefined, set: () => undefined },
    renderDiceCardInfoPanel: () => undefined
  });
  scene.dungeon.hydrateRun({ modifier: 'Classic' });
  scene.dungeon.setCardState(createDungeonCardState());
  const host = scene as unknown as {
    applyDungeonCardChoice(card: ReturnType<typeof createDungeonCard>, render: boolean): void;
    getActiveMana(instanceId: string, key?: string): number;
  };
  host.applyDungeonCardChoice(createDungeonCard("Reaper's Grace", 'Rare', 'Death'), false);
  assert.equal(scene.dungeon.state.cardState.cards.length, 1);
  assert.equal(host.getActiveMana('player-Death-1', activeKey), 10, 'the stored charge must not exceed the reduced 10-mana cost');
});

test('a temporarily unavailable active keeps its aggregate mana through a card pick', () => {
  const death: DiceDefinition = {
    typeId: 'Death',
    title: 'Death Dice',
    attack: 24,
    health: 640,
    range: 4,
    rarity: 'Epic',
    accent: '#000000',
    targetingMode: 'Nearest',
    skills: [{ type: 'Active', title: "Reaper's Touch", description: '', manaNeeded: 12, modifiers: { instakill: true, unlockAtClass: 15 } }]
  };
  const activeKey = "Reaper's Touch:0";
  const scene = new BattleScene();
  Object.assign(scene, {
    activeChallenge: 'dungeon',
    gameState: {
      turn: 5,
      combatPhase: 'idle',
      reviveCounts: {},
      dice: [{
        instanceId: 'player-Death-1',
        typeId: 'Death',
        ownerId: 'player',
        zone: 'board',
        maxHealth: 640,
        currentHealth: 640,
        isDestroyed: false,
        hasFinishedAttacking: false,
        attacksRemaining: 1,
        gridPosition: { row: 0, col: 0 }
      }]
    },
    definitions: new Map([['Death', death]]),
    instanceDefinitionOverrides: new Map([['player-Death-1', death]]),
    instanceClassLevels: new Map([['player-Death-1', 1]]),
    instanceTalentIndices: new Map([['player-Death-1', null]]),
    activeManaByInstance: new Map([['player-Death-1', new Map([[activeKey, 12]])]]),
    manaByInstance: new Map([['player-Death-1', 12]]),
    cache: { audio: { exists: () => false } },
    registry: { get: () => undefined, set: () => undefined },
    renderDiceCardInfoPanel: () => undefined
  });
  scene.dungeon.hydrateRun({ modifier: 'Classic' });
  scene.dungeon.setCardState(createDungeonCardState());
  const host = scene as unknown as {
    applyDungeonCardChoice(card: ReturnType<typeof createDungeonCard>, render: boolean): void;
    getActiveMana(instanceId: string, key?: string): number;
  };
  host.applyDungeonCardChoice(createDungeonCard('Dice Health', 'Common', 'Death'), false);
  assert.equal(host.getActiveMana('player-Death-1'), 12, 'a blocked active must not zero the aggregate charge');
  assert.equal(host.getActiveMana('player-Death-1', activeKey), 12, 'the stored per-slot charge survives the blocked pick');
});
