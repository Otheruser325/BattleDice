import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { BattleScene } from '../src/scenes/BattleScene';
import { DebugManager } from '../src/utils/DebugManager';
import { traceSkillTrigger } from '../src/systems/combat/skills/SkillModule';
import type { DiceDefinition, DiceInstanceState, MatchBattleState } from '../src/types/game';
import { getRuntimeSkillMeta, getRuntimeSkillMetaForTrigger, SKILL_HOOK_FLAG_KEYS, type DiceSkillRuntimeMeta, type SkillHookFlags } from '../src/systems/DiceSkills';
import { BattleStatusController, BattleTimedBuffState, DefeatLedger, resolveHitScope, selectActiveSkillHitTargets } from '../src/systems/combat/BattleState.ts';
import { BubbleSkillModule, BubbleState, createBubbleApplication, isActiveBubbleEligible, selectBubbleRecipient, traceBubbleSkill } from '../src/systems/combat/skills/Bubble.ts';
import { SoulState, canConjureSoulFromDefeat, getSoulCaptureCap, resolveSoulCaptures, traceSoulSkill } from '../src/systems/combat/skills/Soul.ts';
import { traceSplashSkill } from '../src/systems/combat/skills/Splash.ts';
import { traceHeatwaveSkill } from '../src/systems/combat/skills/Heatwave.ts';
import { traceChainSkill } from '../src/systems/combat/skills/Chain.ts';
import { planSkillLocks, traceLockSkill } from '../src/systems/combat/skills/Lock.ts';
import { tracePierceSkill } from '../src/systems/combat/skills/Pierce.ts';
import { traceHammerSkill } from '../src/systems/combat/skills/Hammer.ts';
import { traceBeamSkill } from '../src/systems/combat/skills/Beam.ts';
import { planMeteorStrike, traceMeteorSkill } from '../src/systems/combat/skills/Meteor.ts';
import { canReviveFromSkill, resolveReviveApplication, resolveReviveChance, reviveDiceInState, traceReviveSkill } from '../src/systems/combat/skills/Revive.ts';
import { planSummonedDie, spawnSummonedDie, traceSummonSkill, type SummonSpawnHost } from '../src/systems/combat/skills/Summon.ts';
import { executeScopeShot, fireScopeShotSequence, ScopeState, traceScopeSkill } from '../src/systems/combat/skills/Scope.ts';
import { traceGrowthSkill } from '../src/systems/combat/skills/Growth.ts';
import { traceCardSwarmSkill } from '../src/systems/combat/skills/CardOrbit.ts';

import { traceNuclearSkill } from '../src/systems/combat/skills/Nuclear.ts';
import { planRicochet, planRicochetHeal, traceRicochetSkill } from '../src/systems/combat/skills/Ricochet.ts';
import { resolveRevengeResolution, traceRevengeSkill } from '../src/systems/combat/skills/Revenge.ts';
import { spawnPlagueDie, tracePlagueSkill, type PlagueSpawnHost } from '../src/systems/combat/skills/Plague.ts';
import { registerSpawnedDie, type SpawnedDieStore } from '../src/systems/combat/skills/SpawnHost.ts';
import { applyClassProgression } from '../src/systems/ClassProgression';
import { traceHolySwordSkill } from '../src/systems/combat/skills/HolySword.ts';
import { AUDIO_KEYS, AudioManager } from '../src/utils/AudioManager';
import { executeActiveSkillEffects } from '../src/systems/combat/CombatSkills.ts';
import { normalizeDungeonCarryover } from '../src/systems/dungeon/DungeonEvent';
import { getDungeonRun } from '../src/systems/dungeon/DungeonStore';
import { applyDungeonCardStats, createDungeonCard, createDungeonCardState, ensureDungeonScopeMarks, getDungeonCardEffects, normalizeDungeonCardState, pickDungeonCard } from '../src/systems/dungeon/DungeonCards';
import { installFakeLocalStorage } from './helpers/local-storage';
import { ensureTestSecureStorage } from './helpers/secure-storage';
import { formatDamageAmount, formatDamageFeedback, formatReviveNote, formatSkillSubheader } from '../src/systems/combat/BattleHud.ts';
import { isStatusBlockedByImmunity } from '../src/systems/combat/StatusEffects.ts';

const definition: DiceDefinition = {
  typeId: 'TestDie',
  title: 'Test Die',
  attack: 100,
  health: 100,
  range: 3,
  rarity: 'Common',
  accent: '#ffffff',
  targetingMode: 'Nearest',
  skills: []
};

function makeDie(instanceId: string, ownerId: 'player' | 'enemy', row: number, col: number, currentHealth = 100): DiceInstanceState {
  return {
    instanceId,
    typeId: 'TestDie',
    ownerId,
    zone: 'board',
    maxHealth: 100,
    currentHealth,
    isDestroyed: false,
    hasFinishedAttacking: false,
    attacksRemaining: 1,
    gridPosition: { row, col }
  };
}

function createHarness(dice: DiceInstanceState[], options: { realDefeatHooks?: boolean } = {}) {
  const state: MatchBattleState = { turn: 1, combatPhase: 'idle', reviveCounts: {}, dice };
  const logs: string[] = [];
  const details: string[] = [];
  const resets: string[] = [];
  const damages: number[] = [];
  const hitCounts = new Map<string, number>();
  const activeMana = new Map<string, number>();
  const timedBuffs = new BattleTimedBuffState();
  const soulCapTransforms: string[] = [];
  const skillHealingPhases: string[] = [];
  const skillSfx: string[] = [];
  const skillGrowth: Array<{ instanceId: string; growthDelta: number | undefined }> = [];
    let cardMultiplier = 1;
  let combanityMultiplier = 1;
  let giantHunterBonus = 0;
  let stateAssignments = 0;
  const ui = {
    get gameState() { return state; },
    set gameState(value: MatchBattleState) { stateAssignments += 1; Object.assign(state, value); },
    getDefinitionForInstance: () => definition,
    getBaseDefinitionForInstance: () => definition,
    getConditionedDefinitionForInstance: () => definition,
    findSkillTargetForArena: () => undefined,
    isSkillSlotBlockedByAdjacency: () => false,
    queueHandDisorientation: () => undefined,
    getFootprintForDie: () => 1,
    hitDuringAttackAction: new Set<string>(),
    dicePips: new Map<string, number>(),
    enemyDicePips: new Map<string, number>(),
    applySkillGrowth: (instanceId: string, result: { growthDelta?: number }) => {
      skillGrowth.push({ instanceId, growthDelta: result.growthDelta });
    },
    applyPlagueResult: () => undefined,
    applySkillHealingResult: (_die: DiceInstanceState, _result: unknown, phase: string) => { skillHealingPhases.push(phase); },
    playSkillSfxForDie: (die: DiceInstanceState) => { skillSfx.push(die.instanceId); },
    basicAttackDamageBonusByInstance: new Map<string, number>(),
    applyDungeonCardDefinitionForOwner: (candidate: DiceDefinition) => candidate,
    getDiceCardMaxHealthForDefinition: (candidate: DiceDefinition) => candidate.health,
    hasTransform: () => false,
    isTimedTransform: () => false,
    transformFromSoulCap: (die: DiceInstanceState) => {
      soulCapTransforms.push(die.instanceId);
      return die;
    },
    instanceClassLevels: new Map<string, number>(),
    instanceDefinitionOverrides: new Map<string, DiceDefinition>(),
    getEffectiveAttackRange: () => 3,
    isBossDie: () => false,
    selectTargetCandidate: (candidates: Array<{ die: DiceInstanceState }>) => candidates[0]?.die,
    getAttackDistance: (first: DiceInstanceState, second: DiceInstanceState) =>
      Math.abs(first.gridPosition!.row - second.gridPosition!.row) + Math.abs(first.gridPosition!.col - second.gridPosition!.col),
    getDistanceWithBoardSides: (first: DiceInstanceState, second: DiceInstanceState) =>
      Math.abs(first.gridPosition!.row - second.gridPosition!.row) + Math.abs(first.gridPosition!.col - second.gridPosition!.col),
    getFootprintChebyshevDistance: (first: DiceInstanceState, second: DiceInstanceState) =>
      Math.max(Math.abs(first.gridPosition!.row - second.gridPosition!.row), Math.abs(first.gridPosition!.col - second.gridPosition!.col)),
    getBoardSideForDie: (die: DiceInstanceState) => die.ownerId,
    getFootprintCells: (die: DiceInstanceState) => die.gridPosition ? [{ row: die.gridPosition.row, col: die.gridPosition.col }] : [],
    getDiceCardSkillDamageMultiplier: () => cardMultiplier,
    getCombanityDamageMultiplier: () => combanityMultiplier,
    getCombatDieName: (die: DiceInstanceState) => die.instanceId,
    formatDamageFeedback: (hit: { dealt: number }) => String(hit.dealt),
    showDamageText: () => undefined,
    showHeadshotText: () => undefined,
    animateSkillEffect: () => undefined,
    animateNuclearMissile: () => undefined,
    playSkillSfxForDie: () => undefined,
    playDungeonScopeLockOn: async () => undefined,
    spawnPools: () => undefined,
    renderPools: () => undefined,
    renderDiceCardInfoPanel: () => undefined,
    addCombatActionDetail: (message: string) => details.push(message),
    chainedByInstance: new Map<string, string>(),
    lockTurnsByInstance: new Map<string, number>(),
    persistentLockSourceIds: new Set<string>(),
    lockUnlockEffectByInstance: new Map<string, { effect: string; duration: number }>(),
    gridLockTurnsByOwner: { player: new Map<string, number>(), enemy: new Map<string, number>() },
    nuclearUsedByInstance: new Set<string>(),
    passiveOnceFiredKeys: new Set<string>(),
    scopeState: new ScopeState(),
    getScopeStacksForDie: (die: DiceInstanceState) => ui.scopeState.getStacks(die.instanceId),
    getActiveMana: () => 5,
    isActiveManaEligibleThisTurn: () => true,
    animateSpearActive: () => undefined,
    transformToAlternateForm: () => undefined,
    setManaPausedTurns: () => undefined,
        enterCombatBoard: () => undefined,
    getTurnBannerText: () => 'TURN 1',
    getSkillSupportMultiplier: () => 1,

    getDungeonCardAttackMultiplier: () => 1,
    grantShield: () => undefined,
    getSkillDurationTurns: (turns?: number) => turns,
    shieldDurationTurnsByInstance: new Map<string, number>(),
    showHealText: () => undefined,
    resetActiveMana: (instanceId: string, key: string) => {
      activeMana.set(instanceId, 0);
      resets.push(`${instanceId}:${key}`);
    },
    recordAttackCountEffect: () => undefined,
    writeAttackCountFeedback: () => undefined,
    writeHeatwaveFeedback: () => undefined,
    pickRandomGridTile: () => ({ row: 0, col: 0 }),
    pickRandomOccupiedTile: () => null,
    animateMeteorImpact: () => undefined,
    delayCombatVisualPaced: async () => undefined,
    getChainNext: () => undefined,
    getChainSequence: () => [],
    getCombatPacingMultiplier: () => 1,
    getDieAccentColor: () => '#ffffff',
    getTileCenter: () => undefined,
    getDungeonCardEffectsForDie: () => undefined,
    applyStatusApplications: () => undefined,
    getGiantHunterBonus: () => giantHunterBonus,
        animateAreaSkillEffect: () => undefined,
    animateChainLink: () => undefined,

    selectAllyAttackRecipient: () => undefined,
    recordGrantedAttackCount: () => undefined,
        grantFoeAttacks: (_attacker: DiceInstanceState, amount: number, state: MatchBattleState) => state

  };
  const scene = Object.defineProperties(
    Object.create(BattleScene.prototype),
    Object.getOwnPropertyDescriptors(ui)
  ) as BattleScene & {
    applyDamageWithRevive: (instanceId: string, damage: number, options: unknown) => {
      state: MatchBattleState;
      dealt: number;
      absorbed: number;
      critical: boolean;
      defeated: boolean;
      killed: boolean;
    };
    applyDamageDefeatHooks: () => Promise<void>;
  };
  (scene as unknown as { hud: { log: (message: string) => void; setStartAction: () => void; setRollAction: () => void } }).hud = {
    log: (message) => logs.push(message),
    setStartAction: () => undefined,
    setRollAction: () => undefined
  };
  (scene as unknown as { timedBuffs: BattleTimedBuffState }).timedBuffs = timedBuffs;
  (scene as unknown as { souls: SoulState }).souls = new SoulState();
  (scene as unknown as { bubbles: BubbleState }).bubbles = new BubbleState();
  (scene as unknown as {
    combatSkillController: {
      context: (phase: string) => { phase: string };
      run: (_context: unknown, operation: () => unknown) => Promise<unknown>;
      runSync: (_context: unknown, operation: () => unknown) => unknown;
    };
  }).combatSkillController = {
    context: (phase) => ({ phase }),
    run: async (_context, operation) => operation(),
    runSync: (_context, operation) => operation()
  };
  scene.applyDamageWithRevive = (instanceId, damage) => {
    const target = state.dice.find((die) => die.instanceId === instanceId)!;
    const dealt = Math.min(target.currentHealth, damage);
    damages.push(damage);
    target.currentHealth -= dealt;
    const defeated = target.currentHealth <= 0;
    if (defeated) {
      target.currentHealth = 0;
      target.isDestroyed = true;
      target.gridPosition = undefined;
    }
    hitCounts.set(instanceId, (hitCounts.get(instanceId) ?? 0) + 1);
    return { state, dealt, absorbed: 0, critical: false, defeated, killed: defeated };
  };
  if (!options.realDefeatHooks) scene.applyDamageDefeatHooks = async () => undefined;
  return {
    scene,
    state,
    logs,
    details,
    hitCounts,
    resets,
    damages,
    activeMana,
    soulCapTransforms,
    skillHealingPhases,
    skillSfx,
    skillGrowth,
    get stateAssignments() { return stateAssignments; },
    setCardMultiplier: (value: number) => { cardMultiplier = value; },
    setCombanityMultiplier: (value: number) => { combanityMultiplier = value; },
    setGiantHunterBonus: (value: number) => { giantHunterBonus = value; }
  };
}

const meta = (modifiers: Record<string, unknown>) => ({ transformFlags: [], targetingMode: 'Nearest', ...modifiers }) as DiceSkillRuntimeMeta;

type CombatLoopHost = {
  runCombatLoop: () => Promise<void>;
  healingWaitByInstance: Set<string>;
  healingRetryReadyByInstance: Set<string>;
  combatActionDetails: string[];
  combatTimeRemainingMs: number;
  combatCountdownTriggered: boolean;
  chainedByInstance: Map<string, string>;
  persistentLockSourceIds: Set<string>;
};

/** Shared scene surface for runCombatLoop tests; individual tests override only their subject. */
function createCombatLoopHarness(
  dice: DiceInstanceState[],
  loopDefinition: DiceDefinition,
  overrides: Record<string, unknown> = {}
): { harness: ReturnType<typeof createHarness>; host: CombatLoopHost } {
  const harness = createHarness(dice);
  const host = harness.scene as unknown as CombatLoopHost;
  const playerPips = new Map(dice.filter((die) => die.ownerId === 'player').map((die) => [die.instanceId, 1]));
  const enemyPips = new Map(dice.filter((die) => die.ownerId === 'enemy').map((die) => [die.instanceId, 1]));
  Object.assign(harness.scene, {
    getDefinitionForInstance: () => loopDefinition,
    getBaseDefinitionForInstance: () => loopDefinition,
    getConditionedDefinitionForInstance: () => loopDefinition,
    findAttackTargetForArena: () => undefined,
    findSkillTargetForArena: () => undefined,
    getWeakestInjuredAlly: () => undefined,
    getDungeonCardEffectsForDie: () => undefined,
    getActiveManaSlots: () => [],
    getActiveMana: () => 0,
    getActiveSkillMetaForSlot: () => undefined,
    findTranscendenceBeamTarget: () => undefined,
    resolveTauntForcedTarget: () => undefined,
    getDungeonScopeShotPlan: () => null,
    battleStatuses: new BattleStatusController({
      getState: () => harness.state,
      getDuration: (turns) => Math.max(1, Math.floor(turns)),
      getDamageMultiplier: () => 1,
      animate: () => undefined,
      onApplied: () => undefined,
      onAttackDelta: () => undefined,
      onAttackCountLoss: () => undefined,
      resolveIgnitionDamage: () => 0,
      isBoss: () => false,
      runTick: async () => undefined
    }),
    animateBasicAttackSequence: async () => undefined,
    getCombatDieName: (die: DiceInstanceState) => die.instanceId,
    playAttackSfx: () => undefined,
    dungeonDebuffProjectileCountByInstance: new Map(),
    dungeonDebuffRapidFireByInstance: new Map(),
    getDungeonCardAttackMultiplier: () => 1,
    getOffenseMultiplier: () => 1,
    getBasicAttackDamageBonus: () => 0,
    getGiantHunterBonus: () => 0,
    getCriticalChance: () => false,
    applyCriticalHealing: (amount: number) => ({ amount, critical: false }),
    showHealText: () => undefined,
    animateSkillEffect: () => undefined,
    addManaToAllActiveSlots: () => undefined,
    dicePips: playerPips,
    enemyDicePips: enemyPips,
    assassinBoostAttacksByInstance: new Map(),
    hitDuringAttackAction: new Set(),
    infiltrationFirstHitAppliedByInstance: new Map(),
    infiltratedBoardSideByInstance: new Map(),
    renderDice: () => undefined,
    renderEnemyDice: () => undefined,
    syncBerserkSfxState: () => undefined,
    updateCombatTimerUi: () => undefined,
    syncMusicEffects: () => undefined,
    delayCombatPaced: async () => true,
    resolveCombatWin: async () => true,
    ...overrides
  });
  host.healingWaitByInstance = new Set();
  host.healingRetryReadyByInstance = new Set();
  host.combatActionDetails = [];
  host.combatTimeRemainingMs = 60_000;
  host.combatCountdownTriggered = false;
  host.chainedByInstance = new Map();
  host.persistentLockSourceIds = new Set();
  return { harness, host };
}

test('BattleScene.applySkillLocks writes target locks through its host', () => {
  const source = makeDie('source', 'player', 2, 4);
  const target = makeDie('target', 'enemy', 2, 2);
  const harness = createHarness([source, target]);
  const result = harness.scene.applySkillLocks(source, meta({
    hasLock: true,
    lockDuration: 3,
    lockUnlockApplyStatusEffect: true,
    statusEffect: 'ignition',
    statusDuration: 2,
    attackDelta: -1
  }));

  assert.equal(result, true);
  assert.equal(harness.scene.chainedByInstance.get('target'), 'source');
  assert.equal(harness.scene.lockTurnsByInstance.get('target'), 3);
  assert.ok(harness.scene.persistentLockSourceIds.has('source'));
  assert.deepEqual(harness.scene.lockUnlockEffectByInstance.get('target'), { effect: 'ignition', duration: 2, delta: -1 });

  const gridLocked = harness.scene.applySkillLocks(source, meta({
    hasLock: true,
    canLockGridTiles: true,
    onlyLockGridTiles: true,
    lockDuration: 2
  }));
  assert.equal(gridLocked, true);
  assert.equal(harness.scene.gridLockTurnsByOwner.enemy.size, 1);
  assert.deepEqual([...harness.scene.gridLockTurnsByOwner.enemy.values()], [2]);
});

test('negative status immunity blocks scene lock targeting', () => {
  const source = makeDie('source', 'player', 2, 4);
  const immune = makeDie('immune', 'enemy', 2, 3);
  const normal = makeDie('normal', 'enemy', 2, 2);
  const harness = createHarness([source, immune, normal]);
  harness.scene.getConditionedDefinitionForInstance = (die) => die.instanceId === immune.instanceId
    ? {
        ...definition,
        skills: [{ type: 'Passive', title: 'Immunity', description: '', modifiers: { immuneToNegativeStatusEffects: true } }]
      }
    : definition;

  const result = harness.scene.applySkillLocks(source, meta({ hasLock: true, numLocks: 2, lockRange: 6 }));
  assert.equal(result, true);
  assert.equal(harness.scene.chainedByInstance.has('immune'), false, 'an immune die cannot be chain-locked');
  assert.equal(harness.scene.chainedByInstance.get('normal'), 'source');
});

test('lock planning only consumes randomness when grid locks are enabled', () => {
  const source = makeDie('source', 'player', 2, 2);
  const target = makeDie('target', 'enemy', 2, 0);
  let rolls = 0;
  const host = {
    state: { dice: [source, target] },
    source,
    definition,
    meta: meta({ hasLock: true, numLocks: 1, lockRange: 6, lockSideTargeting: 'both' }),
    chainedIds: new Set<string>(),
    isBoss: () => false,
    isImmune: () => false,
    distance: () => 1,
    effectiveRange: () => 6,
    selectTarget: (candidates: Array<{ die: DiceInstanceState }>) => candidates[0]?.die,
    randomInt: () => { rolls += 1; return 0; },
    gridSize: 5,
    activeGridLockKeys: () => new Set<string>()
  };
  assert.ok(planSkillLocks(host));
  assert.equal(rolls, 0, 'target-only locks never roll for a grid owner');

  assert.ok(planSkillLocks({
    ...host,
    meta: meta({
      hasLock: true,
      canLockGridTiles: true,
      onlyLockGridTiles: true,
      lockSideTargeting: 'both'
    })
  }));
  assert.equal(rolls, 2, 'grid locks roll once for the side and once for the tile');
});

test('BattleScene.applyNuclearStrike reads multipliers lazily between victims', async () => {
  const source = makeDie('nuke', 'player', 2, 2);
  const first = makeDie('first', 'enemy', 2, 2, 1000);
  const second = makeDie('second', 'enemy', 1, 1, 1000);
  const harness = createHarness([source, first, second]);
  harness.setCardMultiplier(1.5);

  const originalDamage = harness.scene.applyDamageWithRevive;
  harness.scene.applyDamageWithRevive = (instanceId, damage, options) => {
    const result = originalDamage(instanceId, damage, options);
    harness.setCardMultiplier(2);
    return result;
  };

  await harness.scene.applyNuclearStrike(source, meta({ hasNuclear: true, nuclearArea: [3, 3] }), definition);
  assert.equal(harness.hitCounts.get('first'), 1);
  assert.equal(harness.hitCounts.get('second'), 1);
  assert.deepEqual(harness.damages, [150, 200]);
  assert.ok(harness.logs.some((line) => line.includes('nuclear strike')));
});

test('BattleScene.applyBasicRicochet applies configured drop-off to bounce damage', async () => {
  const attacker = makeDie('attacker', 'player', 2, 4);
  const target = makeDie('target', 'enemy', 2, 0);
  const near = makeDie('near', 'enemy', 2, 1);
  const far = makeDie('far', 'enemy', 2, 2);
  const harness = createHarness([attacker, target, near, far]);
  const dealt: number[] = [];
  const originalDamage = harness.scene.applyDamageWithRevive;
  harness.scene.applyDamageWithRevive = (instanceId, damage, options) => {
    dealt.push(damage);
    return originalDamage(instanceId, damage, options);
  };

  const result = await harness.scene.applyBasicRicochet(attacker, target, meta({
    hasRicochet: true,
    ricochetCount: 2,
    ricochetRange: 3,
    ricochetDropOff: 0.5
  }), 100);

  assert.deepEqual(dealt, [50, 25]);
  assert.deepEqual(result.affectedIds, ['near', 'far']);
  assert.equal(result.dealt, 75);
});

test('Card Swarm uses one target, rapid fire repeats, and healOnAttack heals it', async () => {
  const gambler = makeDie('gambler', 'player', 2, 4);
  const ally = makeDie('ally', 'player', 2, 2, 800);
  ally.maxHealth = 1_000;
  ally.attacksRemaining = 0;
  ally.hasFinishedAttacking = true;
  const enemy = makeDie('enemy', 'enemy', 2, 0);
  const harness = createHarness([gambler, ally, enemy]);
  const swarmDefinition: DiceDefinition = {
    ...definition,
    attack: 10,
    skills: [
      {
        type: 'Passive',
        title: 'Poker Face',
        description: '',
        modifiers: {
          hasCardOrbit: true,
          cardOrbitCount: 3,
          cardOrbitDamageRate: 1.5,
          rapidFireIncrease: 1,
          healOnAttack: true
        }
      },
      { type: 'Active', title: 'Card Swarm', description: '', manaNeeded: 2, modifiers: { unleashCardOrbit: true } }
    ]
  };
  const heals: Array<{ instanceId: string; amount: number }> = [];
  const originalHeal = harness.scene.healDie.bind(harness.scene);
  Object.assign(harness.scene, {
    getDefinitionForInstance: () => swarmDefinition,
    getBaseDefinitionForInstance: () => swarmDefinition,
    getConditionedDefinitionForInstance: () => swarmDefinition,
    getWeakestInjuredAlly: () => ally,
    getSkillSupportMultiplier: () => 1.5,
    applyCriticalHealing: (amount: number) => ({ amount, critical: false }),
    healDie: (instanceId: string, amount: number) => {
      heals.push({ instanceId, amount });
      return originalHeal(instanceId, amount);
    }
  });

  const handled = await harness.scene.applyActiveSkillRemainingEffects(
    gambler,
    { cardSwarm: { hits: 3, damageRate: 1.5 } },
    { key: 'swarm-slot', title: 'Card Swarm', manaNeeded: 2 },
    meta({})
  );

  assert.equal(handled, true);
  assert.equal(heals.length, 4, 'three orbiting cards plus one Rapid Fire card');
  assert.ok(heals.every((heal) => heal.instanceId === ally.instanceId), 'every card locks the injured ally');
  assert.ok(heals.every((heal) => heal.amount === 23), 'cards apply the 1.5 support multiplier once');
  assert.equal(harness.state.dice.find((die) => die.instanceId === ally.instanceId)?.currentHealth, 892);
  assert.equal(enemy.currentHealth, enemy.maxHealth);
});

test('Slugfest uses skill targeting before the die targeting mode', async () => {
  const attacker = makeDie('slugger', 'player', 2, 4);
  const near = makeDie('near', 'enemy', 2, 3);
  const far = makeDie('far', 'enemy', 0, 0);
  const harness = createHarness([attacker, near, far]);
  const modes: string[] = [];
  (harness.scene as unknown as {
    findSkillTargetForArena: (_attacker: DiceInstanceState, mode: string) => DiceInstanceState | undefined;
  }).findSkillTargetForArena = (_attacker, mode) => {
    modes.push(mode);
    return mode === 'Furthest' ? far : near;
  };

  await harness.scene.executeRapidFire(
    attacker,
    { hits: 2, damage: 10 },
    { key: 'slugfest' },
    meta({ targetingMode: 'Nearest', skillTargeting: 'Furthest' })
  );

  assert.deepEqual(modes, ['Furthest', 'Furthest']);
  assert.equal(harness.hitCounts.get('far'), 2);
  assert.equal(harness.hitCounts.get('near'), undefined);
});

test('scope shot sequence resolves one atomic volley at the locked target', async () => {
  const shots: string[] = [];
  const result = await fireScopeShotSequence({
    target: 'target',
    projectileCount: 3,
    isLive: () => true,
    fire: async (target, volleyShots) => {
      shots.push(target);
      assert.equal(volleyShots, 3);
      return { dealt: 3, absorbed: 0, defeated: false };
    }
  });
  assert.deepEqual(shots, ['target'], 'the whole volley is one locked strike');
  assert.equal(result.hits, 3);
  assert.equal(result.dealt, 3);

  const stopped: string[] = [];
  const healed = await fireScopeShotSequence({
    target: 'ally',
    projectileCount: 3,
    isLive: () => true,
    fire: async (target) => {
      stopped.push(target);
      return { dealt: 0, absorbed: 0, defeated: false, killed: false, critical: false, stop: true, stacks: 0 };
    }
  });
  assert.deepEqual(stopped, ['ally'], 'a full-health heal target is still checked once');
  assert.equal(healed.hits, 0, 'no scope shot lands when the heal target is already full');
});

test('scope shot keeps one pre-rolled critical multiplier and reports it', async () => {
  let damageCalls = 0;
  let damageAmount = 0;
  const outcome = await executeScopeShot({
    attackerId: 'sniper',
    target: 'target',
    targetId: 'target',
    basicDamage: 10,
    meta: meta({ hasScope: true, scopeChance: 1, scopeDamageMult: 2 }),
    critical: true,
    host: {
      getStacks: () => 0,
      setStacks: () => undefined,
      heal: () => ({ healed: 0, appliedHealed: 0, critical: false, targetFull: false }),
      lockOn: async () => undefined,
      damage: async (_target, amount) => {
        damageCalls += 1;
        damageAmount = amount;
        return { dealt: amount, absorbed: 0, defeated: false, killed: false, critical: false };
      }
    }
  });

  assert.equal(damageCalls, 1, 'the scope shot applies damage once');
  assert.equal(damageAmount, 20, 'the pre-rolled critical is not rolled or multiplied a second time');
  assert.equal(outcome.critical, true, 'the module reports the genuine critical hit');
});

test('the scene applies a pre-rolled scope critical exactly once', async () => {
  const sniper = makeDie('critical-sniper', 'player', 2, 4);
  const target = makeDie('critical-target', 'enemy', 2, 2, 1_000);
  target.maxHealth = 1_000;
  const harness = createHarness([sniper, target]);
  harness.scene.applyPassiveSkillEffects = async () => undefined;
  harness.scene.applyDamageDefeatHooks = async () => undefined;
  const original = harness.scene.applyDamageWithRevive;
  let captured: { resolvedCritical?: boolean } | undefined;
  harness.scene.applyDamageWithRevive = (instanceId, damage, options) => {
    captured = options as { resolvedCritical?: boolean };
    return original(instanceId, damage, options);
  };

  const outcome = await (harness.scene as unknown as {
    executeDungeonScopeShot: (
      attacker: DiceInstanceState,
      shotTarget: DiceInstanceState,
      basicDamage: number,
      skillMeta: DiceSkillRuntimeMeta,
      critical: boolean
    ) => Promise<{ dealt: number; critical: boolean; absorbed: number; defeated: boolean; stacks: number }>;
  }).executeDungeonScopeShot(
    sniper,
    target,
    10,
    meta({ hasScope: true, scopeChance: 1, scopeDamageMult: 10 }),
    true
  );

  assert.deepEqual(harness.damages, [100], 'the 10x scope damage is not multiplied by the critical a second time');
  assert.equal(outcome.critical, true, 'the scene result keeps the genuine scope critical');
  assert.equal(captured?.resolvedCritical, true, 'the pre-rolled critical skips the inner critical roll, including the bubble roll');
  assert.equal(harness.hitCounts.get(target.instanceId), 1);
});

