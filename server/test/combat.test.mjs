import assert from 'node:assert/strict';
import test from 'node:test';
import { diceCatalog } from '../dist/combat/catalog.js';
import { mirrorBoardColumn } from '../dist/combat/board-submission.js';
import {
  applyBoard,
  autoPlaceBoard,
  autoPlaceBothBoards,
  createCombatSetup,
  getCombatFootprint,
  getPipMap,
  rollPips,
  resolveCombat,
  toClientState
} from '../dist/combat/engine.js';

const loadout = ['Fire', 'Ice', 'Poison', 'Electric', 'Wind'].map((typeId) => ({
  typeId,
  classLevel: 5,
  talentIndex: null
}));

const rules = { useLevelling: true, turnLimit: 10, randomMode: false };
const seed = 'test-combat-seed';

function makeSetup(seedValue = seed) {
  const setup = createCombatSetup(loadout, loadout, diceCatalog, rules);
  rollPips(setup.state, seedValue, 1);
  autoPlaceBoard(setup.state, setup.definitions, 'player', seedValue, 1);
  autoPlaceBoard(setup.state, setup.definitions, 'enemy', seedValue, 1);
  return setup;
}

function boardCells(setup, ownerId) {
  const cells = new Set();
  for (const die of setup.state.dice) {
    if (die.ownerId !== ownerId || die.isDestroyed || die.zone !== 'board' || !die.gridPosition) continue;
    const footprint = getCombatFootprint(setup.state, setup.definitions, die);
    for (let row = die.gridPosition.row; row < die.gridPosition.row + footprint; row += 1) {
      for (let col = die.gridPosition.col; col < die.gridPosition.col + footprint; col += 1) {
        cells.add(`${row}:${col}`);
      }
    }
  }
  return cells;
}

function assertNoOverlapWithinBoard(setup, ownerId) {
  const seen = new Set();
  for (const die of setup.state.dice) {
    if (die.ownerId !== ownerId || die.isDestroyed || die.zone !== 'board' || !die.gridPosition) continue;
    const footprint = getCombatFootprint(setup.state, setup.definitions, die);
    for (let row = die.gridPosition.row; row < die.gridPosition.row + footprint; row += 1) {
      for (let col = die.gridPosition.col; col < die.gridPosition.col + footprint; col += 1) {
        const cell = `${row}:${col}`;
        assert.equal(seen.has(cell), false, `${ownerId} dice overlap at ${cell}`);
        seen.add(cell);
      }
    }
  }
}

test('auto-placement uses valid non-overlapping positions for every die', () => {
  for (let index = 0; index < 25; index += 1) {
    const setup = makeSetup(`auto-place-${index}`);
    for (const ownerId of ['player', 'enemy']) {
      const dice = setup.state.dice.filter((die) => die.ownerId === ownerId && !die.isDestroyed);
      assert.equal(dice.length, 5);
      assert.ok(dice.every((die) => die.zone === 'board'));
      assert.equal(new Set(dice.map((die) => `${die.gridPosition.row}:${die.gridPosition.col}`)).size, 5);
    }
    for (const ownerId of ['player', 'enemy']) assertNoOverlapWithinBoard(setup, ownerId);
    assert.equal(boardCells(setup, 'player').size > 0, true);
    assert.equal(boardCells(setup, 'enemy').size > 0, true);
  }
});

test('auto-placement fits multi-tile loadouts without leaving dice behind', () => {
  const multiTileLoadout = ['Deucifer', 'Deucifer', 'Fire', 'Ice', 'Wind'].map((typeId) => ({
    typeId,
    classLevel: 5,
    talentIndex: null
  }));
  for (let index = 0; index < 100; index += 1) {
    const setup = createCombatSetup(multiTileLoadout, multiTileLoadout, diceCatalog, rules);
    assert.equal(setup.state.dice.filter((die) => die.ownerId === 'player').length, 5);
    rollPips(setup.state, `multi-tile-${index}`, 1);
    const placed = autoPlaceBothBoards(setup.state, setup.definitions, `multi-tile-${index}`, 1);
    assert.deepEqual(placed, { player: 5, enemy: 5 });
    for (const ownerId of ['player', 'enemy']) assertNoOverlapWithinBoard(setup, ownerId);
  }
});

