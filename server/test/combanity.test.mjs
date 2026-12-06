import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMBANITY_GAMEMODE,
  CombanityReplacementTracker,
  getCombanityCombo,
  isCombanityGamemode,
  isCombanitySummon,
  isCombanitySummonDie,
  selectCombanityDice
} from '../dist/combat/gamemodes/Combanity.js';
import { createCombatSetup, resolveCombat } from '../dist/combat/engine.js';

test('server Combanity mode identity and summon markers match the client rules', () => {
  assert.equal(COMBANITY_GAMEMODE, 'Combanity');
  assert.equal(isCombanityGamemode(COMBANITY_GAMEMODE), true);
  assert.equal(isCombanityGamemode('Classic'), false);
  assert.equal(isCombanitySummon('a-summon-2'), true);
  assert.equal(isCombanitySummon('a-plague-2'), true);
  assert.equal(isCombanitySummon('a-1'), false);
  assert.equal(isCombanitySummonDie({ instanceId: 'a-1', summoned: true }), true);
  assert.equal(isCombanitySummonDie({ instanceId: 'a-summon-2', summoned: false }), true);
  assert.equal(isCombanitySummonDie({ instanceId: 'a-1' }), false);
});

test('server Combanity replacement credits gate summons like the client', () => {
  const dice = [
    { instanceId: 'loadout-a', ownerId: 'player', zone: 'board', isDestroyed: false },
    { instanceId: 'loadout-b', ownerId: 'player', zone: 'board', isDestroyed: false },
    { instanceId: 'a-summon-before', ownerId: 'player', zone: 'board', isDestroyed: false },
    { instanceId: 'a-summon-after', ownerId: 'player', zone: 'board', isDestroyed: false }
  ];
  const tracker = new CombanityReplacementTracker(['loadout-a', 'loadout-b']);
  const isSummoned = (die) => isCombanitySummon(die.instanceId);
  const eligible = (die) => tracker.isEligible(die.instanceId);

  assert.equal(tracker.recordSummon('a-summon-before'), false);
  assert.equal(tracker.isEligible('a-summon-before'), false);
  dice[1].isDestroyed = true;
  tracker.recordLoadoutDefeat('loadout-b');
  assert.equal(tracker.recordSummon('a-summon-after'), true);
  assert.deepEqual(
    selectCombanityDice(dice, 'player', isSummoned, eligible).map((die) => die.instanceId),
    ['loadout-a', 'a-summon-after']
  );

  tracker.recordLoadoutRevive('loadout-b');
  assert.equal(tracker.isEligible('a-summon-after'), false);
});

test('server Combanity credits a real summon only after a loadout replacement is available', () => {
  const definition = (typeId, overrides = {}) => ({
    typeId,
    title: typeId,
    attack: 1,
    health: 100,
    range: 6,
    targetingMode: 'Nearest',
    rarity: 'Common',
    skills: [],
    accent: '#ffffff',
    ...overrides
  });
  const replacement = definition('Replacement');
  const summoner = definition('Summoner', {
    skills: [{ type: 'Passive', title: 'Summon', description: '', modifiers: { summonType: 'Fire', summonCount: 1 } }]
  });
  const fire = definition('Fire');
  const enemy = definition('Enemy', { health: 1_000 });
  const definitions = new Map([
    [replacement.typeId, replacement],
    [summoner.typeId, summoner],
    [fire.typeId, fire],
    [enemy.typeId, enemy]
  ]);
  const catalog = { get: (typeId) => definitions.get(typeId) };
  const rules = { useLevelling: false, turnLimit: 10, randomMode: true, randomModifier: 'Combanity' };
  const setup = createCombatSetup(
    [
      { typeId: 'Replacement', classLevel: 1, talentIndex: null },
      { typeId: 'Summoner', classLevel: 1, talentIndex: null }
    ],
    [{ typeId: 'Enemy', classLevel: 1, talentIndex: null }],
    catalog,
    rules
  );
  const [fallen, active] = setup.state.dice.filter((die) => die.ownerId === 'player');
  const enemyDie = setup.state.dice.find((die) => die.ownerId === 'enemy');
  fallen.isDestroyed = true;
  fallen.zone = 'eliminated';
  for (const die of [active, enemyDie]) {
    die.zone = 'board';
    die.pips = 1;
  }
  active.gridPosition = { row: 0, col: 4 };
  enemyDie.gridPosition = { row: 0, col: 0 };

  const first = resolveCombat(setup.state, setup.definitions, rules, 'combanity-summon-credit-seed', catalog);
  assert.ok(first.state.dice.some((die) => die.instanceId.includes('-summon-')));

  const second = resolveCombat(first.state, setup.definitions, rules, 'combanity-summon-credit-seed', catalog);
  const combanityEvent = second.events.find((event) => event.kind === 'info' && event.text.startsWith('Combanity: Player one'));
  assert.ok(combanityEvent?.text.includes('rolled Pair (1.2x)'));
});