test('applyDamageWithRevive honors a pre-resolved critical without rolling again', () => {
  const attacker = makeDie('pre-rolled-attacker', 'player', 2, 4);
  const target = makeDie('pre-rolled-target', 'enemy', 2, 2, 10_000);
  target.maxHealth = 10_000;
  const state: MatchBattleState = { turn: 1, combatPhase: 'idle', reviveCounts: {}, dice: [attacker, target] };
  const scene = Object.create(BattleScene.prototype) as BattleScene;
  Object.assign(scene, {
    gameState: state,
    hitDuringAttackAction: new Set<string>(),
    criticalDamageTextByInstance: new Set<string>(),
    bubbles: new BubbleState(),
    instanceClassLevels: new Map<string, number>(),
    getConditionedDefinitionForInstance: () => undefined
  });
  Object.defineProperty(scene, 'statusEffects', {
    value: { wakeHibernation: () => false, getFracture: () => undefined },
    configurable: true
  });
  scene.bubbles.set(attacker.instanceId, 1, 1, 0.5);
  const spy = scene as unknown as {
    applyCriticalDamage: (
      damage: number,
      options: { allowGlobalCrit?: boolean; source?: DiceInstanceState }
    ) => { damage: number; critical: boolean };
  };
  const realRoll = spy.applyCriticalDamage.bind(scene);
  let rolls = 0;
  spy.applyCriticalDamage = (damage, options) => {
    rolls += 1;
    return realRoll(damage, options);
  };

  const resolved = scene.applyDamageWithRevive(target.instanceId, 200, {
    resolvedCritical: true,
    proportionalDamage: 50,
    ignoreDamageReduction: true,
    ignoreShield: true,
    source: attacker
  });
  scene.gameState = resolved.state;

  assert.equal(rolls, 0, 'a pre-resolved critical skips the critical roll entirely');
  assert.equal(resolved.dealt, 200, 'the pre-rolled total lands unchanged');
  assert.equal(resolved.critical, true);
  assert.equal(scene.gameState.dice.find((die) => die.instanceId === target.instanceId)?.currentHealth, 9_800);

  const rolled = scene.applyDamageWithRevive(target.instanceId, 200, {
    proportionalDamage: 50,
    ignoreDamageReduction: true,
    ignoreShield: true,
    source: attacker
  });
  scene.gameState = rolled.state;

  assert.equal(rolls, 1, 'an unresolved critical still rolls once');
  assert.equal(rolled.dealt, 425, 'the guaranteed bubble critical doubles only the non-proportional part');
  assert.equal(rolled.critical, true);
  assert.equal(scene.gameState.dice.find((die) => die.instanceId === target.instanceId)?.currentHealth, 9_375);
});

test('the basic volley passes its pre-rolled critical to the damage helper as resolved', async () => {
  const sniper = makeDie('crit-volley-sniper', 'player', 2, 4);
  const target = makeDie('crit-volley-target', 'enemy', 2, 2, 1_000);
  target.maxHealth = 1_000;
  target.attacksRemaining = 0;
  target.hasFinishedAttacking = true;
  const { harness, host } = createCombatLoopHarness([sniper, target], { ...definition, attack: 30 }, {
    findAttackTargetForArena: () => target,
    findSkillTargetForArena: () => target,
    getCriticalChance: () => true
  });
  let captured: { resolvedCritical?: boolean } | undefined;
  const original = harness.scene.applyDamageWithRevive;
  harness.scene.applyDamageWithRevive = (instanceId, damage, options) => {
    captured = options as { resolvedCritical?: boolean };
    return original(instanceId, damage, options);
  };

  await host.runCombatLoop();

  assert.equal(captured?.resolvedCritical, true, 'the basic volley skips the inner crit roll');
  assert.deepEqual(harness.damages, [60], 'the pre-rolled critical multiplier is applied once');
  assert.equal(harness.hitCounts.get(target.instanceId), 1);
});

test('a multi-projectile scope volley resolves once and keeps proportional damage unamplified', async () => {
  const sniper = makeDie('volley-sniper', 'player', 2, 4);
  const target = makeDie('volley-target', 'enemy', 2, 2, 1_000);
  target.maxHealth = 1_000;
  const harness = createHarness([sniper, target]);
  harness.scene.applyPassiveSkillEffects = async () => undefined;
  harness.scene.applyDamageDefeatHooks = async () => undefined;
  const original = harness.scene.applyDamageWithRevive;
  let capturedProportional = -1;
  harness.scene.applyDamageWithRevive = (instanceId, damage, options) => {
    capturedProportional = (options as { proportionalDamage?: number } | undefined)?.proportionalDamage ?? 0;
    return original(instanceId, damage, options);
  };

  await harness.scene.executeDungeonScopeShot(
    sniper,
    target,
    7,
    meta({ hasScope: true, scopeChance: 1, scopeDamageMult: 1.5 }),
    false,
    5,
    3
  );

  assert.deepEqual(harness.damages, [45], 'the volley applies the floored core damage plus the proportional pass');
  assert.equal(capturedProportional, 15, 'proportional damage is a subset of the total and is multiplied by shots only');
  assert.equal(harness.hitCounts.get(target.instanceId), 1, 'the volley is one combined hit');
});

test('scope shots heal the locked ally with one healing critical roll', async () => {
  const makeScene = (critical: boolean) => {
    const sniper = makeDie('sniper', 'player', 2, 4);
    const ally = makeDie('ally', 'player', 2, 2, 800);
    ally.maxHealth = 1_000;
    const harness = createHarness([sniper, ally]);
    harness.scene.applyCriticalHealing = ((amount: number) => ({ amount: critical ? amount * 2 : amount, critical })) as never;
    return { harness, sniper, ally };
  };

  const normal = makeScene(false);
  const normalResult = await normal.harness.scene.executeDungeonScopeShot(
    normal.sniper,
    normal.ally,
    10,
    meta({ hasScope: true, scopeChance: 1, scopeDamageMult: 10, healOnAttack: true })
  );
  assert.equal(normal.harness.state.dice.find((die) => die.instanceId === normal.ally.instanceId)?.currentHealth, 900);
  assert.equal(normalResult.dealt, 100);

  const critical = makeScene(true);
  const criticalResult = await critical.harness.scene.executeDungeonScopeShot(
    critical.sniper,
    critical.ally,
    10,
    meta({ hasScope: true, scopeChance: 1, scopeDamageMult: 10, healOnAttack: true })
  );
  assert.equal(critical.harness.state.dice.find((die) => die.instanceId === critical.ally.instanceId)?.currentHealth, 1_000);
  assert.equal(criticalResult.dealt, 200);
  assert.equal(criticalResult.critical, true);
  assert.equal(criticalResult.defeated, false);
});

test('BattleScene scope marks follow the die board side and resolve a shot', () => {
  const sniper = makeDie('sniper', 'player', 0, 0);
  const victim = makeDie('victim', 'enemy', 0, 1);
  const harness = createHarness([sniper, victim]);
  const scopeDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Passive', title: 'Marked In', description: '', modifiers: { hasScope: true, scopeChance: 1, scopeDamageMult: 10 } }]
  };
  const scene = harness.scene as unknown as {
    isDungeonScopeMarked(die: DiceInstanceState): boolean;
    getDungeonScopeShotPlan(die: DiceInstanceState): { target: DiceInstanceState } | null;
    getConditionedDefinitionForInstance(die: DiceInstanceState): DiceDefinition | undefined;
    findSkillTargetForArena(): DiceInstanceState | undefined;
    areDungeonCardsEnabled(): boolean;
    getBoardSideForDie(die: DiceInstanceState): 'player' | 'enemy';
    infiltratedBoardSideByInstance: Map<string, 'player' | 'enemy'>;
    scopeState: ScopeState;
    dungeon: { state: { cardState: { scopeMarks: number[] } } };
  };
  scene.areDungeonCardsEnabled = () => true;
  scene.infiltratedBoardSideByInstance = new Map();
  scene.scopeState = new ScopeState();
  scene.getBoardSideForDie = (die) => scene.infiltratedBoardSideByInstance.get(die.instanceId) ?? die.ownerId;
  scene.getConditionedDefinitionForInstance = () => scopeDefinition;
  scene.findSkillTargetForArena = () => victim;
  scene.dungeon = { state: { cardState: { scopeMarks: [0] } } };

  assert.equal(scene.isDungeonScopeMarked(sniper), true, 'a player tile marks the player board');
  assert.equal(scene.getDungeonScopeShotPlan(sniper)?.target.instanceId, 'victim');
  scene.dungeon.state.cardState.scopeMarks = [25];
  assert.equal(scene.isDungeonScopeMarked(sniper), false, 'an opponent tile does not mark the player board');
  assert.equal(scene.getDungeonScopeShotPlan(sniper), null);
  scene.infiltratedBoardSideByInstance.set('sniper', 'enemy');
  assert.equal(scene.isDungeonScopeMarked(sniper), true, 'the same tile marks the opponent board after infiltration');
  assert.equal(scene.getDungeonScopeShotPlan(sniper)?.target.instanceId, 'victim');
  scene.dungeon.state.cardState.scopeMarks = [0];
  scene.scopeState.mark('sniper');
  assert.equal(scene.isDungeonScopeMarked(sniper), true, 'an infiltrator carries its player-board mark');
  assert.equal(scene.getDungeonScopeShotPlan(sniper)?.target.instanceId, 'victim');
  scene.scopeState.unmark('sniper');
  assert.equal(scene.isDungeonScopeMarked(sniper), false, 'the carried mark is discarded when the infiltrator is no longer on the opposing board');
});

test('BattleScene infiltration carries a marked scope Sniper onto the enemy board', () => {
  const sniper = makeDie('sniper', 'player', 2, 2);
  const target = makeDie('target', 'enemy', 2, 4);
  const harness = createHarness([sniper, target]);
  const scopeDefinition: DiceDefinition = {
    ...definition,
    skills: [
      { type: 'Passive', title: 'Marked In', description: '', modifiers: { hasScope: true, scopeChance: 1, scopeDamageMult: 10, scopeMarkCount: 3, scopeMarkBoardOrigin: 'player' } },
      { type: 'Passive', title: 'Infiltrate', description: '', modifiers: { isInfiltrator: true, teleportRange: -1 } }
    ]
  };
  const scene = harness.scene as unknown as {
    applyInfiltratorCombatStart: () => void;
    isDungeonScopeMarked(die: DiceInstanceState): boolean;
    getDungeonScopeShotPlan(die: DiceInstanceState): { target: DiceInstanceState } | null;
    infiltratedBoardSideByInstance: Map<string, 'player' | 'enemy'>;
    scopeState: ScopeState;
    getBoardSideForDie(die: DiceInstanceState): 'player' | 'enemy';
    areDungeonCardsEnabled: () => boolean;
    dungeon: { state: { cardState: { scopeMarks: number[] } } };
  };
  Object.assign(harness.scene, {
    getDefinitionForInstance: () => scopeDefinition,
    getBaseDefinitionForInstance: () => scopeDefinition,
    getConditionedDefinitionForInstance: () => scopeDefinition,
    findSkillTargetForArena: () => target,
    instanceClassLevels: new Map([[sniper.instanceId, 1]]),
    infiltratedBoardSideByInstance: new Map(),
    infiltrationFirstHitAppliedByInstance: new Map(),
    assassinBoostAttacksByInstance: new Map()
  });
  scene.areDungeonCardsEnabled = () => true;
  scene.getBoardSideForDie = (die) => scene.infiltratedBoardSideByInstance.get(die.instanceId) ?? die.ownerId;
  scene.dungeon = { state: { cardState: { scopeMarks: [7, 12, 20] } } };

  scene.applyInfiltratorCombatStart();

  const moved = harness.scene.gameState.dice.find((die) => die.instanceId === sniper.instanceId)!;
  assert.notDeepEqual(moved.gridPosition, sniper.gridPosition, 'the Sniper should move to the enemy board');
  assert.equal(scene.infiltratedBoardSideByInstance.get(sniper.instanceId), 'enemy', 'sniper board side');
  assert.equal(scene.scopeState.isMarked(sniper.instanceId), true, 'sniper carried the mark');
  assert.deepEqual(scene.dungeon.state.cardState.scopeMarks, [7, 12, 20], 'the canonical player marks stay intact');
  const reloaded = normalizeDungeonCardState({
    cards: [{ kind: 'Gunned Down', rarity: 'Legendary', typeId: 'Sniper' }],
    scopeMarks: scene.dungeon.state.cardState.scopeMarks
  });
  assert.deepEqual(ensureDungeonScopeMarks(reloaded, () => 0.5).scopeMarks, [7, 12, 20], 'the marks survive a save/resume normalization');
  assert.equal(scene.isDungeonScopeMarked(moved), true);
  assert.equal(scene.getDungeonScopeShotPlan(moved)?.target.instanceId, target.instanceId);
});

test('BattleScene reloads a carried scope mark from the normalized mid-wave save', async () => {
  const sniper = makeDie('sniper', 'player', 2, 2);
  sniper.typeId = 'Sniper';
  const plain = makeDie('plain', 'player', 1, 1);
  plain.typeId = 'PlainDie';
  const target = makeDie('target', 'enemy', 0, 1);
  // The base Sniper has no scope: Gunned Down grants it so the reload exercises the card path.
  const scopeDefinition: DiceDefinition = {
    ...definition,
    typeId: 'Sniper',
    skills: [
      { type: 'Passive', title: 'Infiltrate', description: '', modifiers: { isInfiltrator: true, teleportRange: -1 } }
    ]
  };
  const plainDefinition: DiceDefinition = { ...definition, typeId: 'PlainDie', skills: [] };
  const cardState = {
    ...createDungeonCardState(),
    cards: [createDungeonCard('Gunned Down', 'Legendary', 'Sniper')],
    cardsPicked: 1,
    scopeMarks: [7, 12, 20]
  };
  const savedScene = Object.create(BattleScene.prototype) as BattleScene & {
    gameState: MatchBattleState;
    scopeState: ScopeState;
    infiltratedBoardSideByInstance: Map<string, 'player' | 'enemy'>;
    returnDiceToHand: () => Promise<void>;
    persistDungeonCardState: (state?: unknown) => boolean;
    persistDungeonTurnSnapshot: (completedTurn: number) => boolean;
    captureDungeonCarryover: () => void;
    buildDungeonCarryover: (
      state?: unknown,
      options?: { includeEnemyBoard?: boolean; includeCarriedScopeMarks?: boolean }
    ) => { dice: Array<{ instanceId: string; carriedScopeMark?: boolean }> } | null;
    registry: { get: (key: string) => unknown; set: (key: string, value: unknown) => void; remove: (key: string) => void };
  };
  Object.assign(savedScene, {
    gameState: { turn: 4, combatPhase: 'idle', reviveCounts: {}, dice: [sniper, plain] },
    scopeState: (() => {
      const state = new ScopeState();
      state.mark(sniper.instanceId);
      state.mark(plain.instanceId);
      return state;
    })(),
    infiltratedBoardSideByInstance: new Map([[sniper.instanceId, 'enemy']]),
    gamePhase: { stage: 'combat' },
    handContainer: { setVisible: () => undefined },
    battleStatuses: { clearTaunts: () => undefined },
    chainedByInstance: new Map(),
    lockTurnsByInstance: new Map(),
    healingWaitByInstance: new Set(),
    healingRetryReadyByInstance: new Set(),
    avoidChanceIgnoredTargetByInstance: new Map(),
    combatTimeRemainingMs: 0,
    combatCountdownTriggered: false,
    updateCombatTimerUi: () => undefined,
    syncMusicEffects: () => undefined,
    placedDiceCount: 0,
    diceRolled: true,
    dicePips: new Map(),
    enemyDicePips: new Map(),
    handDice: new Map(),
    infiltrationFirstHitAppliedByInstance: new Map(),
    gridDropZones: [],
    renderDice: () => undefined,
    renderEnemyDice: () => undefined,
    syncBerserkSfxState: () => undefined,
    scale: { width: 1280, height: 720 },
    applyPendingHandDisorientation: () => undefined,
    hud: { setRollAction: () => undefined },
    debug: { log: () => undefined },
    delay: async () => undefined,
    bubbles: new BubbleState(),
    definitions: new Map([['Sniper', scopeDefinition], ['PlainDie', plainDefinition]]),
    instanceDefinitionOverrides: new Map(),
    activeChallenge: 'dungeon',
    transforms: { getIndex: () => undefined, isPermanent: () => false, clearPipTriggers: () => undefined },
    instanceClassLevels: new Map([[sniper.instanceId, 1]]),
    instanceTalentIndices: new Map([[sniper.instanceId, null]]),
    manaByInstance: new Map(),
    manaPausedTurnsByInstance: new Map(),
    activeManaByInstance: new Map(),
    reviveCountByInstance: new Map(),
    growthDeltaByInstance: new Map(),
    basicAttackDamageBonusByInstance: new Map(),
    summonedByInstance: new Map(),
    activeDiceCards: [],
    diceCardPicksUsed: 0,
    areDungeonCardsEnabled: () => true,
    registry: (() => {
      const values = new Map<string, unknown>();
      return {
        get: (key: string) => values.get(key),
        set: (key: string, value: unknown) => { values.set(key, value); },
        remove: (key: string) => { values.delete(key); }
      };
    })(),
    dungeon: {
      state: {
        wave: 2,
        hard: false,
        eventKey: 'test-event',
        debuffs: [],
        modifier: null,
        carryover: null,
        configSnapshot: { randomMode: false, randomizeLoadout: false, useLevelling: true },
        loadoutSnapshot: [{ typeId: 'Sniper', classLevel: 1, talentIndex: null }],
        sessionSeed: 'test-seed',
        saveWarningShown: false,
        cardState
      },
      setCarryover: (carryover: unknown) => { (savedScene.dungeon.state as { carryover: unknown }).carryover = carryover; },
      markSaveWarningShown: () => undefined
    },
    getDiceCardMaxHealthForDefinition: (candidate: DiceDefinition) => candidate.health,
    getConjuredSoulCount: () => 0,
    captureDungeonStatuses: () => ({}),
    captureDungeonAttackCountEffectSeen: () => undefined,
    captureDungeonTimedBuffs: () => ({}),
    getInstanceTalentIndex: () => null,
    captureDungeonEnemyDice: () => [],
    captureDungeonPools: () => []
  });
  await ensureTestSecureStorage();
  const storage = installFakeLocalStorage();
  let persistedRun: ReturnType<typeof getDungeonRun> = null;
  try {
    assert.equal(savedScene.persistDungeonCardState(), true, 'the card-pick save lands');
    const cardPickSave = getDungeonRun(savedScene);
    assert.equal(cardPickSave?.carryover?.dice.find((die) => die.instanceId === sniper.instanceId)?.carriedScopeMark, true, 'the card-pick save records the carried mark');
    await savedScene.returnDiceToHand();
    assert.equal(savedScene.scopeState.isMarked(sniper.instanceId), true, 'returning dice to hand keeps the mark for the turn snapshot');
    assert.equal(savedScene.scopeState.isMarked(plain.instanceId), true, 'capture keeps the raw flag before restore validation');
    assert.equal(savedScene.infiltratedBoardSideByInstance.size, 0, 'returning dice to hand ends the infiltration');
    assert.equal(savedScene.persistDungeonTurnSnapshot(4), true, 'the end-of-turn snapshot overwrites the card-pick save');
    persistedRun = getDungeonRun(savedScene);
  } finally {
    storage.restore();
  }
  assert.equal(persistedRun?.carryover?.dice.find((die) => die.instanceId === sniper.instanceId)?.carriedScopeMark, true, 'the persisted turn snapshot keeps the mark after return-to-hand');
  assert.equal(persistedRun?.carryover?.dice.find((die) => die.instanceId === plain.instanceId)?.carriedScopeMark, true, 'the persisted snapshot still records the raw flag for restore validation');
  savedScene.captureDungeonCarryover();
  const waveCarryover = (savedScene.dungeon.state as { carryover?: { dice: Array<{ carriedScopeMark?: boolean }> } }).carryover;
  assert.equal(waveCarryover?.dice.every((die) => !die.carriedScopeMark), true, 'the wave transition strips current-wave marks');
  const normalized = persistedRun?.carryover;
  assert.ok(normalized, 'the persisted run reloads a normalized carryover');

  const restoredDie = makeDie(sniper.instanceId, 'player', 0, 0);
  restoredDie.typeId = 'Sniper';
  restoredDie.zone = 'hand';
  delete restoredDie.gridPosition;
  const restoredPlain = makeDie(plain.instanceId, 'player', 1, 1);
  restoredPlain.typeId = 'PlainDie';
  restoredPlain.zone = 'hand';
  delete restoredPlain.gridPosition;
  const scene = Object.create(BattleScene.prototype) as BattleScene & {
    gameState: MatchBattleState;
    scopeState: ScopeState;
    infiltratedBoardSideByInstance: Map<string, 'player' | 'enemy'>;
    applyDungeonCarryover: () => void;
    applyInfiltratorCombatStart: () => void;
    isDungeonScopeMarked(die: DiceInstanceState): boolean;
    getDungeonScopeShotPlan(die: DiceInstanceState): { target: DiceInstanceState } | null;
    dungeon: { state: { cardState: { scopeMarks: number[] } } };
  };
  Object.assign(scene, {
    activeChallenge: 'dungeon',
    gameState: { turn: 3, combatPhase: 'idle', reviveCounts: {}, dice: [restoredDie, restoredPlain, target] },
    bubbles: new BubbleState(),
    definitions: new Map([['Sniper', scopeDefinition], ['PlainDie', plainDefinition]]),
    transforms: { clearInstance: () => undefined, setIndex: () => undefined, reset: () => undefined },
    instanceClassLevels: new Map([[sniper.instanceId, 1], [plain.instanceId, 1]]),
    instanceTalentIndices: new Map(),
    instanceDefinitionOverrides: new Map(),
    manaByInstance: new Map(),
    manaPausedTurnsByInstance: new Map(),
    activeManaByInstance: new Map(),
    reviveCountByInstance: new Map(),
    growthDeltaByInstance: new Map(),
    basicAttackDamageBonusByInstance: new Map(),
    summonedByInstance: new Map(),
    attackCountEffectSeenByInstance: new Map(),
    dungeonCardKillCreditedByInstance: new Set(),
    activeDiceCards: [],
    diceCardPicksUsed: 0,
    infiltratedBoardSideByInstance: new Map(),
    scopeState: new ScopeState(),
    dungeon: {
      state: {
        carryover: normalized,
        eventKey: 'test-event',
        wave: 2,
        modifier: undefined,
        cardState: createDungeonCardState(),
        enemyCarryover: null
      },
      setEnemyCarryover: () => undefined,
      setCardState: (state: unknown) => { (scene.dungeon.state as { cardState: unknown }).cardState = state; },
      setCarryover: () => undefined
    },
    applyClassProgress: (candidate: DiceDefinition) => candidate,
    infiltrationFirstHitAppliedByInstance: new Map(),
    assassinBoostAttacksByInstance: new Map(),
    getFootprintForDie: () => 1,
    getFootprintCells: (die: DiceInstanceState) => die.gridPosition ? [{ ...die.gridPosition }] : [],
    getDistanceWithBoardSides: (first: DiceInstanceState, second: DiceInstanceState) =>
      Math.abs(first.gridPosition!.row - second.gridPosition!.row) + Math.abs(first.gridPosition!.col - second.gridPosition!.col),
    getCombatDieName: (die: DiceInstanceState) => die.instanceId,
    getActiveManaSlots: () => [],
    applyDungeonStatuses: () => undefined,
    restoreDungeonPools: () => undefined,
    restoreConjuredSouls: () => undefined,
    restoreDungeonTimedBuffs: () => undefined,
    applyDiceCard: () => undefined,
    areDungeonCardsEnabled: () => true,
    findSkillTargetForArena: () => target,
    getBoardSideForDie: (die: DiceInstanceState) => scene.infiltratedBoardSideByInstance.get(die.instanceId) ?? die.ownerId
  });

  scene.applyDungeonCarryover();

  assert.deepEqual(scene.dungeon.state.cardState.scopeMarks, [7, 12, 20], 'the reload keeps the canonical player marks');
  assert.equal(scene.scopeState.isMarked(sniper.instanceId), true, 'the reload restores the carried mark');
  assert.equal(scene.scopeState.isMarked(plain.instanceId), false, 'a non-scope die cannot restore a carried mark');
  const resumed = scene.gameState.dice.find((die) => die.instanceId === sniper.instanceId)!;
  assert.equal(resumed.zone, 'hand', 'the resumed Sniper returns to the hand for placement');

  scene.gameState = {
    ...scene.gameState,
    dice: scene.gameState.dice.map((die) => die.instanceId === sniper.instanceId
      ? { ...die, zone: 'board', gridPosition: { row: 0, col: 0 } }
      : die)
  };
  scene.applyInfiltratorCombatStart();
  const reloaded = scene.gameState.dice.find((die) => die.instanceId === sniper.instanceId)!;
  assert.equal(scene.infiltratedBoardSideByInstance.get(sniper.instanceId), 'enemy', 'the reloaded Sniper infiltrates on its own');
  assert.equal(scene.isDungeonScopeMarked(reloaded), true, 'the restored mark follows the infiltrator onto an unmarked tile');
  const reloadedDefinition = (scene as unknown as {
    getDefinitionForInstance: (die: DiceInstanceState) => DiceDefinition | undefined;
  }).getDefinitionForInstance(reloaded);
  assert.equal(getRuntimeSkillMeta(reloadedDefinition!).hasScope, true, 'Gunned Down grants the reloaded Sniper scope');
  const deterministicDefinition: DiceDefinition = {
    ...reloadedDefinition!,
    skills: reloadedDefinition!.skills.map((skill) => skill.modifiers?.hasScope === true
      ? { ...skill, modifiers: { ...skill.modifiers, scopeChance: 1 } }
      : skill)
  };
  (scene as unknown as {
    getConditionedDefinitionForInstance: (die: DiceInstanceState) => DiceDefinition | undefined;
  }).getConditionedDefinitionForInstance = () => deterministicDefinition;
  assert.equal(scene.getDungeonScopeShotPlan(reloaded)?.target.instanceId, target.instanceId, 'the reloaded scope plan resolves');

  scene.scopeState.unmark(sniper.instanceId);
  assert.equal(scene.isDungeonScopeMarked(reloaded), false, 'the unmarked tile is not scope-marked without the carried mark');
  assert.equal(scene.getDungeonScopeShotPlan(reloaded), null);

  const defeatedSave = normalizeDungeonCarryover({
    turn: 4,
    dice: [{
      instanceId: 'fallen-sniper',
      typeId: 'TestDie',
      currentHealth: 0,
      maxHealth: 100,
      isDestroyed: false,
      mana: 0,
      activeMana: [],
      statuses: {},
      carriedScopeMark: true
    }]
  });
  assert.equal(defeatedSave?.dice[0]?.isDestroyed, true, 'zero health normalizes to defeated');
  assert.equal(defeatedSave?.dice[0]?.carriedScopeMark, undefined, 'a defeated die cannot carry a mark');
});

test('BattleScene scope damage reports the pre-rolled critical without re-rolling it', async () => {
  const attacker = makeDie('sniper', 'player', 2, 4);
  const target = makeDie('victim', 'enemy', 2, 2, 1_000);
  const harness = createHarness([attacker, target]);

  const result = await harness.scene.executeDungeonScopeShot(attacker, target, 40, meta({
    hasScope: true,
    scopeDamageMult: 4
  }), true);

  assert.equal(result.critical, true);
  assert.equal(harness.state.dice.find((die) => die.instanceId === target.instanceId)?.currentHealth, 840);
});

test('BattleScene.executeDungeonScopeShot banks a stack on a scope kill', async () => {
  const attacker = makeDie('sniper', 'player', 2, 4);
  const target = makeDie('victim', 'enemy', 2, 2, 30);
  const harness = createHarness([attacker, target]);

  const result = await harness.scene.executeDungeonScopeShot(attacker, target, 40, meta({
    hasScope: true,
    scopeDamageMult: 4,
    maxScopeStacks: 3
  }));

  assert.equal(result.defeated, true);
  assert.equal(result.stacks, 1);
  assert.equal(harness.scene.scopeState.getStacks('sniper'), 1);

  const survivor = makeDie('survivor', 'enemy', 1, 2, 1000);
  const missHarness = createHarness([attacker, survivor]);
  const missed = await missHarness.scene.executeDungeonScopeShot(attacker, survivor, 40, meta({
    hasScope: true,
    scopeDamageMult: 4,
    maxScopeStacks: 3
  }));
  assert.equal(missed.defeated, false);
  assert.equal(missHarness.scene.scopeState.getStacks('sniper'), 0);
});

test('BattleScene.applyRevengeSkillEffect stops after the victim is defeated', async () => {
  const source = makeDie('revenge', 'player', 2, 4);
  const target = makeDie('victim', 'enemy', 2, 2, 25);
  const harness = createHarness([source, target]);

  await harness.scene.applyRevengeSkillEffect(source, { hits: 3, damage: 20, range: 5, mode: 'Nearest' });

  assert.equal(harness.hitCounts.get('victim'), 2);
  assert.equal(harness.details.length, 2);
  assert.ok(harness.logs.some((line) => line.includes('unleashes Revenge')));
});

test('BattleScene moves rapid fire and timed projectile/attack buffs off Arena', async () => {
  const attacker = makeDie('rapid', 'player', 2, 4);
  const victim = makeDie('target', 'enemy', 2, 0, 1000);
  const harness = createHarness([attacker, victim]);
  harness.scene.findSkillTargetForArena = () => victim;

  await harness.scene.executeRapidFire(attacker, { hits: 2, damage: 20 }, { key: 'active-1' });
  assert.equal(harness.hitCounts.get('target'), 2);
  assert.deepEqual(harness.resets, ['rapid:active-1']);

  harness.scene.applyProjectileCountBuff(attacker, { projectileCountIncrease: 2, projectileCountTurns: 3 });
  assert.deepEqual(harness.scene.getTimedProjectileBuff('rapid'), { count: 3, turns: 3 });

  harness.scene.applyAttackCountBuff(attacker, { attackCountIncrease: 2, attackCountTurns: 3 });
  assert.deepEqual(harness.scene.getTimedAttackBuff('rapid'), { extra: 2, turns: 3 });
  assert.equal(harness.state.dice.find((die) => die.instanceId === 'rapid')?.attacksRemaining, 3);
});

test('BattleScene rapid fire re-selects a new target after a kill', async () => {
  const attacker = makeDie('rapid-retarget', 'player', 2, 4);
  const weak = makeDie('weak', 'enemy', 2, 2, 10);
  const backup = makeDie('backup', 'enemy', 2, 0, 1_000);
  const harness = createHarness([attacker, weak, backup]);
  harness.scene.findSkillTargetForArena = () => {
    const liveWeak = harness.state.dice.find((die) => die.instanceId === weak.instanceId);
    return liveWeak && !liveWeak.isDestroyed ? liveWeak : backup;
  };

  await harness.scene.executeRapidFire(attacker, { hits: 2, damage: 20 }, { key: 'slugfest' });

  assert.equal(harness.hitCounts.get('weak'), 1);
  assert.equal(harness.hitCounts.get('backup'), 1);
});