test('client board mirroring round-trips for every footprint', () => {
  for (const footprint of [1, 2, 3]) {
    for (let column = 0; column <= 5 - footprint; column += 1) {
      const clientColumn = mirrorBoardColumn('enemy', footprint, column);
      assert.equal(clientColumn, 5 - footprint - column);
      assert.equal(mirrorBoardColumn('enemy', footprint, clientColumn), column);
      assert.equal(mirrorBoardColumn('player', footprint, column), column);
    }
  }
});

test('server combat resolves deterministically and returns survivors to hand', () => {
  const first = makeSetup();
  const second = makeSetup();
  const left = resolveCombat(first.state, first.definitions, rules, seed, diceCatalog);
  const right = resolveCombat(second.state, second.definitions, rules, seed, diceCatalog);

  assert.deepEqual(left.state, right.state);
  assert.deepEqual(left.events, right.events);
  assert.equal(left.state.turn, 2);
  assert.ok(left.events.length > 0);
  assert.ok(left.state.dice.filter((die) => !die.isDestroyed).every((die) => (
    die.zone === 'hand' && die.gridPosition === undefined
  )));
});

test('server combat honors delayed Gift summons, self-transform, and Random summons', () => {
  const setup = makeSetup();
  const attacker = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
  const defender = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(attacker && defender);
  setup.state.dice = [attacker, defender];
  attacker.mana['combatStartTurns'] = 4;
  const definition = setup.definitions.get(attacker.instanceId);
  definition.skills = [{
    type: 'CombatStart',
    title: 'Gift',
    description: '',
    manaNeeded: 9,
    modifiers: {
      summonType: 'Random',
      summonCount: 2,
      summonSelfTransform: true,
      combatStartTurnActivation: 5,
      allowSummonedDieToRoll: false
    }
  }];

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'gift-summon-seed', diceCatalog);
  const summons = resolution.state.dice.filter((die) => die.summoned === true);
  assert.ok(summons.length >= 2, 'the fifth combat start summons two dice');
  assert.equal(attacker.isDestroyed, true, 'the Gift parent is consumed by its summon');
  assert.equal(resolution.state.dice.filter((die) => die.instanceId === attacker.instanceId)[0]?.isDestroyed, true);
  assert.ok(resolution.events.some((event) => event.kind === 'summon'));
});

test('server combat rolls back a partial Gift summon', () => {
  const setup = makeSetup();
  const attacker = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
  const defender = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(attacker && defender);
  attacker.gridPosition = { row: 0, col: 0 };
  attacker.currentHealth = attacker.maxHealth;
  attacker.isDestroyed = false;
  defender.gridPosition = { row: 0, col: 0 };
  const blockers = [];
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      if ((row === 0 && col === 0) || (row === 4 && col === 4)) continue;
      blockers.push({
        ...attacker,
        instanceId: `blocker-${row}-${col}`,
        gridPosition: { row, col },
        mana: {},
        summoned: false
      });
    }
  }
  setup.state.dice = [attacker, ...blockers, defender];
  attacker.mana['combatStartTurns'] = 4;
  const definition = setup.definitions.get(attacker.instanceId);
  definition.skills = [{
    type: 'CombatStart',
    title: 'Gift',
    description: '',
    manaNeeded: 9,
    modifiers: {
      summonType: 'Random',
      summonCount: 2,
      summonSelfTransform: false,
      combatStartTurnActivation: 5,
      allowSummonedDieToRoll: false
    }
  }];

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'gift-partial-seed', diceCatalog);
  const summons = resolution.state.dice.filter((die) => die.summoned === true);
  assert.equal(summons.length, 0, 'a partial Gift leaves no orphan summon');
  assert.equal(attacker.isDestroyed, false, 'a partial Gift keeps its parent');
  assert.equal(resolution.state.dice.filter((die) => die.instanceId === attacker.instanceId)[0]?.isDestroyed, false);
  assert.ok(!resolution.events.some((event) => event.kind === 'summon'));
});

