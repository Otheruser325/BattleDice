import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import { resolveCombatEndRegen } from '../src/systems/combat/CombatSkills.ts';
import { formatDiceInfoStats, formatDungeonCardStatus, formatDungeonDrawReady } from '../src/systems/combat/BattleHud.ts';
import {
  applyDungeonCardStats,
  createDungeonCard,
  createDungeonCardState,
  getDungeonCardDescription,
  getDungeonCardEffects,
  getDungeonCardValue,
  pickDungeonCard
} from '../src/systems/dungeon/DungeonCards';
import {
  DUNGEON_DEBUFF_FIRST_WAVE,
  applyDungeonDebuffsToEnemyDefinitions,
  getDungeonDebuffSchedule,
  getDungeonDebuffs,
  resolveDungeonDebuffs
} from '../src/systems/dungeon/DungeonDebuffs';
import {
  DUNGEON_HARD_MAX_WAVES,
  DUNGEON_MAX_WAVES,
  getDungeonDifficulty,
  getDungeonMaxWaves,
  getDungeonRewardWaves,
  normalizeDungeonCarryover
} from '../src/systems/dungeon/DungeonEvent';
import { isDungeonHardUnlocked, normalizeDungeonRun } from '../src/systems/dungeon/DungeonStore';
import { formatDungeonRewardPart } from '../src/systems/dungeon/DungeonRewards';
import { getTransformedDisplayDefinition } from '../src/systems/combat/TransformState';
import {
  TROPHY_ROAD_MILESTONES,
  getTrophyMatchDelta,
  getTrophyRoadClaimStatus
} from '../src/systems/multiplayer/TrophyRoad';
import type { DiceDefinition } from '../src/types/game';

function collectDiceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory()
      ? collectDiceFiles(path)
      : entry.name.endsWith('.dice') ? [path] : [];
  });
}

function carryoverFixture() {
  return {
    turn: 7,
    dice: [{
      instanceId: 'd1',
      typeId: 'Iron',
      currentHealth: 40,
      maxHealth: 100,
      isDestroyed: false,
      mana: 2,
      activeMana: [] as Array<[string, number]>,
      statuses: {},
      soulCount: 3,
      reviveCount: 1,
      attackCountBuff: { extra: 1, turns: 2 },
      projectileCountBuff: { count: 2, turns: 1 }
    }],
    pools: [{
      board: 'player' as const,
      row: 2,
      col: 3,
      typeId: 'Fire',
      damage: 5,
      turns: 2,
      sourceOwnerId: 'player' as const,
      sourceTypeId: 'Solar'
    }]
  };
}