test('BattleScene applies shared active-skill damage scaling to rapid fire and Card Swarm', async () => {
  const attacker = makeDie('scaled', 'player', 2, 4);
  const victim = makeDie('scaled-target', 'enemy', 2, 0, 1000);
  const harness = createHarness([attacker, victim]);
  harness.setCardMultiplier(1.5);
  harness.setCombanityMultiplier(2);
  harness.setGiantHunterBonus(10);
  harness.scene.findSkillTargetForArena = () => victim;

  await harness.scene.executeRapidFire(attacker, { hits: 1, damage: 100 }, { key: 'slugfest' }, meta({}));
  await harness.scene.applyActiveSkillRemainingEffects(
    attacker,
    { cardSwarm: { hits: 1, damageRate: 1 } },
    { key: 'card-swarm', title: 'Card Swarm', manaNeeded: 0 },
    meta({})
  );

  assert.deepEqual(harness.damages, [310, 310]);
  assert.ok(harness.details.some((detail) => detail.includes('Slugfest hit scaled-target for 310 damage')));
  assert.ok(harness.details.some((detail) => detail.includes('Card Swarm hit scaled-target for 310')));
});

test('hook debug tracing names the trigger and lists its capability flags', () => {
  const logs: unknown[][] = [];
  const originalEnabled = DebugManager.isEnabled;
  const originalLog = DebugManager.log;
  const traceDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Passive', title: 'Splash Passive', description: '', modifiers: { hasSplash: true } }]
  };
  try {
    DebugManager.isEnabled = () => true;
    DebugManager.log = (...args: unknown[]) => { logs.push(args); };
    traceSkillTrigger('Passive', { hasLock: true, hasSplash: true }, { die: 'a-1' }, { definition: traceDefinition, type: 'Passive', index: 0 });
    traceSkillTrigger('CombatStart', { transformFlags: [], targetingMode: 'Nearest' });
    const multiKillDefinition: DiceDefinition = {
      ...definition,
      skills: [
        { type: 'OnKill', title: 'First Kill', description: '' },
        { type: 'OnKill', title: 'Second Kill', description: '' }
      ]
    };
    traceSkillTrigger('OnKill', { transformFlags: [], targetingMode: 'Nearest' }, { die: 'b-1' }, { definition: multiKillDefinition, type: 'OnKill' });
    const lockedKillDefinition: DiceDefinition = {
      ...definition,
      skills: [
        { type: 'OnKill', title: 'Available Kill', description: '' },
        { type: 'OnKill', title: 'Locked Kill', description: '', modifiers: { unlockAtClass: 5 } }
      ]
    };
    traceSkillTrigger('OnKill', { transformFlags: [], targetingMode: 'Nearest' }, { die: 'c-1' }, { definition: lockedKillDefinition, type: 'OnKill', classLevel: 1 });
  } finally {
    DebugManager.isEnabled = originalEnabled;
    DebugManager.log = originalLog;
  }
  assert.deepEqual(logs, [
    ['SkillTriggers', 'Passive: resolved', { die: 'a-1', trigger: 'Passive', skillIndex: 0, skillTitle: 'Splash Passive', enabledFlags: ['hasSplash', 'hasLock'] }],
    ['SkillTriggers', 'CombatStart: resolved', { trigger: 'CombatStart', enabledFlags: [] }],
    ['SkillTriggers', 'OnKill: resolved', { die: 'b-1', trigger: 'OnKill', skillIndices: [0, 1], skillTitles: ['First Kill', 'Second Kill'], enabledFlags: [] }],
    ['SkillTriggers', 'OnKill: resolved', { die: 'c-1', trigger: 'OnKill', skillIndex: 0, skillTitle: 'Available Kill', enabledFlags: [] }]
  ]);
});

test('every hasSkillX module reports only its own hook flag', () => {
  const logs: unknown[][] = [];
  const originalLog = DebugManager.log;
  type ModuleCase = {
    label: string;
    trace: (meta: DiceSkillRuntimeMeta | undefined, details?: Record<string, unknown>) => boolean;
    active: Record<string, unknown>;
  };
  const modules: Record<keyof SkillHookFlags, ModuleCase> = {
    hasSplash: { label: 'Splash', trace: traceSplashSkill, active: { hasSplash: true } },
    hasHeatwave: { label: 'Heatwave', trace: traceHeatwaveSkill, active: { hasHeatwave: true } },
    hasChain: { label: 'Chain', trace: traceChainSkill, active: { hasChain: true } },
    hasRevive: { label: 'Revive', trace: traceReviveSkill, active: { hasRevive: true } },
    hasMeteor: { label: 'Meteor', trace: traceMeteorSkill, active: { hasMeteor: true } },
    hasBeam: { label: 'Beam', trace: traceBeamSkill, active: { hasBeam: true } },
    hasPierce: { label: 'Pierce', trace: tracePierceSkill, active: { hasPierce: true } },
    hasHammer: { label: 'Judgment Hammer', trace: traceHammerSkill, active: { hasHammer: true } },
    hasLock: { label: 'Lock', trace: traceLockSkill, active: { hasLock: true } },
    hasScope: { label: 'Scope', trace: traceScopeSkill, active: { hasScope: true } },
    hasGrowth: { label: 'Growth', trace: traceGrowthSkill, active: { hasGrowth: true } },
    hasCardOrbit: { label: 'Card Swarm', trace: traceCardSwarmSkill, active: { hasCardOrbit: true, unleashCardOrbit: true } },
    hasPlague: { label: 'Plague', trace: tracePlagueSkill, active: { hasPlague: true } },
    hasNuclear: { label: 'Nuclear', trace: traceNuclearSkill, active: { hasNuclear: true } },
    hasRicochet: { label: 'Ricochet', trace: traceRicochetSkill, active: { hasRicochet: true } },
    hasRevenge: { label: 'Revenge', trace: traceRevengeSkill, active: { hasRevenge: true } },
    hasSummon: { label: 'Summon', trace: traceSummonSkill, active: { hasSummon: true } },
    hasBubble: { label: 'Bubble', trace: traceBubbleSkill, active: { hasBubble: true } },
    hasHolySword: { label: 'Holy Sword', trace: traceHolySwordSkill, active: { hasHolySword: true } }
  };
  assert.deepEqual(Object.keys(modules).sort(), [...SKILL_HOOK_FLAG_KEYS].sort(), 'every hook flag must have a module parity case');
  try {
    DebugManager.log = (...args: unknown[]) => { logs.push(args); };
    for (const [flag, module] of Object.entries(modules)) {
      assert.equal(module.trace(module.active as never, { test: flag }), true, `${module.label} should report ${flag}`);
      for (const otherFlag of SKILL_HOOK_FLAG_KEYS) {
        if (otherFlag === flag) continue;
        assert.equal(module.trace({ [otherFlag]: true } as never), false, `${module.label} must not activate on ${otherFlag}`);
      }
    }
    assert.equal(traceMeteorSkill({ hasMeteor: true, meteorCount: 0 } as never), false, 'zero meteors do not activate Meteor');
    assert.equal(traceCardSwarmSkill({ hasCardOrbit: true } as never), false, 'Card Swarm still needs its active unleash');
  } finally {
    DebugManager.log = originalLog;
  }
  assert.equal(logs.length, SKILL_HOOK_FLAG_KEYS.length);
  assert.deepEqual(logs.map((entry) => entry[1]), Object.values(modules).map((module) => `${module.label}: triggered`));
  assert.ok(logs.every((entry) => (entry[2] as Record<string, unknown>).enabled === true));
});

test('meteor activates from its flag and falls back to the die attack for damage', () => {
  const meta = { hasMeteor: true, transformFlags: [], targetingMode: 'Nearest' } as DiceSkillRuntimeMeta;
  const meteorDefinition: DiceDefinition = {
    ...definition,
    attack: 77,
    skills: [{ type: 'Active', title: 'Meteor', description: '', manaNeeded: 1, modifiers: { hasMeteor: true } }]
  };
  const plan = planMeteorStrike(meta, meteorDefinition);
  assert.equal(plan?.damage, 77);
  assert.equal(plan?.meteorCount, 1);
  assert.equal(planMeteorStrike({ ...meta, meteorCount: 0 }, meteorDefinition), undefined, 'zero meteors do not activate');

  const attacker = makeDie('meteor-caster', 'player', 1, 1);
  const target = makeDie('meteor-target', 'enemy', 1, 2);
  const result = executeActiveSkillEffects(attacker, meteorDefinition, 1, target, 10, { manaNeeded: 1 }, 1);
  assert.equal(result.meteorStrike?.damage, 77, 'the active path uses the die attack when meteor damage is absent');
  assert.equal(result.meteorStrike?.meteorCount, 1);
});

test('Meteor battle smoke: seven mana casts the base attack when meteorDamage is absent', async () => {
  const meteorDefinition = JSON.parse(
    readFileSync('public/gamedata/DiceDefinitions/Meteor.dice', 'utf8')
  ) as DiceDefinition;
  delete meteorDefinition.skills[0]!.modifiers!.meteorDamage;
  const attacker = makeDie('player-Meteor-1', 'player', 2, 4);
  attacker.typeId = 'Meteor';
  const target = makeDie('enemy-Target-1', 'enemy', 2, 2, 1000);
  target.maxHealth = 1000;
  target.attacksRemaining = 0;
  target.hasFinishedAttacking = true;
  const harness = createHarness([attacker, target]);
  Object.assign(harness.scene, {
    getDefinitionForInstance: () => meteorDefinition,
    getConditionedDefinitionForInstance: () => meteorDefinition,
    sys: { isActive: () => true },
    pickRandomOccupiedTile: () => ({ row: 2, col: 2, boardSide: 'enemy' }),
    animateMeteorImpact: () => undefined,
    spawnPools: () => undefined,
    renderPools: () => undefined,
    findSkillTargetForArena: () => target,
    resolveTauntForcedTarget: () => undefined,
    getDungeonScopeShotPlan: () => null,
    renderDice: () => undefined,
    renderEnemyDice: () => undefined,
    syncBerserkSfxState: () => undefined,
    updateCombatTimerUi: () => undefined,
    syncMusicEffects: () => undefined,
    delayCombatPaced: async () => true,
    resolveCombatWin: async () => true
  });
  const scene = harness.scene as unknown as BattleScene & {
    runCombatLoop: () => Promise<void>;
    activeManaByInstance: Map<string, Map<string, number>>;
    manaByInstance: Map<string, number>;
    manaFilledTurnBySlot: Map<string, number>;
    healingWaitByInstance: Set<string>;
    healingRetryReadyByInstance: Set<string>;
    getActiveMana: (instanceId: string, key: string) => number;
    selectChargedActiveSlot: (attacker: DiceInstanceState) => { key: string; title: string; manaNeeded: number; skillIndex?: number } | undefined;
  };
  scene.activeManaByInstance = new Map([[attacker.instanceId, new Map([['Meteor Strike:0', 6]])]]);
  scene.manaByInstance = new Map();
  scene.manaFilledTurnBySlot = new Map();
  scene.healingWaitByInstance = new Set();
  scene.healingRetryReadyByInstance = new Set();
  delete (scene as unknown as { getActiveMana?: unknown }).getActiveMana;
  delete (scene as unknown as { resetActiveMana?: unknown }).resetActiveMana;
  const executeMeteorStrike = scene.executeMeteorStrike.bind(scene);
  let meteorCasts = 0;
  scene.executeMeteorStrike = async (...args: Parameters<typeof executeMeteorStrike>) => {
    meteorCasts += 1;
    return executeMeteorStrike(...args);
  };
  const manaByKey = scene.activeManaByInstance.get(attacker.instanceId)!;
  assert.equal(scene.selectChargedActiveSlot(attacker), undefined, 'six mana does not select Meteor');
  manaByKey.set('Meteor Strike:0', 7);
  assert.equal(scene.selectChargedActiveSlot(attacker)?.key, 'Meteor Strike:0', 'the real selection path chooses Meteor at seven mana');

  const selectChargedActiveSlot = scene.selectChargedActiveSlot.bind(scene);
  let battleSelections = 0;
  scene.selectChargedActiveSlot = (candidate) => {
    battleSelections += 1;
    return selectChargedActiveSlot(candidate);
  };
  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = (() => undefined) as typeof AudioManager.playSfx;
  try {
    await scene.runCombatLoop();
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }

  assert.ok(battleSelections >= 1, 'the battle loop runs the real charged-active selection');
  assert.equal(meteorCasts, 1, 'the real battle loop casts Meteor Strike once');
  assert.equal(scene.getActiveMana(attacker.instanceId, 'Meteor Strike:0'), 0, 'the cast spends all seven mana');
  assert.equal(target.currentHealth, 980, 'the cast falls back to the Meteor base attack');
  assert.equal(
    harness.scene.gameState.dice.find((die) => die.instanceId === attacker.instanceId)?.attacksRemaining,
    0,
    'the battle consumes the attack'
  );
  assert.ok(
    harness.details.some((detail) => detail.includes('Meteor hit enemy-Target-1 for 20')),
    'the battle detail reports the fallback hit'
  );
  assert.ok(
    harness.logs.some((line) => line.includes('Meteor') && line.includes('20 total damage')),
    'the battle log reports the fallback hit'
  );
});

test('buff debug tracing records rapid fire and timed increases', async () => {
  const logs: unknown[][] = [];
  const originalEnabled = DebugManager.isEnabled;
  const originalLog = DebugManager.log;
  try {
    DebugManager.isEnabled = () => true;
    DebugManager.log = (...args: unknown[]) => { logs.push(args); };
    const attacker = makeDie('debug-buffer', 'player', 2, 4);
    const victim = makeDie('debug-target', 'enemy', 2, 0, 1000);
    const harness = createHarness([attacker, victim]);
    harness.scene.applyProjectileCountBuff(attacker, { projectileCountIncrease: 2, projectileCountTurns: 3 });
    harness.scene.applyAttackCountBuff(attacker, { attackCountIncrease: 1, attackCountTurns: 2 });
    harness.scene.findSkillTargetForArena = () => victim;
    await harness.scene.executeRapidFire(attacker, { hits: 2, damage: 10 }, { key: 'slot' });
  } finally {
    DebugManager.isEnabled = originalEnabled;
    DebugManager.log = originalLog;
  }
  assert.deepEqual(logs, [
    ['Buffs', 'Projectile count increased', { instanceId: 'debug-buffer', count: 3, turns: 3 }],
    ['Buffs', 'Attack count increased', { instanceId: 'debug-buffer', extra: 1, turns: 2 }],
    ['ActiveSkill', 'Active skill direct damage resolved', {
      source: 'debug-buffer', target: 'debug-target', baseDamage: 10,
      adjustedSkillDamage: 10, dealt: 10, absorbed: 0, critical: false, defeated: false
    }],
    ['ActiveSkill', 'Active skill direct damage resolved', {
      source: 'debug-buffer', target: 'debug-target', baseDamage: 10,
      adjustedSkillDamage: 10, dealt: 10, absorbed: 0, critical: false, defeated: false
    }],
    ['Buffs', 'Rapid fire resolved', { instanceId: 'debug-buffer', hits: 2, damage: 20, defeated: 0 }]
  ]);
});

test('BattleScene active skills resolve rapid fire and timed buffs', async (t) => {
  const globalWithWindow = globalThis as { window?: unknown };
  const previousWindow = globalWithWindow.window;
  t.after(() => {
    if (previousWindow === undefined) delete globalWithWindow.window;
    else globalWithWindow.window = previousWindow;
  });
  globalWithWindow.window = {
    TextEncoder,
    TextDecoder,
    location: { protocol: 'http:', host: 'localhost' },
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  };
  const attacker = makeDie('caster', 'player', 2, 4);
  const victim = makeDie('victim', 'enemy', 2, 0, 1000);
  const harness = createHarness([attacker, victim]);
  harness.scene.applyNuclearStrike = async () => undefined;
  harness.scene.applySkillLocks = () => false;
  harness.scene.sys = { isActive: () => true } as never;

  const activeDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Active', title: 'Slugfest', manaNeeded: 8, description: '', modifiers: { rapidFireCount: 8, skillDamage: 40 } }]
  };
  const buffDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Active', title: 'Gale Tempo', manaNeeded: 5, description: '', modifiers: { projectileCountIncrease: 2, attackCountIncrease: 1, skillDuration: 2 } }]
  };
  const activeSlot = { key: 'slot-1', title: 'Slugfest', manaNeeded: 8, skillIndex: 0 };
  let currentDefinition = activeDefinition;
  let currentMana = 8;
  harness.scene.getDefinitionForInstance = () => currentDefinition;
  harness.scene.getConditionedDefinitionForInstance = () => currentDefinition;
  harness.scene.getActiveMana = () => currentMana;
  harness.scene.isActiveManaEligibleThisTurn = () => true;
  harness.scene.findSkillTargetForArena = () => victim;

  const rapidResult = executeActiveSkillEffects(attacker, activeDefinition, 1, victim, currentMana, activeSlot, 1);
  assert.equal(rapidResult.rapidFire?.hits, 8);
  assert.equal(rapidResult.rapidFire?.damage, 40);
  harness.activeMana.set('caster', 8);
  await harness.scene.applyActiveSkillEffects(attacker, victim, activeSlot);
  assert.equal(harness.hitCounts.get('victim'), 8);
  assert.equal(victim.currentHealth, 680);
  assert.equal(harness.activeMana.get('caster'), 0);
  assert.deepEqual(harness.resets, ['caster:slot-1']);

  currentDefinition = buffDefinition;
  currentMana = 10;
  harness.activeMana.set('caster', 10);
  const buffSlot = { key: 'slot-2', title: 'Gale Tempo', manaNeeded: 5, skillIndex: 0 };
  const buffResult = executeActiveSkillEffects(attacker, buffDefinition, 1, victim, currentMana, buffSlot, 1);
  assert.deepEqual(
    [buffResult.projectileCountIncrease, buffResult.projectileCountTurns, buffResult.attackCountIncrease, buffResult.attackCountTurns],
    [2, 2, 1, 2]
  );
  await harness.scene.applyActiveSkillEffects(attacker, victim, buffSlot);
  assert.deepEqual(harness.scene.getTimedProjectileBuff('caster'), { count: 3, turns: 2 });
  assert.deepEqual(harness.scene.getTimedAttackBuff('caster'), { extra: 1, turns: 2 });
  assert.equal(harness.state.dice.find((die) => die.instanceId === 'caster')?.attacksRemaining, 2);
  assert.deepEqual(harness.resets, ['caster:slot-1', 'caster:slot-2']);

  const capturedBuffs = harness.scene.getTimedBuffCarryover('caster');
  assert.deepEqual(capturedBuffs, {
    attackCountBuff: { extra: 1, turns: 2 },
    projectileCountBuff: { count: 3, turns: 2 }
  });
  harness.scene.clearTimedBuffs();
  harness.scene.restoreTimedBuffs('caster', capturedBuffs.attackCountBuff, capturedBuffs.projectileCountBuff);
  assert.deepEqual(harness.scene.getTimedBuffCarryover('caster'), {
    attackCountBuff: { extra: 1, turns: 2 },
    projectileCountBuff: { count: 3, turns: 2 }
  });
});

test('active skill lookup keeps its original index when phase hooks precede it', () => {
  const activeDefinition: DiceDefinition = {
    ...definition,
    skills: [
      { type: 'CombatStart', title: 'Opening Burst', description: '', modifiers: { rapidFireIncrease: 5 } },
      { type: 'Passive', title: 'Rapid Chamber', description: '', modifiers: { rapidFireIncrease: 1 } },
      {
        type: 'Active',
        title: 'Slugfest',
        description: '',
        modifiers: { rapidFireCount: 3, rapidFireIncrease: 2, skillTargeting: 'Furthest' }
      },
      { type: 'Active', title: 'Other Volley', description: '', modifiers: { rapidFireIncrease: 9 } }
    ]
  };

  const meta = getRuntimeSkillMeta(activeDefinition, 2);

  assert.equal(meta.rapidFireCount, 3);
  assert.equal(meta.rapidFireIncrease, 3, 'selected Active plus Passive only; phase and unselected Actives are excluded');
  assert.equal(meta.activeSkillTargeting, 'Furthest');
});

test('getRapidFireIncrease ignores skills locked at the current class level', () => {
  const sword = makeDie('locked-sword', 'player', 2, 4);
  const harness = createHarness([sword]);
  const lockedDefinition: DiceDefinition = {
    ...definition,
    skills: [{
      type: 'Passive',
      title: 'Locked Chamber',
      description: '',
      modifiers: { rapidFireIncrease: 2, unlockAtClass: 5 }
    }]
  };
  Object.assign(harness.scene, {
    getDefinitionForInstance: () => lockedDefinition,
    getConditionedDefinitionForInstance: () => lockedDefinition,
    instanceClassLevels: new Map([[sword.instanceId, 1]])
  });
  const rapidFire = (harness.scene as unknown as {
    getRapidFireIncrease: (die: DiceInstanceState) => number;
  }).getRapidFireIncrease.bind(harness.scene);

  assert.equal(rapidFire(sword), 0);
  (harness.scene as unknown as { instanceClassLevels: Map<string, number> }).instanceClassLevels.set(sword.instanceId, 5);
  assert.equal(rapidFire(sword), 2);
});

test('active rapid fire excludes locked increases and keeps range-threshold increases', () => {
  const attacker = makeDie('locked-count-caster', 'player', 2, 4);
  const definitionWithLockedIncrease: DiceDefinition = {
    ...definition,
    skills: [
      { type: 'CombatStart', title: 'Opening Burst', description: '', modifiers: { rapidFireIncrease: 5 } },
      { type: 'Passive', title: 'Locked Chamber', description: '', modifiers: { rapidFireIncrease: 2, unlockAtClass: 5 } },
      { type: 'Passive', title: 'Threshold Chamber', description: '', modifiers: { rapidFireIncrease: 1, skillRangeThreshold: 1 } },
      { type: 'Active', title: 'Slugfest', description: '', manaNeeded: 1, modifiers: { rapidFireCount: 3, skillDamage: 10 } }
    ]
  };

  const result = executeActiveSkillEffects(
    attacker,
    definitionWithLockedIncrease,
    1,
    makeDie('locked-count-target', 'enemy', 2, 0),
    1,
    { key: 'slugfest', title: 'Slugfest', manaNeeded: 1, skillIndex: 3 },
    1
  );

  assert.equal(result.rapidFire?.hits, 4, '3 base shots plus the unlocked threshold increase; the locked +2 is ignored');
});

test('rapidFireCount is raised only by rapidFireIncrease', () => {
  const attacker = makeDie('count-caster', 'player', 2, 4);
  const definitionWithRapidFire: DiceDefinition = {
    ...definition,
    skills: [
      { type: 'Passive', title: 'Rapid Chamber', description: '', modifiers: { rapidFireIncrease: 2 } },
      {
        type: 'Active',
        title: 'Slugfest',
        description: '',
        manaNeeded: 1,
        modifiers: { rapidFireCount: 3, skillDamage: 10, projectileCountIncrease: 9, attackCountIncrease: 9 }
      }
    ]
  };

  const result = executeActiveSkillEffects(
    attacker,
    definitionWithRapidFire,
    1,
    makeDie('count-target', 'enemy', 2, 0),
    1,
    { key: 'slugfest', title: 'Slugfest', manaNeeded: 1, skillIndex: 1 },
    1
  );

  assert.equal('rapidFireCount' in result, false);
  assert.equal(result.projectileCountIncrease, undefined);
  assert.equal(result.attackCountIncrease, undefined);
  assert.equal(result.rapidFire?.hits, 5, '3 base shots plus 2 rapidFireIncrease shots');
});

test('BattleScene owns rapid-fire and timed-buff resolution order', async () => {
  const rapidAttacker = makeDie('rapid-caster', 'player', 2, 4);
  const rapidVictim = makeDie('rapid-victim', 'enemy', 2, 0, 1000);
  const rapidHarness = createHarness([rapidAttacker, rapidVictim]);
  rapidHarness.scene.findSkillTargetForArena = () => rapidVictim;
  const rapidCompleted = await rapidHarness.scene.resolveActiveSkillCombatResolution(
    rapidAttacker,
    { rapidFire: { hits: 2, damage: 10 }, projectileCountIncrease: 2, attackCountIncrease: 1 },
    { key: 'rapid-slot', title: 'Rapid', manaNeeded: 1 },
    meta({})
  );
  assert.equal(rapidCompleted, false);
  assert.equal(rapidHarness.hitCounts.get('rapid-victim'), 2);
  assert.equal(rapidHarness.scene.getTimedProjectileBuff('rapid-caster'), undefined);
  assert.equal(rapidHarness.scene.getTimedAttackBuff('rapid-caster'), undefined);
  assert.deepEqual(rapidHarness.resets, ['rapid-caster:rapid-slot']);

  const buffAttacker = makeDie('buff-caster', 'player', 2, 4);
  const buffHarness = createHarness([buffAttacker]);
  const buffCompleted = await buffHarness.scene.resolveActiveSkillCombatResolution(
    buffAttacker,
    { projectileCountIncrease: 2, projectileCountTurns: 2, attackCountIncrease: 1, attackCountTurns: 2 },
    { key: 'buff-slot', title: 'Buff', manaNeeded: 1 },
    meta({})
  );
  assert.equal(buffCompleted, true);
  assert.deepEqual(buffHarness.scene.getTimedProjectileBuff('buff-caster'), { count: 3, turns: 2 });
  assert.deepEqual(buffHarness.scene.getTimedAttackBuff('buff-caster'), { extra: 1, turns: 2 });

  const stoppedAttacker = makeDie('stopped-caster', 'player', 2, 4);
  const stoppedVictim = makeDie('stopped-victim', 'enemy', 2, 0, 100);
  const stoppedHarness = createHarness([stoppedAttacker, stoppedVictim]);
  const stoppedCompleted = await stoppedHarness.scene.resolveActiveSkillCombatResolution(
    stoppedAttacker,
    { cardSwarm: { hits: 2, damageRate: 0.1 }, projectileCountIncrease: 2, projectileCountTurns: 2 },
    { key: 'stopped-slot', title: 'Swarm', manaNeeded: 1 },
    meta({})
  );
  assert.equal(stoppedCompleted, false);
  assert.equal(stoppedVictim.currentHealth, 80);
  assert.equal(stoppedHarness.scene.getTimedProjectileBuff('stopped-caster'), undefined);
  assert.deepEqual(stoppedHarness.resets, ['stopped-caster:stopped-slot']);
});

test('BattleScene resolves moved active direct-damage and bonus-attack branches', async () => {
  const attacker = makeDie('remaining-caster', 'player', 2, 4);
  const victim = makeDie('remaining-victim', 'enemy', 2, 0, 100);
  const harness = createHarness([attacker, victim]);
  const result = {
    directDamage: { target: victim, damage: 30 }
  } as Parameters<BattleScene['applyActiveSkillRemainingEffects']>[1];
  await harness.scene.applyActiveSkillRemainingEffects(
    attacker,
    result,
    { key: 'remaining-slot', title: 'Test Strike', manaNeeded: 1, skillIndex: 0 },
    meta({})
  );
  assert.equal(victim.currentHealth, 70);
  assert.ok(harness.details.some((detail) => detail.includes('Active hit remaining-victim for 30')));

  const bonusResult = { bonusAttacks: 2 } as Parameters<BattleScene['applyActiveSkillRemainingEffects']>[1];
  await harness.scene.applyActiveSkillRemainingEffects(
    attacker,
    bonusResult,
    { key: 'remaining-slot', title: 'Test Strike', manaNeeded: 1, skillIndex: 0 },
    meta({})
  );
  assert.equal(harness.state.dice.find((die) => die.instanceId === attacker.instanceId)?.attacksRemaining, 3);
});

test('Timed buffs survive a dungeon carryover round trip and decay', () => {
  const carryover = normalizeDungeonCarryover({
    turn: 4,
    dice: [{
      instanceId: 'player-Growth-carry',
      typeId: 'Growth',
      classLevel: 7,
      currentHealth: 200,
      maxHealth: 400,
      isDestroyed: false,
      mana: 2,
      activeMana: [],
      statuses: {},
      attackCountEffectSeen: { positive: true },
      attackCountBuff: { extra: 2, turns: 2 },
      projectileCountBuff: { count: 3, turns: 3 },
      reviveCount: 0,
      soulCount: 0,
      scopeStacks: 0
    }]
  });
  assert.ok(carryover);
  const saved = carryover.dice[0]!;
  const scene = Object.create(BattleScene.prototype) as BattleScene & { timedBuffs: BattleTimedBuffState };
  scene.timedBuffs = new BattleTimedBuffState();
  scene.restoreTimedBuffCarryover(saved.instanceId, saved);
  assert.deepEqual(scene.getTimedAttackBuff(saved.instanceId), { extra: 2, turns: 2 });
  assert.deepEqual(scene.getTimedProjectileBuff(saved.instanceId), { count: 3, turns: 3 });
  assert.deepEqual(scene.getTimedBuffCarryover(saved.instanceId), {
    attackCountBuff: { extra: 2, turns: 2 },
    projectileCountBuff: { count: 3, turns: 3 }
  });

  scene.decayTimedBuffs();
  assert.deepEqual(scene.getTimedAttackBuff(saved.instanceId), { extra: 2, turns: 1 });
  assert.deepEqual(scene.getTimedProjectileBuff(saved.instanceId), { count: 3, turns: 2 });
  scene.decayTimedBuffs();
  assert.equal(scene.getTimedAttackBuff(saved.instanceId), undefined);
  assert.deepEqual(scene.getTimedProjectileBuff(saved.instanceId), { count: 3, turns: 1 });
  assert.deepEqual(scene.getTimedBuffCarryover(saved.instanceId), {
    projectileCountBuff: { count: 3, turns: 1 }
  });
});