test('server combat reports a Gift that cannot place its summon', () => {
  const setup = makeSetup();
  const attacker = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
  assert.ok(attacker);
  attacker.gridPosition = { row: 0, col: 0 };
  const blockers = [];
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      if (row === 0 && col === 0) continue;
      blockers.push({
        ...attacker,
        instanceId: `full-blocker-${row}-${col}`,
        gridPosition: { row, col },
        mana: {},
        summoned: false
      });
    }
  }
  setup.state.dice = [attacker, ...blockers];
  attacker.mana['combatStartTurns'] = 4;
  setup.definitions.get(attacker.instanceId).skills = [{
    type: 'CombatStart',
    title: 'Gift',
    description: '',
    manaNeeded: 9,
    modifiers: {
      summonType: 'Random',
      summonCount: 2,
      combatStartTurnActivation: 5,
      allowSummonedDieToRoll: false
    }
  }];

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'gift-full-seed', diceCatalog);
  assert.equal(resolution.state.dice.filter((die) => die.summoned === true).length, 0);
  assert.ok(resolution.events.some((event) => event.kind === 'skill' && event.text.includes('no room')), 'a full board reports the failed summon');
});

test('server combat passive bubbles are granted before combat-start stuns', () => {
  const setup = makeSetup();
  const defender = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
  const attacker = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(attacker && defender);
  setup.state.dice = [defender, attacker];
  defender.gridPosition = { row: 0, col: 4 };
  attacker.gridPosition = { row: 0, col: 0 };
  const defenderDefinition = setup.definitions.get(defender.instanceId);
  defenderDefinition.skills = [{
    type: 'Passive',
    title: 'Bubble',
    description: '',
    modifiers: {
      hasBubble: true,
      bubbleCount: 1,
      maxBubbleStacks: 1,
      bubbleIsCastOnSelf: true,
      triggersOncePerMatch: true
    }
  }];
  const definition = setup.definitions.get(attacker.instanceId);
  definition.skills = [{
    type: 'CombatStart',
    title: 'Stunning Roar',
    description: '',
    manaNeeded: 9,
    modifiers: { statusEffect: 'stun', stunDuration: 2 }
  }];

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-stun-seed', diceCatalog);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === defender.instanceId)?.stunTurns ?? 0, 0);
  assert.ok(resolution.events.some((event) => event.kind === 'status' && event.text.includes('bubble pops')));
});

test('server combat Active bubbles apply their shield and crit bonus', () => {
  const setup = makeSetup();
  const attacker = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
  const defender = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(attacker && defender);
  setup.state.dice = [attacker, defender];
  attacker.gridPosition = { row: 0, col: 4 };
  defender.gridPosition = { row: 0, col: 0 };
  const definition = setup.definitions.get(attacker.instanceId);
  definition.skills = [{
    type: 'Active',
    title: 'Bubble Shield',
    description: '',
    manaNeeded: 1,
    modifiers: {
      hasBubble: true,
      bubbleCount: 1,
      maxBubbleStacks: 1,
      bubbleIsCastOnSelf: true,
      bubbleCriticalChanceIncrease: 0.1,
      bubbleCriticalDamageIncrease: 0.25
    }
  }];
  attacker.mana['Bubble Shield:0'] = 1;

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-active-seed', diceCatalog);
  assert.ok(resolution.events.some((event) => event.kind === 'skill' && event.text.includes('bubble')));
  assert.equal(resolution.state.dice.find((die) => die.instanceId === attacker.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === attacker.instanceId)?.mana['bubbleCritChance'] ?? 0, 0.1);
  const snapshot = toClientState(resolution.state, setup.definitions, 'player', false);
  const clientAttacker = snapshot.dice.find((die) => die.instanceId === attacker.instanceId);
  assert.equal(clientAttacker?.bubbleStacks, 1, 'bubble stacks are visible in the PvP snapshot');
  assert.equal(clientAttacker?.bubbleCriticalChance, 0.1);
});