test('server Combanity ignores summons that did not consume a replacement credit', () => {
  const definition = (typeId) => ({
    typeId,
    title: typeId,
    attack: 1,
    health: 100,
    range: 6,
    targetingMode: 'Nearest',
    rarity: 'Common',
    skills: [],
    accent: '#ffffff'
  });
  const playerDefinition = definition('Loadout');
  const enemyDefinition = definition('Enemy');
  const definitions = new Map([
    [playerDefinition.typeId, playerDefinition],
    [enemyDefinition.typeId, enemyDefinition]
  ]);
  const catalog = { get: (typeId) => definitions.get(typeId) };
  const rules = { useLevelling: false, turnLimit: 10, randomMode: true, randomModifier: 'Combanity' };
  const setup = createCombatSetup(
    [{ typeId: 'Loadout', classLevel: 1, talentIndex: null }],
    [{ typeId: 'Enemy', classLevel: 1, talentIndex: null }],
    catalog,
    rules
  );
  const loadout = setup.state.dice.find((die) => die.ownerId === 'player');
  loadout.pips = 6;
  loadout.zone = 'hand';
  const uncreditedSummon = {
    ...loadout,
    instanceId: 'a-summon-99',
    zone: 'hand',
    gridPosition: undefined,
    pips: 6
  };
  setup.state.dice.push(uncreditedSummon);
  setup.definitions.set(uncreditedSummon.instanceId, playerDefinition);

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'combanity-summon-seed', catalog);
  const combanityEvent = resolution.events.find((event) => event.kind === 'info' && event.text.startsWith('Combanity: Player one'));

  assert.ok(combanityEvent?.text.includes('rolled Classic (1x)'));
  assert.equal(uncreditedSummon.combanityMultiplier, undefined);
  assert.equal(uncreditedSummon.combanityReduction, undefined);
});

test('server Combanity ignores an uncredited summon placed on the board', () => {
  const definition = (typeId) => ({
    typeId,
    title: typeId,
    attack: 1,
    health: 100,
    range: 6,
    targetingMode: 'Nearest',
    rarity: 'Common',
    skills: [],
    accent: '#ffffff'
  });
  const playerDefinition = definition('Loadout');
  const enemyDefinition = definition('Enemy');
  const definitions = new Map([
    [playerDefinition.typeId, playerDefinition],
    [enemyDefinition.typeId, enemyDefinition]
  ]);
  const catalog = { get: (typeId) => definitions.get(typeId) };
  const rules = { useLevelling: false, turnLimit: 10, randomMode: true, randomModifier: 'Combanity' };
  const setup = createCombatSetup(
    [{ typeId: 'Loadout', classLevel: 1, talentIndex: null }],
    [{ typeId: 'Enemy', classLevel: 1, talentIndex: null }],
    catalog,
    rules
  );
  const loadout = setup.state.dice.find((die) => die.ownerId === 'player');
  const enemyDie = setup.state.dice.find((die) => die.ownerId === 'enemy');
  loadout.pips = 6;
  loadout.zone = 'board';
  loadout.gridPosition = { row: 0, col: 4 };
  enemyDie.pips = 1;
  enemyDie.zone = 'board';
  enemyDie.gridPosition = { row: 0, col: 0 };
  const uncreditedSummon = {
    ...loadout,
    instanceId: 'a-summon-99',
    summoned: true,
    zone: 'board',
    gridPosition: { row: 1, col: 4 },
    pips: 6
  };
  setup.state.dice.push(uncreditedSummon);
  setup.definitions.set(uncreditedSummon.instanceId, playerDefinition);

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'combanity-uncredited-board-seed', catalog);
  const combanityEvent = resolution.events.find((event) => event.kind === 'info' && event.text.startsWith('Combanity: Player one'));

  assert.ok(combanityEvent?.text.includes('rolled Classic (1x)'));
  assert.equal(uncreditedSummon.combanityMultiplier, undefined);
  assert.equal(uncreditedSummon.combanityReduction, undefined);
});

test('server Combanity combo matching is exact like the client', () => {
  assert.deepEqual(getCombanityCombo([1, 1, 1, 2, 2]), {
    multiplier: 3, reduction: 0.35, label: 'Full House'
  });
  assert.deepEqual(getCombanityCombo([1, 1, 1, 2, 2, 2]), {
    multiplier: 2, reduction: 0, label: 'Three-of-a-kind'
  });
  assert.deepEqual(getCombanityCombo([1, 1, 1, 1, 1]), {
    multiplier: 6, reduction: 1, label: 'Five-of-a-kind'
  });
  assert.deepEqual(getCombanityCombo([1, 1, 1, 1, 1, 1]), {
    multiplier: 1, reduction: 0, label: 'Classic'
  });
  assert.deepEqual(getCombanityCombo([7, 7, 8, 8, 9]), {
    multiplier: 1.5, reduction: 0, label: 'Two Pair'
  });
  assert.deepEqual(getCombanityCombo([7, 8, 9, 10, 11]), {
    multiplier: 2, reduction: 0.25, label: 'Large Straight'
  });
  assert.deepEqual(getCombanityCombo([7, 8, 9, 10, 11, 12]), {
    multiplier: 2, reduction: 0.25, label: 'Large Straight'
  });
  assert.deepEqual(getCombanityCombo([7, 8, 9, 10, 12, 13]), {
    multiplier: 1.5, reduction: 0.2, label: 'Small Straight'
  });
  assert.deepEqual(getCombanityCombo([9, 9, 9, 9, 9]), {
    multiplier: 6, reduction: 1, label: 'Five-of-a-kind'
  });
});