test('SoulState resolves conjured and death-form captures without leaking permanent forms', () => {
  const defeated = makeDie('fallen-ally', 'player', 0, 0);
  const conjurer = makeDie('soul', 'player', 1, 1);
  const death = makeDie('death', 'player', 2, 2);
  const permanentDeath = makeDie('death-permanent', 'player', 3, 3);
  const timedDeath = makeDie('death-timed', 'player', 4, 4);
  const enemyConjurer = makeDie('enemy-soul', 'enemy', 0, 4);
  const counts = new Map([['death', 1], ['death-timed', 1]]);
  const metas = new Map<string, DiceSkillRuntimeMeta>([
    ['soul', meta({ canConjureSouls: true, conjureType: 'ally', noMaxSouls: true, soulBoostPercent: 0.2 })],
    ['enemy-soul', meta({ canConjureSouls: true, conjureType: 'ally' })],
    ['death', meta({ canConjureSouls: true, conjureType: 'both', transformSoulCount: 2 })],
    ['death-permanent', meta({ canConjureSouls: true, conjureType: 'both', transformSoulCount: 2 })],
    ['death-timed', meta({ canConjureSouls: true, conjureType: 'both', transformSoulCount: 2 })]
  ]);
  const captures = resolveSoulCaptures(defeated, [conjurer, death, permanentDeath, timedDeath, enemyConjurer], {
    getConjuredMeta: (die) => metas.get(die.instanceId),
    getDeathFormMeta: (die) => metas.get(die.instanceId),
    getSoulCount: (die) => counts.get(die.instanceId) ?? 0,
    hasTransform: (instanceId) => instanceId === 'death-permanent' || instanceId === 'death-timed',
    isTimedTransform: (instanceId) => instanceId === 'death-timed'
  });

  assert.deepEqual(
    captures.map((capture) => [capture.source.instanceId, capture.form, capture.souls, capture.soulCapReached]),
    [
      ['soul', 'conjured', 1, false],
      ['death', 'death-form', 2, true],
      ['death-timed', 'death-form', 2, true]
    ]
  );
  assert.equal(captures[0]?.kind, 'ally');
  assert.equal(captures[0]?.meta.soulBoostPercent, 0.2);
  assert.equal(captures[1]?.cap, 2);
  assert.equal(getSoulCaptureCap(meta({ transformSoulCount: 3, maxSouls: 2 })), 3);
  assert.equal(getSoulCaptureCap(meta({ transformSoulCount: 2.7 })), 2);
  assert.equal(getSoulCaptureCap(meta({ transformSoulCount: 0 })), 1);
  assert.equal(getSoulCaptureCap(meta({})), 2);
  const hybrid = makeDie('hybrid', 'player', 5, 5);
  const hybridCaptures = resolveSoulCaptures(defeated, [hybrid], {
    getConjuredMeta: () => meta({ canConjureSouls: true, conjureType: 'ally' }),
    getDeathFormMeta: () => meta({ canConjureSouls: true, conjureType: 'ally', transformSoulCount: 1 }),
    getSoulCount: () => 0,
    hasTransform: () => false,
    isTimedTransform: () => false
  });
  assert.deepEqual(hybridCaptures.map((capture) => capture.form), ['conjured']);
  assert.equal(canConjureSoulFromDefeat(conjurer, meta({ canConjureSouls: true, conjureType: 'enemy' }), defeated), false);
  assert.equal(
    canConjureSoulFromDefeat(conjurer, meta({ canConjureSouls: true, conjureType: 'both' }), makeDie('foe', 'enemy', 0, 1)),
    true
  );
});

test('BattleScene owns soul capture, stat growth, death-form caps, and carryover counters', () => {
  const soulDefinition: DiceDefinition = {
    ...definition,
    attack: 10,
    health: 100,
    skills: [{ type: 'Passive', title: 'Soul Harvest', description: '', modifiers: { canConjureSouls: true, conjureType: 'ally', noMaxSouls: true, soulBoostPercent: 0.2 } }]
  };
  const deathDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Passive', title: 'Death Incarnate', description: '', modifiers: { canConjureSouls: true, conjureType: 'ally', transformSoulCount: 1 } }]
  };
  const soul = makeDie('soul', 'player', 1, 1);
  soul.attack = 10;
  soul.currentHealth = 60;
  const death = makeDie('death', 'player', 2, 2);
  const fallen = makeDie('fallen', 'player', 3, 3);
  fallen.isDestroyed = true;
  const harness = createHarness([soul, death, fallen]);
  harness.scene.getDefinitionForInstance = (die) => die.instanceId === 'soul'
    ? soulDefinition
    : die.instanceId === 'death' ? deathDefinition : definition;
  harness.scene.getBaseDefinitionForInstance = harness.scene.getDefinitionForInstance;

  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = (() => undefined) as typeof AudioManager.playSfx;
  try {
    harness.scene.applySoulCapture(fallen);
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }

  const soulMeta = getRuntimeSkillMeta(soulDefinition);
  assert.equal(harness.scene.getSoulCount(soul, soulMeta), 1);
  const boostedSoul = harness.state.dice.find((die) => die.instanceId === "soul")!;
  assert.equal(boostedSoul.attack, 12);
  assert.equal(boostedSoul.maxHealth, 120);
  assert.equal(boostedSoul.currentHealth, 80);
  assert.equal(harness.scene.instanceDefinitionOverrides.get('soul')?.attack, 12);
  assert.ok(harness.logs.some((line) => line.includes('soul captured ally soul from fallen')));
  assert.deepEqual(harness.soulCapTransforms, ['death']);

  const deathMeta = getRuntimeSkillMeta(deathDefinition);
  assert.equal(harness.scene.getSoulCount(death, deathMeta), 1);
  harness.scene.restoreSoulCount('soul', 3);
  assert.equal(harness.scene.getSoulCount(soul, soulMeta), 3);
  harness.scene.restoreSoulCount('death', 2);
  assert.equal(harness.scene.getSoulCount(death, deathMeta), 2);
  harness.scene.restoreSoulCount('soul', 2);
  harness.scene.refreshSoulBoostedStats('TestDie');
  const refreshedSoul = harness.state.dice.find((die) => die.instanceId === 'soul')!;
  assert.equal(harness.scene.instanceDefinitionOverrides.get('soul')?.attack, 14);
  assert.equal(refreshedSoul.maxHealth, 140);
  assert.equal(refreshedSoul.currentHealth, 100);
  harness.scene.clearSouls();
  assert.equal(harness.scene.getSoulCount(soul, soulMeta), 0);
});

test('BattleState resolves hit-all scopes and BattleScene applies them to direct damage', async () => {
  assert.equal(resolveHitScope({}), 'single');
  assert.equal(resolveHitScope({ hitsAllFoes: true }), 'all-foes');
  assert.equal(resolveHitScope({ hitsAllFoes: true, hitsAllAllies: true }), 'all-foes');
  assert.equal(resolveHitScope({ hitsAllAllies: true }), 'all-allies');

  const attacker = makeDie('caster', 'player', 2, 4);
  const ally = makeDie('ally', 'player', 1, 4);
  const foeA = makeDie('foe-a', 'enemy', 2, 0, 200);
  const foeB = makeDie('foe-b', 'enemy', 1, 0, 200);
  const handFoe = makeDie('hand-foe', 'enemy', 0, 0, 100);
  handFoe.zone = 'hand';
  const destroyedFoe = makeDie('broken-foe', 'enemy', 3, 0, 0);
  destroyedFoe.isDestroyed = true;
  const dice = [attacker, ally, foeA, foeB, handFoe, destroyedFoe];

  assert.deepEqual(
    selectActiveSkillHitTargets(attacker, { hitsAllFoes: true, directDamage: { target: foeA } }, dice).map((die) => die.instanceId),
    ['foe-a', 'foe-b']
  );
  assert.deepEqual(
    selectActiveSkillHitTargets(attacker, { hitsAllAllies: true, directDamage: { target: attacker } }, dice).map((die) => die.instanceId),
    ['caster', 'ally']
  );

  const harness = createHarness([attacker, foeA, foeB]);
  await harness.scene.applyActiveSkillRemainingEffects(
    attacker,
    { directDamage: { target: foeA, damage: 25 }, hitsAllFoes: true },
    { key: 'rain-slot', title: 'Heavy Rain', manaNeeded: 1 },
    meta({})
  );
  assert.equal(foeA.currentHealth, 175);
  assert.equal(foeB.currentHealth, 175);
  assert.equal(harness.details.length, 2);
});

test('BattleStatusController owns the status trigger entry points', async () => {
  const source = makeDie('source', 'player', 2, 2);
  const target = makeDie('target', 'enemy', 2, 0);
  const state: MatchBattleState = { turn: 1, combatPhase: 'idle', reviveCounts: {}, dice: [source, target] };
  const applied: string[] = [];
  const controller = new BattleStatusController({
    getState: () => state,
    getDuration: (raw) => raw,
    getDamageMultiplier: () => 1,
    animate: () => undefined,
    onApplied: (_source, appliedTarget, effect, duration) => {
      applied.push(`${effect}:${appliedTarget.instanceId}:${duration}`);
    },
    onAttackDelta: () => undefined,
    onAttackCountLoss: () => undefined,
    resolveIgnitionDamage: () => 0,
    isBoss: () => false,
    runTick: async () => undefined
  });

  controller.apply([{ source, target, effect: 'stun', duration: 2 }]);
  assert.equal(controller.effects.getStunTurns('target'), 2);
  assert.equal(controller.consumeStunTurn('target'), true);
  assert.equal(controller.effects.getStunTurns('target'), 1);

  const secondTarget = makeDie('second-target', 'enemy', 1, 2);
  state.dice.push(secondTarget);
  controller.apply([{ source, target, effect: 'poison', duration: 2, damage: 5, allFoes: true }]);
  assert.equal(controller.effects.getPoisonSummary('target')?.damage, 5);
  assert.equal(controller.effects.getPoisonSummary('second-target')?.damage, 5);

  const ally = makeDie('ally', 'player', 1, 3);
  state.dice.push(ally);
  controller.apply([{ source, target: source, effect: 'slow', duration: 2, delta: -1, allAllies: true }]);
  assert.equal(controller.effects.getStatusStackCount('source', 'slow'), 1);
  assert.equal(controller.effects.getStatusStackCount('ally', 'slow'), 1);
  assert.equal(controller.effects.getStatusStackCount('target', 'slow'), 0, 'all-allies stays on the caster\'s side');

  controller.applyTauntEffects([source], () => [{ target, duration: 2 }]);
  assert.equal(controller.effects.getTaunt('target')?.sourceId, 'source');
  controller.decayRound();
  assert.equal(controller.effects.getTaunt('target')?.turns, 1);
  controller.clearTaunts();
  assert.equal(controller.effects.getTaunt('target'), undefined);

  assert.deepEqual(applied, ['stun:target:2', 'poison:target:2', 'poison:second-target:2', 'slow:source:2', 'slow:ally:2', 'taunt:target:2']);
  await controller.tickPoison();
  controller.clear();
  assert.deepEqual(controller.effects.getStatusEffects('target'), []);
});

test('BattleScene executes OnKill and OnDeath hooks through its own executors', async () => {
  const killer = makeDie('killer', 'player', 2, 4);
  const ally = makeDie('ally', 'player', 1, 4);
  const fallen = makeDie('fallen', 'enemy', 2, 0, 10);
  const harness = createHarness([killer, ally, fallen]);
  const onKillDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'OnKill', title: 'Kill Bonus', description: '', modifiers: { hasGrowth: true, growthDelta: 2 } }]
  };
  const onDeathDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'OnDeath', title: 'Parting Gift', description: '', modifiers: { hasGrowth: true, growthDelta: 3 } }]
  };

  harness.scene.getConditionedDefinitionForInstance = () => onKillDefinition;
  await harness.scene.applyOnKillSkillEffects(killer, fallen);
  assert.deepEqual(harness.skillGrowth, [{ instanceId: 'killer', growthDelta: 2 }]);
  assert.deepEqual(harness.skillHealingPhases, ['OnKill']);

  harness.scene.getConditionedDefinitionForInstance = () => onDeathDefinition;
  await harness.scene.applyOnDeathSkillEffects(ally, killer);
  assert.deepEqual(harness.skillGrowth, [
    { instanceId: 'killer', growthDelta: 2 },
    { instanceId: 'ally', growthDelta: 3 }
  ]);
  assert.deepEqual(harness.skillHealingPhases, ['OnKill', 'OnDeath']);
});

test('Poison active applies direct damage and queues a poison stack', async () => {
  const attacker = makeDie('poison', 'player', 2, 4);
  const target = makeDie('victim', 'enemy', 2, 2, 1000);
  const harness = createHarness([attacker, target]);
  const poisonDefinition: DiceDefinition = {
    ...definition,
    typeId: 'Poison',
    attack: 20,
    skills: [{
      type: 'Active',
      title: 'Toxic Mark',
      description: '',
      manaNeeded: 5,
      modifiers: { skillDamage: 25, statusDuration: 3, poisonDamage: 25, statusEffect: 'poison' }
    }]
  };
  harness.scene.getDefinitionForInstance = () => poisonDefinition;
  harness.scene.getConditionedDefinitionForInstance = () => poisonDefinition;
  const slot = { key: 'Toxic Mark:0', title: 'Toxic Mark', manaNeeded: 5, skillIndex: 0 };
  const result = executeActiveSkillEffects(attacker, poisonDefinition, 1, target, 5, slot, 1);
  assert.equal(result.directDamage?.damage, 25);
  assert.equal(result.statusApplications?.[0]?.effect, 'poison');
  assert.equal(result.statusApplications?.[0]?.damage, 25);
  assert.equal(result.statusApplications?.[0]?.duration, 3);

  const poisonMeta = getRuntimeSkillMetaForTrigger(poisonDefinition, 'Active');
  const assignmentsBefore = harness.stateAssignments;
  await harness.scene.resolveActiveSkillCombatResolution(attacker, result, slot, poisonMeta);
  assert.ok(harness.stateAssignments > assignmentsBefore, 'direct skill damage must commit the hit state');
  assert.equal(harness.scene.gameState.dice.find((die) => die.instanceId === 'victim')?.currentHealth, 975);
  assert.equal(target.currentHealth, 975);
  assert.deepEqual(harness.damages, [25]);
});

test('Arena teleport spear resolves through BattleScene and commits damage', async (t) => {
  const globalWithWindow = globalThis as { window?: unknown };
  const previousWindow = globalWithWindow.window;
  t.after(() => {
    if (previousWindow === undefined) delete globalWithWindow.window;
    else globalWithWindow.window = previousWindow;
  });
  globalWithWindow.window = {
    TextEncoder,
    TextDecoder,
    location: { protocol: 'http:', host: 'localhost' },
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  };
  const attacker = makeDie('caster', 'player', 2, 4);
  const target = makeDie('victim', 'enemy', 2, 2, 1000);
  const harness = createHarness([attacker, target]);
  const spearDefinition: DiceDefinition = {
    ...definition,
    attack: 20,
    skills: [{
      type: 'Active',
      title: 'Spear Throw',
      description: '',
      manaNeeded: 5,
      modifiers: { hasPierce: true, skillDamage: 25, pierceBehindDamage: 5, pierceBehindRange: 2 }
    }]
  };
  const slot = { key: 'Spear Throw:0', title: 'Spear Throw', manaNeeded: 5, skillIndex: 0 };
  harness.scene.getDefinitionForInstance = () => spearDefinition;
  harness.scene.getConditionedDefinitionForInstance = () => spearDefinition;
  harness.scene.getActiveMana = () => 5;
  harness.scene.isActiveManaEligibleThisTurn = () => true;
  harness.scene.sys = { isActive: () => true } as never;
  const battle = harness.scene as unknown as {
    getDefinitionForInstance: () => DiceDefinition;
    getActiveManaSlots: () => Array<typeof slot>;
    canActiveSlotFire: () => boolean;
    applyTeleportSkillEffect: (caster: DiceInstanceState, victim: DiceInstanceState, skillIndex: number) => Promise<void>;
  };
  battle.getDefinitionForInstance = () => spearDefinition;
  battle.getActiveManaSlots = () => [slot];
  battle.canActiveSlotFire = () => true;
  await battle.applyTeleportSkillEffect(attacker, target, 0);
  assert.equal(harness.scene.gameState.dice.find((die) => die.instanceId === 'victim')?.currentHealth, 975);
  assert.ok(harness.details.some((detail) => detail.includes('Spear hit') && detail.includes('25')));
});

const activeTestHarness = (modifiers: Record<string, unknown>, extraDice: DiceInstanceState[] = []) => {
  const attacker = makeDie('caster', 'player', 2, 4);
  const target = makeDie('victim', 'enemy', 2, 2, 1000);
  const harness = createHarness([attacker, target, ...extraDice]);
  const activeDefinition: DiceDefinition = {
    ...definition,
    attack: 20,
    skills: [{ type: 'Active', title: 'Test Active', description: '', manaNeeded: 5, modifiers }]
  };
  harness.scene.getDefinitionForInstance = () => activeDefinition;
  harness.scene.getConditionedDefinitionForInstance = () => activeDefinition;
  harness.scene.getActiveMana = () => 5;
  harness.scene.isActiveManaEligibleThisTurn = () => true;
  harness.scene.sys = { isActive: () => true } as never;
  const slot = { key: 'Test Active:0', title: 'Test Active', manaNeeded: 5, skillIndex: 0 };
  return { attacker, target, harness, slot };
};

test('BattleScene active orchestration dispatches transform and summon branches', async () => {
  const transformHarness = activeTestHarness({ transformToNextForm: true });
  let transformed = 0;
  transformHarness.harness.scene.transformToAlternateForm = () => { transformed += 1; };
  await transformHarness.harness.scene.applyActiveSkillEffects(transformHarness.attacker, transformHarness.target, transformHarness.slot);
  assert.equal(transformed, 1);
  assert.deepEqual(transformHarness.harness.resets, ['caster:Test Active:0']);

  const summonHarness = activeTestHarness({ summonType: 'Skeleton', summonCount: 1 });
  let summoned = 0;
  summonHarness.harness.scene.applySummonResult = () => { summoned += 1; return []; };
  await summonHarness.harness.scene.applyActiveSkillEffects(summonHarness.attacker, summonHarness.target, summonHarness.slot);
  assert.equal(summoned, 1);
  assert.deepEqual(summonHarness.harness.resets, ['caster:Test Active:0']);
});

test('BattleScene active orchestration resolves instakill, heal, shield and mana pause', async () => {
  const instakill = activeTestHarness({ instakill: true });
  await instakill.harness.scene.applyActiveSkillEffects(instakill.attacker, instakill.target, instakill.slot);
  assert.equal(instakill.harness.scene.gameState.dice.find((die) => die.instanceId === 'victim')?.isDestroyed, true);
  assert.ok(instakill.harness.details.some((detail) => detail.includes('instantly defeated')));

  const heal = activeTestHarness({ skillHealing: 10 });
  await heal.harness.scene.applyActiveSkillEffects(heal.attacker, heal.target, heal.slot);
  assert.deepEqual(heal.harness.skillHealingPhases, ['Active']);

  const shield = activeTestHarness({ shield: 10, statusDuration: 2 });
  const shields: number[] = [];
  shield.harness.scene.grantShield = (_target: DiceInstanceState, amount: number) => { shields.push(amount); };
  await shield.harness.scene.applyActiveSkillEffects(shield.attacker, shield.target, shield.slot);
  assert.deepEqual(shields, [10]);
  assert.equal(shield.harness.scene.shieldDurationTurnsByInstance.get('caster'), 2);

  const pause = activeTestHarness({ disableManaGain: true, skillDuration: 2 });
  const pauses: Array<[string, number]> = [];
  pause.harness.scene.setManaPausedTurns = (instanceId: string, turns: number) => { pauses.push([instanceId, turns]); };
  await pause.harness.scene.applyActiveSkillEffects(pause.attacker, pause.target, pause.slot);
  assert.deepEqual(pauses, [['caster', 2]]);
});

test('BattleScene active orchestration resolves splash and heatwave branches', async () => {
  const splashNeighbor = makeDie('splash-neighbor', 'enemy', 2, 1, 1000);
    const splash = activeTestHarness({ hasSplash: true, splashDamage: 10, skillDamage: 20 }, [splashNeighbor]);
  const splashEffects: string[] = [];
  splash.harness.scene.animateAreaSkillEffect = (kind: string) => { splashEffects.push(kind); };
  await splash.harness.scene.applyActiveSkillEffects(splash.attacker, splash.target, splash.slot);
  assert.equal(splash.harness.scene.gameState.dice.find((die) => die.instanceId === 'victim')?.currentHealth, 980);
  assert.equal(splash.harness.scene.gameState.dice.find((die) => die.instanceId === 'splash-neighbor')?.currentHealth, 990);
  assert.ok(splash.harness.details.some((detail) => detail.includes('Active splash hit') && detail.includes('10')));
  assert.deepEqual(splashEffects, ['splash']);

  const heatwaveAdjacent = makeDie('heatwave-adjacent', 'enemy', 2, 3, 1000);
  const heatwaveNeighbor = makeDie('heatwave-neighbor', 'enemy', 2, 1, 1000);
  const heatwave = activeTestHarness({ hasHeatwave: true, heatwaveDamage: 12, skillDamage: 20 }, [heatwaveAdjacent, heatwaveNeighbor]);
  let heatwaveFeedback = 0;
  const heatwaveEffects: string[] = [];
  heatwave.harness.scene.writeHeatwaveFeedback = () => { heatwaveFeedback += 1; };
  heatwave.harness.scene.animateAreaSkillEffect = (kind: string) => { heatwaveEffects.push(kind); };
  await heatwave.harness.scene.applyActiveSkillEffects(heatwave.attacker, heatwave.target, heatwave.slot);
  assert.equal(heatwave.harness.scene.gameState.dice.find((die) => die.instanceId === 'victim')?.currentHealth, 980);
  assert.equal(heatwave.harness.scene.gameState.dice.find((die) => die.instanceId === 'heatwave-adjacent')?.currentHealth, 988);
  assert.equal(heatwave.harness.scene.gameState.dice.find((die) => die.instanceId === 'heatwave-neighbor')?.currentHealth, 1000);
  assert.equal(heatwaveFeedback, 1);
  assert.deepEqual(heatwaveEffects, ['heatwave']);

});

test('BattleScene active Bubble applies a self grant through the active action path', async () => {
  const bubble = activeTestHarness({ hasBubble: true, bubbleCount: 1, maxBubbleStacks: 1, bubbleIsCastOnSelf: true });
  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = (() => undefined) as typeof AudioManager.playSfx;
  try {
    await bubble.harness.scene.applyActiveSkillEffects(bubble.attacker, bubble.target, bubble.slot);
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }

  assert.equal(bubble.harness.scene.gameState.dice.find((die) => die.instanceId === 'caster')?.bubbleStacks, 1);
});

test('a zero-count or zero-stack active Bubble is neither selected nor executed', async () => {
  const cases = [
    { hasBubble: true, bubbleCount: 0, maxBubbleStacks: 1 },
    { hasBubble: true, bubbleCount: 1, maxBubbleStacks: 0 }
  ];
  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = (() => undefined) as typeof AudioManager.playSfx;
  try {
    for (const modifiers of cases) {
      const bubble = activeTestHarness({ ...modifiers, bubbleIsCastOnSelf: true });
      await bubble.harness.scene.applyActiveSkillEffects(bubble.attacker, bubble.target, bubble.slot);
      assert.equal(bubble.harness.scene.getBubbleStacks(bubble.attacker.instanceId), 0);
      assert.deepEqual(bubble.harness.resets, []);
      assert.ok(!bubble.harness.details.some((detail) => detail.includes('Test Active')));

      const scene = bubble.harness.scene as unknown as {
        selectChargedActiveSlot: (attacker: DiceInstanceState) => { key: string } | undefined;
      };
      assert.equal(scene.selectChargedActiveSlot(bubble.attacker), undefined, 'real runtime metadata must not select an empty Bubble');
    }
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }
});

test('passive Bubble only marks its once key when a grant lands', () => {
  const source = makeDie('bubble-source', 'player', 2, 4);
  const run = (modifiers: Record<string, unknown>, grant: () => { stacks: number; maxStacks: number; gained: number; critChance: number; critDamage: number } | undefined) => {
    const marked: string[] = [];
    let applied = 0;
    const module = new BubbleSkillModule({
      state: { getStacks: () => 0, hasGranted: () => false, markGranted: () => undefined, grant },
      selectionFor: () => ({ candidates: [{ die: source, distance: 0 }], select: () => source, getStacks: () => 0 }),
      onGrant: () => undefined,
      onApplied: () => { applied += 1; },
      contextFor: () => ({ meta: meta(modifiers), onceKey: 'bubble-once' }),
      markOnce: (key) => marked.push(key)
    });
    module.grantPassiveAtCombatStart([source]);
    return { marked, applied };
  };

  assert.deepEqual(run({ hasBubble: true, bubbleCount: 0, maxBubbleStacks: 1 }, () => undefined), { marked: [], applied: 0 });
  assert.deepEqual(
    run({ hasBubble: true, bubbleCount: 1, maxBubbleStacks: 1 }, () => ({ stacks: 1, maxStacks: 1, gained: 1, critChance: 0, critDamage: 0 })),
    { marked: ['bubble-once'], applied: 1 }
  );
});

test('a zero-count meteor is neither selected nor executed as an active skill', async () => {
  const attacker = makeDie('caster', 'player', 2, 4);
  const harness = createHarness([attacker]);
  const scene = harness.scene as unknown as {
    getActiveManaSlots: () => Array<{ key: string; title: string; manaNeeded: number; skillIndex?: number }>;
    getActiveMana: () => number;
    getActiveSkillMetaForSlot: () => DiceSkillRuntimeMeta;
    canActiveSlotFire: () => boolean;
    selectChargedActiveSlot: (attacker: DiceInstanceState) => { key: string } | undefined;
  };
  scene.getActiveManaSlots = () => [{ key: 'Bomb:0', title: 'Bomb', manaNeeded: 1, skillIndex: 0 }];
  scene.getActiveMana = () => 1;
  scene.canActiveSlotFire = () => true;
  scene.getActiveSkillMetaForSlot = () => meta({ hasMeteor: true, meteorCount: 0 });
  assert.equal(scene.selectChargedActiveSlot(attacker), undefined, 'a zero-count meteor must not fall back to a generic active cast');

  scene.getActiveSkillMetaForSlot = () => meta({ hasMeteor: true });
  assert.equal(scene.selectChargedActiveSlot(attacker)?.key, 'Bomb:0');

  const execution = activeTestHarness({ hasMeteor: true, meteorCount: 0 });
  let impacts = 0;
  execution.harness.scene.pickRandomOccupiedTile = () => ({ row: 2, col: 2, boardSide: 'enemy' } as const);
  execution.harness.scene.animateMeteorImpact = () => { impacts += 1; };
  await execution.harness.scene.applyActiveSkillEffects(execution.attacker, execution.target, execution.slot);
  assert.equal(execution.harness.scene.gameState.dice.find((die) => die.instanceId === 'victim')?.currentHealth, 1000);
  assert.equal(impacts, 0);
  assert.deepEqual(execution.harness.resets, []);
});

test('BattleScene active orchestration resolves chain and meteor branches', async () => {
  const chained = makeDie('chained', 'enemy', 2, 1, 1000);
  const chain = activeTestHarness({ hasChain: true, chainDamage: 15 }, [chained]);
  let chainLinks = 0;
  let chainSequences = 0;
  chain.harness.scene.getChainNext = () => chained;
  chain.harness.scene.getChainSequence = () => { chainSequences += 1; return [chained]; };
  chain.harness.scene.animateChainLink = () => { chainLinks += 1; };
  await chain.harness.scene.applyActiveSkillEffects(chain.attacker, chain.target, chain.slot);
  assert.equal(chain.harness.scene.gameState.dice.find((die) => die.instanceId === 'chained')?.currentHealth, 985);
  assert.ok(chain.harness.details.some((detail) => detail.includes('Chain hit') && detail.includes('15')));
  assert.equal(chainLinks, 1);
  assert.equal(chainSequences, 1);

  const meteor = activeTestHarness({ hasMeteor: true, meteorDamage: 40, meteorCount: 1 });
  let impacts = 0;
  let poolSpawns = 0;
  let poolRenders = 0;
  meteor.harness.scene.pickRandomOccupiedTile = () => ({ row: 2, col: 2, boardSide: 'enemy' } as const);
  meteor.harness.scene.animateMeteorImpact = () => { impacts += 1; };
  meteor.harness.scene.spawnPools = () => { poolSpawns += 1; };
  meteor.harness.scene.renderPools = () => { poolRenders += 1; };
  await meteor.harness.scene.applyActiveSkillEffects(meteor.attacker, meteor.target, meteor.slot);
  assert.equal(meteor.harness.scene.gameState.dice.find((die) => die.instanceId === 'victim')?.currentHealth, 960);
  assert.ok(meteor.harness.details.some((detail) => detail.includes('Meteor hit') && detail.includes('40')));
  assert.ok(meteor.harness.logs.some((line) => line.includes('meteor scorches')));
  assert.equal(impacts, 1);
  assert.equal(poolSpawns, 1);
  assert.equal(poolRenders, 1);

  const fallbackMeteor = activeTestHarness({ hasMeteor: true });
  fallbackMeteor.harness.scene.pickRandomOccupiedTile = () => ({ row: 2, col: 2, boardSide: 'enemy' } as const);
  await fallbackMeteor.harness.scene.applyActiveSkillEffects(fallbackMeteor.attacker, fallbackMeteor.target, fallbackMeteor.slot);
  assert.equal(fallbackMeteor.harness.scene.gameState.dice.find((die) => die.instanceId === 'victim')?.currentHealth, 980);
  assert.ok(fallbackMeteor.harness.details.some((detail) => detail.includes('Meteor hit') && detail.includes('20')));
});

test('damage feedback places shield absorption after the damage label', () => {
  assert.equal(formatDamageAmount({ dealt: 25, absorbed: 5 }), '25');
  assert.equal(formatDamageFeedback({ dealt: 25, absorbed: 5 }), '25 damage (5 absorbed by shield)');
});

test('BattleScene.applyActiveSkillDirectDamage commits the hit state for its caller', () => {
  const attacker = makeDie('attacker', 'player', 2, 4);
  const target = makeDie('victim', 'enemy', 2, 2, 1000);
  const harness = createHarness([attacker, target]);
  harness.scene.getDefinitionForInstance = () => ({ ...definition, attack: 20 });
  const assignmentsBefore = harness.stateAssignments;
  const hit = harness.scene.applyActiveSkillDirectDamage(attacker, target, 25, meta({}));
  assert.equal(hit.dealt, 25);
  assert.ok(harness.stateAssignments > assignmentsBefore, 'active direct damage must commit the hit state itself');
  assert.equal(harness.scene.gameState.dice.find((die) => die.instanceId === 'victim')?.currentHealth, 975);
});