test('server active bubbles with no count or stack capacity do not cast or spend mana', () => {
  const cases = [
    { label: 'zero count', modifiers: { hasBubble: true, bubbleCount: 0, maxBubbleStacks: 1 } },
    { label: 'zero stacks', modifiers: { hasBubble: true, bubbleCount: 1, maxBubbleStacks: 0 } }
  ];
  cases.forEach(({ label, modifiers }, index) => {
    const setup = makeSetup();
    const attacker = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
    const defender = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
    assert.ok(attacker && defender);
    setup.state.dice = [attacker, defender];
    attacker.gridPosition = { row: 0, col: 4 };
    defender.gridPosition = { row: 4, col: 0 };
    setup.definitions.get(attacker.instanceId).range = 1;
    setup.definitions.get(attacker.instanceId).skills = [{
      type: 'Active',
      title: 'Bubble Shield',
      description: '',
      manaNeeded: 1,
      modifiers: { ...modifiers, bubbleIsCastOnSelf: true }
    }];
    attacker.mana['Bubble Shield:0'] = 1;

    const resolution = resolveCombat(setup.state, setup.definitions, rules, `bubble-active-zero-${index}`, diceCatalog);
    const attackerAfter = resolution.state.dice.find((die) => die.instanceId === attacker.instanceId);
    assert.ok(!resolution.events.some((event) => event.text.includes('uses Bubble Shield')), label);
    assert.equal(attackerAfter?.mana['bubbleStacks'] ?? 0, 0, label);
    assert.equal(attackerAfter?.mana['Bubble Shield:0'], 1, `${label} must not spend the charged slot`);
  });
});

test('server bubble count does not raise the per-ally stack ceiling', () => {
  const setup = makeSetup();
  const defender = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
  const attacker = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(attacker && defender);
  setup.state.dice = [defender, attacker];
  defender.gridPosition = { row: 0, col: 4 };
  attacker.gridPosition = { row: 0, col: 0 };
  setup.definitions.get(defender.instanceId).skills = [{
    type: 'Passive',
    title: 'Bubble',
    description: '',
    modifiers: {
      hasBubble: true,
      bubbleCount: 3,
      maxBubbleStacks: 1,
      bubbleIsCastOnSelf: true,
      triggersOncePerMatch: true
    }
  }];

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-count-seed', diceCatalog);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === defender.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
});

test('server bubbles with no count or no stack capacity do not grant', () => {
  const cases = [
    { label: 'zero count', modifiers: { hasBubble: true, bubbleCount: 0, maxBubbleStacks: 1 } },
    { label: 'zero stacks', modifiers: { hasBubble: true, bubbleCount: 1, maxBubbleStacks: 0 } },
    { label: 'missing flag', modifiers: { bubbleCount: 1, maxBubbleStacks: 1 } }
  ];
  cases.forEach(({ label, modifiers }, index) => {
    const setup = makeSetup();
    const defender = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
    const attacker = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
    assert.ok(attacker && defender);
    setup.state.dice = [defender, attacker];
    defender.gridPosition = { row: 0, col: 4 };
    attacker.gridPosition = { row: 0, col: 0 };
    setup.definitions.get(defender.instanceId).skills = [{
      type: 'Passive',
      title: 'Bubble',
      description: '',
      modifiers: { ...modifiers, bubbleIsCastOnSelf: true, triggersOncePerMatch: true }
    }];

    const resolution = resolveCombat(setup.state, setup.definitions, rules, `bubble-zero-${index}`, diceCatalog);
    assert.equal(
      resolution.state.dice.find((die) => die.instanceId === defender.instanceId)?.mana['bubbleStacks'] ?? 0,
      0,
      label
    );
    assert.ok(!resolution.events.some((event) => event.text.includes('bubble')), `${label} must not emit a bubble event`);
  });
});

test('server active bubbles target an in-range ally instead of the caster', () => {
  const setup = makeSetup();
  const players = setup.state.dice.filter((die) => die.ownerId === 'player' && die.zone === 'board');
  const enemy = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(players.length >= 2 && enemy);
  const [attacker, ally] = players;
  setup.state.dice = [attacker, ally, enemy];
  attacker.gridPosition = { row: 0, col: 4 };
  ally.gridPosition = { row: 0, col: 3 };
  enemy.gridPosition = { row: 0, col: 0 };
  const definition = setup.definitions.get(attacker.instanceId);
  definition.range = 5;
  definition.skills = [{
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
  }];
  attacker.mana['Bubble Shield:0'] = 1;

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-ally-target-seed', diceCatalog);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === attacker.instanceId)?.mana['bubbleStacks'] ?? 0, 0);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === ally.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
});