test('hard dungeons keep their 100-wave tier, difficulty curve, and unlock gate', () => {
  assert.equal(DUNGEON_MAX_WAVES, 50);
  assert.equal(DUNGEON_HARD_MAX_WAVES, 100);
  assert.equal(getDungeonMaxWaves(true), 100);
  assert.deepEqual(getDungeonRewardWaves(true), [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  assert.equal(getDungeonDifficulty(10), 'normal');
  assert.equal(getDungeonDifficulty(11), 'death-wave');
  assert.equal(getDungeonDifficulty(31), 'boss-berserk');

  const progress = { ticketDate: '2026-12-02', ticketsRemaining: 0, bestWave: 49, bestHardWave: 0 };
  assert.equal(isDungeonHardUnlocked(progress), false);
  assert.equal(isDungeonHardUnlocked({ ...progress, bestWave: 50 }), true);
});

test('hard dungeon debuffs stay deterministic and survive a snapshot resume', () => {
  const eventKey = 'feature-fence-hard';
  assert.deepEqual(getDungeonDebuffs({ eventKey, wave: DUNGEON_DEBUFF_FIRST_WAVE - 1, hard: true }), []);
  assert.deepEqual(getDungeonDebuffs({ eventKey, wave: DUNGEON_DEBUFF_FIRST_WAVE, hard: false }), []);

  const rolled = getDungeonDebuffs({ eventKey, wave: DUNGEON_DEBUFF_FIRST_WAVE, hard: true });
  assert.ok(rolled.length > 0);
  assert.deepEqual(getDungeonDebuffs({ eventKey, wave: DUNGEON_DEBUFF_FIRST_WAVE, hard: true }), rolled);

  const schedule = getDungeonDebuffSchedule({ eventKey, hard: true, maxWave: DUNGEON_HARD_MAX_WAVES });
  assert.ok(schedule.length >= 10);
  assert.deepEqual(getDungeonDebuffSchedule({ eventKey, hard: true, maxWave: DUNGEON_HARD_MAX_WAVES }), schedule);

  const resolved = resolveDungeonDebuffs({
    eventKey,
    wave: DUNGEON_DEBUFF_FIRST_WAVE,
    hard: true,
    snapshot: { wave: DUNGEON_DEBUFF_FIRST_WAVE, entries: rolled },
    majorBossIndex: 0
  });
  assert.equal(resolved.fromSnapshot, true);
  assert.deepEqual(resolved.debuffs.map((debuff) => debuff.kind), rolled.map((debuff) => debuff.kind));

  const carryover = normalizeDungeonCarryover({
    ...carryoverFixture(),
    hardDebuffs: { wave: DUNGEON_DEBUFF_FIRST_WAVE, entries: rolled }
  });
  assert.equal(carryover?.hardDebuffs?.entries.length, rolled.length);

  const base: DiceDefinition = {
    typeId: 'Fence',
    title: 'Fence',
    attack: 100,
    health: 1_000,
    range: 3,
    rarity: 'Common',
    accent: '#ffffff',
    targetingMode: 'Nearest',
    skills: []
  };
  const [boss, minion] = applyDungeonDebuffsToEnemyDefinitions([base, base], [
    { kind: 'boss-damage', target: 'boss', stacks: 3 },
    { kind: 'minion-health', target: 'minion', stacks: 3 }
  ], 0);
  assert.ok(boss && boss.attack > base.attack);
  assert.ok(minion && minion.health > base.health);
});

test('Dice Regen keeps its 10/15/20/30 healing and end-of-combat presentation', () => {
  assert.deepEqual(
    (['Common', 'Rare', 'Epic', 'Legendary'] as const).map((rarity) => getDungeonCardValue('Dice Regen', rarity)),
    [0.1, 0.15, 0.2, 0.3]
  );

  const card = createDungeonCard('Dice Regen', 'Rare', 'Fire');
  assert.equal(
    getDungeonCardDescription(card, 'Fire Die'),
    'Your Fire Die rejuvenates 15% of its max HP at the end of combat.'
  );

  const state = createDungeonCardState();
  state.cards.push(createDungeonCard('Dice Regen', 'Epic', 'Fire'));
  state.cards.push(createDungeonCard('Dice Regen', 'Common', 'Fire'));
  assert.ok(Math.abs(getDungeonCardEffects(state, 'Fire').regenRate - 0.3) < 1e-9);

  assert.deepEqual(resolveCombatEndRegen(1000, 900, 0.1), { heal: 100, shield: 0 });
  assert.deepEqual(resolveCombatEndRegen(1000, 1000, 1.25), { heal: 0, shield: 250 });
  assert.deepEqual(resolveCombatEndRegen(1000, 500, 1.25), { heal: 500, shield: 250 });

});

test('dungeon draw-ready labels pluralize when several drafts are waiting', () => {
  assert.equal(formatDungeonDrawReady(0), '0 DRAWS READY');
  assert.equal(formatDungeonDrawReady(1), '1 DRAW READY');
  assert.equal(formatDungeonDrawReady(2), '2 DRAWS READY');
  assert.equal(formatDungeonDrawReady(7), '7 DRAWS READY');
  assert.equal(
    formatDungeonCardStatus(0, 0, 3, 2),
    'DUNGEON CARDS 0  •  0/3 KILLS  •  2 DRAWS READY',
    'the HUD line must use the pluralized draw label'
  );
});

test('transformed dungeon dice keep range-card bonuses in their displayed stats', () => {
  const death: DiceDefinition = {
    typeId: 'Death',
    title: 'Death Dice',
    attack: 24,
    health: 640,
    range: 4,
    rarity: 'Epic',
    accent: '#000000',
    targetingMode: 'Nearest',
    skills: [],
    transformStats: [{
      title: 'Death Dice — Instakill Form',
      healthMultiplier: 2,
      skills: []
    }],
    transformFlags: ['instakillForm']
  };
  const rangeState = pickDungeonCard(
    createDungeonCardState(),
    createDungeonCard('Dice Range', 'Epic', 'Death')
  );
  const rangeEffects = getDungeonCardEffects(rangeState, 'Death');
  const rangeCurrent = applyDungeonCardStats(death, rangeEffects);
  const rangeDisplay = getTransformedDisplayDefinition({
    baseDefinition: death,
    currentDefinition: rangeCurrent,
    transformIndex: 0,
    isTransformed: true,
    applyDungeonCardDefinition: (candidate) => applyDungeonCardStats(candidate, rangeEffects)
  });
  assert.equal(rangeDisplay.range, 5, 'the transformed display must retain the range card');
  assert.equal(rangeDisplay.health, 1280, 'the transform health multiplier still applies');
  assert.equal(rangeDisplay.attack, 24);

  const mixedState = pickDungeonCard(
    pickDungeonCard(createDungeonCardState(), createDungeonCard('Dice Range', 'Legendary', 'Death')),
    createDungeonCard('Dice Health', 'Common', 'Death')
  );
  const mixedEffects = getDungeonCardEffects(mixedState, 'Death');
  const mixedCurrent = applyDungeonCardStats(death, mixedEffects);
  const mixedDisplay = getTransformedDisplayDefinition({
    baseDefinition: death,
    currentDefinition: mixedCurrent,
    transformIndex: 0,
    isTransformed: true,
    applyDungeonCardDefinition: (candidate) => applyDungeonCardStats(candidate, mixedEffects)
  });
  assert.equal(mixedDisplay.range, 6);
  assert.equal(mixedDisplay.health, 1920, 'health cards survive the transform display path');
  assert.equal(mixedDisplay.attack, 24, 'attack cards remain a damage-time multiplier');
  assert.equal(
    formatDiceInfoStats({
      title: 'Death Dice — Instakill Form',
      currentHealth: mixedDisplay.health,
      maxHealth: mixedDisplay.health,
      attack: mixedDisplay.attack,
      range: mixedDisplay.range,
      footprint: 1,
      targetingMode: mixedDisplay.targetingMode
    }),
    'Death Dice — Instakill Form • HP 1,920/1,920 • ATK 24 • RNG 6 • TARGET NEAREST'
  );
});

test('dungeon reward parts format currency and fall back to diamonds for unavailable copies', () => {
  const scene = {} as Parameters<typeof formatDungeonRewardPart>[0];
  assert.equal(formatDungeonRewardPart(scene, { kind: 'tokens', amount: 1_234 }), '1,234 Tokens');
  assert.equal(formatDungeonRewardPart(scene, { kind: 'chips', amount: 20 }), '20 Casino Chips');
  assert.equal(formatDungeonRewardPart(scene, { kind: 'diamonds', amount: 15 }), '15 Diamonds');
  assert.equal(
    formatDungeonRewardPart(scene, { kind: 'copies', amount: 5, rarity: 'Rare' }, undefined, false),
    '5 Diamonds (copy pool full)'
  );
});

test('dungeon carryover keeps souls, pools, timed buffs, and the hard run flag', () => {
  const carryover = normalizeDungeonCarryover(carryoverFixture());
  assert.ok(carryover);
  assert.equal(carryover.dice[0]?.soulCount, 3);
  assert.equal(carryover.dice[0]?.reviveCount, 1);
  assert.equal(carryover.dice[0]?.attackCountBuff?.extra, 1);
  assert.equal(carryover.dice[0]?.projectileCountBuff?.count, 2);
  assert.equal(carryover.pools?.length, 1);
  assert.equal(carryover.pools?.[0]?.typeId, 'Fire');

  const hardRun = normalizeDungeonRun({
    eventKey: 'feature-fence',
    wave: 60,
    hard: true,
    carryover: carryoverFixture(),
    config: null,
    loadout: [],
    sessionSeed: 'seed'
  });
  assert.equal(hardRun?.hard, true);
  assert.equal(hardRun?.wave, 60);
  assert.equal(hardRun?.carryover.dice[0]?.soulCount, 3);

  const normalRun = normalizeDungeonRun({
    eventKey: 'feature-fence',
    wave: 60,
    hard: false,
    carryover: carryoverFixture(),
    config: null,
    loadout: [],
    sessionSeed: 'seed'
  });
  assert.equal(normalRun?.wave, 50);

});

test('trophy road keeps its milestones, claim states, and match deltas', () => {
  assert.ok(TROPHY_ROAD_MILESTONES.length >= 5);
  const trophies = TROPHY_ROAD_MILESTONES.map((milestone) => milestone.trophies);
  assert.deepEqual([...trophies].sort((first, second) => first - second), trophies);

  const first = TROPHY_ROAD_MILESTONES[0]!;
  const second = TROPHY_ROAD_MILESTONES[1]!;
  assert.equal(getTrophyRoadClaimStatus(first, 0, []), 'claimable');
  assert.equal(getTrophyRoadClaimStatus(first, 0, [first.id]), 'claimed');
  assert.equal(getTrophyRoadClaimStatus(second, 0, []), 'locked');

  assert.equal(getTrophyMatchDelta('draw', 500, 900), 0);
  assert.ok(getTrophyMatchDelta('victory', 0, 1_000) > 0);
  assert.ok(getTrophyMatchDelta('defeat', 1_000, 0) < 0);

});

test('the 0.10.0 dice additions stay shipped, parse, and are PvP-fetchable', () => {
  for (const directory of ['public/gamedata/DiceDefinitions', 'server/gamedata/DiceDefinitions']) {
    const files = collectDiceFiles(directory);
    const bubble = files.find((file) => file.endsWith('/Bubble.dice'));
    const gift = files.find((file) => file.endsWith('/Gift.dice'));
    assert.ok(bubble, `${directory} must ship Bubble`);
    assert.ok(gift, `${directory} must ship Gift`);
    for (const file of files) {
      assert.doesNotThrow(() => JSON.parse(readFileSync(file, 'utf8')), `${file} must be valid JSON`);
    }
    assert.equal(JSON.parse(readFileSync(bubble!, 'utf8')).typeId, 'Bubble');
    assert.equal(JSON.parse(readFileSync(gift!, 'utf8')).typeId, 'Gift');
    const flags = JSON.parse(readFileSync(`${directory}/Flags.json`, 'utf8')) as { fetchableTypeIds?: string[] };
    assert.ok(flags.fetchableTypeIds?.includes('Bubble'), `${directory} flags must fetch Bubble`);
    assert.ok(flags.fetchableTypeIds?.includes('Gift'), `${directory} flags must fetch Gift`);
  }

  const changelog = readFileSync('public/config/changelog.json', 'utf8');
  assert.ok(changelog.includes('Dice additions: Bubble, Gift.'));
  assert.ok(changelog.includes('HARD'));
  assert.ok(changelog.includes('Dice Regen'));
});