test('BattleScene runs CombatStart, Passive, OnTransformed and CombatEnd executors', async () => {
  const attacker = makeDie('attacker', 'player', 2, 4);
  const ally = makeDie('ally', 'player', 1, 4);
  const target = makeDie('target', 'enemy', 2, 2);
  const harness = createHarness([attacker, ally, target]);
  const skillDefinition = (type: 'CombatStart' | 'Passive' | 'OnTransformed' | 'CombatEnd'): DiceDefinition => ({
    ...definition,
    skills: [{ type, title: `${type} Growth`, description: '', modifiers: { hasGrowth: true, growthDelta: 2 } }]
  });

  const attackerGrowth = () => harness.skillGrowth.filter((entry) => entry.instanceId === 'attacker' && entry.growthDelta === 2).length;

  harness.scene.getConditionedDefinitionForInstance = () => skillDefinition('CombatStart');
  await (harness.scene as unknown as { applyCombatStartSkillEffects(): Promise<void> }).applyCombatStartSkillEffects();
  assert.equal(attackerGrowth(), 1);

  harness.scene.getConditionedDefinitionForInstance = () => skillDefinition('Passive');
  harness.scene.getDefinitionForInstance = () => skillDefinition('Passive');
  await harness.scene.applyPassiveSkillEffects(attacker, target);
  assert.equal(attackerGrowth(), 2);

  harness.scene.getConditionedDefinitionForInstance = () => skillDefinition('OnTransformed');
  await harness.scene.applyOnTransformedSkillEffects(attacker);
  assert.equal(attackerGrowth(), 3);

  harness.scene.getConditionedDefinitionForInstance = () => skillDefinition('CombatEnd');
  await harness.scene.applyCombatEndSkills();
  assert.equal(attackerGrowth(), 4);
});

test('spawnSummonedDie owns placement and registers everything a summoned die needs', () => {
  const baseDefinition: DiceDefinition = { ...definition, typeId: 'Skeleton', health: 40, range: 2 };
  const calls: string[] = [];
  let definitionReads = 0;
  const store: SpawnedDieStore = {
    instanceClassLevels: new Map(),
    instanceDefinitionOverrides: new Map(),
    summonedByInstance: new Map(),
    infiltratedBoardSideByInstance: new Map(),
    playerPips: new Map(),
    enemyPips: new Map(),
    recordCombanitySummon: (instanceId) => calls.push(`combanity:${instanceId}`)
  };
  const cache = new Map<string, DiceDefinition>();
  let nextInstanceId = 0;
  const host: SummonSpawnHost = {
    gridSize: 5,
    hasDefinition: (typeId) => cache.has(typeId),
    readDefinition: (typeId) => {
      definitionReads++;
      return cache.get(typeId) ?? baseDefinition;
    },
    cacheDefinition: (typeId, cachedDefinition) => {
      cache.set(typeId, cachedDefinition);
      calls.push(`cache:${typeId}`);
    },
    applyClassProgression: (candidate, level) => ({ ...candidate, health: candidate.health + level }),
    applyDungeonCardDefinition: (candidate) => candidate,
    getFootprint: () => 1,
    collectOccupiedCells: () => new Set<string>(),
    canPlace: () => true,
    findRandomPosition: () => ({ row: 4, col: 4 }),
    nextInstanceId: () => `player-Skeleton-summon-${++nextInstanceId}`,
    bodySides: () => 6,
    randomInt: (_min, max) => max,
    computeAttackCount: (_instanceId, pips) => (pips > 3 ? 2 : 1),
    addDie: (die) => calls.push(`die:${die.instanceId}`),
    spawnStore: store
  };
  const parent = makeDie('parent', 'player', 0, 2);
  const minion = spawnSummonedDie('player', 'Skeleton', 3, { parent, pattern: [[1, 0]], allowRoll: true }, host);
  assert.ok(minion);
  assert.equal(minion.maxHealth, 43, 'the class-scaled definition supplies the summoned health');
  assert.deepEqual(minion.gridPosition, { row: 1, col: 2 }, 'the patterned offset resolves from the summoner');
  assert.equal(minion.attacksRemaining, 2, 'allowRoll spends the rolled pips on attacks');
  assert.deepEqual(calls, ['cache:Skeleton', 'die:player-Skeleton-summon-1', 'combanity:player-Skeleton-summon-1']);
  assert.equal(definitionReads, 1, 'a map miss is normalized and cached from a single read');
  assert.equal(store.playerPips.get('player-Skeleton-summon-1'), 6);
  assert.equal(store.instanceClassLevels.get('player-Skeleton-summon-1'), 3);
  assert.ok(store.instanceDefinitionOverrides.has('player-Skeleton-summon-1'));
  assert.equal(store.summonedByInstance.get('player-Skeleton-summon-1'), 'parent');

  const cachedMinion = spawnSummonedDie('player', 'Skeleton', 3, { parent }, host);
  assert.ok(cachedMinion);
  assert.equal(definitionReads, 2, 'a cache hit reads once and does not re-cache');
  assert.deepEqual(calls.slice(-2), ['die:player-Skeleton-summon-2', 'combanity:player-Skeleton-summon-2']);

  const blockedHost: SummonSpawnHost = {
    ...host,
    canPlace: () => false,
    findRandomPosition: () => undefined
  };
  const blockedCalls: string[] = [];
  const blocked = spawnSummonedDie('player', 'Skeleton', 3, { parent }, {
    ...blockedHost,
    addDie: (die) => blockedCalls.push(`die:${die.instanceId}`)
  });
  assert.equal(blocked, undefined, 'no free tile means no summon');
  assert.deepEqual(blockedCalls, [], 'a failed placement registers no die');

  const missingDefinition = spawnSummonedDie('player', 'Missing', 3, { parent }, { ...host, readDefinition: () => undefined });
  assert.equal(missingDefinition, undefined, 'an unknown type never spawns');
});

test('a triggersOncePerMatch passive fires once per match and per die', async () => {
  const attacker = makeDie('attacker', 'player', 2, 4);
  const ally = makeDie('ally', 'player', 1, 4);
  const target = makeDie('target', 'enemy', 2, 2);
  const harness = createHarness([attacker, ally, target]);
  const onceDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Passive', title: 'Once Growth', description: '', modifiers: { hasGrowth: true, growthDelta: 2, triggersOncePerMatch: true } }]
  };
  harness.scene.getConditionedDefinitionForInstance = () => onceDefinition;
  harness.scene.getDefinitionForInstance = () => onceDefinition;

  await harness.scene.applyPassiveSkillEffects(attacker, target);
  await harness.scene.applyPassiveSkillEffects(attacker, target);
  assert.equal(harness.skillGrowth.length, 1, 'the same skill index does not fire twice in a match');

  await harness.scene.applyPassiveSkillEffects(ally, target);
  assert.equal(harness.skillGrowth.length, 2, 'the once gate is per die, not per skill definition');

  const repeatableDefinition: DiceDefinition = {
    ...onceDefinition,
    skills: [{ ...onceDefinition.skills[0]!, modifiers: { hasGrowth: true, growthDelta: 2 } }]
  };
  harness.scene.getConditionedDefinitionForInstance = () => repeatableDefinition;
  harness.scene.getDefinitionForInstance = () => repeatableDefinition;
  const fresh = makeDie('fresh', 'player', 0, 4);
  await harness.scene.applyPassiveSkillEffects(fresh, target);
  await harness.scene.applyPassiveSkillEffects(fresh, target);
  assert.equal(harness.skillGrowth.length, 4, 'passives without the flag still fire on every resolution');

  const mixedDefinition: DiceDefinition = {
    ...definition,
    skills: [
      { type: 'Passive', title: 'Repeatable Growth', description: '', modifiers: { hasGrowth: true, growthDelta: 1 } },
      { type: 'Passive', title: 'Once Growth', description: '', modifiers: { hasGrowth: true, growthDelta: 2 } }
    ]
  };
  const mixedOnceDefinition: DiceDefinition = {
    ...mixedDefinition,
    skills: [mixedDefinition.skills[0]!, { ...mixedDefinition.skills[1]!, modifiers: { hasGrowth: true, growthDelta: 2, triggersOncePerMatch: true } }]
  };
  const mixed = makeDie('mixed', 'player', 3, 4);
  harness.scene.getConditionedDefinitionForInstance = () => mixedOnceDefinition;
  harness.scene.getDefinitionForInstance = () => mixedOnceDefinition;
  await harness.scene.applyPassiveSkillEffects(mixed, target);
  await harness.scene.applyPassiveSkillEffects(mixed, target);
  await harness.scene.applyPassiveSkillEffects(mixed, target);
  const mixedDeltas = harness.skillGrowth.filter((entry) => entry.instanceId === 'mixed').map((entry) => entry.growthDelta);
  assert.deepEqual(mixedDeltas, [1, 2, 1, 1], 'the once skill resolves at its own index without starving the repeatable passive');

  const unspent = makeDie('unspent', 'player', 4, 4);
  const emptyOnceDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Passive', title: 'Empty Once', description: '', modifiers: { triggersOncePerMatch: true } }]
  };
  harness.scene.getConditionedDefinitionForInstance = () => emptyOnceDefinition;
  harness.scene.getDefinitionForInstance = () => emptyOnceDefinition;
  await harness.scene.applyPassiveSkillEffects(unspent, target);
  harness.scene.getConditionedDefinitionForInstance = () => onceDefinition;
  harness.scene.getDefinitionForInstance = () => onceDefinition;
  await harness.scene.applyPassiveSkillEffects(unspent, target);
  assert.equal(harness.skillGrowth.filter((entry) => entry.instanceId === 'unspent' && entry.growthDelta !== undefined).length, 1, 'a resolution that produced no effect does not burn the once-per-match key');
});

test('a once-per-match pierce passive fires once per match', async () => {
  const attacker = makeDie('attacker', 'player', 2, 4);
  const target = makeDie('target', 'enemy', 2, 2);
  const harness = createHarness([attacker, target]);
  const pierceDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Passive', title: 'Once Pierce', description: '', modifiers: { hasPierce: true, pierceBehindRange: 2, triggersOncePerMatch: true } }]
  };
  harness.scene.getConditionedDefinitionForInstance = () => pierceDefinition;
  harness.scene.getDefinitionForInstance = () => pierceDefinition;
  let pierces = 0;
  (harness.scene as unknown as { executePierce: () => Promise<{ hits: number; totalDamage: number }> }).executePierce = async () => {
    pierces += 1;
    return { hits: 1, totalDamage: 1 };
  };
  (harness.scene as unknown as { playPassiveSkillSfxForDie: () => void }).playPassiveSkillSfxForDie = () => undefined;
  await harness.scene.applyPassiveSkillEffects(attacker, target);
  await harness.scene.applyPassiveSkillEffects(attacker, target);
  assert.equal(pierces, 1, 'the pierce hook counts as the once-per-match effect');
});

test('a once-per-match summon does not burn its key when no die is placed', async () => {
  const attacker = makeDie('attacker', 'player', 2, 4);
  const target = makeDie('target', 'enemy', 2, 2);
  const harness = createHarness([attacker, target]);
  const summonDefinition: DiceDefinition = {
    ...definition,
    skills: [{
      type: 'Passive',
      title: 'Once Summon',
      description: '',
      modifiers: { hasSummon: true, summonType: 'Skeleton', summonCount: 1, triggersOncePerMatch: true }
    }]
  };
  harness.scene.getConditionedDefinitionForInstance = () => summonDefinition;
  harness.scene.getDefinitionForInstance = () => summonDefinition;
  let attempts = 0;
  harness.scene.summonDieForOwner = () => {
    attempts += 1;
    return attempts === 1 ? undefined : makeDie('minion', 'player', 0, 0);
  };
  await harness.scene.applyPassiveSkillEffects(attacker, target);
  await harness.scene.applyPassiveSkillEffects(attacker, target);
  assert.equal(attempts, 2, 'the failed first attempt does not consume the once-per-match grant');
});

test('status immunity needs consumeStatusForPermanentBoost to convert an absorbed status', () => {
  const target = makeDie('target', 'player', 1, 1);
  const harness = createHarness([target]);
  const scene = harness.scene as unknown as {
    consumeStatusAbsorption(die: DiceInstanceState, effect: string): boolean;
    basicAttackDamageBonusByInstance: Map<string, number>;
  };
  const immuneOnly: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Passive', title: 'Immunity', description: '', modifiers: { immuneToNegativeStatusEffects: true } }]
  };
  harness.scene.getConditionedDefinitionForInstance = () => immuneOnly;
  assert.equal(scene.consumeStatusAbsorption(target, 'slow'), true, 'immunity alone still blocks the status');
  assert.equal(scene.basicAttackDamageBonusByInstance.get('target'), undefined, 'blocking alone grants no permanent boost');

  const overcharged: DiceDefinition = {
    ...definition,
    skills: [{
      type: 'Passive',
      title: 'Overloaded Electrons',
      description: '',
      modifiers: { immuneToNegativeStatusEffects: true, consumeStatusForPermanentBoost: true, bonusDamagePerStatus: 0.3 }
    }]
  };
  harness.scene.getConditionedDefinitionForInstance = () => overcharged;
  assert.equal(scene.consumeStatusAbsorption(target, 'slow'), true);
  assert.equal(scene.basicAttackDamageBonusByInstance.get('target'), 30, 'the consume flag converts the status into permanent damage');
  assert.equal(scene.consumeStatusAbsorption(target, 'acceleration'), false, 'Overcharged never consumes a positive status whole');
  assert.equal(scene.basicAttackDamageBonusByInstance.get('target'), 30, 'a positive status leaves the absorbed bonus unchanged');
});

test('positive-status immunity filters applications in the scene path', () => {
  const source = makeDie('source', 'player', 0, 0);
  const target = makeDie('target', 'player', 1, 1);
  const harness = createHarness([source, target]);
  const immuneDefinition: DiceDefinition = {
    ...definition,
    skills: [{ type: 'Passive', title: 'Positive Immunity', description: '', modifiers: { immuneToPositiveStatusEffects: true } }]
  };
  harness.scene.getConditionedDefinitionForInstance = () => immuneDefinition;
  const applied: string[] = [];
  delete (harness.scene as unknown as Record<string, unknown>).applyStatusApplications;
  const scene = harness.scene as unknown as {
    battleStatuses: BattleStatusController;
    applyStatusApplications: (applications: Array<{ source: DiceInstanceState; target: DiceInstanceState; effect: string; duration: number; delta?: number }>) => void;
  };
  scene.battleStatuses = new BattleStatusController({
    getState: () => harness.state,
    getDuration: (turns) => Math.max(1, Math.floor(turns)),
    getDamageMultiplier: () => 1,
    animate: () => undefined,
    onApplied: (_source, _target, effect) => { applied.push(effect); },
    onAttackDelta: () => undefined,
    onAttackCountLoss: () => undefined,
    resolveIgnitionDamage: () => 0,
    isBoss: () => false,
    runTick: async () => undefined
  });
  scene.applyStatusApplications([
    { source, target, effect: 'acceleration', duration: 1, delta: 1 },
    { source, target, effect: 'slow', duration: 1, delta: -1 }
  ]);
  assert.deepEqual(applied, ['slow'], 'the immune die still receives negative statuses');
  assert.ok(harness.logs.some((line) => line.includes('resists acceleration')), 'the blocked positive status is visible in the log');
});

test('positive-status immunity blocks only positive status effects', () => {
  assert.equal(isStatusBlockedByImmunity('acceleration', { immuneToPositiveStatusEffects: true }), true);
  assert.equal(isStatusBlockedByImmunity('acceleration', { immuneToPositiveStatusEffects: false }), false);
  assert.equal(isStatusBlockedByImmunity('acceleration', undefined), false);
  assert.equal(isStatusBlockedByImmunity('poison', { immuneToPositiveStatusEffects: true }), false, 'negative statuses are not positive-immunity filtered');
  assert.equal(isStatusBlockedByImmunity('slow', { immuneToPositiveStatusEffects: true }), false);
});

test('BattleStatusController owns combat-start stun, hibernation and time statuses', () => {
  const source = makeDie('source', 'player', 1, 1);
  const stunned = makeDie('stunned', 'enemy', 1, 2);
  const hibernating = makeDie('hibernating', 'enemy', 2, 2);
  const accelerated = makeDie('accelerated', 'player', 2, 1);
  const state: MatchBattleState = { turn: 1, combatPhase: 'idle', reviveCounts: {}, dice: [source, stunned, hibernating, accelerated] };
  const applied: string[] = [];
  const controller = new BattleStatusController({
    getState: () => state,
    getDuration: (raw) => raw,
    getDamageMultiplier: () => 1,
    animate: () => undefined,
    onApplied: (_source, target, effect, duration) => { applied.push(`${effect}:${target.instanceId}:${duration}`); },
    onAttackDelta: () => undefined,
    onAttackCountLoss: () => undefined,
    resolveIgnitionDamage: () => 0,
    isBoss: () => false,
    runTick: async () => undefined
  });
  controller.apply([{ source, target: stunned, effect: 'stun', duration: 2 }]);
  controller.apply([{ source, target: hibernating, effect: 'hibernation', duration: 2 }]);

  const timing = controller.beginCombatTurnStatuses({
    dice: state.dice,
    pipsFor: (die) => (die.instanceId === 'accelerated' ? 4 : 2),
    allyAurasFor: (die) => die.instanceId === 'accelerated' ? [{ sourceId: 'source', pips: 4, allyDelta: 1, foeDelta: 0 }] : [],
    foeAurasFor: (die) => die.instanceId === 'accelerated' ? [{ sourceId: 'source', pips: 4, allyDelta: 0, foeDelta: -1 }] : []
  });

  assert.deepEqual([...timing.incapacitatedIds].sort(), ['hibernating', 'stunned']);
  assert.equal(controller.effects.getStunTurns('stunned'), 1);
  assert.equal(controller.effects.getHibernationTurns('hibernating'), 1);
  assert.deepEqual(timing.timeStatusEvents.map((event) => `${event.sourceInstanceId}:${event.target.instanceId}:${event.effect}`), [
    'source:accelerated:acceleration',
    'source:accelerated:dilation'
  ]);
  assert.deepEqual(applied, ['stun:stunned:2', 'hibernation:hibernating:2']);
  assert.deepEqual(controller.effects.timeStatusByInstance.get('accelerated')?.map((status) => status.effect), ['acceleration', 'dilation']);
});

test('positive-status immunity filters pip-aura acceleration', () => {
  const source = makeDie('source', 'player', 1, 1);
  const immune = makeDie('immune', 'player', 2, 2);
  const controller = new BattleStatusController({
    getState: () => ({ turn: 1, combatPhase: 'idle', reviveCounts: {}, dice: [source, immune] }),
    getDuration: (raw) => raw,
    getDamageMultiplier: () => 1,
    animate: () => undefined,
    onApplied: () => undefined,
    onAttackDelta: () => undefined,
    onAttackCountLoss: () => undefined,
    resolveIgnitionDamage: () => 0,
    isBoss: () => false,
    runTick: async () => undefined,
    isStatusImmune: (target, effect) => target.instanceId === 'immune' && effect === 'acceleration'
  });
  const timing = controller.beginCombatTurnStatuses({
    dice: [immune],
    pipsFor: () => 3,
    allyAurasFor: () => [{ sourceId: 'source', pips: 3, allyDelta: 1, foeDelta: 0 }],
    foeAurasFor: () => [{ sourceId: 'source', pips: 3, allyDelta: 0, foeDelta: -1 }]
  });
  assert.deepEqual(timing.timeStatusEvents.map((event) => event.effect), ['dilation']);
  assert.deepEqual(
    controller.effects.timeStatusByInstance.get('immune')?.map((status) => status.effect),
    ['dilation'],
    'the immune die keeps negative time statuses but not acceleration'
  );
});

test('BattleScene wires positive immunity into pip-aura acceleration', () => {
  const source = makeDie('source', 'player', 1, 1);
  const immune = makeDie('immune', 'player', 2, 2);
  const harness = createHarness([source, immune]);
  harness.scene.getConditionedDefinitionForInstance = () => ({
    ...definition,
    skills: [{ type: 'Passive', title: 'Positive Immunity', description: '', modifiers: { immuneToPositiveStatusEffects: true } }]
  });
  const scene = harness.scene as unknown as {
    battleStatuses: BattleStatusController;
    isImmuneToPositiveStatus: (die: DiceInstanceState, effect: string) => boolean;
  };
  scene.battleStatuses = new BattleStatusController({
    getState: () => harness.state,
    getDuration: (raw) => raw,
    getDamageMultiplier: () => 1,
    animate: () => undefined,
    onApplied: () => undefined,
    onAttackDelta: () => undefined,
    onAttackCountLoss: () => undefined,
    resolveIgnitionDamage: () => 0,
    isBoss: () => false,
    runTick: async () => undefined,
    isStatusImmune: (target, effect) => scene.isImmuneToPositiveStatus(target, effect)
  });
  const timing = scene.battleStatuses.beginCombatTurnStatuses({
    dice: [immune],
    pipsFor: () => 3,
    allyAurasFor: () => [{ sourceId: 'source', pips: 3, allyDelta: 1, foeDelta: 0 }],
    foeAurasFor: () => [{ sourceId: 'source', pips: 3, allyDelta: 0, foeDelta: -1 }]
  });
  assert.deepEqual(timing.timeStatusEvents.map((event) => event.effect), ['dilation']);
  assert.equal(scene.isImmuneToPositiveStatus(immune, 'slow'), false, 'negative effects are not positive-immunity filtered');
});

test('Bubble shields block every direct negative status path', () => {
  const source = makeDie('source', 'player', 1, 1);
  const target = makeDie('target', 'enemy', 1, 2);
  const state: MatchBattleState = { turn: 1, combatPhase: 'idle', reviveCounts: {}, dice: [source, target] };
  const blocked: string[] = [];
  const controller = new BattleStatusController({
    getState: () => state,
    getDuration: (raw) => raw,
    getDamageMultiplier: () => 1,
    animate: () => undefined,
    onApplied: () => undefined,
    onAttackDelta: () => undefined,
    onAttackCountLoss: () => undefined,
    resolveIgnitionDamage: () => 0,
    isBoss: () => false,
    runTick: async () => undefined,
    consumeBubbleShield: (_target, effect) => {
      if (effect === 'acceleration') return false;
      blocked.push(effect);
      return true;
    }
  });

  assert.equal(controller.applyStun('target', 2), false);
  assert.equal(controller.effects.getStunTurns('target'), 0);
  assert.equal(controller.applyDisorientation('target', 2), false);
  assert.equal(controller.effects.getDisorientationTurns('target'), 0);

  controller.applyTauntEffects([source], () => [{ target, duration: 2 }]);
  assert.equal(controller.effects.getTaunt('target'), undefined);

  controller.setTimeStatuses('target', [
    { effect: 'acceleration', turns: 1, sourceInstanceId: 'source' },
    { effect: 'dilation', turns: 1, sourceInstanceId: 'source' }
  ]);
  assert.deepEqual(controller.effects.timeStatusByInstance.get('target')?.map((status) => status.effect), ['acceleration']);

  const timing = controller.beginCombatTurnStatuses({
    dice: [target],
    pipsFor: () => 3,
    allyAurasFor: () => [{ sourceId: 'source', pips: 3, allyDelta: 1, foeDelta: -1 }],
    foeAurasFor: () => []
  });
  assert.deepEqual(timing.timeStatusEvents.map((event) => event.effect), ['acceleration']);
  assert.deepEqual(blocked, ['stun', 'disorientation', 'taunt', 'dilation']);
});

test('Passive bubbles are granted to board dice at combat start', () => {
  const bubbleDie = makeDie('bubble', 'player', 2, 2);
  const harness = createHarness([bubbleDie]);
  const bubbleDefinition: DiceDefinition = {
    ...definition,
    typeId: 'Bubble',
    skills: [{
      type: 'Passive',
      title: 'Bubble',
      description: '',
      modifiers: {
        hasBubble: true,
        bubbleCount: 1,
        maxBubbleStacks: 1,
        bubbleCriticalChanceIncrease: 0.1,
        bubbleCriticalDamageIncrease: 0.25,
        bubbleIsCastOnSelf: true,
        triggersOncePerMatch: true,
        skillSfx: 'dice_bubble_create'
      }
    }]
  };
  harness.scene.getConditionedDefinitionForInstance = () => bubbleDefinition;
  Object.assign(harness.scene, {
    gameState: harness.state,
    renderDice: () => undefined,
    renderEnemyDice: () => undefined,
    getCombatDieName: () => 'Bubble'
  });
  const battle = harness.scene as unknown as {
    grantPassiveBubblesAtCombatStart: (dice: DiceInstanceState[]) => void;
    getBubbleStacks: (instanceId: string) => number;
    getBubbleCriticalChance: (source?: DiceInstanceState) => number;
    getBubbleCriticalDamage: (source?: DiceInstanceState) => number;
  };
  const played: string[] = [];
  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = ((_scene, keys) => {
    played.push(typeof keys === 'string' ? keys : keys[0]!);
  }) as typeof AudioManager.playSfx;
  try {
    battle.grantPassiveBubblesAtCombatStart([bubbleDie]);
    assert.equal(battle.getBubbleStacks('bubble'), 1);
    assert.equal(battle.getBubbleCriticalChance(bubbleDie), 0.1);
    assert.equal(battle.getBubbleCriticalDamage(bubbleDie), 0.25);
    assert.deepEqual(played, [AUDIO_KEYS.bubbleCreate], 'the passive grant plays the Bubble definition skillSfx');
    battle.grantPassiveBubblesAtCombatStart([bubbleDie]);
    assert.equal(battle.getBubbleStacks('bubble'), 1, 'once-per-match bubbles must not stack on a second combat start');
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }
});


test('CombatEnd bubble grants use the same once-per-match record as passive bubbles', async () => {
  const attacker = makeDie('attacker', 'player', 2, 4);
  const other = makeDie('other', 'player', 1, 4);
  const harness = createHarness([attacker, other]);
  const bubbleDefinition: DiceDefinition = {
    ...definition,
    typeId: 'Bubble',
    skills: [{
      type: 'CombatEnd',
      title: 'Bubble Burst',
      description: '',
      modifiers: {
        hasBubble: true,
        bubbleCount: 1,
        maxBubbleStacks: 2,
        bubbleCriticalChanceIncrease: 0.1,
        bubbleIsCastOnSelf: true,
        triggersOncePerMatch: true
      }
    }]
  };
  harness.scene.getConditionedDefinitionForInstance = (die) =>
    die.instanceId === attacker.instanceId ? bubbleDefinition : { ...definition, skills: [] };
  Object.assign(harness.scene, {
    renderDice: () => undefined,
    renderEnemyDice: () => undefined
  });

  await harness.scene.applyCombatEndSkills();
  assert.equal(harness.scene.gameState.dice.find((die) => die.instanceId === 'attacker')?.bubbleStacks, 1);
  assert.equal(harness.scene.gameState.dice.find((die) => die.instanceId === 'other')?.bubbleStacks, undefined);

  await harness.scene.applyCombatEndSkills();
  assert.equal(
    harness.scene.gameState.dice.find((die) => die.instanceId === 'attacker')?.bubbleStacks,
    1,
    'a once-per-match CombatEnd bubble must not stack on the next combat end'
  );
});



test('applyDungeonCarryover restores saved bubbles onto an existing player die', () => {
  const die = makeDie('player-Bubble-restore', 'player', 2, 2);
  die.typeId = 'Bubble';
  const cardState = createDungeonCardState();
  const scene = Object.create(BattleScene.prototype) as BattleScene & {
    bubbles: BubbleState;
    gameState: MatchBattleState;
    applyDungeonCarryover: () => void;
  };
  Object.assign(scene, {
    activeChallenge: 'dungeon',
    gameState: { turn: 1, combatPhase: 'idle', reviveCounts: {}, dice: [die] },
    bubbles: new BubbleState(),
    scopeState: new ScopeState(),
    definitions: new Map([['Bubble', { ...definition, typeId: 'Bubble' }]]),
    transforms: { clearInstance: () => undefined, setIndex: () => undefined, reset: () => undefined },
    instanceClassLevels: new Map([[die.instanceId, 1]]),
    instanceTalentIndices: new Map(),
    instanceDefinitionOverrides: new Map(),
    manaByInstance: new Map(),
    manaPausedTurnsByInstance: new Map(),
    activeManaByInstance: new Map(),
    reviveCountByInstance: new Map(),
    growthDeltaByInstance: new Map(),
    basicAttackDamageBonusByInstance: new Map(),
    summonedByInstance: new Map(),
    attackCountEffectSeenByInstance: new Map(),
    dungeonCardKillCreditedByInstance: new Set(),
    activeDiceCards: [],
    diceCardPicksUsed: 0,
    dungeon: {
      state: {
        carryover: {
          turn: 3,
          dice: [{
            instanceId: die.instanceId,
            typeId: 'Bubble',
            currentHealth: 80,
            maxHealth: 100,
            isDestroyed: false,
            mana: 0,
            activeMana: [],
            statuses: {},
            classLevel: 1,
            growthDelta: 0,
            basicAttackDamage: 0,
            reviveCount: 0,
            soulCount: 0,
            scopeStacks: 0,
            bubbleStacks: 4,
            bubbleCriticalChance: 0.3,
            bubbleCriticalDamage: 0.75
          }],
          dungeonCards: cardState,
          diceCardPicksUsed: 0,
          pools: []
        },
        eventKey: 'test-event',
        wave: 2,
        modifier: undefined,
        cardState,
        enemyCarryover: null
      },
      setEnemyCarryover: () => undefined,
      setCardState: () => undefined,
      setCarryover: () => undefined
    },
    applyClassProgress: (candidate: DiceDefinition) => candidate,
    getActiveManaSlots: () => [],
    applyDungeonStatuses: () => undefined,
    restoreDungeonPools: () => undefined,
    restoreConjuredSouls: () => undefined,
    restoreDungeonTimedBuffs: () => undefined,
    applyDiceCard: () => undefined
  });

  scene.applyDungeonCarryover();

  assert.equal(scene.bubbles.getStacks(die.instanceId), 4);
  assert.equal(scene.gameState.dice[0]?.bubbleStacks, 4);
  assert.equal(scene.gameState.dice[0]?.bubbleCriticalChance, 0.3);
  assert.equal(scene.gameState.dice[0]?.bubbleCriticalDamage, 0.75);
});