test('server once-per-match bubbles skip an already-bubbled ally on a later activation', () => {
  const setup = makeSetup();
  const players = setup.state.dice.filter((die) => die.ownerId === 'player' && die.zone === 'board');
  const enemy = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(players.length >= 3 && enemy);
  const [attacker, firstAlly, secondAlly] = players;
  setup.state.dice = [attacker, firstAlly, secondAlly, enemy];
  attacker.gridPosition = { row: 0, col: 4 };
  firstAlly.gridPosition = { row: 0, col: 3 };
  secondAlly.gridPosition = { row: 0, col: 2 };
  enemy.gridPosition = { row: 0, col: 0 };
  attacker.pips = 2;
  const definition = setup.definitions.get(attacker.instanceId);
  definition.range = 5;
  definition.skills = [{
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
      skillTargeting: 'Random',
      triggersOncePerMatch: true
    }
  }];
  attacker.mana['Bubble Shield:0'] = 2;

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-once-targets-seed', diceCatalog);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === attacker.instanceId)?.mana['bubbleStacks'] ?? 0, 0);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === firstAlly.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === secondAlly.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
});

test('server active bubbles ignore an out-of-range ally and fall back to the caster', () => {
  const setup = makeSetup();
  const players = setup.state.dice.filter((die) => die.ownerId === 'player' && die.zone === 'board');
  const enemy = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(players.length >= 2 && enemy);
  const [attacker, ally] = players;
  setup.state.dice = [attacker, ally, enemy];
  attacker.gridPosition = { row: 0, col: 4 };
  ally.gridPosition = { row: 0, col: 0 };
  enemy.gridPosition = { row: 1, col: 0 };
  const definition = setup.definitions.get(attacker.instanceId);
  definition.range = 1;
  definition.skills = [{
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
  }];
  attacker.mana['Bubble Shield:0'] = 1;

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-range-seed', diceCatalog);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === attacker.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === ally.instanceId)?.mana['bubbleStacks'] ?? 0, 0);
});

test('server active bubbles ignore an infiltrated ally on the other board side', () => {
  const setup = makeSetup();
  const players = setup.state.dice.filter((die) => die.ownerId === 'player' && die.zone === 'board');
  const enemy = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(players.length >= 2 && enemy);
  const [attacker, ally] = players;
  setup.state.dice = [attacker, ally, enemy];
  attacker.gridPosition = { row: 0, col: 4 };
  ally.gridPosition = { row: 0, col: 3 };
  ally.mana['infiltrated'] = 1;
  enemy.gridPosition = { row: 1, col: 0 };
  const definition = setup.definitions.get(attacker.instanceId);
  definition.range = 5;
  definition.skills = [{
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
  }];
  attacker.mana['Bubble Shield:0'] = 1;

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-board-side-seed', diceCatalog);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === attacker.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === ally.instanceId)?.mana['bubbleStacks'] ?? 0, 0);
});

test('server active bubbles do not redirect a foe-targeted skill to the caster', () => {
  const setup = makeSetup();
  const attacker = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
  const enemy = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(attacker && enemy);
  setup.state.dice = [attacker, enemy];
  attacker.gridPosition = { row: 0, col: 4 };
  enemy.gridPosition = { row: 0, col: 0 };
  const definition = setup.definitions.get(attacker.instanceId);
  definition.range = 5;
  definition.targetingMode = 'Nearest';
  definition.skills = [{
    type: 'Active',
    title: 'Bubble Strike',
    description: '',
    manaNeeded: 1,
    modifiers: {
      hasBubble: true,
      bubbleCount: 1,
      maxBubbleStacks: 1,
      bubbleIsCastOnSelf: true,
      skillDamage: 10
    }
  }];
  attacker.mana['Bubble Strike:0'] = 1;
  const enemyHealth = enemy.currentHealth;

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-foe-target-seed', diceCatalog);
  assert.ok(resolution.state.dice.find((die) => die.instanceId === enemy.instanceId)?.currentHealth < enemyHealth);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === attacker.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
});

test('server once-per-match bubbles fill a raised cap in one activation', () => {
  const setup = makeSetup();
  const defender = setup.state.dice.find((die) => die.ownerId === 'player' && die.zone === 'board');
  const attacker = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(attacker && defender);
  setup.state.dice = [defender, attacker];
  defender.gridPosition = { row: 0, col: 4 };
  attacker.gridPosition = { row: 0, col: 0 };
  setup.definitions.get(defender.instanceId).skills = [{
    type: 'Passive',
    title: 'Bubble',
    description: '',
    modifiers: {
      hasBubble: true,
      bubbleCount: 3,
      maxBubbleStacks: 3,
      bubbleIsCastOnSelf: true,
      triggersOncePerMatch: true
    }
  }];

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-once-count-seed', diceCatalog);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === defender.instanceId)?.mana['bubbleStacks'] ?? 0, 3);
});

test('server active bubbles fall back to the caster when the selected ally is full', () => {
  const setup = makeSetup();
  const players = setup.state.dice.filter((die) => die.ownerId === 'player' && die.zone === 'board');
  const enemy = setup.state.dice.find((die) => die.ownerId === 'enemy' && die.zone === 'board');
  assert.ok(players.length >= 2 && enemy);
  const [attacker, ally] = players;
  setup.state.dice = [attacker, ally, enemy];
  attacker.gridPosition = { row: 0, col: 4 };
  ally.gridPosition = { row: 0, col: 3 };
  enemy.gridPosition = { row: 0, col: 0 };
  setup.definitions.get(attacker.instanceId).skills = [{
    type: 'Active',
    title: 'Bubble Shield',
    description: '',
    manaNeeded: 1,
    modifiers: {
      hasBubble: true,
      bubbleCount: 1,
      maxBubbleStacks: 1,
      onlyTargetsAllies: true,
      bubbleCriticalChanceIncrease: 0.1
    }
  }];
  attacker.mana['Bubble Shield:0'] = 1;
  ally.mana['bubbleStacks'] = 1;
  ally.mana['bubbleCritChance'] = 0.1;

  const resolution = resolveCombat(setup.state, setup.definitions, rules, 'bubble-fallback-seed', diceCatalog);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === attacker.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
  assert.equal(resolution.state.dice.find((die) => die.instanceId === ally.instanceId)?.mana['bubbleStacks'] ?? 0, 1);
});

test('each player board accepts placements that match the opponent board coordinates', () => {
  const setup = createCombatSetup(loadout, loadout, diceCatalog, rules);
  rollPips(setup.state, 'independent-boards', 1);

  const submit = (ownerId) => {
    const submissions = setup.state.dice
      .filter((die) => die.ownerId === ownerId && !die.isDestroyed)
      .map((die, index) => ({
        instanceId: die.instanceId,
        typeId: die.typeId,
        row: index,
        col: 2
      }));
    return applyBoard(setup.state, setup.definitions, ownerId, submissions);
  };

  assert.equal(submit('player'), null);
  assert.equal(submit('enemy'), null, 'the opponent board must not block a legal placement');
});

test('a partial board is rejected while an omitted hand die still fits', () => {
  const setup = createCombatSetup(loadout, loadout, diceCatalog, rules);
  rollPips(setup.state, 'partial-board-rejected', 1);
  const ownDice = setup.state.dice.filter((die) => die.ownerId === 'player' && !die.isDestroyed);
  const submissions = ownDice.slice(0, ownDice.length - 1).map((die, index) => ({
    instanceId: die.instanceId,
    typeId: die.typeId,
    row: index,
    col: 0
  }));

  assert.equal(
    applyBoard(setup.state, setup.definitions, 'player', submissions),
    'Board contains an unplaced die that still fits.'
  );
  assert.ok(ownDice.every((die) => die.zone === 'hand'));
});