test('live bubbles survive the dungeon wave capture and restore progression', () => {
  const die = makeDie('player-Bubble-wave', 'player', 2, 2);
  die.typeId = 'Bubble';
  const dead = makeDie('player-Bubble-dead', 'player', 3, 3);
  dead.typeId = 'Bubble';
  dead.isDestroyed = true;
  dead.currentHealth = 0;
  const state: MatchBattleState = { turn: 2, combatPhase: 'idle', reviveCounts: {}, dice: [die, dead] };
  const scene = Object.create(BattleScene.prototype) as BattleScene & {
    gameState: MatchBattleState;
    bubbles: BubbleState;
    dungeon: { state: Record<string, unknown> };
    definitions: Map<string, DiceDefinition>;
  };
  Object.assign(scene, {
    gameState: state,
    bubbles: new BubbleState(),
    definitions: new Map([['Bubble', { ...definition, typeId: 'Bubble' }]]),
    transforms: { getIndex: () => undefined, isPermanent: () => false },
    instanceClassLevels: new Map([[die.instanceId, 1]]),
    instanceTalentIndices: new Map([[die.instanceId, null]]),
    manaByInstance: new Map([[die.instanceId, 2]]),
    manaPausedTurnsByInstance: new Map(),
    activeManaByInstance: new Map([[die.instanceId, new Map([['slot', 2]])]]),
    scopeState: (() => {
      const state = new ScopeState();
      state.setStacks(die.instanceId, 1);
      return state;
    })(),
    reviveCountByInstance: new Map([[die.instanceId, 1]]),
    growthDeltaByInstance: new Map([[die.instanceId, 1]]),
    basicAttackDamageBonusByInstance: new Map([[die.instanceId, 5]]),
    summonedByInstance: new Map(),
    activeDiceCards: [],
    diceCardPicksUsed: 0,
    dungeon: {
      state: {
        wave: 1,
        hard: false,
        eventKey: 'test-event',
        debuffs: [],
        carryover: null,
        cardState: { cards: [], cardsPicked: 0, shufflesUsed: 0, draftShuffles: 0, dungeonCards: 0, scopeMarks: [] }
      }
    },
    getDefinitionForInstance: () => ({ ...definition, typeId: 'Bubble' }),
    applyDungeonCardDefinitionForOwner: (candidate: DiceDefinition) => candidate,
    getDiceCardMaxHealthForDefinition: (candidate: DiceDefinition) => candidate.health,
    getConjuredSoulCount: () => 0,
    captureDungeonStatuses: () => ({}),
    captureDungeonAttackCountEffectSeen: () => undefined,
    captureDungeonTimedBuffs: () => ({}),
    getInstanceTalentIndex: () => null,
    captureDungeonEnemyDice: () => [],
    captureDungeonPools: () => []
  });
  scene.bubbles.set(die.instanceId, 2, 0.2, 0.5);
  scene.bubbles.set(dead.instanceId, 3, 0.2, 0.5);
  const captured = (scene as unknown as {
    buildDungeonCarryover: (state?: unknown, options?: { includeEnemyBoard?: boolean }) => { dice: Array<Record<string, unknown>> } | null;
  }).buildDungeonCarryover(undefined, { includeEnemyBoard: false });
  const carryover = normalizeDungeonCarryover(captured);
  assert.ok(carryover);
  const live = carryover.dice.find((entry) => entry.instanceId === die.instanceId);
  assert.equal(live?.bubbleStacks, 2);
  assert.equal(live?.bubbleCriticalChance, 0.2);
  assert.equal(live?.bubbleCriticalDamage, 0.5);

  const restored = new BubbleState();
  restored.syncFromDice(carryover.dice as Array<Parameters<BubbleState['syncFromDice']>[0][number]>);
  assert.equal(restored.getStacks(die.instanceId), 2);
  assert.equal(restored.getCritChance(die.instanceId), 0.2);
  assert.equal(restored.getCritDamage(die.instanceId), 0.5);
  assert.equal(restored.getStacks(dead.instanceId), 0, 'a destroyed die does not revive its bubbles');
});

test('dungeon carryover round trip keeps live bubbles and drops destroyed ones', () => {
  const carryover = normalizeDungeonCarryover({
    turn: 4,
    dice: [
      {
        instanceId: 'player-Bubble-live',
        typeId: 'Bubble',
        currentHealth: 80,
        maxHealth: 100,
        isDestroyed: false,
        mana: 0,
        activeMana: [],
        statuses: {},
        bubbleStacks: 2,
        bubbleCriticalChance: 0.2,
        bubbleCriticalDamage: 0.5
      },
      {
        instanceId: 'player-Bubble-dead',
        typeId: 'Bubble',
        currentHealth: 0,
        maxHealth: 100,
        isDestroyed: true,
        mana: 0,
        activeMana: [],
        statuses: {},
        bubbleStacks: 3,
        bubbleCriticalChance: 0.2,
        bubbleCriticalDamage: 0.5
      }
    ]
  });
  assert.ok(carryover);
  const restored = new BubbleState();
  restored.syncFromDice(carryover.dice);
  assert.equal(restored.getStacks('player-Bubble-live'), 2);
  assert.equal(restored.getCritChance('player-Bubble-live'), 0.2);
  assert.equal(restored.getCritDamage('player-Bubble-live'), 0.5);
  assert.equal(restored.getStacks('player-Bubble-dead'), 0, 'destroyed dice must not revive their bubble stacks');
});

test('Summon planning owns patterned placement, pips, health and attack count', () => {
  const plan = planSummonedDie({
    ownerId: 'player',
    typeId: 'Skeleton',
    definition: { ...definition, health: 80 },
    baseDefinition: { ...definition, health: 100 },
    footprint: 1,
    gridSize: 5,
    pattern: [[0, 1]],
    parentPosition: { row: 2, col: 2 },
    canPlace: () => true,
    findRandomPosition: () => ({ row: 0, col: 0 }),
    bodySides: 6,
    allowRoll: true,
    instanceId: 'summon-plan',
    randomInt: () => 4,
    computeAttackCount: () => 2
  });
  assert.ok(plan);
  assert.deepEqual(plan.minion.gridPosition, { row: 2, col: 3 });
  assert.equal(plan.minion.maxHealth, 80);
  assert.equal(plan.minion.currentHealth, 80);
  assert.equal(plan.minion.attacksRemaining, 2);
  assert.equal(plan.pips, 4);

  const fallback = planSummonedDie({
    ...{
      ownerId: 'player' as const,
      typeId: 'Skeleton',
      definition,
      baseDefinition: definition,
      footprint: 1,
      gridSize: 5,
      canPlace: () => false,
      bodySides: 6,
      instanceId: 'summon-fallback',
      randomInt: () => 1,
      computeAttackCount: () => 0
    },
    findRandomPosition: () => ({ row: 4, col: 4 })
  });
  assert.deepEqual(fallback?.minion.gridPosition, { row: 4, col: 4 }, 'the host random placement is used when the pattern has no tile');
  assert.equal(fallback?.pips, undefined);
  assert.equal(fallback?.minion.hasFinishedAttacking, true);
});

test('spawnPlagueDie owns plague die construction and per-instance registration', () => {
  const baseDefinition: DiceDefinition = { ...definition, typeId: 'Zombie', health: 60, attack: 20, range: 2 };
  const calls: string[] = [];
  const store: SpawnedDieStore = {
    instanceClassLevels: new Map(),
    instanceDefinitionOverrides: new Map(),
    summonedByInstance: new Map(),
    infiltratedBoardSideByInstance: new Map(),
    playerPips: new Map(),
    enemyPips: new Map(),
    recordCombanitySummon: (instanceId) => calls.push(`combanity:${instanceId}`)
  };
  const host: PlagueSpawnHost = {
    gridSize: 5,
    readDefinition: () => baseDefinition,
    getClassLevel: () => 2,
    getBoardSide: () => 'enemy',
    getPips: () => 4,
    applyClassProgression: (candidate, level) => applyClassProgression(candidate, level),
    getFootprint: () => 1,
    collectOccupiedCells: () => new Set<string>(),
    canPlace: () => true,
    applyDungeonCardDefinition: (candidate) => ({ ...candidate, health: candidate.health + 10 }),
    nextInstanceId: () => 'player-Zombie-plague-1',
    addDie: (die) => calls.push(`die:${die.instanceId}`),
    spawnStore: store
  };
  const attacker = makeDie('attacker', 'player', 0, 0);
  const defeated = makeDie('defeated', 'enemy', 2, 3);
  const spawned = spawnPlagueDie(attacker, defeated, { typeId: 'Zombie', healthRate: 0.5, attackRate: 2 }, host);
  assert.ok(spawned);
  assert.equal(spawned.instanceId, 'player-Zombie-plague-1');
  assert.equal(spawned.ownerId, 'player');
  assert.deepEqual(spawned.gridPosition, { row: 2, col: 3 });
  assert.equal(spawned.attacksRemaining, 0);
  assert.equal(spawned.hasFinishedAttacking, true);
  assert.equal(store.summonedByInstance.get('player-Zombie-plague-1'), 'attacker');
  assert.equal(store.infiltratedBoardSideByInstance.get('player-Zombie-plague-1'), 'enemy', 'the plague die keeps the defeated die board side');
  assert.equal(store.playerPips.get('player-Zombie-plague-1'), 4);
  assert.equal(store.instanceClassLevels.get('player-Zombie-plague-1'), 2);
  const classDefinition = applyClassProgression(baseDefinition, 2);
  const registeredDefinition = store.instanceDefinitionOverrides.get('player-Zombie-plague-1');
  assert.equal(registeredDefinition?.attack, Math.max(1, Math.round(classDefinition.attack * 2)));
  assert.equal(spawned.maxHealth, Math.max(1, Math.floor(registeredDefinition!.health + 10)), 'the dungeon-card health applies to max HP while registration keeps the class definition');
  assert.equal(spawned.currentHealth, Math.max(1, Math.min(spawned.maxHealth, Math.round(spawned.maxHealth * 0.5))));
  assert.deepEqual(calls, ['die:player-Zombie-plague-1', 'combanity:player-Zombie-plague-1']);

  const missing = spawnPlagueDie(attacker, defeated, { typeId: 'Missing', healthRate: 1, attackRate: 1 }, { ...host, readDefinition: () => undefined });
  assert.equal(missing, undefined, 'an unknown plague type never spawns');
  assert.deepEqual(calls, ['die:player-Zombie-plague-1', 'combanity:player-Zombie-plague-1'], 'a missing definition registers nothing');
});

test('registerSpawnedDie covers player and enemy pips plus same-side infiltration', () => {
  const store: SpawnedDieStore = {
    instanceClassLevels: new Map(),
    instanceDefinitionOverrides: new Map(),
    summonedByInstance: new Map(),
    infiltratedBoardSideByInstance: new Map(),
    playerPips: new Map(),
    enemyPips: new Map(),
    recordCombanitySummon: () => undefined
  };
  const playerDie = makeDie('player-spawn', 'player', 0, 0);
  registerSpawnedDie(store, playerDie, {
    classLevel: 3,
    definition,
    pips: 5,
    parentInstanceId: 'summoner',
    boardSide: 'enemy'
  });
  assert.equal(store.playerPips.get('player-spawn'), 5);
  assert.equal(store.infiltratedBoardSideByInstance.get('player-spawn'), 'enemy');
  assert.equal(store.summonedByInstance.get('player-spawn'), 'summoner');

  const enemyDie = makeDie('enemy-spawn', 'enemy', 0, 0);
  registerSpawnedDie(store, enemyDie, {
    classLevel: 2,
    definition,
    pips: 4,
    boardSide: 'enemy'
  });
  assert.equal(store.enemyPips.get('enemy-spawn'), 4);
  assert.equal(store.infiltratedBoardSideByInstance.has('enemy-spawn'), false, 'same-side spawns clear infiltration');
});

test('the scene plague adapter writes the registration maps', () => {
  const attacker = makeDie('attacker', 'player', 0, 0);
  const defeated = makeDie('defeated', 'enemy', 2, 3);
  const harness = createHarness([attacker, defeated]);
  const scene = harness.scene as unknown as {
    applyPlagueResult: (attacker: DiceInstanceState, defeated: DiceInstanceState, plague: { typeId: string; healthRate: number; attackRate: number }) => void;
    definitions: Map<string, DiceDefinition>;
    instanceClassLevels: Map<string, number>;
    instanceDefinitionOverrides: Map<string, DiceDefinition>;
    summonedByInstance: Map<string, string>;
    infiltratedBoardSideByInstance: Map<string, 'player' | 'enemy'>;
    dicePips: Map<string, number>;
    getPipsForDie: () => number;
    getFootprintForDefinition: () => number;
    collectOccupiedCellsOnBoardSide: () => Set<string>;
    canPlaceFootprint: () => boolean;
    recordCombanitySummon: (instanceId: string) => void;
    getQualifiedCombatDieName: (die: DiceInstanceState) => string;
    renderDice: () => void;
    renderEnemyDice: () => void;
  };
  delete (scene as unknown as Record<string, unknown>).applyPlagueResult;
  scene.definitions = new Map([['Zombie', { ...definition, typeId: 'Zombie', title: 'Zombie Die', attack: 20, health: 60 }]]);
  scene.summonedByInstance = new Map();
  scene.infiltratedBoardSideByInstance = new Map();
  scene.instanceClassLevels.set(attacker.instanceId, 2);
  scene.getPipsForDie = () => 5;
  scene.getFootprintForDefinition = () => 1;
  scene.collectOccupiedCellsOnBoardSide = () => new Set<string>();
  scene.canPlaceFootprint = () => true;
  const combanity: string[] = [];
  scene.recordCombanitySummon = (instanceId) => { combanity.push(instanceId); };
  scene.getQualifiedCombatDieName = (die) => die.instanceId;
  scene.renderDice = () => undefined;
  scene.renderEnemyDice = () => undefined;

  scene.applyPlagueResult(attacker, defeated, { typeId: 'Zombie', healthRate: 0.5, attackRate: 1 });
  const spawned = harness.state.dice.find((die) => die.typeId === 'Zombie');
  assert.ok(spawned);
  assert.equal(spawned.ownerId, 'player');
  assert.deepEqual(spawned.gridPosition, { row: 2, col: 3 });
  assert.equal(scene.instanceClassLevels.get(spawned.instanceId), 2);
  assert.equal(scene.instanceDefinitionOverrides.get(spawned.instanceId)?.typeId, 'Zombie');
  assert.equal(scene.summonedByInstance.get(spawned.instanceId), 'attacker');
  assert.equal(scene.infiltratedBoardSideByInstance.get(spawned.instanceId), 'enemy');
  assert.equal(scene.dicePips.get(spawned.instanceId), 5);
  assert.deepEqual(combanity, [spawned.instanceId]);
  assert.ok(harness.logs.some((line) => line.includes('spreads the plague')));
});

test('a partial summon rolls back every summoned die', () => {
  const parent = makeDie('parent', 'player', 2, 2);
  const harness = createHarness([parent]);
  const summoned = { ...makeDie('summoned', 'player', 3, 3) };
  const scene = harness.scene as BattleScene & {
    gameState: MatchBattleState;
    summonDieForOwner: () => DiceInstanceState;
    getSummonedMinionClassLevel: () => number;
    getCombatDieName: (die: DiceInstanceState) => string;
    addCombatActionDetail: (message: string) => void;
    dicePips: Map<string, number>;
    enemyDicePips: Map<string, number>;
    instanceClassLevels: Map<string, number>;
    instanceDefinitionOverrides: Map<string, DiceDefinition>;
    summonedByInstance: Map<string, string>;
    combanityReplacementTrackers: Map<string, unknown>;
  };
  scene.gameState = { ...harness.state, dice: [parent] };
  let summonCalls = 0;
  scene.summonDieForOwner = () => {
    summonCalls += 1;
    if (summonCalls > 1) return undefined as never;
    scene.gameState = { ...scene.gameState, dice: [...scene.gameState.dice, summoned] };
    return summoned;
  };
  scene.getSummonedMinionClassLevel = () => 1;
  scene.getCombatDieName = (die) => die.instanceId;
  scene.addCombatActionDetail = (message) => harness.details.push(message);
  scene.dicePips = new Map();
  scene.enemyDicePips = new Map();
  scene.instanceClassLevels = new Map();
  scene.instanceDefinitionOverrides = new Map();
  scene.summonedByInstance = new Map();
  scene.combanityReplacementTrackers = new Map();

  const result = scene.applySummonResult(parent, {
    summonType: 'Skeleton',
    summonCount: 2,
    summonSelfTransform: true
  });

  assert.deepEqual(result, []);
  assert.equal(scene.gameState.dice.some((die) => die.instanceId === 'summoned'), false, 'no orphan summon remains');
  assert.equal(scene.gameState.dice.find((die) => die.instanceId === 'parent')?.isDestroyed, false, 'the parent stays alive');
  assert.ok(harness.details.some((detail) => detail.includes('could not summon all 2')));

  summonCalls = 0;
  scene.gameState = { ...harness.state, dice: [parent] };
  const plainResult = scene.applySummonResult(parent, {
    summonType: 'Skeleton',
    summonCount: 2
  });
  assert.deepEqual(plainResult, [], 'a partial ordinary summon is also transactional');
  assert.equal(scene.gameState.dice.some((die) => die.instanceId === 'summoned'), false, 'an ordinary partial summon leaves no orphan');
  assert.equal(scene.gameState.dice.find((die) => die.instanceId === 'parent')?.isDestroyed, false, 'an ordinary partial summon keeps its parent');
});

test('summon placement rolls back a second die when the board has one free tile', () => {
  const parent = makeDie('parent', 'player', 0, 0);
  const blockers: DiceInstanceState[] = [];
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      if ((row === 0 && col === 0) || (row === 4 && col === 4)) continue;
      blockers.push(makeDie(`blocker-${row}-${col}`, 'player', row, col));
    }
  }
  const harness = createHarness([parent, ...blockers]);
  const scene = harness.scene as BattleScene & {
    gameState: MatchBattleState;
    definitions: Map<string, DiceDefinition>;
    dicePips: Map<string, number>;
    enemyDicePips: Map<string, number>;
    instanceClassLevels: Map<string, number>;
    instanceDefinitionOverrides: Map<string, DiceDefinition>;
    summonedByInstance: Map<string, string>;
    combanityReplacementTrackers: Map<string, unknown>;
    infiltratedBoardSideByInstance: Map<string, 'player' | 'enemy'>;
    gridLockTurnsByOwner: { player: Map<string, number>; enemy: Map<string, number> };
    getCombatDieName: (die: DiceInstanceState) => string;
    addCombatActionDetail: (message: string) => void;
    renderDice: () => void;
    renderEnemyDice: () => void;
  };
  scene.gameState = { ...harness.state, dice: [parent, ...blockers] };
  scene.definitions = new Map([['Skeleton', { ...definition, typeId: 'Skeleton', title: 'Skeleton' }]]);
  scene.dicePips = new Map();
  scene.enemyDicePips = new Map();
  scene.instanceClassLevels = new Map();
  scene.instanceDefinitionOverrides = new Map();
  scene.summonedByInstance = new Map();
  scene.combanityReplacementTrackers = new Map();
  scene.infiltratedBoardSideByInstance = new Map();
  scene.gridLockTurnsByOwner = { player: new Map(), enemy: new Map() };
  scene.getCombatDieName = (die) => die.instanceId;
  scene.addCombatActionDetail = (message) => harness.details.push(message);
  scene.renderDice = () => undefined;
  scene.renderEnemyDice = () => undefined;

  const result = scene.applySummonResult(parent, { summonType: 'Skeleton', summonCount: 2 });
  assert.deepEqual(result, [], 'the second summon cannot place, so the first is rolled back');
  assert.equal(scene.gameState.dice.filter((die) => die.instanceId.includes('-summon-')).length, 0, 'the reserved tile is released by the rollback');
  assert.equal(scene.gameState.dice.length, 24, 'the board keeps its original dice');

  scene.gameState = { ...scene.gameState, dice: scene.gameState.dice.filter((die) => die.instanceId !== 'blocker-4-3') };
  const retry = scene.applySummonResult(parent, { summonType: 'Skeleton', summonCount: 2 });
  assert.equal(retry.length, 2, 'a later full-board attempt retries cleanly once space exists');
  assert.equal(scene.gameState.dice.filter((die) => die.instanceId.includes('-summon-')).length, 2);
});

function createDefeatHarness(dice: DiceInstanceState[]) {
  const harness = createHarness(dice, { realDefeatHooks: true });
  const raw = harness.scene as unknown as {
    defeatLedger?: DefeatLedger;
  };
  raw.defeatLedger = new DefeatLedger();
  const battle = harness.scene as unknown as BattleScene;
  const kills: string[] = [];
  const deaths: string[] = [];
  const defeatLogs: string[] = [];
  battle.applyOnKillSkillEffects = async (_attacker, defeated) => { kills.push(defeated.instanceId); };
  battle.applySoulCapture = () => undefined;
  battle.applyOnDeathSkillEffects = async (defeated) => { deaths.push(defeated.instanceId); };
  Object.assign(raw, {
    combanityReplacementTrackers: new Map(),
    creditDungeonCardKill: () => undefined,
    writeDefeatLog: (die: DiceInstanceState) => { defeatLogs.push(die.instanceId); },
    syncCombanityReplacements: () => undefined,
    dungeonCardKillCreditedByInstance: new Set<string>()
  });
  return { ...harness, battle, kills, deaths, defeatLogs };
}

test('DefeatLedger reserves without processing and begins once per event', () => {
  const ledger = new DefeatLedger();
  const reserved = ledger.reserve('a');
  assert.equal(ledger.reserve('a'), reserved, 'reserve must reuse the instance id');
  const first = ledger.begin('a');
  assert.deepEqual(first, { id: reserved, fresh: true }, 'reserve must not mark the event processed');
  assert.equal(ledger.reserve('a'), first.id, 'reserve after begin must reuse the processed id');
  assert.deepEqual(ledger.begin('a'), { id: reserved, fresh: false });
  ledger.release('a');
  const next = ledger.begin('a');
  assert.equal(next.fresh, true);
  assert.ok(next.id > reserved, 'a released instance must claim a new event id');
  ledger.reset();
  assert.deepEqual(ledger.begin('b'), { id: 1, fresh: true }, 'reset must restart the id counter');
});

test('BattleScene runs defeat hooks once per defeat and again after a release', async () => {
  const attacker = makeDie('attacker', 'player', 0, 4);
  const target = makeDie('target', 'enemy', 0, 0);
  target.isDestroyed = true;
  const harness = createDefeatHarness([attacker, target]);

  await harness.battle.applyDamageDefeatHooks(attacker, target, true);
  await harness.battle.applyDamageDefeatHooks(attacker, target, true);
  assert.deepEqual(harness.kills, ['target'], 'a repeated hook call must not rerun OnKill');
  assert.deepEqual(harness.deaths, ['target']);
  assert.deepEqual(harness.defeatLogs, ['target']);

  harness.battle.releaseDefeatEvent('target');
  await harness.battle.applyDamageDefeatHooks(attacker, target, true);
  assert.deepEqual(harness.kills, ['target', 'target'], 'a revived instance must be able to log a new defeat');
  assert.deepEqual(harness.defeatLogs, ['target', 'target']);
});

test('BattleScene releases the defeat id before crediting an immediate revive', async () => {
  const attacker = makeDie('attacker', 'player', 0, 4);
  const target = makeDie('target', 'enemy', 0, 0);
  target.isDestroyed = true;
  const harness = createDefeatHarness([attacker, target]);
  const ledger = (harness.battle as unknown as { defeatLedger: DefeatLedger }).defeatLedger;
  const order: string[] = [];
  const release = ledger.release.bind(ledger);
  ledger.release = (instanceId: string) => {
    order.push(`release:${instanceId}`);
    release(instanceId);
  };
  const ui = harness.scene as unknown as Record<string, unknown>;
  ui.creditDungeonCardKill = (die: DiceInstanceState) => { order.push(`credit:${die.instanceId}`); };
  let reviveOnKill = true;
  harness.battle.applyOnKillSkillEffects = async (_attacker, defeated) => {
    harness.kills.push(defeated.instanceId);
    if (!reviveOnKill) return;
    reviveOnKill = false;
    target.isDestroyed = false;
    target.currentHealth = 10;
  };

  await harness.battle.applyDamageDefeatHooks(attacker, target, true);
  assert.deepEqual(harness.kills, ['target']);
  assert.deepEqual(order, ['release:target', 'credit:target'], 'the ledger must release before the kill is credited');

  target.isDestroyed = true;
  await harness.battle.applyDamageDefeatHooks(attacker, target, true);
  assert.deepEqual(harness.kills, ['target', 'target'], 'a revived die must log a new defeat');
});

test('BattleScene.clearDefeatLedger restarts de-duplication for a reused instance id', async () => {
  const attacker = makeDie('attacker', 'player', 0, 4);
  const target = makeDie('reused', 'enemy', 0, 0);
  target.isDestroyed = true;
  const harness = createDefeatHarness([attacker, target]);

  await harness.battle.applyDamageDefeatHooks(attacker, target, true);
  harness.battle.clearDefeatLedger();
  await harness.battle.applyDamageDefeatHooks(attacker, target, true);
  assert.equal(harness.kills.length, 2, 'a fresh combat must log the reused instance again');
});

test('Dazzling Rain slows every surviving foe only for the all-foe rain', async () => {
  const drizzle = makeDie('drizzle', 'player', 2, 4);
  const foeA = makeDie('foe-a', 'enemy', 2, 0, 200);
  const foeB = makeDie('foe-b', 'enemy', 1, 0, 200);
  const harness = createHarness([drizzle, foeA, foeB]);
  const applications: Array<{ effect: string; targetId: string; duration?: number; delta?: number }> = [];
  harness.scene.getDungeonCardEffectsForDie = () => ({ dazzlingRainTurns: 2, dazzlingRainStatus: 'slow', acidRainStatus: 'poison' }) as never;
  harness.scene.applyStatusApplications = (entries) => {
    for (const entry of entries) {
      applications.push({ effect: entry.effect, targetId: entry.target.instanceId, duration: entry.duration, delta: entry.delta });
    }
  };

  await harness.scene.applyActiveSkillRemainingEffects(
    drizzle,
    { directDamage: { target: foeA, damage: 25 }, hitsAllFoes: true },
    { key: 'rain-slot', title: 'Heavy Rain', manaNeeded: 1 },
    meta({})
  );
  assert.deepEqual(applications, [
    { effect: 'slow', targetId: 'foe-a', duration: 2, delta: -1 },
    { effect: 'slow', targetId: 'foe-b', duration: 2, delta: -1 }
  ]);

  applications.length = 0;
  foeA.currentHealth = 200;
  foeB.currentHealth = 200;
  await harness.scene.applyActiveSkillRemainingEffects(
    drizzle,
    { directDamage: { target: foeA, damage: 25 }, hitsAllFoes: false },
    { key: 'rain-slot', title: 'Heavy Rain', manaNeeded: 1 },
    meta({})
  );
  assert.deepEqual(applications, []);
});

test('Holy Sword procs proportional damage with boss scaling and the card multiplier', async () => {
  const sword = makeDie('sword', 'player', 2, 4);
  const foe = makeDie('smited', 'enemy', 2, 0, 1000);
  const harness = createHarness([sword, foe]);
  harness.scene.getBasicAttackProjectileCount = () => 1;
  harness.scene.spendBasicAttack = () => 1;
  const strike = async (target: DiceInstanceState, attackerMeta: DiceSkillRuntimeMeta) =>
    await (harness.scene as unknown as {
      executeHolySwordBasicAttack: (
        attacker: DiceInstanceState,
        target: DiceInstanceState,
        meta: DiceSkillRuntimeMeta
      ) => Promise<{ procced: boolean; defeated: boolean; dealt: number; absorbed: number; critical: boolean }>;
    }).executeHolySwordBasicAttack(sword, target, attackerMeta);
  const holyMeta = (overrides: Record<string, unknown> = {}) => meta({
    hasHolySword: true,
    holySwordChance: 1,
    holySwordProportionalAmount: 0.08,
    holySwordProportionalType: 'current',
    ...overrides
  });

  assert.equal((await strike(foe, holyMeta({ hasHolySword: false }))).procced, false);
  assert.deepEqual(harness.damages, []);

  const smite = await strike(foe, holyMeta());
  assert.equal(smite.procced, true);
  assert.equal(smite.dealt, 80);
  assert.deepEqual(harness.damages, [80]);

  harness.scene.getDungeonCardAttackMultiplier = () => 1.5;
  foe.maxHealth = 1000;
  foe.currentHealth = 500;
  assert.equal((await strike(foe, holyMeta({ holySwordProportionalType: 'max' }))).procced, true);
  assert.equal(harness.damages[1], 120);

  harness.scene.getDungeonCardAttackMultiplier = () => 1;
  harness.scene.isBossDie = () => true;
  foe.currentHealth = 1000;
  assert.equal((await strike(foe, holyMeta())).procced, true);
  assert.equal(harness.damages[2], 20);
});

test('Holy Sword basic attack spends one attack on a proc and none on a miss', async () => {
  const sword = makeDie('sword', 'player', 2, 4);
  const foe = makeDie('smited', 'enemy', 2, 0, 1000);
  const harness = createHarness([sword, foe]);
  let spent = 0;
  harness.scene.getBasicAttackProjectileCount = () => 1;
  harness.scene.spendBasicAttack = () => { spent += 1; return 1; };
  const execute = (attackerMeta: DiceSkillRuntimeMeta) =>
    (harness.scene as unknown as {
      executeHolySwordBasicAttack: (
        attacker: DiceInstanceState,
        target: DiceInstanceState,
        meta: DiceSkillRuntimeMeta
      ) => Promise<{ procced: boolean; defeated: boolean; dealt: number; absorbed: number; critical: boolean }>;
    }).executeHolySwordBasicAttack(sword, foe, attackerMeta);
  const holyMeta = (overrides: Record<string, unknown> = {}) => meta({
    hasHolySword: true,
    holySwordChance: 1,
    holySwordProportionalAmount: 0.08,
    holySwordProportionalType: 'current',
    ...overrides
  });

  const smite = await execute(holyMeta());
  assert.equal(smite.procced, true);
  assert.equal(spent, 1, 'the replacement consumes exactly one basic attack');
  assert.deepEqual(harness.damages, [80], 'the normal projectile swing is skipped');

  spent = 0;
  harness.damages.length = 0;
  const miss = await execute(holyMeta({ holySwordChance: 0 }));
  assert.equal(miss.procced, false);
  assert.equal(spent, 0, 'a miss leaves the normal attack available');
  assert.deepEqual(harness.damages, []);

  spent = 0;
  harness.state.dice = [sword];
  const failedStrike = await execute(holyMeta());
  assert.equal(failedStrike.procced, false);
  assert.equal(spent, 0, 'a proc that cannot strike must not spend the normal attack');
});

test('Holy Sword strikes once per projectile in the basic attack', async () => {
  const sword = makeDie('sword', 'player', 2, 4);
  const foe = makeDie('smited', 'enemy', 2, 0, 1000);
  foe.maxHealth = 1000;
  const harness = createHarness([sword, foe]);
  let spent = 0;
  harness.scene.getBasicAttackProjectileCount = () => 2;
  harness.scene.getRapidFireIncrease = () => 1;
  harness.scene.spendBasicAttack = () => { spent += 1; return 1; };
  const result = await (harness.scene as unknown as {
    executeHolySwordBasicAttack: (
      attacker: DiceInstanceState,
      target: DiceInstanceState,
      meta: DiceSkillRuntimeMeta
    ) => Promise<{ procced: boolean; defeated: boolean; dealt: number; hits: number }>;
  }).executeHolySwordBasicAttack(sword, foe, meta({
    hasHolySword: true,
    holySwordChance: 1,
    holySwordProportionalAmount: 0.08,
    holySwordProportionalType: 'current'
  }));

  assert.equal(result.procced, true);
  assert.equal(result.hits, 3, 'the replacement repeats once per projectile');
  assert.deepEqual(harness.damages, [240], 'the volley uses the pre-hit health once');
  assert.equal(result.dealt, 240);
  assert.equal(spent, 1, 'all projectiles belong to one spent basic attack');
});