test('a partial board with no room for the omitted die leaves it in hand', () => {
  const multiTileLoadout = ['Deucifer', 'Deucifer', 'Deucifer', 'Deucifer', 'Deucifer'].map((typeId) => ({
    typeId,
    classLevel: 5,
    talentIndex: null
  }));
  const setup = createCombatSetup(multiTileLoadout, loadout, diceCatalog, rules);
  rollPips(setup.state, 'partial-board-exhausted', 1);
  const ownDice = setup.state.dice.filter((die) => die.ownerId === 'player' && !die.isDestroyed);
  const positions = [[0, 0], [0, 2], [2, 0], [2, 2]];
  const submissions = ownDice.slice(0, 4).map((die, index) => ({
    instanceId: die.instanceId,
    typeId: die.typeId,
    row: positions[index][0],
    col: positions[index][1]
  }));

  assert.equal(applyBoard(setup.state, setup.definitions, 'player', submissions), null);
  const skipped = ownDice[4];
  assert.equal(skipped.zone, 'hand');
  assert.equal(autoPlaceBoard(setup.state, setup.definitions, 'player', 'partial-board-exhausted', 1), 0);
  assert.equal(skipped.zone, 'hand');
});

test('a board cannot submit a die that belongs to the opponent', () => {
  const setup = createCombatSetup(loadout, loadout, diceCatalog, rules);
  rollPips(setup.state, 'foreign-board-die', 1);
  const ownDice = setup.state.dice.filter((die) => die.ownerId === 'player' && !die.isDestroyed);
  const foreign = setup.state.dice.find((die) => die.ownerId === 'enemy' && !die.isDestroyed);
  assert.ok(foreign);
  const submissions = ownDice.slice(0, ownDice.length - 1).map((die, index) => ({
    instanceId: die.instanceId,
    typeId: die.typeId,
    row: index,
    col: 0
  }));
  submissions.push({
    instanceId: foreign.instanceId,
    typeId: foreign.typeId,
    row: 0,
    col: 1
  });

  assert.equal(
    applyBoard(setup.state, setup.definitions, 'player', submissions),
    'Board contains a die that is not yours.'
  );
});

test('an infiltrated opponent die still blocks the board it occupies', () => {
  const setup = createCombatSetup(loadout, loadout, diceCatalog, rules);
  rollPips(setup.state, 'infiltrated-block', 1);
  const infiltrator = setup.state.dice.find((die) => die.ownerId === 'enemy');
  assert.ok(infiltrator);
  infiltrator.zone = 'board';
  infiltrator.gridPosition = { row: 0, col: 0 };
  infiltrator.mana['infiltrated'] = 1;

  const submissions = setup.state.dice
    .filter((die) => die.ownerId === 'player' && !die.isDestroyed)
    .map((die, index) => ({
      instanceId: die.instanceId,
      typeId: die.typeId,
      row: index,
      col: 0
    }));
  assert.equal(
    applyBoard(setup.state, setup.definitions, 'player', submissions),
    'Board contains an invalid position.'
  );
});

test('rejected boards do not mutate the authoritative state', () => {
  const setup = makeSetup();
  const before = structuredClone(setup.state);
  const submissions = setup.state.dice
    .filter((die) => die.ownerId === 'player' && !die.isDestroyed)
    .map((die) => ({
      instanceId: die.instanceId,
      typeId: die.typeId,
      row: die.gridPosition?.row ?? 0,
      col: die.gridPosition?.col ?? 0
    }));
  const last = submissions[submissions.length - 1];
  last.row = 99;

  assert.equal(
    applyBoard(setup.state, setup.definitions, 'player', submissions),
    'Board contains an invalid position.'
  );
  assert.deepEqual(setup.state, before);
});

test('placement snapshots redact the opponent board, pips, and pools', () => {
  const setup = makeSetup();
  setup.state.pools = [
    { typeId: 'Lava', title: 'Lava', row: 0, col: 0, damage: 5, turns: 2, ownerId: 'player', sourceTypeId: 'Meteor', affects: 'foes' },
    { typeId: 'Ice', title: 'Ice', row: 0, col: 0, damage: 5, turns: 2, ownerId: 'enemy', sourceTypeId: 'Meteor', affects: 'foes' }
  ];
  const own = toClientState(setup.state, setup.definitions, 'player', false);
  assert.equal(own.dice.length, 5);
  assert.ok(own.dice.every((die) => die.ownerId === 'player'));
  assert.equal(own.pools.length, 1);
  assert.equal(own.pools[0].typeId, 'Lava');
  assert.deepEqual(Object.keys(getPipMap(setup.state, 'player', false)).sort(), own.dice.map((die) => die.instanceId).sort());

  const enemy = toClientState(setup.state, setup.definitions, 'enemy', false);
  assert.equal(enemy.dice.length, 5);
  assert.ok(enemy.dice.every((die) => die.ownerId === 'player'));
});

test('server attack records precede their damage records', () => {
  const setup = makeSetup();
  const resolution = resolveCombat(setup.state, setup.definitions, rules, seed, diceCatalog);
  const firstAttack = resolution.events.findIndex((event) => event.kind === 'attack');
  const firstDamage = resolution.events.findIndex((event) => event.kind === 'damage');
  assert.ok(firstAttack >= 0);
  assert.ok(firstDamage >= 0);
  assert.ok(firstAttack < firstDamage);
});

test('server combat eventually declares a winner or draw within the turn limit', () => {
  const setup = makeSetup();
  const setupRules = { ...rules, turnLimit: 10 };
  let state = setup.state;
  let result;
  for (let turn = 0; turn < 11; turn += 1) {
    rollPips(state, seed, state.turn);
    autoPlaceBoard(state, setup.definitions, 'player', seed, state.turn);
    autoPlaceBoard(state, setup.definitions, 'enemy', seed, state.turn);
    const resolution = resolveCombat(state, setup.definitions, setupRules, seed, diceCatalog);
    state = resolution.state;
    if (resolution.result) {
      result = resolution.result;
      break;
    }
  }
  assert.ok(result === 'victory' || result === 'defeat' || result === 'draw');
});

test('Duality duplicates both sides with usable definitions', () => {
  const setup = createCombatSetup(loadout, loadout, diceCatalog, {
    ...rules,
    randomMode: true,
    randomModifier: 'Duality'
  });
  assert.equal(setup.state.dice.filter((die) => die.ownerId === 'player').length, 10);
  assert.equal(setup.state.dice.filter((die) => die.ownerId === 'enemy').length, 10);
  assert.equal(setup.definitions.size, 20);
  assert.ok(setup.state.dice.every((die) => setup.definitions.has(die.instanceId)));
});

test('Combanity assigns roll-combo damage and reduction before combat', () => {
  const setup = createCombatSetup(loadout, loadout, diceCatalog, {
    ...rules,
    randomMode: true,
    randomModifier: 'Combanity'
  });
  rollPips(setup.state, seed, 1);
  autoPlaceBoard(setup.state, setup.definitions, 'player', seed, 1);
  autoPlaceBoard(setup.state, setup.definitions, 'enemy', seed, 1);
  const resolution = resolveCombat(setup.state, setup.definitions, {
    ...rules,
    randomMode: true,
    randomModifier: 'Combanity'
  }, seed, diceCatalog);
  assert.ok(resolution.events.some((event) => event.text.startsWith('Combanity:')));
  assert.ok(resolution.state.dice.every((die) => typeof die.combanityMultiplier === 'number'));
});

test('Necromancy revives or raises a die after a non-terminal round', () => {
  const setup = createCombatSetup(loadout, loadout, diceCatalog, {
    ...rules,
    randomMode: true,
    randomModifier: 'Necromancy'
  });
  rollPips(setup.state, seed, 1);
  autoPlaceBoard(setup.state, setup.definitions, 'player', seed, 1);
  autoPlaceBoard(setup.state, setup.definitions, 'enemy', seed, 1);
  const fallen = setup.state.dice.find((die) => die.ownerId === 'player' && !die.isDestroyed);
  assert.ok(fallen);
  fallen.isDestroyed = true;
  fallen.currentHealth = 0;
  const resolution = resolveCombat(setup.state, setup.definitions, {
    ...rules,
    randomMode: true,
    randomModifier: 'Necromancy'
  }, seed, diceCatalog);
  assert.equal(resolution.result, undefined);
  assert.ok(resolution.events.some((event) => event.kind === 'revive' || event.kind === 'summon'));
});