test('Discharge counts positive status stacks for both variants', () => {
  const source = makeDie('source', 'player', 0, 0);
  const target = makeDie('target', 'player', 1, 1);
  const harness = createHarness([source, target]);
  const baseDefinition: DiceDefinition = {
    ...definition,
    skills: [{
      type: 'Passive',
      title: 'Overloaded Electrons',
      description: '',
      modifiers: { bonusDamagePerStatus: 0.3 }
    }]
  };
  let currentDefinition = baseDefinition;
  harness.scene.getConditionedDefinitionForInstance = () => currentDefinition;
  const scene = harness.scene as unknown as {
    battleStatuses: BattleStatusController;
    getBasicAttackDamageBonus: (die: DiceInstanceState) => number;
    consumeStatusAbsorption: (die: DiceInstanceState, effect: string) => boolean;
    basicAttackDamageBonusByInstance: Map<string, number>;
  };
  scene.battleStatuses = new BattleStatusController({
    getState: () => harness.state,
    getDuration: (turns) => Math.max(1, Math.floor(turns)),
    getDamageMultiplier: () => 1,
    animate: () => undefined,
    onApplied: () => undefined,
    onAttackDelta: () => undefined,
    onAttackCountLoss: () => undefined,
    resolveIgnitionDamage: () => 0,
    isBoss: () => false,
    runTick: async () => undefined
  });
  scene.battleStatuses.apply([{ source, target, effect: 'acceleration', duration: 1 }]);
  assert.equal(scene.getBasicAttackDamageBonus(target), 30, 'Time acceleration adds a status stack to the base Discharge bonus');
  assert.equal(scene.consumeStatusAbsorption(target, 'acceleration'), false);
  assert.equal(scene.basicAttackDamageBonusByInstance.get(target.instanceId), undefined);

  currentDefinition = {
    ...baseDefinition,
    skills: [{
      type: 'Passive',
      title: 'Overloaded Electrons',
      description: '',
      modifiers: {
        immuneToNegativeStatusEffects: true,
        consumeStatusForPermanentBoost: true,
        bonusDamagePerStatus: 0.3
      }
    }]
  };
  scene.battleStatuses.clear();
  scene.battleStatuses.apply([{ source, target, effect: 'acceleration', duration: 1 }]);
  assert.equal(scene.getBasicAttackDamageBonus(target), 30, 'Overcharged keeps the positive Acceleration stack');
  assert.equal(scene.consumeStatusAbsorption(target, 'acceleration'), false, 'Overcharged never consumes Acceleration whole');
  assert.equal(scene.basicAttackDamageBonusByInstance.get(target.instanceId), undefined);
});

test('Bubble Shield active targeting accepts a healthy ally', () => {
  const bubbler = makeDie('bubbler', 'player', 2, 2);
  const healthyAlly = makeDie('healthy-ally', 'player', 2, 4);
  const harness = createHarness([bubbler, healthyAlly]);
  delete (harness.scene as unknown as Record<string, unknown>).findSkillTargetForArena;
  (harness.scene as unknown as { avoidChanceIgnoredTargetByInstance: Map<string, string> }).avoidChanceIgnoredTargetByInstance = new Map();
  const target = (harness.scene as unknown as {
    getActiveTargetForSlot: (
      attacker: DiceInstanceState,
      meta: DiceSkillRuntimeMeta,
      forcedTarget?: DiceInstanceState
    ) => DiceInstanceState | undefined;
  }).getActiveTargetForSlot(bubbler, meta({
    activeOnlyTargetsAllies: true,
    hasBubble: true,
    bubbleCount: 1
  }));
  assert.ok(target, 'a full-health board still has a bubble target');
  assert.equal(target.currentHealth, target.maxHealth);
});

test('Bubble Shield skips fully stacked allies and only falls back to a capable caster', () => {
  const bubbler = makeDie('bubbler', 'player', 2, 2);
  const fullAlly = makeDie('full-ally', 'player', 2, 4);
  const eligibleAlly = makeDie('eligible-ally', 'player', 2, 5);
  const harness = createHarness([bubbler, fullAlly, eligibleAlly]);
  const scene = harness.scene as unknown as {
    bubbles: BubbleState;
    getActiveTargetForSlot: (attacker: DiceInstanceState, meta: DiceSkillRuntimeMeta) => DiceInstanceState | undefined;
  };
  scene.bubbles.set(fullAlly.instanceId, 1, 0, 0);
  const bubbleMeta = meta({ activeOnlyTargetsAllies: true, hasBubble: true, bubbleCount: 1, maxBubbleStacks: 1 });
  assert.equal(scene.getActiveTargetForSlot(bubbler, bubbleMeta)?.instanceId, 'eligible-ally', 'only the eligible ally is chosen');

  scene.bubbles.set(eligibleAlly.instanceId, 1, 0, 0);
  assert.equal(scene.getActiveTargetForSlot(bubbler, bubbleMeta)?.instanceId, 'bubbler', 'a fully bubbled ally is skipped');

  scene.bubbles.set(bubbler.instanceId, 1, 0, 0);
  assert.equal(scene.getActiveTargetForSlot(bubbler, bubbleMeta), undefined, 'a fully bubbled caster has no target left');
});

test('selectBubbleRecipient owns ally eligibility and caster fallback', () => {
  const source = makeDie('source', 'player', 0, 0);
  const fullAlly = makeDie('full-ally', 'player', 0, 1);
  const eligibleAlly = makeDie('eligible-ally', 'player', 0, 2);
  const bubble = { count: 1, maxStacks: 1, castOnSelf: false };
  const stacks = new Map([[fullAlly.instanceId, 1], [eligibleAlly.instanceId, 1], [source.instanceId, 1]]);
  const candidates = [source, fullAlly, eligibleAlly].map((die) => ({ die, distance: 1 }));
  const getStacks = (instanceId: string) => stacks.get(instanceId) ?? 0;

  stacks.set(eligibleAlly.instanceId, 0);
  assert.equal(
    selectBubbleRecipient(source, bubble, { candidates, select: ([candidate]) => candidate.die, getStacks })?.instanceId,
    'eligible-ally'
  );

  stacks.set(eligibleAlly.instanceId, 1);
  stacks.set(source.instanceId, 0);
  assert.equal(
    selectBubbleRecipient(source, bubble, { candidates, select: () => fullAlly, getStacks })?.instanceId,
    'source'
  );
  stacks.set(source.instanceId, 1);
  assert.equal(selectBubbleRecipient(source, bubble, { candidates, select: () => fullAlly, getStacks }), undefined);
});

test('bubble grants ignore a full explicit ally and protect the caster instead', () => {
  const bubbler = makeDie('bubbler', 'player', 2, 2);
  const ally = makeDie('ally', 'player', 2, 4);
  const harness = createHarness([bubbler, ally]);
  const scene = harness.scene as unknown as {
    bubbles: BubbleState;
    getBubbleStacks: (instanceId: string) => number;
    applyBubbleResult: (source: DiceInstanceState, result: { bubble?: { count: number; maxStacks: number; criticalChanceIncrease: number; criticalDamageIncrease: number; castOnSelf: boolean; oncePerMatch: boolean; target?: DiceInstanceState } }) => void;
  };
  harness.scene.renderDice = () => undefined;
  harness.scene.renderEnemyDice = () => undefined;
  scene.bubbles.set(ally.instanceId, 1, 0, 0);
  scene.applyBubbleResult(bubbler, {
    bubble: {
      count: 1,
      maxStacks: 1,
      criticalChanceIncrease: 0,
      criticalDamageIncrease: 0,
      castOnSelf: false,
      oncePerMatch: false,
      target: ally
    }
  });
  assert.equal(scene.getBubbleStacks(ally.instanceId), 1, 'the full ally is not overwritten');
  assert.equal(scene.getBubbleStacks(bubbler.instanceId), 1, 'the caster receives the bubble instead');
});

test('bubble skill definitions use the create SFX and both audio assets exist', () => {
  assert.equal(AUDIO_KEYS.bubbleCreate, 'dice_bubble_create');
  assert.equal(AUDIO_KEYS.bubblePop, 'dice_bubble_pop');
  const bubble = JSON.parse(readFileSync('public/gamedata/DiceDefinitions/Bubble.dice', 'utf8')) as DiceDefinition;
  assert.deepEqual(
    bubble.skills.map((skill) => skill.modifiers?.skillSfx),
    ['dice_bubble_create', 'dice_bubble_create']
  );
  assert.equal(existsSync('public/assets/audio/dice/dice_bubble_create.ogg'), true);
  assert.equal(existsSync('public/assets/audio/dice/dice_bubble_pop.ogg'), true);
});

test('bubble create and pop reach the Phaser audio system and duplicate create is suppressed', () => {
  const bubbleDie = makeDie('bubble-audio', 'player', 2, 2);
  const harness = createHarness([bubbleDie]);
  const storage = installFakeLocalStorage();
  const played: string[] = [];
  const bubbleDefinition: DiceDefinition = {
    ...definition,
    typeId: 'Bubble',
    title: 'Bubble',
    skills: [{
      type: 'Passive',
      title: 'Bubble',
      description: '',
      modifiers: {
        hasBubble: true,
        bubbleCount: 1,
        maxBubbleStacks: 1,
        bubbleIsCastOnSelf: true,
        skillSfx: AUDIO_KEYS.bubbleCreate
      }
    }]
  };
  const scene = harness.scene as unknown as {
    grantPassiveBubblesAtCombatStart: (dice: DiceInstanceState[]) => void;
    consumeBubbleShield: (target: DiceInstanceState, effect: string) => boolean;
    playPhaseSkillSfxForDie: (die: DiceInstanceState, meta: DiceSkillRuntimeMeta) => void;
  };
  Object.assign(harness.scene, {
    cache: { audio: { exists: (key: string) => key === AUDIO_KEYS.bubbleCreate || key === AUDIO_KEYS.bubblePop } },
    registry: { get: () => undefined, set: () => undefined },
    sound: { play: (key: string) => { played.push(key); } },
    renderDice: () => undefined,
    renderEnemyDice: () => undefined,
    getCombatDieName: () => 'Bubble',
    getConditionedDefinitionForInstance: () => bubbleDefinition
  });

  try {
    scene.grantPassiveBubblesAtCombatStart([bubbleDie]);
    assert.deepEqual(played, [AUDIO_KEYS.bubbleCreate], 'the definition skillSfx reaches the Phaser sound system');
    scene.playPhaseSkillSfxForDie(bubbleDie, meta({ skillSfxKey: AUDIO_KEYS.bubbleCreate }));
    assert.deepEqual(played, [AUDIO_KEYS.bubbleCreate], 'an immediate duplicate create cue is suppressed');
    assert.equal(scene.consumeBubbleShield(bubbleDie, 'slow'), true);
    assert.deepEqual(played, [AUDIO_KEYS.bubbleCreate, AUDIO_KEYS.bubblePop]);
  } finally {
    storage.restore();
  }
});

test('a passive bubble with a target still plays the definition create cue', async () => {
  const bubbleDie = makeDie('bubble-passive-target', 'player', 2, 2);
  const enemy = makeDie('bubble-passive-enemy', 'enemy', 2, 0);
  const harness = createHarness([bubbleDie, enemy]);
  const bubbleDefinition: DiceDefinition = {
    ...definition,
    typeId: 'Bubble',
    title: 'Bubble',
    skills: [{
      type: 'Passive',
      title: 'Bubble',
      description: '',
      modifiers: { hasBubble: true, bubbleCount: 1, maxBubbleStacks: 1, bubbleIsCastOnSelf: true, skillSfx: AUDIO_KEYS.bubbleCreate }
    }]
  };
  const played: string[] = [];
  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = ((_scene, keys) => {
    played.push(typeof keys === 'string' ? keys : keys[0]!);
  }) as typeof AudioManager.playSfx;
  Object.assign(harness.scene, {
    renderDice: () => undefined,
    renderEnemyDice: () => undefined,
    getCombatDieName: () => 'Bubble',
    getConditionedDefinitionForInstance: () => bubbleDefinition
  });
  try {
    await harness.scene.applyPassiveSkillEffects(bubbleDie, enemy);
    assert.deepEqual(played, [AUDIO_KEYS.bubbleCreate]);
    assert.equal(harness.scene.getBubbleStacks(bubbleDie.instanceId), 1);
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }
});

test('active Bubble Shield plays the definition create cue only when it grants a bubble', async () => {
  const bubbleDie = makeDie('bubble-active', 'player', 2, 2);
  const ally = makeDie('bubble-active-ally', 'player', 2, 1);
  const harness = createHarness([bubbleDie, ally]);
  const bubbleDefinition: DiceDefinition = {
    ...definition,
    typeId: 'Bubble',
    title: 'Bubble',
    skills: [{
      type: 'Passive',
      title: 'Self-Bubbling',
      description: '',
      modifiers: { hasBubble: true, bubbleCount: 1, maxBubbleStacks: 1, bubbleIsCastOnSelf: true, triggersOncePerMatch: true }
    }, {
      type: 'Active',
      title: 'Bubble Shield',
      description: '',
      modifiers: { hasBubble: true, bubbleCount: 1, maxBubbleStacks: 1, skillTargeting: 'Random', onlyTargetsAllies: true, skillSfx: AUDIO_KEYS.bubbleCreate }
    }]
  };
  const played: string[] = [];
  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = ((_scene, keys) => {
    played.push(typeof keys === 'string' ? keys : keys[0]!);
  }) as typeof AudioManager.playSfx;
  Object.assign(harness.scene, {
    getDefinitionForInstance: () => bubbleDefinition,
    getConditionedDefinitionForInstance: () => bubbleDefinition,
    getCombatDieName: () => 'Bubble',
    renderDice: () => undefined,
    renderEnemyDice: () => undefined
  });
  const slot = { key: 'slot-1', title: 'Bubble Shield', manaNeeded: 5, skillIndex: 1 };

  try {
    await harness.scene.applyActiveSkillEffects(bubbleDie, ally, slot);
    assert.deepEqual(played, [AUDIO_KEYS.bubbleCreate]);
    assert.equal(harness.scene.getBubbleStacks(ally.instanceId), 1);

    harness.scene.applyBubbleResult(bubbleDie, {
      bubble: { count: 1, maxStacks: 1, criticalChanceIncrease: 0, criticalDamageIncrease: 0, castOnSelf: true, oncePerMatch: false, target: bubbleDie }
    });
    await harness.scene.applyActiveSkillEffects(bubbleDie, ally, slot);
    assert.deepEqual(played, [AUDIO_KEYS.bubbleCreate], 'a full board does not play a create cue');
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }
});

test('successful bubble pops play the bubble pop cue', () => {
  const bubbler = makeDie('bubbler', 'player', 2, 2);
  const harness = createHarness([bubbler]);
  const played: string[] = [];
  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = ((_scene, keys) => {
    played.push(typeof keys === 'string' ? keys : keys[0]!);
  }) as typeof AudioManager.playSfx;
  try {
    Object.assign(harness.scene, {
      cache: { audio: {} },
      renderDice: () => undefined,
      renderEnemyDice: () => undefined,
      getCombatDieName: () => 'Bubble'
    });
    const scene = harness.scene as unknown as {
      applyBubbleResult: (source: DiceInstanceState, result: { bubble?: { count: number; maxStacks: number; criticalChanceIncrease: number; criticalDamageIncrease: number; castOnSelf: boolean; oncePerMatch: boolean; target?: DiceInstanceState } }) => void;
      consumeBubbleShield: (target: DiceInstanceState, effect: string) => boolean;
    };
    scene.applyBubbleResult(bubbler, {
      bubble: {
        count: 1,
        maxStacks: 1,
        criticalChanceIncrease: 0,
        criticalDamageIncrease: 0,
        castOnSelf: true,
        oncePerMatch: false,
        target: bubbler
      }
    });
    assert.deepEqual(played, [], 'a grant takes its cue from the Bubble definition, not a hardcoded branch');
    assert.equal(scene.consumeBubbleShield(bubbler, 'slow'), true);
    assert.deepEqual(played, [AUDIO_KEYS.bubblePop]);
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }
});

test('bubble applications require a positive count and stack cap', () => {
  assert.equal(createBubbleApplication({ hasBubble: true, bubbleCount: 0 }), undefined);
  assert.equal(isActiveBubbleEligible({}), true, 'a non-Bubble active stays eligible');
  assert.equal(isActiveBubbleEligible({ hasBubble: true, bubbleCount: 0 }), false);
  assert.equal(isActiveBubbleEligible({ hasBubble: true, bubbleCount: 1, maxBubbleStacks: 0 }), false);
  assert.equal(createBubbleApplication({ hasBubble: true, maxBubbleStacks: 0 }), undefined);
  assert.equal(createBubbleApplication({ bubbleCount: 1, maxBubbleStacks: 1 }), undefined);
  const zeroRuntimeMeta = getRuntimeSkillMetaForTrigger({
    ...definition,
    skills: [{ type: 'Passive', title: 'Bubble', description: '', modifiers: { hasBubble: true, bubbleCount: 0, maxBubbleStacks: 0 } }]
  }, 'Passive');
  assert.equal(zeroRuntimeMeta.bubbleCount, 0, 'runtime parsing must preserve an explicit zero count');
  assert.equal(zeroRuntimeMeta.maxBubbleStacks, 0, 'runtime parsing must preserve an explicit zero stack cap');
  assert.equal(createBubbleApplication(zeroRuntimeMeta), undefined);
  assert.deepEqual(
    createBubbleApplication({ hasBubble: true }),
    { count: 1, maxStacks: 1, criticalChanceIncrease: 0, criticalDamageIncrease: 0, castOnSelf: false, oncePerMatch: false, target: undefined }
  );
});

test('bubble count distributes extra bubbles without raising the per-ally cap', () => {
  const bubbler = makeDie('bubbler', 'player', 2, 2);
  const ally = makeDie('ally', 'player', 2, 4);
  const otherAlly = makeDie('other-ally', 'player', 1, 4);
  const harness = createHarness([bubbler, ally, otherAlly]);
  const scene = harness.scene as unknown as {
    renderDice: () => void;
    renderEnemyDice: () => void;
    applyBubbleResult: (source: DiceInstanceState, result: { bubble?: { count: number; maxStacks: number; criticalChanceIncrease: number; criticalDamageIncrease: number; castOnSelf: boolean; oncePerMatch: boolean; target?: DiceInstanceState } }) => boolean;
    getBubbleStacks: (instanceId: string) => number;
  };
  scene.renderDice = () => undefined;
  scene.renderEnemyDice = () => undefined;

  assert.equal(scene.applyBubbleResult(bubbler, {
    bubble: {
      count: 3,
      maxStacks: 1,
      criticalChanceIncrease: 0,
      criticalDamageIncrease: 0,
      castOnSelf: false,
      oncePerMatch: false,
      target: ally
    }
  }), true);
  assert.equal(scene.getBubbleStacks(ally.instanceId), 1);
  assert.equal(scene.getBubbleStacks(otherAlly.instanceId), 1);
  assert.equal(scene.getBubbleStacks(bubbler.instanceId), 1);
});

test('a once-per-match multi-bubble grant fills its cap in one activation', () => {
  const bubbler = makeDie('bubbler-once', 'player', 2, 2);
  const harness = createHarness([bubbler]);
  const scene = harness.scene as unknown as {
    renderDice: () => void;
    renderEnemyDice: () => void;
    applyBubbleResult: (source: DiceInstanceState, result: { bubble?: { count: number; maxStacks: number; criticalChanceIncrease: number; criticalDamageIncrease: number; castOnSelf: boolean; oncePerMatch: boolean; target?: DiceInstanceState } }) => boolean;
    getBubbleStacks: (instanceId: string) => number;
  };
  scene.renderDice = () => undefined;
  scene.renderEnemyDice = () => undefined;
  const bubble = {
    count: 3,
    maxStacks: 3,
    criticalChanceIncrease: 0,
    criticalDamageIncrease: 0,
    castOnSelf: true,
    oncePerMatch: true,
    target: bubbler
  };

  assert.equal(scene.applyBubbleResult(bubbler, { bubble }), true);
  assert.equal(scene.getBubbleStacks(bubbler.instanceId), 3);
  assert.equal(scene.applyBubbleResult(bubbler, { bubble }), false);
  assert.equal(scene.getBubbleStacks(bubbler.instanceId), 3, 'the once record blocks later activations');
});

test('bubble grants and pops keep the die record in sync with every stack', () => {
  const bubbler = makeDie('bubbler', 'player', 2, 2);
  const harness = createHarness([bubbler]);
  const scene = harness.scene as unknown as {
    renderDice: () => void;
    renderEnemyDice: () => void;
    applyBubbleResult: (source: DiceInstanceState, result: { bubble?: { count: number; maxStacks: number; criticalChanceIncrease: number; criticalDamageIncrease: number; castOnSelf: boolean; oncePerMatch: boolean; target?: DiceInstanceState } }) => void;
    consumeBubbleShield: (target: DiceInstanceState, effect: string) => boolean;
    getBubbleStacks: (instanceId: string) => number;
  };
  scene.renderDice = () => undefined;
  scene.renderEnemyDice = () => undefined;
  scene.applyBubbleResult(bubbler, {
    bubble: {
      count: 3,
      maxStacks: 3,
      criticalChanceIncrease: 0.1,
      criticalDamageIncrease: 0,
      castOnSelf: true,
      oncePerMatch: false,
      target: bubbler
    }
  });
  assert.equal(scene.getBubbleStacks('bubbler'), 3, 'a grant is never clamped below its own count');
  assert.equal(harness.state.dice[0]?.bubbleStacks, 3);
  assert.equal(harness.state.dice[0]?.bubbleCriticalChance, 0.1);

  assert.equal(scene.consumeBubbleShield(bubbler, 'acceleration'), false, 'positive time statuses are not blocked');
  assert.equal(scene.getBubbleStacks('bubbler'), 3, 'a non-blockable effect leaves every bubble intact');
  assert.equal(scene.consumeBubbleShield(bubbler, 'slow'), true);
  assert.equal(scene.getBubbleStacks('bubbler'), 2);
  assert.equal(harness.state.dice[0]?.bubbleStacks, 2, 'popping a bubble updates the saved die record');
  scene.consumeBubbleShield(bubbler, 'poison');
  scene.consumeBubbleShield(bubbler, 'fracture');
  assert.equal(scene.getBubbleStacks('bubbler'), 0);
  assert.equal(harness.state.dice[0]?.bubbleStacks, undefined);
});

test('Liquid Split and Linked Clusters carded Bubble grants three stacks through the combat-start path', () => {
  const bubbleDie = makeDie('carded-bubble', 'player', 2, 2);
  const enemy = makeDie('carded-enemy', 'enemy', 2, 0);
  const harness = createHarness([bubbleDie, enemy]);
  let cards = createDungeonCardState();
  cards = pickDungeonCard(cards, createDungeonCard('Liquid Split', 'Rare', 'Bubble'));
  cards = pickDungeonCard(cards, createDungeonCard('Linked Clusters', 'Legendary', 'Bubble'));
  const bubble = JSON.parse(readFileSync('public/gamedata/DiceDefinitions/Bubble.dice', 'utf8')) as DiceDefinition;
  const cardedBubble = applyDungeonCardStats(bubble, getDungeonCardEffects(cards, 'Bubble'), 1);
  Object.assign(harness.scene, {
    getDefinitionForInstance: (die: DiceInstanceState) => die.instanceId === bubbleDie.instanceId ? cardedBubble : definition,
    getConditionedDefinitionForInstance: (die: DiceInstanceState) => die.instanceId === bubbleDie.instanceId ? cardedBubble : definition,
    renderDice: () => undefined,
    renderEnemyDice: () => undefined,
    getCombatDieName: (die: DiceInstanceState) => die.instanceId
  });
  harness.state.dice = [bubbleDie, enemy];

  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = (() => undefined) as typeof AudioManager.playSfx;
  try {
    (harness.scene as unknown as { grantPassiveBubblesAtCombatStart: (dice: DiceInstanceState[]) => void })
      .grantPassiveBubblesAtCombatStart([bubbleDie]);
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }

  assert.equal(harness.scene.getBubbleStacks(bubbleDie.instanceId), 3);
  assert.equal(harness.state.dice.find((die) => die.instanceId === bubbleDie.instanceId)?.bubbleStacks, 3);
});

test('active Bubble ignores an out-of-range ally and falls back to the caster', () => {
  const attacker = makeDie('bubble-range-attacker', 'player', 0, 4);
  const ally = makeDie('bubble-range-ally', 'player', 0, 0);
  const harness = createHarness([attacker, ally]);
  const activeDefinition: DiceDefinition = {
    ...definition,
    range: 1,
    skills: [{
      type: 'Active',
      title: 'Bubble Shield',
      description: '',
      manaNeeded: 1,
      modifiers: {
        hasBubble: true,
        bubbleCount: 1,
        maxBubbleStacks: 1,
        bubbleIsCastOnSelf: false,
        onlyTargetsAllies: true,
        skillTargeting: 'Random'
      }
    }]
  };
  Object.assign(harness.scene, {
    getDefinitionForInstance: () => activeDefinition,
    getEffectiveAttackRange: () => 1
  });
  const target = (harness.scene as unknown as {
    getActiveTargetForSlot: (die: DiceInstanceState, runtimeMeta: DiceSkillRuntimeMeta) => DiceInstanceState | undefined;
  }).getActiveTargetForSlot(attacker, getRuntimeSkillMetaForTrigger(activeDefinition, 'Active'));

  assert.equal(target?.instanceId, attacker.instanceId);
});

test('active Bubble ignores an infiltrated ally on the opposing board side', () => {
  const attacker = makeDie('bubble-side-attacker', 'player', 0, 4);
  const ally = makeDie('bubble-side-ally', 'player', 0, 3);
  const harness = createHarness([attacker, ally]);
  const activeDefinition: DiceDefinition = {
    ...definition,
    range: 5,
    skills: [{
      type: 'Active',
      title: 'Bubble Shield',
      description: '',
      manaNeeded: 1,
      modifiers: {
        hasBubble: true,
        bubbleCount: 1,
        maxBubbleStacks: 1,
        bubbleIsCastOnSelf: false,
        onlyTargetsAllies: true,
        skillTargeting: 'Random'
      }
    }]
  };
  Object.assign(harness.scene, {
    getDefinitionForInstance: () => activeDefinition,
    getBoardSideForDie: (die: DiceInstanceState) => die.instanceId === ally.instanceId ? 'enemy' as const : die.ownerId
  });
  const target = (harness.scene as unknown as {
    getActiveTargetForSlot: (die: DiceInstanceState, runtimeMeta: DiceSkillRuntimeMeta) => DiceInstanceState | undefined;
  }).getActiveTargetForSlot(attacker, getRuntimeSkillMetaForTrigger(activeDefinition, 'Active'));

  assert.equal(target?.instanceId, attacker.instanceId);
});


test('revive application owns stats and state restoration', () => {
  const application = resolveReviveApplication({
    meta: meta({ hasRevive: true, reviveChance: 1, reviveHealth: 0.5, reviveAttack: 0.5 }),
    previousRevives: 0,
    hasOtherLiving: true,
    cardRevives: 0,
    maxHealth: 100,
    baseAttack: 40
  });
  assert.equal(application.revived, true);
  assert.equal(application.nextReviveCount, 1);
  assert.deepEqual(application.stats, { maxHealth: 100, currentHealth: 50, attack: 20 });

  const die = makeDie('revive-application', 'player', 2, 2, 0);
  die.isDestroyed = true;
  die.gridPosition = undefined;
  const restored = reviveDiceInState(
    { turn: 1, combatPhase: 'idle', reviveCounts: {}, dice: [die] },
    die,
    application,
    { row: 2, col: 2 }
  );
  assert.equal(restored.dice[0]?.isDestroyed, false);
  assert.equal(restored.dice[0]?.currentHealth, 50);
  assert.deepEqual(restored.dice[0]?.gridPosition, { row: 2, col: 2 });
  assert.equal(restored.reviveCounts?.[die.instanceId], 1);

  const cardRevive = resolveReviveApplication({
    meta: undefined,
    previousRevives: 0,
    hasOtherLiving: false,
    cardRevives: 1,
    maxHealth: 100
  });
  assert.equal(cardRevive.revived, true);
  assert.equal(cardRevive.cardRevive, true);
  assert.equal(cardRevive.stats?.currentHealth, 100);
});

test('revive eligibility owns chance decay, caps and last-stand rules', () => {
  assert.equal(resolveReviveChance(meta({ hasRevive: true, reviveChance: 0.8, reviveChanceRate: 0.5 }), 2), 0.2);
  assert.equal(resolveReviveChance(meta({ hasRevive: true, reviveChance: 2 }), 0), 1);
  assert.equal(resolveReviveChance(meta({ hasRevive: true }), 0), undefined);
  assert.equal(canReviveFromSkill(meta({ hasRevive: true, reviveChance: 1, maxRevives: 2 }), 1, true), true);
  assert.equal(canReviveFromSkill(meta({ hasRevive: true, reviveChance: 1, maxRevives: 2 }), 2, true), false);
  assert.equal(canReviveFromSkill(meta({ hasRevive: true, reviveChance: 1, dontReviveWhenLastOneStanding: true }), 0, false), false);
  assert.equal(canReviveFromSkill(meta({ hasRevive: true, reviveChance: 1, dontReviveWhenLastOneStanding: true }), 0, true), true);
  assert.equal(canReviveFromSkill(meta({ reviveChance: 1 }), 0, true), false, 'reviveChance alone does not grant revive');
});

test('picking Die Revive returns every fallen die of the type to hand', () => {
  const sniper = makeDie('player-Sniper-1', 'player', 2, 2);
  const dualityCopy = makeDie('player-Sniper-1:dual', 'player', 2, 3);
  const standing = makeDie('player-Sniper-2', 'player', 1, 1);
  const otherType = makeDie('player-Fire-1', 'player', 0, 0);
  for (const die of [sniper, dualityCopy, standing]) die.typeId = 'Sniper';
  otherType.typeId = 'Fire';
  for (const die of [sniper, dualityCopy, otherType]) {
    die.isDestroyed = true;
    die.currentHealth = 0;
    die.gridPosition = undefined;
  }
  const harness = createHarness([sniper, dualityCopy, standing, otherType]);
  const cardState = pickDungeonCard(
    { ...createDungeonCardState(), pendingDraws: 99 },
    createDungeonCard('Die Revive', 'Legendary', 'Sniper')
  );
  const released: string[] = [];
  const scene = harness.scene as unknown as {
    tryImmediateDungeonCardRevive: (typeId: string) => void;
    dungeon: { state: { cardState: typeof cardState } };
    reviveCountByInstance: Map<string, number>;
    defeatLedger: { release: (instanceId: string) => void };
  };
  scene.dungeon = { state: { cardState } };
  scene.reviveCountByInstance = new Map();
  scene.defeatLedger = { release: (instanceId) => released.push(instanceId) };

  scene.tryImmediateDungeonCardRevive('Sniper');

  const dice = harness.scene.gameState.dice;
  const revived = dice.filter((die) => die.typeId === 'Sniper' && !die.isDestroyed);
  assert.deepEqual(
    revived.map((die) => die.instanceId).sort(),
    ['player-Sniper-1', 'player-Sniper-1:dual', 'player-Sniper-2'],
    'every fallen Sniper, Duality copy included, revives'
  );
  for (const instanceId of ['player-Sniper-1', 'player-Sniper-1:dual']) {
    const die = dice.find((candidate) => candidate.instanceId === instanceId)!;
    assert.equal(die.zone, 'hand', `${instanceId} waits in hand for placement`);
    assert.equal(die.gridPosition, undefined);
    assert.equal(die.currentHealth, die.maxHealth);
    assert.equal(die.attacksRemaining, 0);
    assert.equal(die.hasFinishedAttacking, true);
    assert.equal(harness.scene.gameState.reviveCounts?.[instanceId], 1, `${instanceId} spends one token`);
  }
  assert.equal(
    dice.find((die) => die.instanceId === otherType.instanceId)!.isDestroyed,
    true,
    'a different die type stays defeated'
  );
  assert.deepEqual(released.sort(), ['player-Sniper-1', 'player-Sniper-1:dual']);
  assert.deepEqual(
    [...scene.reviveCountByInstance.entries()].sort(),
    [['player-Sniper-1', 1], ['player-Sniper-1:dual', 1]]
  );
});

test('Die Revive charges show REVIVES X from the remaining per-die tokens', () => {
  assert.equal(formatReviveNote(2), 'REVIVES 2');
  assert.equal(formatReviveNote(0), 'REVIVES 0');
  assert.equal(formatReviveNote(-1), 'REVIVES 0');
  assert.equal(formatReviveNote(undefined), '');
  assert.equal(formatReviveNote(Number.NaN), '');
  assert.equal(
    formatSkillSubheader({ soul: 'SOULS 1', revive: 'REVIVES 2', scope: 'SCOPE STACKS 0', shield: 'SHIELD 5' }),
    'SOULS 1 • REVIVES 2 • SCOPE STACKS 0 • SHIELD 5'
  );
  assert.equal(formatSkillSubheader({ revive: 'REVIVES 2' }), 'REVIVES 2');

  const scene = Object.create(BattleScene.prototype) as any;
  Object.assign(scene, {
    getDungeonCardEffectsForDie: () => ({ extraRevives: 2 }),
    reviveCountByInstance: new Map([['a-1', 1]]),
    gameState: { reviveCounts: {}, dice: [] }
  });
  const die = makeDie('a-1', 'player', 1, 1);

  assert.equal(scene.getDungeonCardReviveNote(die), 'REVIVES 1');

  scene.reviveCountByInstance.clear();
  scene.gameState.reviveCounts = { 'a-1': 2 };
  assert.equal(scene.getDungeonCardReviveNote(die), 'REVIVES 0');

  scene.getDungeonCardEffectsForDie = () => undefined;
  assert.equal(scene.getDungeonCardReviveNote(die), '', 'dice without the card show no revive readout');
});

test('Die Revive builds a rollable hand container for the revived die', () => {
  const fallen = makeDie('player-Sniper-1', 'player', 2, 2);
  fallen.typeId = 'Sniper';
  fallen.isDestroyed = true;
  fallen.currentHealth = 0;
  fallen.gridPosition = undefined;
  const standing = makeDie('player-Sniper-2', 'player', 1, 1);
  standing.typeId = 'Sniper';
  standing.zone = 'hand';
  standing.gridPosition = undefined;
  const cardState = pickDungeonCard(
    { ...createDungeonCardState(), pendingDraws: 99 },
    createDungeonCard('Die Revive', 'Epic', 'Sniper')
  );
  const makeDisplayObject = (): any => {
    const object: any = {
      setFillStyle: () => object,
      setStrokeStyle: () => object,
      setData: () => object,
      setOrigin: () => object,
      setName: (value: string) => { object.name = value; return object; },
      setText: (value: string) => { object.text = value; return object; },
      setColor: () => object,
      setVisible: () => object,
      setAlpha: () => object,
      setPosition: () => object,
      setScale: () => object,
      setDepth: () => object
    };
    return object;
  };
  const makeContainer = (): any => {
    const container: any = {
      list: [],
      x: 0,
      y: 0,
      destroyed: false,
      add: (children: any) => {
        container.list.push(...(Array.isArray(children) ? children : [children]));
        return container;
      },
      setSize: () => container,
      setInteractive: () => container,
      on: () => container,
      setScale: () => container,
      setDepth: () => container,
      setVisible: () => container,
      getBounds: () => ({ centerX: container.x, centerY: container.y }),
      destroy: () => { container.destroyed = true; }
    };
    return container;
  };
  const scene = Object.create(BattleScene.prototype) as BattleScene & {
    createHandArea: () => void;
    rollAllDice: () => void;
    tryImmediateDungeonCardRevive: (typeId: string, refreshHand?: boolean) => void;
    currentHandOrder: string[];
    handDice: Map<string, any>;
    dicePips: Map<string, number>;
    diceRolled: boolean;
  };
  Object.assign(scene, {
    add: {
      container: () => makeContainer(),
      rectangle: () => makeDisplayObject(),
      text: () => makeDisplayObject()
    },
    input: { setDraggable: () => undefined },
    scale: { width: 1280, height: 720 },
    gameState: { turn: 1, combatPhase: 'idle', reviveCounts: {}, dice: [fallen, standing] },
    dungeon: { state: { cardState } },
    reviveCountByInstance: new Map(),
    defeatLedger: { release: () => undefined },
    gamePhase: { stage: 'placement' },
    diceRolled: false,
    multiplayer: { isActive: false },
    handDice: new Map(),
    currentHandOrder: [],
    dicePips: new Map(),
    definitions: new Map([['Sniper', definition]]),
    instanceDefinitionOverrides: new Map(),
    getDefinitionForInstance: () => definition,
    getPipSidesForDie: () => 6,
    renderHandStatusEffects: () => undefined,
    renderReverseIndicator: () => undefined,
    autoPlaceDisorientedDice: () => undefined,
    updateCombatButtonState: () => undefined,
    transforms: {
      getTransformedVisual: () => undefined,
      tryAdvancePipTriggeredTransform: () => undefined
    },
    debug: { log: () => undefined },
    getCombatDieName: (die: DiceInstanceState) => die.instanceId
  });
  Object.defineProperty(scene, 'battleHud', {
    value: { log: () => undefined, setRollAction: () => undefined }
  });

  scene.createHandArea();
  assert.deepEqual(scene.currentHandOrder, ['player-Sniper-2']);
  const standingContainer = scene.handDice.get('player-Sniper-2')!;

  scene.tryImmediateDungeonCardRevive('Sniper', true);

  assert.deepEqual([...scene.currentHandOrder].sort(), ['player-Sniper-1', 'player-Sniper-2']);
  assert.deepEqual([...scene.handDice.keys()].sort(), ['player-Sniper-1', 'player-Sniper-2']);
  assert.equal(standingContainer.destroyed, true, 'the refresh replaces the stale hand container');
  const revivedContainer = scene.handDice.get('player-Sniper-1')!;
  assert.ok(revivedContainer.list.some((object: any) => object.name === 'pipText'));

  const originalPlaySfx = AudioManager.playSfx;
  AudioManager.playSfx = (() => undefined) as typeof AudioManager.playSfx;
  try {
    scene.rollAllDice();
  } finally {
    AudioManager.playSfx = originalPlaySfx;
  }

  assert.equal(scene.diceRolled, true);
  const pips = scene.dicePips.get('player-Sniper-1');
  assert.ok(typeof pips === 'number' && pips >= 1 && pips <= 6, `revived die rolled pips: ${pips}`);
  const pipText = revivedContainer.list.find((object: any) => object.name === 'pipText');
  assert.equal(pipText.text, `${pips}♦`, 'the revived die shows its rolled pip in the hand');
});

test('runCombatLoop retries a heal with no injured ally and resolves every projectile', async () => {
  const healer = makeDie('healer', 'player', 2, 4);
  const ally = makeDie('injured-ally', 'player', 2, 2, 200);
  ally.maxHealth = 200;
  ally.attacksRemaining = 0;
  ally.hasFinishedAttacking = true;
  const definitionWithProjectiles: DiceDefinition = {
    ...definition,
    attack: 30,
    skills: [{
      type: 'Passive',
      title: 'Mending Volley',
      description: '',
      modifiers: { healOnAttack: true, projectileCount: 2 }
    }]
  };
  const { harness, host } = createCombatLoopHarness([healer, ally], definitionWithProjectiles);
  Object.assign(harness.scene, {
    findSkillTargetForArena: () => ally.currentHealth < ally.maxHealth ? ally : undefined,
    getWeakestInjuredAlly: () => ally.currentHealth < ally.maxHealth ? ally : undefined,
    delayCombatPaced: async () => {
      if (host.healingWaitByInstance.size > 0) ally.currentHealth = 100;
      return true;
    }
  });

  await host.runCombatLoop();

  const healedAlly = harness.scene.gameState.dice.find((die) => die.instanceId === ally.instanceId)!;
  assert.equal(healedAlly.currentHealth, 190, `ally health: ${healedAlly.currentHealth}`);
  assert.equal(harness.logs.some((line) => line.includes('holds its attack until a damaged ally is available')), true, `hold log missing: ${harness.logs.join(' | ')}`);
  assert.equal(harness.logs.some((line) => line.includes('heals injured-ally 3 times for 90 health')), true, `heal log missing: ${harness.logs.join(' | ')}`);
  const spentHealer = harness.scene.gameState.dice.find((die) => die.instanceId === healer.instanceId)!;
  assert.equal(spentHealer.attacksRemaining, 0, `attacks remaining: ${spentHealer.attacksRemaining}`);
  assert.equal(spentHealer.hasFinishedAttacking, true, `finished: ${spentHealer.hasFinishedAttacking}`);
});

test('BattleScene Furthest tie-breaks toward the higher row like the server', () => {
  const low = makeDie('low', 'enemy', 0, 2);
  const high = makeDie('high', 'enemy', 4, 2);
  const harness = createHarness([low, high]);
  const selectTargetCandidate = Object.getPrototypeOf(harness.scene).selectTargetCandidate as (
    this: BattleScene,
    candidates: Array<{ die: DiceInstanceState; distance: number }>,
    mode: 'Furthest'
  ) => DiceInstanceState | undefined;

  const selected = selectTargetCandidate.call(harness.scene, [
    { die: low, distance: 3 },
    { die: high, distance: 3 }
  ], 'Furthest');

  assert.equal(selected?.instanceId, 'high');
});

test('passive skillTargeting overrides the basic-attack targeting mode', () => {
  const attacker = makeDie('targeting-attacker', 'player', 2, 4);
  const low = makeDie('targeting-low', 'enemy', 1, 2);
  const high = makeDie('targeting-high', 'enemy', 3, 2);
  const harness = createHarness([attacker, low, high]);
  const passiveDefinition: DiceDefinition = {
    ...definition,
    targetingMode: 'Nearest',
    skills: [{ type: 'Passive', title: 'Long Gaze', description: '', modifiers: { skillTargeting: 'Furthest' } }]
  };
  Object.assign(harness.scene, {
    getDefinitionForInstance: () => passiveDefinition,
    getBaseDefinitionForInstance: () => passiveDefinition,
    getConditionedDefinitionForInstance: () => passiveDefinition,
    avoidChanceIgnoredTargetByInstance: new Map()
  });
  (harness.scene as unknown as { findSkillTargetForArena: unknown }).findSkillTargetForArena =
    Object.getPrototypeOf(harness.scene).findSkillTargetForArena;
  delete (harness.scene as unknown as { selectTargetCandidate?: unknown }).selectTargetCandidate;
  const findAttackTargetForArena = Object.getPrototypeOf(harness.scene).findAttackTargetForArena as (
    this: BattleScene,
    die: DiceInstanceState
  ) => DiceInstanceState | undefined;

  const selected = findAttackTargetForArena.call(harness.scene, attacker);

  assert.equal(selected?.instanceId, 'targeting-high');
});

test('runCombatLoop resolves a multi-projectile basic attack as one same-target volley', async () => {
  const shooter = makeDie('shooter', 'player', 2, 4);
  const target = makeDie('primary', 'enemy', 2, 2);
  const backup = makeDie('backup', 'enemy', 2, 0);
  for (const foe of [target, backup]) {
    foe.attacksRemaining = 0;
    foe.hasFinishedAttacking = true;
  }
  const multiShotDefinition: DiceDefinition = {
    ...definition,
    attack: 10,
    skills: [{
      type: 'Passive',
      title: 'Scatter Shot',
      description: '',
      modifiers: { projectileCount: 2 }
    }]
  };
  const { harness, host } = createCombatLoopHarness([shooter, target, backup], multiShotDefinition, {
    findAttackTargetForArena: () => target,
    findSkillTargetForArena: () => backup,
    scopeState: new ScopeState()
  });

  await host.runCombatLoop();

  const primary = harness.scene.gameState.dice.find((die) => die.instanceId === target.instanceId)!;
  const secondary = harness.scene.gameState.dice.find((die) => die.instanceId === backup.instanceId)!;
  assert.equal(primary.currentHealth, 70, `primary health: ${primary.currentHealth}`);
  assert.equal(secondary.currentHealth, 100, `secondary health: ${secondary.currentHealth}`);
  assert.deepEqual(harness.damages, [30], 'all three projectiles land in one combined damage event');
  assert.equal(harness.hitCounts.get(target.instanceId), 1, 'the volley resolves once, not as rapid fire');
});

test('a lethal multi-projectile volley resolves once before a revive', async () => {
  const shooter = makeDie('volley-shooter', 'player', 2, 4);
  const target = makeDie('reviving-target', 'enemy', 2, 2, 10);
  target.maxHealth = 10;
  target.attacksRemaining = 0;
  target.hasFinishedAttacking = true;
  const volleyDefinition: DiceDefinition = {
    ...definition,
    attack: 10,
    skills: [{ type: 'Passive', title: 'Triple Shot', description: '', modifiers: { projectileCount: 2 } }]
  };
  const { harness, host } = createCombatLoopHarness([shooter, target], volleyDefinition, {
    findAttackTargetForArena: () => target
  });
  const originalApplyDamage = harness.scene.applyDamageWithRevive.bind(harness.scene);
  harness.scene.applyDamageWithRevive = (instanceId, damage, options) => {
    const hit = originalApplyDamage(instanceId, damage, options);
    if (hit.defeated) {
      target.currentHealth = target.maxHealth;
      target.isDestroyed = false;
      target.gridPosition = { row: 2, col: 2 };
    }
    return hit;
  };

  await host.runCombatLoop();

  assert.deepEqual(harness.damages, [30], 'all three projectiles are part of one lethal strike');
  assert.equal(harness.hitCounts.get(target.instanceId), 1, 'the revived target does not take a second rapid-fire hit');
  assert.equal(target.currentHealth, 10, 'the revive happens after the whole volley, not between shots');
});

test('strike-first multi-projectile basics resolve as one volley', async () => {
  const assassin = makeDie('strike-assassin', 'player', 2, 4);
  const target = makeDie('strike-target', 'enemy', 2, 2, 1_000);
  target.maxHealth = 1_000;
  target.attacksRemaining = 0;
  target.hasFinishedAttacking = true;
  const strikeDefinition: DiceDefinition = {
    ...definition,
    attack: 10,
    skills: [{ type: 'Passive', title: 'First Strike', description: '', modifiers: { strikeFirst: true, projectileCount: 2 } }]
  };
  const { harness, host } = createCombatLoopHarness([assassin, target], strikeDefinition, {
    findAttackTargetForArena: () => target,
    getMaxHpBasicAttackBonus: () => 0,
    getCombanityDamageMultiplier: () => 1
  });

  await host.runCombatLoop();

  assert.deepEqual(harness.damages, [30], 'strike-first projectiles land as one combined volley');
  assert.equal(harness.hitCounts.get(target.instanceId), 1, 'strike-first does not resolve a separate crit per projectile');
  assert.equal(target.currentHealth, 970);
});

test('runCombatLoop fires projectile plus Rapid Fire shots at the locked target', async () => {
  const sniper = makeDie('sniper', 'player', 2, 4);
  const target = makeDie('target', 'enemy', 2, 2, 1_000);
  target.maxHealth = 1_000;
  const backup = makeDie('backup', 'enemy', 2, 0);
  for (const foe of [target, backup]) {
    foe.attacksRemaining = 0;
    foe.hasFinishedAttacking = true;
  }
  const scopeDefinition: DiceDefinition = {
    ...definition,
    skills: [{
      type: 'Passive',
      title: 'Marked In',
      description: '',
      modifiers: { hasScope: true, scopeChance: 1, scopeDamageMult: 10, projectileCount: 1, rapidFireIncrease: 1 }
    }]
  };
  const scopeTargets: string[] = [];
  const { harness, host } = createCombatLoopHarness([sniper, target, backup], scopeDefinition, {
    findAttackTargetForArena: () => target,
    findSkillTargetForArena: () => target.isDestroyed ? backup : target,
    getDungeonScopeShotPlan: () => ({ target, meta: getRuntimeSkillMeta(scopeDefinition) }),
    executeDungeonScopeShot: async (_attacker: DiceInstanceState, shotTarget: DiceInstanceState) => {
      scopeTargets.push(shotTarget.instanceId);
      const defeated = shotTarget.instanceId === target.instanceId;
      if (defeated) {
        target.isDestroyed = true;
        target.currentHealth = 0;
        target.gridPosition = undefined;
      }
      return { dealt: 400, absorbed: 0, defeated, killed: defeated, critical: false, stacks: defeated ? 1 : 0 };
    }
  });

  await host.runCombatLoop();

  assert.deepEqual(scopeTargets, ['target'], 'the scope volley locks one target and resolves as a single strike');
  assert.ok(harness.logs.some((line) => line.includes('Scope kill confirmed')), `scope kill log missing: ${harness.logs.join(' | ')}`);
  const spentSniper = harness.scene.gameState.dice.find((die) => die.instanceId === sniper.instanceId)!;
  assert.equal(spentSniper.attacksRemaining, 0, `attacks remaining: ${spentSniper.attacksRemaining}`);
});

test('runCombatLoop routes a marked scope healer through scope shots and stops when the ally is full', async () => {
  const sniper = makeDie('sniper', 'player', 2, 4);
  const ally = makeDie('scope-ally', 'player', 2, 2, 990);
  ally.maxHealth = 1_000;
  ally.attacksRemaining = 0;
  ally.hasFinishedAttacking = true;
  const enemy = makeDie('scope-enemy', 'enemy', 2, 0);
  enemy.attacksRemaining = 0;
  enemy.hasFinishedAttacking = true;
  const scopeDefinition: DiceDefinition = {
    ...definition,
    attack: 30,
    skills: [{
      type: 'Passive',
      title: 'Mending Scope',
      description: '',
      modifiers: { hasScope: true, scopeChance: 1, scopeDamageMult: 10, projectileCount: 3, healOnAttack: true }
    }]
  };
  const scopeTargets: string[] = [];
  const { harness, host } = createCombatLoopHarness([sniper, ally, enemy], scopeDefinition, {
    findAttackTargetForArena: () => enemy,
    findSkillTargetForArena: () => ally.currentHealth < ally.maxHealth ? ally : undefined,
    getWeakestInjuredAlly: () => ally.currentHealth < ally.maxHealth ? ally : undefined,
    getDungeonScopeShotPlan: () => ({ target: ally, meta: getRuntimeSkillMeta(scopeDefinition) }),
    executeDungeonScopeShot: async (
      attacker: DiceInstanceState,
      shotTarget: DiceInstanceState,
      damage: number,
      shotMeta: ReturnType<typeof meta>,
      critical?: boolean,
      proportionalDamage?: number,
      shots?: number
    ) => {
      scopeTargets.push(shotTarget.instanceId);
      const original = Object.getPrototypeOf(harness.scene).executeDungeonScopeShot as (
        this: typeof harness.scene,
        source: DiceInstanceState,
        target: DiceInstanceState,
        basicDamage: number,
        metaValue: ReturnType<typeof meta>,
        preRolledCritical?: boolean,
        proportional?: number,
        shotCount?: number
      ) => Promise<{ dealt: number; absorbed: number; defeated: boolean; killed: boolean; critical: boolean; stop?: boolean; stacks: number }>;
      return original.call(harness.scene, attacker, shotTarget, damage, shotMeta, critical, proportionalDamage, shots);
    }
  });

  await host.runCombatLoop();

  assert.deepEqual(scopeTargets, ['scope-ally'], 'the scope branch runs before the generic heal branch and stops once the target is full');
  assert.equal(harness.scene.gameState.dice.find((die) => die.instanceId === ally.instanceId)?.currentHealth, 1_000);
  assert.equal(harness.scene.gameState.dice.find((die) => die.instanceId === sniper.instanceId)?.attacksRemaining, 0);
});

test('runCombatLoop applies a multi-projectile scope volley with unamplified proportional damage', async () => {
  const sniper = makeDie('scope-volley-sniper', 'player', 2, 4);
  const target = makeDie('scope-volley-target', 'enemy', 2, 2, 1_000);
  target.maxHealth = 1_000;
  target.attacksRemaining = 0;
  target.hasFinishedAttacking = true;
  const scopeDefinition: DiceDefinition = {
    ...definition,
    attack: 30,
    skills: [{
      type: 'Passive',
      title: 'Marked In',
      description: '',
      modifiers: {
        hasScope: true,
        scopeChance: 1,
        scopeDamageMult: 10,
        projectileCount: 2,
        targetCurrentHpBonusRate: 0.1
      }
    }]
  };
  const { harness, host } = createCombatLoopHarness([sniper, target], scopeDefinition, {
    findAttackTargetForArena: () => target,
    findSkillTargetForArena: () => target,
    getDungeonScopeShotPlan: () => ({ target, meta: getRuntimeSkillMeta(scopeDefinition) })
  });

  await host.runCombatLoop();

  // Per shot: 30 attack x10 scope = 300, plus 100 current-HP bonus outside the multiplier. Three shots: 1200.
  assert.deepEqual(harness.damages, [1_200], 'the volley applies core and proportional damage once');
  assert.equal(harness.hitCounts.get(target.instanceId), 1, 'the scope volley resolves as one hit');
});

test('ordinary healOnAttack heals the weakest ally and reports critical ricochets', () => {
  const healer = makeDie('healer', 'player', 2, 4);
  const weakest = makeDie('weakest-ally', 'player', 2, 2, 10);
  const ricochet = makeDie('ricochet-ally', 'player', 2, 3, 50);
  const harness = createHarness([healer, weakest, ricochet]);
  harness.scene.healDie = ((instanceId: string, amount: number) => {
    const target = harness.state.dice.find((die) => die.instanceId === instanceId)!;
    const healed = Math.min(amount * 2, target.maxHealth - target.currentHealth);
    target.currentHealth += healed;
    return { healed, appliedHealed: healed, critical: true };
  }) as never;
  const scene = harness.scene as unknown as {
    applyBasicHeal: (
      attacker: DiceInstanceState,
      meta: DiceSkillRuntimeMeta
    ) => { healed: number; ricochetHealed: number; critical: boolean; affectedIds: string[]; primaryTargetId?: string; details: string[] };
  };

  const result = scene.applyBasicHeal(healer, meta({
    healOnAttack: true,
    hasRicochet: true,
    ricochetCount: 1,
    ricochetRange: 2,
    ricochetDropOff: 0.5
  }));
  assert.equal(result.primaryTargetId, 'weakest-ally');
  assert.equal(result.healed, 90, 'the primary heal uses healDie returned/capped amount');
  assert.equal(result.ricochetHealed, 50, 'the ricochet heal uses its own returned/capped amount');
  assert.equal(result.critical, true);
  assert.deepEqual(result.affectedIds, ['weakest-ally', 'ricochet-ally']);
  assert.ok(result.details.some((detail) => detail.includes('Ricochet heals') && detail.includes('50 health')));

  weakest.currentHealth = weakest.maxHealth;
  ricochet.currentHealth = ricochet.maxHealth;
  const noTarget = scene.applyBasicHeal(healer, meta({ healOnAttack: true }));
  assert.deepEqual(noTarget, { healed: 0, ricochetHealed: 0, critical: false, affectedIds: [], details: [] });
});

test('revenge and ricochet plans do not trigger without hits or bounces', () => {
  const revengeDefinition: DiceDefinition = {
    ...definition,
    skills: [{
      type: 'Passive',
      title: 'Revenge',
      description: '',
      modifiers: { hasRevenge: true, revengeThresholdRate: 0.5, revengeHits: 0, revengeDamage: 7 }
    }]
  };
  const revengeDie = makeDie('revenge-zero', 'player', 2, 2);
  assert.equal(resolveRevengeResolution(revengeDie, revengeDefinition, 1, 80, 40), undefined);
  const oneHit = {
    ...revengeDefinition,
    skills: [{ ...revengeDefinition.skills[0]!, modifiers: { ...revengeDefinition.skills[0]!.modifiers, revengeHits: 1 } }]
  };
  assert.equal(resolveRevengeResolution(revengeDie, oneHit, 1, 80, 40)?.hits, 1);

  const attacker = makeDie('ricochet-attacker', 'player', 2, 4);
  const target = makeDie('ricochet-target', 'enemy', 2, 2);
  const ricochetMeta = meta({ hasRicochet: true, ricochetCount: 1, ricochetRange: 2 });
  assert.equal(planRicochet({
    attacker,
    target,
    dice: [attacker, target],
    meta: ricochetMeta,
    boardSideForDie: (die) => die.ownerId,
    sameSideDistance: () => 1,
    crossBoardDistance: () => 1,
    baseDamage: 10
  }), undefined, 'no second foe means no bounce plan');

  const injuredAlly = makeDie('ricochet-ally', 'player', 2, 3, 50);
  assert.deepEqual(planRicochetHeal({
    meta: ricochetMeta,
    healAmount: 10,
    primary: attacker,
    dice: [attacker, injuredAlly],
    distance: () => 1
  }), [], 'ricochet healing requires healOnAttack');
  assert.equal(planRicochetHeal({
    meta: meta({ hasRicochet: true, healOnAttack: true, ricochetCount: 1, ricochetRange: 2 }),
    healAmount: 10,
    primary: attacker,
    dice: [attacker, injuredAlly],
    distance: () => 1
  }).length, 1);
});

test('Holy Sword heals an ally instead of damaging it when healOnAttack is set', async () => {
  const sword = makeDie('healer', 'player', 2, 4);
  const ally = makeDie('ally', 'player', 2, 2, 40);
  ally.maxHealth = 1000;
  const harness = createHarness([sword, ally]);
  const heals: Array<{ instanceId: string; amount: number }> = [];
  harness.scene.healDie = ((instanceId: string, amount: number) => {
    heals.push({ instanceId, amount });
    return { healed: amount, appliedHealed: amount, critical: false };
  }) as never;
  harness.scene.getBasicAttackProjectileCount = () => 1;
  harness.scene.spendBasicAttack = () => 1;
  const result = await (harness.scene as unknown as {
    executeHolySwordBasicAttack: (
      attacker: DiceInstanceState,
      target: DiceInstanceState,
      meta: DiceSkillRuntimeMeta
    ) => Promise<{ procced: boolean; dealt: number }>;
  }).executeHolySwordBasicAttack(sword, ally, meta({
    hasHolySword: true,
    holySwordChance: 1,
    holySwordProportionalAmount: 0.08,
    holySwordProportionalType: 'max',
    healOnAttack: true
  }));
  assert.equal(result.procced, true);
  assert.equal(result.dealt, 80, 'heals 8% of the ally\'s max HP');
  assert.deepEqual(heals, [{ instanceId: 'ally', amount: 80 }]);
  assert.deepEqual(harness.damages, [], 'a heal-on-attack Holy Sword must not deal damage');
});

test('Holy Sword resolves its heal volley once and keeps the attack when the heal is empty', async () => {
  const sword = makeDie('healer', 'player', 2, 4);
  const ally = makeDie('ally', 'player', 2, 2, 40);
  ally.maxHealth = 1000;
  const harness = createHarness([sword, ally]);
  const heals: number[] = [];
  harness.scene.healDie = ((instanceId: string, amount: number) => {
    const target = harness.state.dice.find((die) => die.instanceId === instanceId)!;
    const healed = Math.min(amount, target.maxHealth - target.currentHealth);
    target.currentHealth += healed;
    heals.push(healed);
    return { healed, appliedHealed: healed, critical: false };
  }) as never;
  let spent = 0;
  harness.scene.getBasicAttackProjectileCount = () => 2;
  harness.scene.spendBasicAttack = () => { spent += 1; return 1; };
  const execute = () => (harness.scene as unknown as {
    executeHolySwordBasicAttack: (
      attacker: DiceInstanceState,
      target: DiceInstanceState,
      meta: DiceSkillRuntimeMeta
    ) => Promise<{ procced: boolean; dealt: number; hits: number }>;
  }).executeHolySwordBasicAttack(sword, ally, meta({
    hasHolySword: true,
    holySwordChance: 1,
    holySwordProportionalAmount: 0.08,
    holySwordProportionalType: 'max',
    healOnAttack: true
  }));

  const repeated = await execute();
  assert.equal(repeated.procced, true);
  assert.equal(repeated.hits, 2, 'the heal volley still reports both projectiles');
  assert.deepEqual(heals, [160], 'the heal lands as one combined amount');
  assert.equal(repeated.dealt, 160);
  assert.equal(spent, 1, 'both heals belong to one spent basic attack');

  ally.currentHealth = ally.maxHealth;
  heals.length = 0;
  spent = 0;
  const emptyFirstHeal = await execute();
  assert.equal(emptyFirstHeal.procced, false, 'a Holy Sword heal that cannot land falls back to the basic heal');
  assert.deepEqual(heals, [0]);
  assert.equal(spent, 0, 'the fallback keeps the normal attack available');
});
