import assert from 'node:assert/strict';
import test from 'node:test';
import { applyClassProgression } from '../dist/combat/progression.js';
import { diceCatalog } from '../dist/combat/catalog.js';
import { createCombatSetup, resolveCombat } from '../dist/combat/engine.js';

const rules = { useLevelling: false, turnLimit: 10, randomMode: false };

function definition(typeId, overrides = {}) {
  return {
    typeId,
    title: typeId,
    attack: 10,
    health: 100,
    range: 6,
    targetingMode: 'Nearest',
    rarity: 'Common',
    accent: '#ffffff',
    skills: [],
    ...overrides
  };
}

function setup(playerDefinitions, enemyDefinitions, extraDefinitions = [], setupRules = rules) {
  const definitions = new Map([...playerDefinitions, ...enemyDefinitions, ...extraDefinitions].map((entry) => [entry.typeId, entry]));
  const catalog = { get: (typeId) => definitions.get(typeId) };
  const combat = createCombatSetup(
    playerDefinitions.map((entry) => ({ typeId: entry.typeId, classLevel: entry.classLevel ?? 1, talentIndex: null })),
    enemyDefinitions.map((entry) => ({ typeId: entry.typeId, classLevel: entry.classLevel ?? 1, talentIndex: null })),
    catalog,
    setupRules
  );
  const playerPositions = [
    { row: 1, col: 4 },
    { row: 0, col: 4 }
  ];
  const enemyPositions = [{ row: 1, col: 0 }];
  const playerDice = combat.state.dice.filter((die) => die.ownerId === 'player');
  const enemyDice = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  playerDice.forEach((die, index) => {
    die.pips = 1;
    die.zone = 'board';
    die.gridPosition = playerPositions[index] ?? { row: 0, col: 0 };
  });
  enemyDice.forEach((die, index) => {
    die.pips = 1;
    die.zone = 'board';
    die.gridPosition = enemyPositions[index] ?? { row: 0, col: 4 };
  });
  return { combat, catalog };
}

function resolve(combat, catalog, resolveRules = rules) {
  return resolveCombat(combat.state, combat.definitions, resolveRules, 'parity-seed', catalog);
}

function resolveWithSeed(combat, catalog, seed) {
  return resolveCombat(combat.state, combat.definitions, rules, seed, catalog);
}

test('on-damaged skills fire through shields and apply status', () => {
  const player = definition('Attacker');
  const enemy = definition('Plated', {
    attack: 1,
    skills: [{
      type: 'OnDamaged',
      title: 'Heavy Plating',
      description: '',
      modifiers: { shield: 20, statusEffect: 'slow', statusDuration: 2, attackDelta: -1 }
    }]
  });
  const { combat, catalog } = setup([player], [enemy]);
  combat.state.dice.find((die) => die.ownerId === 'enemy').shieldHp = 100;
  combat.state.dice.find((die) => die.ownerId === 'enemy').shieldTurns = 2;
  const resolution = resolve(combat, catalog);
  const target = resolution.state.dice.find((die) => die.typeId === 'Plated');
  assert.ok(resolution.events.some((event) => event.kind === 'status'));
  assert.ok(resolution.events.some((event) => event.kind === 'shield'));
  assert.ok(target.shieldHp >= 20);
});

test('a multi-projectile volley triggers on-damaged effects once', () => {
  const attacker = definition('Volley', {
    attack: 10,
    skills: [{ type: 'Passive', title: 'Twin Shot', description: '', modifiers: { projectileCount: 1, criticalChanceIncrease: -1 } }]
  });
  const target = definition('Plated', {
    attack: 1,
    health: 1_000,
    skills: [{ type: 'OnDamaged', title: 'Heavy Plating', description: '', modifiers: { shield: 20 } }]
  });
  const { combat, catalog } = setup([attacker], [target]);

  const resolution = resolve(combat, catalog);
  const shieldEvents = resolution.events.filter((event) => event.kind === 'shield');

  assert.equal(shieldEvents.length, 1, 'the combined volley is one on-damaged trigger');
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Plated').currentHealth, 980);
});

test('on-death damage and on-kill state persist in the authoritative result', () => {
  const player = definition('Executioner', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Aftermath',
      description: '',
      modifiers: { skillDamage: 7, grantAttacksToAlly: 1 }
    }]
  });
  const enemy = definition('Fragile', {
    health: 10,
    skills: [{
      type: 'OnDeath',
      title: 'Last Rattle',
      description: '',
      modifiers: { skillDamage: 5 }
    }]
  });
  const { combat, catalog } = setup([player], [enemy]);
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.ownerId === 'player');
  assert.equal(survivor.currentHealth, 95);
  assert.equal(survivor.attacksRemaining, 0);
  assert.ok(resolution.events.some((event) => event.kind === 'defeat'));
});

test('final-death on-kill and soul capture resolve before on-death effects', () => {
  const executioner = definition('Executioner', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Spoils',
      description: '',
      modifiers: { grantAttacksToAlly: 1 }
    }]
  });
  const soulkeeper = definition('Soulkeeper', {
    attack: 1,
    skills: [{
      type: 'Passive',
      title: 'Harvest',
      description: '',
      modifiers: { canConjureSouls: true, conjureType: 'enemy', noMaxSouls: true }
    }]
  });
  const fragile = definition('Fragile', {
    attack: 1,
    health: 10,
    skills: [{
      type: 'OnDeath',
      title: 'Last Rattle',
      description: '',
      modifiers: { skillDamage: 5 }
    }]
  });
  const { combat, catalog } = setup([executioner, soulkeeper], [fragile]);
  const resolution = resolve(combat, catalog);

  const grantIndex = resolution.events.findIndex((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack to Soulkeeper')
  ));
  const soulIndex = resolution.events.findIndex((event) => (
    event.kind === 'skill' && event.text.includes('captures a soul')
  ));
  const onDeathIndex = resolution.events.findIndex((event) => (
    event.text.includes('leaves a nasty surprise')
  ));

  assert.ok(grantIndex >= 0, 'expected the on-kill grant event');
  assert.ok(soulIndex >= 0, 'expected the soul capture event');
  assert.ok(onDeathIndex >= 0, 'expected the on-death damage event');
  assert.ok(grantIndex < soulIndex, 'on-kill should resolve before soul capture');
  assert.ok(soulIndex < onDeathIndex, 'soul capture should resolve before on-death');
});

test('combat-start mana gain, foe gain, and steal update active charges', () => {
  const player = definition('Channeler', {
    skills: [
      {
        type: 'CombatStart',
        title: 'Charge',
        description: '',
        modifiers: { manaGain: 2, allyManaGain: 1, foeManaGain: 1, manaSteal: 1 }
      },
      { type: 'Active', title: 'Shift', description: '', manaNeeded: 5, modifiers: {} }
    ]
  });
  const enemy = definition('Target', {
    attack: 1,
    skills: [{ type: 'Active', title: 'Bolt', description: '', manaNeeded: 5, modifiers: {} }]
  });
  const { combat, catalog } = setup([player], [enemy]);
  combat.state.dice.find((die) => die.ownerId === 'enemy').mana['Bolt:0'] = 3;
  const resolution = resolve(combat, catalog);
  const caster = resolution.state.dice.find((die) => die.typeId === 'Channeler');
  assert.equal(caster.mana['Shift:1'], 4);
});

test('multi-active mana gains and steals split across active slots', () => {
  const player = definition('MultiChanneler', {
    attack: 1,
    range: 1,
    skills: [
      {
        type: 'CombatStart',
        title: 'Charge',
        description: '',
        modifiers: { manaGain: 3, manaSteal: 3 }
      },
      { type: 'Active', title: 'First', description: '', manaNeeded: 10, modifiers: {} },
      { type: 'Active', title: 'Second', description: '', manaNeeded: 10, modifiers: {} }
    ]
  });
  const enemy = definition('MultiTarget', {
    attack: 1,
    range: 1,
    skills: [
      { type: 'Active', title: 'EnemyFirst', description: '', manaNeeded: 10, modifiers: {} },
      { type: 'Active', title: 'EnemySecond', description: '', manaNeeded: 10, modifiers: {} }
    ]
  });
  const { combat, catalog } = setup([player], [enemy]);
  combat.state.dice.forEach((die) => { die.pips = 0; });
  const enemyDie = combat.state.dice.find((die) => die.ownerId === 'enemy');
  enemyDie.mana['EnemyFirst:0'] = 5;
  enemyDie.mana['EnemySecond:1'] = 5;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const caster = resolution.state.dice.find((die) => die.typeId === 'MultiChanneler');
  const target = resolution.state.dice.find((die) => die.typeId === 'MultiTarget');

  assert.equal(caster.mana['First:1'], 4);
  assert.equal(caster.mana['Second:2'], 2);
  assert.equal(target.mana['EnemyFirst:0'], 3);
  assert.equal(target.mana['EnemySecond:1'], 4);
});

test('adjacency-blocked active slots are not drained by mana steal', () => {
  const stealer = definition('ManaThief', {
    attack: 1,
    health: 1_000,
    skills: [{ type: 'CombatStart', title: 'Siphon', description: '', modifiers: { manaSteal: 3 } }]
  });
  const gated = definition('GatedTarget', {
    attack: 1,
    health: 1_000,
    skills: [
      { type: 'CombatStart', title: 'Idle', description: '', modifiers: {} },
      { type: 'Active', title: 'Blocked', description: '', manaNeeded: 10, modifiers: { checkForAdjacentAllies: true } },
      { type: 'Active', title: 'Open', description: '', manaNeeded: 10, modifiers: {} }
    ]
  });
  const guard = definition('Guard', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([stealer], [gated, guard]);
  combat.state.dice.forEach((die) => { die.pips = 0; });
  const gatedDie = combat.state.dice.find((die) => die.typeId === 'GatedTarget');
  const guardDie = combat.state.dice.find((die) => die.typeId === 'Guard');
  gatedDie.gridPosition = { row: 1, col: 0 };
  guardDie.gridPosition = { row: 0, col: 0 };
  gatedDie.mana['Blocked:1'] = 5;
  gatedDie.mana['Open:2'] = 5;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const target = resolution.state.dice.find((die) => die.typeId === 'GatedTarget');

  assert.equal(target.mana['Blocked:1'], 5);
  assert.equal(target.mana['Open:2'], 2);
});

test('split mana skips active slots that are already full', () => {
  const player = definition('FullSlotChanneler', {
    attack: 1,
    range: 1,
    skills: [
      { type: 'CombatStart', title: 'Charge', description: '', modifiers: { manaGain: 3 } },
      { type: 'Active', title: 'First', description: '', manaNeeded: 10, modifiers: {} },
      { type: 'Active', title: 'Second', description: '', manaNeeded: 10, modifiers: {} }
    ]
  });
  const enemy = definition('Dummy', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([player], [enemy]);
  combat.state.dice.forEach((die) => { die.pips = 0; });
  const casterDie = combat.state.dice.find((die) => die.ownerId === 'player');
  casterDie.mana['First:1'] = 10;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const caster = resolution.state.dice.find((die) => die.typeId === 'FullSlotChanneler');

  assert.equal(caster.mana['First:1'], 10);
  assert.equal(caster.mana['Second:2'], 3);
});

test('adjacent allies block active mana charging while unblocked slots still charge', () => {
  const player = definition('AllyGated', {
    attack: 1,
    range: 6,
    health: 1_000,
    skills: [
      { type: 'CombatStart', title: 'Idle', description: '', modifiers: {} },
      { type: 'Active', title: 'Bonded Blast', description: '', manaNeeded: 1, modifiers: { checkForAdjacentAllies: true, skillDamage: 100 } },
      { type: 'Active', title: 'Other Bolt', description: '', manaNeeded: 5, modifiers: { skillDamage: 100 } }
    ]
  });
  const ally = definition('AdjacentAlly', { attack: 1, health: 100 });
  const enemy = definition('Dummy', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([player, ally], [enemy]);
  const playerDie = combat.state.dice.find((die) => die.typeId === 'AllyGated');
  const allyDie = combat.state.dice.find((die) => die.typeId === 'AdjacentAlly');
  const enemyDie = combat.state.dice.find((die) => die.ownerId === 'enemy');
  playerDie.pips = 1;
  playerDie.gridPosition = { row: 1, col: 4 };
  playerDie.mana['Bonded Blast:1'] = 1;
  playerDie.mana['Other Bolt:2'] = 3;
  allyDie.pips = 0;
  allyDie.gridPosition = { row: 1, col: 3 };
  enemyDie.pips = 0;
  enemyDie.gridPosition = { row: 1, col: 0 };

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const caster = resolution.state.dice.find((die) => die.typeId === 'AllyGated');

  assert.equal(caster.mana['Bonded Blast:1'], 1);
  assert.equal(caster.mana['Other Bolt:2'], 4);
  assert.ok(!resolution.events.some((event) => event.text.includes('Bonded Blast')));
});

test('adjacent foes block active fire without losing its saved mana', () => {
  const player = definition('FoeGated', {
    attack: 1,
    range: 6,
    health: 1_000,
    skills: [
      { type: 'CombatStart', title: 'Idle', description: '', modifiers: {} },
      { type: 'Active', title: 'Foe Blast', description: '', manaNeeded: 1, modifiers: { checkForAdjacentFoes: true, skillDamage: 100 } }
    ]
  });
  const enemy = definition('AdjacentTarget', { attack: 1, health: 1_000, range: 6 });
  const { combat, catalog } = setup([player], [enemy]);
  const playerDie = combat.state.dice.find((die) => die.ownerId === 'player');
  const enemyDie = combat.state.dice.find((die) => die.ownerId === 'enemy');
  playerDie.pips = 1;
  playerDie.gridPosition = { row: 1, col: 4 };
  playerDie.mana['Foe Blast:1'] = 1;
  enemyDie.pips = 0;
  enemyDie.gridPosition = { row: 1, col: 3 };
  enemyDie.mana['infiltrated'] = 1;

  const first = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const blocked = first.state.dice.find((die) => die.typeId === 'FoeGated');
  assert.equal(blocked.mana['Foe Blast:1'], 1);
  assert.ok(!first.events.some((event) => event.text.includes('Foe Blast')));

  blocked.zone = 'board';
  blocked.gridPosition = { row: 1, col: 4 };
  const movedEnemy = first.state.dice.find((die) => die.typeId === 'AdjacentTarget');
  movedEnemy.zone = 'board';
  movedEnemy.gridPosition = { row: 1, col: 0 };
  movedEnemy.pips = 0;
  delete movedEnemy.mana['infiltrated'];

  const second = resolve(combat, catalog, { ...rules, turnLimit: 2 });
  const caster = second.state.dice.find((die) => die.typeId === 'FoeGated');
  const target = second.state.dice.find((die) => die.typeId === 'AdjacentTarget');

  assert.equal(caster.mana['Foe Blast:1'], 0);
  assert.equal(target.currentHealth, 899);
  assert.ok(second.events.some((event) => event.text.includes('Foe Blast')));
});

test('basic attacks still charge every active slot', () => {
  const player = definition('DoubleActive', {
    attack: 1,
    range: 6,
    skills: [
      { type: 'Active', title: 'First', description: '', manaNeeded: 10, modifiers: {} },
      { type: 'Active', title: 'Second', description: '', manaNeeded: 10, modifiers: {} }
    ]
  });
  const enemy = definition('Dummy', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([player], [enemy]);
  combat.state.dice.forEach((die) => { die.pips = 1; });

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const caster = resolution.state.dice.find((die) => die.typeId === 'DoubleActive');

  assert.equal(caster.mana['First:0'], 1);
  assert.equal(caster.mana['Second:1'], 1);
});

test('basic attacks charge every active slot even when damage is absorbed', () => {
  const player = definition('ShieldedTarget', {
    attack: 1,
    range: 6,
    skills: [
      { type: 'Active', title: 'First', description: '', manaNeeded: 10, modifiers: {} },
      { type: 'Active', title: 'Second', description: '', manaNeeded: 10, modifiers: {} }
    ]
  });
  const enemy = definition('Dummy', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([player], [enemy]);
  combat.state.dice.forEach((die) => { die.pips = 1; });
  const enemyDie = combat.state.dice.find((die) => die.ownerId === 'enemy');
  enemyDie.shieldHp = 10;
  enemyDie.shieldTurns = 1;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const caster = resolution.state.dice.find((die) => die.typeId === 'ShieldedTarget');
  const target = resolution.state.dice.find((die) => die.typeId === 'Dummy');

  assert.equal(target.currentHealth, 1_000);
  assert.equal(caster.mana['First:0'], 1);
  assert.equal(caster.mana['Second:1'], 1);
});

test('transforming clears previous active mana slots', () => {
  const player = definition('Shifter', {
    attack: 1,
    range: 6,
    skills: [
      { type: 'Active', title: 'Shift', description: '', manaNeeded: 1, modifiers: { transformToNextForm: true } },
      { type: 'Active', title: 'Charge', description: '', manaNeeded: 5, modifiers: {} }
    ],
    transformStats: [{
      title: 'Next Form',
      skills: [{ type: 'Active', title: 'NextBlast', description: '', manaNeeded: 5, modifiers: {} }]
    }]
  });
  const enemy = definition('Dummy', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([player], [enemy]);
  const playerDie = combat.state.dice.find((die) => die.ownerId === 'player');
  playerDie.pips = 1;
  playerDie.mana['Shift:0'] = 1;
  playerDie.mana['Charge:1'] = 3;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const transformed = resolution.state.dice.find((die) => die.typeId === 'Shifter');

  assert.notEqual(transformed.transformIndex, undefined);
  assert.equal(transformed.mana['Shift:0'], undefined);
  assert.equal(transformed.mana['Charge:1'], undefined);
});

test('second-stage transforms clear the previous form active mana slots', () => {
  const player = definition('TwoStageShifter', {
    attack: 1,
    range: 6,
    skills: [
      { type: 'Active', title: 'Shift', description: '', manaNeeded: 1, modifiers: { transformToNextForm: true } },
      { type: 'Active', title: 'Charge', description: '', manaNeeded: 5, modifiers: {} }
    ],
    transformStats: [
      {
        title: 'Second Form',
        skills: [
          { type: 'Active', title: 'Shift Again', description: '', manaNeeded: 1, modifiers: { transformToNextForm: true } },
          { type: 'Active', title: 'Charge Again', description: '', manaNeeded: 5, modifiers: {} }
        ]
      },
      {
        title: 'Final Form',
        skills: [{ type: 'Active', title: 'Final Blast', description: '', manaNeeded: 5, modifiers: {} }]
      }
    ]
  });
  const enemy = definition('Dummy', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([player], [enemy]);
  const playerDie = combat.state.dice.find((die) => die.ownerId === 'player');
  playerDie.pips = 1;
  playerDie.mana['Shift:0'] = 1;
  playerDie.mana['Charge:1'] = 3;
  playerDie.mana['Shift Again:0'] = 1;
  playerDie.mana['Charge Again:1'] = 3;

  const firstTransform = resolve(combat, catalog);
  const secondForm = firstTransform.state.dice.find((die) => die.typeId === 'TwoStageShifter');
  assert.equal(secondForm.transformIndex, 0);
  assert.equal(secondForm.mana['Shift:0'], undefined);
  assert.equal(secondForm.mana['Charge:1'], undefined);
  assert.equal(secondForm.mana['Shift Again:0'], 1);
  assert.equal(secondForm.mana['Charge Again:1'], 3);

  secondForm.zone = 'board';
  secondForm.gridPosition = { row: 1, col: 4 };
  const secondTransform = resolve(combat, catalog);
  const finalForm = secondTransform.state.dice.find((die) => die.typeId === 'TwoStageShifter');
  assert.equal(finalForm.transformIndex, 1);
  assert.equal(finalForm.mana['Shift Again:0'], undefined);
  assert.equal(finalForm.mana['Charge Again:1'], undefined);
});

test('no-target dice spend remaining attacks on split mana', () => {
  const player = definition('OutOfRange', {
    attack: 1,
    range: 1,
    skills: [
      { type: 'Active', title: 'First', description: '', manaNeeded: 10, modifiers: {} },
      { type: 'Active', title: 'Second', description: '', manaNeeded: 10, modifiers: {} }
    ]
  });
  const enemy = definition('Distant', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([player], [enemy]);
  const playerDie = combat.state.dice.find((die) => die.ownerId === 'player');
  playerDie.pips = 5;
  const enemyDie = combat.state.dice.find((die) => die.ownerId === 'enemy');
  enemyDie.pips = 0;
  enemyDie.gridPosition = { row: 1, col: 4 };

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const caster = resolution.state.dice.find((die) => die.typeId === 'OutOfRange');

  assert.equal(caster.mana['First:0'], 3);
  assert.equal(caster.mana['Second:1'], 2);
  assert.equal(caster.attacksRemaining, 0);
});

test('attack grants never target their own source', () => {
  const executioner = definition('Executioner', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Spoils',
      description: '',
      modifiers: { grantAttacksToAlly: 1 }
    }]
  });
  const ally = definition('Ally', { attack: 1 });
  const fragile = definition('Fragile', { health: 10 });
  const { combat, catalog } = setup([executioner, ally], [fragile]);
  const resolution = resolve(combat, catalog);

  assert.ok(resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack to Ally')
  )));
  assert.ok(!resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack to Executioner')
  )));
});

test('combat-start grants in a second CombatStart skill still fire', () => {
  const light = definition('Light', {
    attack: 1,
    skills: [
      {
        type: 'CombatStart',
        title: 'Radiant Rally',
        description: '',
        modifiers: { allyExtraAttacks: 1 }
      },
      {
        type: 'CombatStart',
        title: "Heaven's Gift",
        description: '',
        modifiers: { grantAttacksToAlly: 1 }
      }
    ]
  });
  const ally = definition('Ally', { attack: 1 });
  const enemy = definition('Enemy', { attack: 1 });
  const { combat, catalog } = setup([light, ally], [enemy]);
  const resolution = resolve(combat, catalog);

  assert.ok(resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack to Ally')
  )));
});

test('non-combat-start attack grants do not leak into combat start', () => {
  const executioner = definition('Executioner', {
    attack: 100,
    skills: [{
      type: 'OnKill',
      title: 'Backlash',
      description: '',
      modifiers: { grantAttacksToFoe: 1 }
    }]
  });
  const durable = definition('Durable', { health: 1_000, attack: 1 });
  const { combat, catalog } = setup([executioner], [durable]);
  const resolution = resolve(combat, catalog);

  assert.ok(!resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack')
  )));
});

test('critical attack logs include the critical label', () => {
  const striker = definition('Striker', {
    attack: 10,
    health: 1_000,
    skills: [{ type: 'Passive', title: 'Precision', description: '', modifiers: { criticalChanceIncrease: 1 } }]
  });
  const enemy = definition('Target', { health: 1_000, attack: 1 });
  const strikeSetup = setup([striker], [enemy]);
  const strikeResolution = resolve(strikeSetup.combat, strikeSetup.catalog);
  const attackEvent = strikeResolution.events.find((event) => (
    event.kind === 'attack' && event.sourceId === strikeSetup.combat.state.dice.find((die) => die.typeId === 'Striker').instanceId
  ));
  assert.ok(attackEvent);
  assert.match(attackEvent.text, /\(CRITICAL\) damage/);
});

test('Healing active heal consumes its attack and heals another injured ally first', () => {
  const healing = diceCatalog.get('Healing');
  const ally = definition('Ally', { health: 100 });
  const enemy = definition('Target', { health: 500, attack: 1 });
  const { combat, catalog } = setup([healing, ally], [enemy]);
  const healingDie = combat.state.dice.find((die) => die.typeId === 'Healing');
  const allyDie = combat.state.dice.find((die) => die.typeId === 'Ally');
  assert.ok(healingDie);
  assert.ok(allyDie);
  healingDie.mana['Restorative Pulse:0'] = 6;
  healingDie.currentHealth = 10;
  allyDie.currentHealth = 50;
  const resolution = resolve(combat, catalog);
  const healEvent = resolution.events.find((event) => event.kind === 'heal' && event.sourceId === healingDie.instanceId);
  assert.ok(healEvent);
  assert.equal(healEvent.targetId, allyDie.instanceId);
  assert.ok(!resolution.events.some((event) => event.kind === 'attack' && event.sourceId === healingDie.instanceId));
  assert.equal(resolution.state.dice.find((die) => die.instanceId === healingDie.instanceId)?.attacksRemaining, 0);
});

test('Healing active heal falls back to a basic attack when nobody needs healing', () => {
  const healing = diceCatalog.get('Healing');
  const ally = definition('Ally', { health: 100 });
  const enemy = definition('Target', { health: 500, attack: 1 });
  const { combat, catalog } = setup([healing, ally], [enemy]);
  const healingDie = combat.state.dice.find((die) => die.typeId === 'Healing');
  assert.ok(healingDie);
  healingDie.mana['Restorative Pulse:0'] = 6;
  const resolution = resolve(combat, catalog);
  assert.ok(!resolution.events.some((event) => event.kind === 'heal' && event.sourceId === healingDie.instanceId));
  assert.ok(resolution.events.some((event) => event.kind === 'attack' && event.sourceId === healingDie.instanceId));
  assert.equal(resolution.state.dice.find((die) => die.instanceId === healingDie.instanceId)?.attacksRemaining, 0);
});

test('Healing active heal still targets itself when it is the only injured ally', () => {
  const healing = diceCatalog.get('Healing');
  const ally = definition('Ally', { health: 100 });
  const enemy = definition('Target', { health: 500, attack: 1 });
  const { combat, catalog } = setup([healing, ally], [enemy]);
  const healingDie = combat.state.dice.find((die) => die.typeId === 'Healing');
  assert.ok(healingDie);
  healingDie.mana['Restorative Pulse:0'] = 6;
  healingDie.currentHealth = 100;
  const resolution = resolve(combat, catalog);
  const healEvent = resolution.events.find((event) => event.kind === 'heal' && event.sourceId === healingDie.instanceId);
  assert.ok(healEvent);
  assert.equal(healEvent.targetId, healingDie.instanceId);
  assert.match(healEvent.text, /heals itself for \d+(?: \(CRITICAL\))? health\./);
});

test('heal-on-attack targets a damaged ally instead of an enemy', () => {
  const healer = definition('Healer', {
    attack: 10,
    skills: [{
      type: 'Passive',
      title: 'Druidic Essence',
      description: '',
      modifiers: { healOnAttack: true, skillTargeting: 'Weakest' }
    }]
  });
  const ally = definition('Wounded', { health: 100 });
  const enemy = definition('Raider', { attack: 1 });
  const { combat, catalog } = setup([healer, ally], [enemy]);
  const wounded = combat.state.dice.find((die) => die.typeId === 'Wounded');
  wounded.currentHealth = 50;
  const resolution = resolve(combat, catalog);
  const healed = resolution.state.dice.find((die) => die.typeId === 'Wounded');
  assert.ok(healed.currentHealth > 50);
  assert.ok(resolution.events.some((event) => event.kind === 'attack' && event.text.includes('heals')));
});

test('a lethal multi-projectile volley resolves before its target revives', () => {
  const attacker = definition('MultiAttacker', {
    attack: 50,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Rapid Fire',
      description: '',
      modifiers: { projectileCount: 1, criticalChanceIncrease: -1 }
    }]
  });
  const reviver = definition('Reviver', {
    attack: 1,
    health: 10,
    skills: [{
      type: 'OnDeath',
      title: 'Second Wind',
      description: '',
      modifiers: { hasRevive: true, reviveChance: 1, reviveHealth: 1, maxRevives: 1 }
    }]
  });
  const { combat, catalog } = setup([attacker], [reviver]);
  combat.state.dice.find((die) => die.ownerId === 'enemy').attackDelta = -10;

  const resolution = resolve(combat, catalog);
  const after = resolution.state.dice.find((die) => die.typeId === 'Reviver');
  assert.equal(after.isDestroyed, false);
  assert.equal(after.currentHealth, 10);
});

test('damage range replaces base attack damage', () => {
  const gambler = definition('Gambler', {
    attack: 14,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Loaded Odds',
      description: '',
      modifiers: { damageRange: [50, 50], criticalChanceIncrease: -1 }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([gambler], [target]);
  combat.state.dice.find((die) => die.ownerId === 'enemy').attackDelta = -10;
  const resolution = resolve(combat, catalog);
  const after = resolution.state.dice.find((die) => die.ownerId === 'enemy');
  assert.equal(after.currentHealth, 950);
});

test('strike-first dice act before higher-row dice', () => {
  const opener = definition('Opener', { attack: 5, health: 1_000, range: 6 });
  const follower = definition('Follower', { attack: 5, health: 1_000, range: 6 });
  const enemy = definition('Dummy', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([opener, follower], [enemy]);
  const playerDice = combat.state.dice.filter((die) => die.ownerId === 'player');
  const enemyDie = combat.state.dice.find((die) => die.ownerId === 'enemy');
  playerDice[0].gridPosition = { row: 0, col: 4 };
  playerDice[1].gridPosition = { row: 2, col: 4 };
  playerDice[0].mana['strikeFirst'] = 1;
  enemyDie.attackDelta = -10;

  const resolution = resolve(combat, catalog);
  const attacks = resolution.events.filter((event) => event.kind === 'attack' && event.ownerId === 'player');
  assert.equal(attacks[0]?.sourceId, playerDice[0].instanceId);
});

test('heal-on-attack does not heal the enemy when no ally needs healing', () => {
  const healer = definition('Selfless', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Druidic Essence',
      description: '',
      modifiers: { healOnAttack: true }
    }]
  });
  const enemy = definition('Bystander', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([healer], [enemy]);
  const enemyDie = combat.state.dice.find((die) => die.ownerId === 'enemy');
  enemyDie.currentHealth = 500;
  enemyDie.attackDelta = -10;
  const resolution = resolve(combat, catalog);
  const after = resolution.state.dice.find((die) => die.ownerId === 'enemy');
  assert.equal(after.currentHealth, 500);
  assert.ok(!resolution.events.some((event) => event.kind === 'heal'));
});

test('healing scales with Combanity support', () => {
  const healer = definition('CombanityHealer', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Druidic Essence',
      description: '',
      modifiers: { healOnAttack: true }
    }]
  });
  const enemy = definition('Idle', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([healer], [enemy]);
  const healerDie = combat.state.dice.find((die) => die.ownerId === 'player');
  const enemyDie = combat.state.dice.find((die) => die.ownerId === 'enemy');
  healerDie.currentHealth = 500;
  healerDie.combanityMultiplier = 3;
  enemyDie.attackDelta = -10;
  const resolution = resolve(combat, catalog);
  const after = resolution.state.dice.find((die) => die.instanceId === healerDie.instanceId);
  assert.ok(after.currentHealth >= 530);
});

test('poison damage ignores Combanity bonuses', () => {
  const poisoner = definition('CombanityPoisoner', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Toxic Mark',
      description: '',
      manaNeeded: 1,
      modifiers: {
        poisonDamage: 25,
        statusDuration: 3,
        statusEffect: 'poison',
        criticalChanceIncrease: -1
      }
    }]
  });
  const target = definition('CombanityTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([poisoner], [target]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');
  player.mana['Toxic Mark:0'] = 1;
  player.combanityMultiplier = 4;
  enemy.combanityMultiplier = 5;

  const resolution = resolve(combat, catalog);
  const after = resolution.state.dice.find((die) => die.instanceId === enemy.instanceId);
  assert.equal(after.currentHealth, 975);
});

test('transform active fires its on-transformed damage hook', () => {
  const player = definition('Shapeshifter', {
    attack: 1,
    skills: [{
      type: 'Active',
      title: 'Shift',
      description: '',
      manaNeeded: 1,
      modifiers: { transformToNextForm: true, consumeAttack: false }
    }],
    transformStats: [{
      title: 'Beast',
      attack: 5,
      health: 100,
      recoveryRate: 0,
      skills: [{
        type: 'OnTransformed',
        title: 'Maul',
        description: '',
        modifiers: { skillDamage: 25 }
      }]
    }]
  });
  const enemy = definition('Dummy', { attack: 1, health: 100 });
  const { combat, catalog } = setup([player], [enemy]);
  combat.state.dice.find((die) => die.ownerId === 'player').mana['Shift:0'] = 1;
  const resolution = resolve(combat, catalog);
  const target = resolution.state.dice.find((die) => die.ownerId === 'enemy');
  assert.ok(target.currentHealth < 100);
  assert.ok(resolution.events.some((event) => event.text.includes('transforms into Beast')));
});

test('attack grants honor the granting skill targeting mode', () => {
  const executioner = definition('Executioner', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Spoils',
      description: '',
      modifiers: { grantAttacksToAlly: 1, skillTargeting: 'Strongest' }
    }]
  });
  const strong = definition('Strong', { attack: 1, health: 200 });
  const weak = definition('Weak', { attack: 1, health: 200 });
  const fragile = definition('Fragile', { attack: 1, health: 10 });
  const { combat, catalog } = setup([executioner, strong, weak], [fragile]);
  combat.state.dice.find((die) => die.typeId === 'Weak').currentHealth = 20;
  const resolution = resolve(combat, catalog);

  assert.ok(resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack to Strong')
  )));
  assert.ok(!resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack to Weak')
  )));
});

test('ally attack grants can be limited to nearby allies', () => {
  const executioner = definition('Executioner', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Nearby Spoils',
      description: '',
      modifiers: { grantAttacksToAlly: 1, grantAttacksToAllyRadius: 1, skillTargeting: 'Nearest' }
    }]
  });
  const adjacent = definition('Adjacent', { attack: 1, health: 1_000 });
  const distant = definition('Distant', { attack: 1, health: 1_000 });
  const fragile = definition('Fragile', { attack: 1, health: 10 });
  const { combat, catalog } = setup([executioner, adjacent, distant], [fragile]);
  combat.state.dice.find((die) => die.typeId === 'Executioner').gridPosition = { row: 2, col: 2 };
  combat.state.dice.find((die) => die.typeId === 'Adjacent').gridPosition = { row: 2, col: 3 };
  combat.state.dice.find((die) => die.typeId === 'Distant').gridPosition = { row: 0, col: 4 };
  combat.state.dice.find((die) => die.typeId === 'Fragile').gridPosition = { row: 2, col: 0 };
  const resolution = resolve(combat, catalog);

  assert.ok(resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack to Adjacent')
  )));
  assert.ok(!resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack to Distant')
  )));
});

test('same-type passive skills contribute to the same trigger', () => {
  const twin = definition('TwinPassive', {
    attack: 10,
    health: 1_000,
    skills: [
      { type: 'Passive', title: 'Foe Gift', description: '', modifiers: { grantAttacksToFoe: 1 } },
      { type: 'Passive', title: 'Ally Gift', description: '', modifiers: { grantAttacksToAlly: 1 } }
    ]
  });
  const ally = definition('Ally', { attack: 1, health: 1_000 });
  const enemy = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([twin, ally], [enemy]);
  const resolution = resolve(combat, catalog);

  assert.ok(resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('grants 1 attack to Ally')
  )));
});

test('locked trigger skills stay inactive below their class requirement', () => {
  const executioner = definition('LockedExecutioner', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Locked Spoils',
      description: '',
      modifiers: { skillDamage: 7, unlockAtClass: 6 }
    }]
  });
  const fragile = definition('Fragile', { health: 10, attack: 1 });
  const { combat, catalog } = setup([executioner], [fragile]);
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.ownerId === 'player');

  assert.equal(resolution.events.some((event) => event.kind === 'skill' && event.text.includes('Locked Spoils')), false);
});

test('locked active slots stay unavailable below their class requirement', () => {
  const caster = definition('LockedCaster', {
    attack: 1,
    health: 1_000,
    skills: [
      {
        type: 'Active',
        title: 'Waiting',
        description: '',
        manaNeeded: 2,
        modifiers: {}
      },
      {
        type: 'Active',
        title: 'Locked',
        description: '',
        manaNeeded: 1,
        modifiers: { skillDamage: 1, unlockAtClass: 6 }
      }
    ]
  });
  const target = definition('Dummy', { health: 1_000, attack: 1 });
  const { combat, catalog } = setup([caster], [target]);
  combat.state.dice.find((die) => die.typeId === 'LockedCaster').mana['Locked:1'] = 1;
  const resolution = resolve(combat, catalog);

  assert.ok(!resolution.events.some((event) => (
    event.kind === 'skill' && event.text.includes('uses Locked')
  )));
});

test('meteor uses its plus pattern for damage and lava', () => {
  const meteor = definition('Meteor', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Bomb',
      description: '',
      manaNeeded: 1,
      modifiers: {
        hasMeteor: true,
        meteorDamage: 120,
        meteorCount: 1,
        meteorPoolType: 'Lava',
        meteorPoolDuration: 3,
        meteorPoolPattern: [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]
      }
    }]
  });
  const first = definition('First', { attack: 1, health: 1_000 });
  const second = definition('Second', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([meteor], [first, second]);
  combat.state.dice.find((die) => die.typeId === 'Meteor').mana['Bomb:0'] = 1;
  const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  enemies[0].gridPosition = { row: 2, col: 2 };
  enemies[1].gridPosition = { row: 2, col: 3 };
  const resolution = resolve(combat, catalog);

  assert.ok(resolution.state.dice.find((die) => die.typeId === 'First').currentHealth < 1_000);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'Second').currentHealth < 1_000);
  assert.equal(resolution.state.pools.length, 5);
});

test('meteor activates with only hasMeteor and falls back to the die attack', () => {
  const meteor = definition('FallbackMeteor', {
    attack: 37,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Bomb',
      description: '',
      manaNeeded: 1,
      modifiers: { hasMeteor: true, criticalChanceIncrease: -1 }
    }]
  });
  const target = definition('FallbackTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([meteor], [target]);
  combat.state.dice.find((die) => die.typeId === 'FallbackMeteor').mana['Bomb:0'] = 1;
  combat.state.dice.find((die) => die.typeId === 'FallbackTarget').gridPosition = { row: 2, col: 2 };
  const resolution = resolve(combat, catalog);
  const meteorAfter = resolution.state.dice.find((die) => die.typeId === 'FallbackMeteor');

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'FallbackTarget').currentHealth, 963);
  assert.equal(meteorAfter.mana['Bomb:0'], 0, 'the cast spends its active mana');
  assert.ok(resolution.events.some((event) => event.text.includes('uses Bomb')), 'the active cast is logged');
});

test('meteor with a zero strike count does not cast and falls back to the basic attack', () => {
  const meteor = definition('ZeroMeteor', {
    attack: 37,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Bomb',
      description: '',
      manaNeeded: 1,
      modifiers: { hasMeteor: true, meteorCount: 0 }
    }]
  });
  const target = definition('ZeroTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([meteor], [target]);
  combat.state.dice.find((die) => die.typeId === 'ZeroMeteor').mana['Bomb:0'] = 1;
  combat.state.dice.find((die) => die.typeId === 'ZeroTarget').gridPosition = { row: 2, col: 2 };
  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'ZeroTarget').currentHealth, 963, 'the die falls back to its basic attack');
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'ZeroMeteor').mana['Bomb:0'], 1, 'a zero-count meteor must not spend mana');
  assert.ok(!resolution.events.some((event) => event.kind === 'skill' && event.text.includes('uses Bomb')), 'a zero-count meteor must not cast');
});

test('random meteor orientation is tile-based and still lays patterned lava', () => {
  const meteor = definition('Meteor', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Bomb',
      description: '',
      manaNeeded: 1,
      modifiers: {
        hasMeteor: true,
        meteorDamage: 120,
        meteorCount: 1,
        meteorRandomOrientation: true,
        meteorPoolType: 'Lava',
        meteorPoolDuration: 3,
        meteorPoolPattern: [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]
      }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([meteor], [target]);
  combat.state.dice.find((die) => die.typeId === 'Meteor').mana['Bomb:0'] = 1;
  combat.state.dice.find((die) => die.typeId === 'Target').gridPosition = { row: 2, col: 2 };
  const resolution = resolve(combat, catalog);

  assert.ok(resolution.state.pools.length >= 3);
  assert.ok(resolution.state.pools.every((pool) => pool.damage === 50));
});

test('meteor impact reaches across the connected board seam', () => {
  const meteor = definition('SeamMeteor', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Bomb',
      description: '',
      manaNeeded: 1,
      modifiers: {
        hasMeteor: true,
        meteorDamage: 120,
        meteorCount: 1
      }
    }]
  });
  const frontline = definition('SeamFrontline', { attack: 1, health: 1_000 });
  const infiltrator = definition('SeamInfiltrator', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([meteor], [frontline, infiltrator]);
  combat.state.dice.find((die) => die.typeId === 'SeamMeteor').mana['Bomb:0'] = 1;
  combat.state.dice.find((die) => die.typeId === 'SeamFrontline').gridPosition = { row: 2, col: 0 };
  const infiltratorDie = combat.state.dice.find((die) => die.typeId === 'SeamInfiltrator');
  infiltratorDie.gridPosition = { row: 2, col: 4 };
  infiltratorDie.mana.infiltrated = 1;

  const resolution = resolve(combat, catalog);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'SeamFrontline').currentHealth < 1_000);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'SeamInfiltrator').currentHealth < 1_000);
});

test('active status effects use activeSkillTargeting', () => {
  const controller = definition('Controller', {
    attack: 1,
    skills: [{
      type: 'Active',
      title: 'Slow',
      description: '',
      manaNeeded: 1,
      modifiers: { statusEffect: 'slow', statusDuration: 1, attackDelta: -1, activeSkillTargeting: 'Weakest' }
    }]
  });
  const sturdy = definition('Sturdy', { attack: 1, health: 100 });
  const frail = definition('Frail', { attack: 1, health: 40 });
  const middle = definition('Middle', { attack: 1, health: 70 });
  const { combat, catalog } = setup([controller], [sturdy, frail, middle]);
  combat.state.dice.find((die) => die.typeId === 'Controller').mana['Slow:0'] = 1;
  const frailDie = combat.state.dice.find((die) => die.typeId === 'Frail');
  const resolution = resolve(combat, catalog);
  const statusEvent = resolution.events.find((event) => event.kind === 'status' && event.text.includes('Slow'));

  assert.ok(statusEvent);
  assert.equal(statusEvent.text, 'Controller applies Slow to Frail for 1 turn!');
  assert.equal(statusEvent.targetId, frailDie.instanceId);
});

test('splash damage requires the hasSplash flag', () => {
  const run = (hasSplash) => {
    const player = definition('Splasher', {
      attack: 1,
      health: 1_000,
      skills: [{
        type: 'Passive',
        title: 'Splash',
        description: '',
        modifiers: { splashDamage: 40, ...(hasSplash ? { hasSplash: true } : {}) }
      }]
    });
    const target = definition('Target', { attack: 1, health: 1_000 });
    const bystander = definition('Bystander', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([player], [target, bystander]);
    const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
    enemies[0].gridPosition = { row: 2, col: 2 };
    enemies[1].gridPosition = { row: 2, col: 3 };
    const resolution = resolve(combat, catalog);
    return resolution.state.dice
      .filter((die) => die.ownerId === 'enemy')
      .reduce((total, die) => total + die.currentHealth, 0);
  };

  assert.ok(run(false) >= 1_999);
  assert.ok(run(true) <= 1_962);
});

test('chain damage requires the hasChain flag', () => {
  const run = (hasChain) => {
    const player = definition('Chainer', {
      attack: 1,
      health: 1_000,
      skills: [{
        type: 'Passive',
        title: 'Chain',
        description: '',
        modifiers: { chainDamage: 40, chainRange: 2, ...(hasChain ? { hasChain: true } : {}) }
      }]
    });
    const target = definition('Target', { attack: 1, health: 1_000 });
    const bystander = definition('Bystander', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([player], [target, bystander]);
    const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
    enemies[0].gridPosition = { row: 2, col: 2 };
    enemies[1].gridPosition = { row: 2, col: 4 };
    const resolution = resolve(combat, catalog);
    return resolution.state.dice
      .filter((die) => die.ownerId === 'enemy')
      .reduce((total, die) => total + die.currentHealth, 0);
  };

  assert.ok(run(false) >= 1_999);
  assert.ok(run(true) <= 1_962);
});

test('meteor metadata without hasMeteor does not fire', () => {
  const meteor = definition('Meteor', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Bomb',
      description: '',
      manaNeeded: 1,
      modifiers: {
        meteorDamage: 120,
        meteorCount: 1,
        meteorPoolType: 'Lava',
        meteorPoolDuration: 3,
        meteorPoolPattern: [[0, 0]]
      }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([meteor], [target]);
  combat.state.dice.find((die) => die.typeId === 'Meteor').mana['Bomb:0'] = 1;
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'Target');
  assert.equal(survivor.currentHealth, 1_000);
  assert.equal(resolution.state.pools.length, 0);
});

test('permanent growth requires the hasGrowth flag', () => {
  const run = (hasGrowth) => {
    const grower = definition('Grower', {
      attack: 1,
      health: 1_000,
      skills: [{
        type: 'CombatEnd',
        title: 'Grow',
        description: '',
        modifiers: { growthDelta: 1, ...(hasGrowth ? { hasGrowth: true } : {}) }
      }]
    });
    const target = definition('Target', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([grower], [target]);
    const resolution = resolve(combat, catalog);
    return resolution.state.dice.find((die) => die.typeId === 'Grower').growth;
  };

  assert.equal(run(false), 0);
  assert.equal(run(true), 1);
});

test('infiltrators teleport adjacent to the furthest foe and strike first', () => {
  const assassin = definition('Assassin', {
    attack: 10,
    health: 1_000,
    range: 1,
    skills: [{
      type: 'CombatStart',
      title: 'Backline Breach',
      description: '',
      modifiers: { isInfiltrator: true, teleportRange: -1, strikeFirst: true }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([assassin], [target]);
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'Target');

  assert.ok(resolution.events.some((event) => event.text.includes('infiltrates')));
  assert.ok(survivor.currentHealth < 1_000);
});

test('Mighty Roar teleports, executes Furious Claw, and stuns when no target is in range', () => {
  const leon = definition('Leon', {
    attack: 40,
    health: 1_000,
    range: 1,
    skills: [
      {
        type: 'Passive',
        title: 'Furious Claw',
        description: '',
        modifiers: { attackCount: 1, criticalChanceIncrease: 0.2, skillRangeThreshold: 2 }
      },
      {
        type: 'Passive',
        title: 'Mighty Roar',
        description: '',
        modifiers: { statusEffect: 'stun', stunDuration: 2, teleportSkillFireIndex: 0 }
      }
    ]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([leon], [target]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  enemy.gridPosition = { row: 2, col: 2 };
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'Target');

  assert.ok(resolution.events.some((event) => event.text.includes('teleports beside')));
  assert.ok(survivor.currentHealth < 1_000);
  assert.ok(survivor.stunTurns > 0);
});

test('beam attacks strike the perpendicular line through the target', () => {
  const beam = definition('Beam', {
    attack: 5,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Perpendicular Beam',
      description: '',
      modifiers: { hasBeam: true, beamDamage: 20 }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const line = definition('Line', { attack: 1, health: 1_000 });
  const offLine = definition('OffLine', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([beam], [target, line, offLine]);
  const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  enemies[0].gridPosition = { row: 2, col: 2 };
  enemies[1].gridPosition = { row: 1, col: 2 };
  enemies[2].gridPosition = { row: 0, col: 4 };
  const resolution = resolve(combat, catalog);

  assert.ok(resolution.events.some((event) => event.text.includes('fires a beam')));
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'Target').currentHealth < 1_000);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'Line').currentHealth < 1_000);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'OffLine').currentHealth, 1_000);
});

test('beam metadata without hasBeam does not fire the perpendicular line', () => {
  const beam = definition('NoBeam', {
    attack: 5,
    health: 1_000,
    range: 1,
    skills: [{
      type: 'Passive',
      title: 'Unflagged Beam',
      description: '',
      modifiers: { beamDamage: 20 }
    }]
  });
  const target = definition('NoBeamTarget', { attack: 1, health: 1_000 });
  const line = definition('NoBeamLine', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([beam], [target, line]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  player.gridPosition = { row: 2, col: 3 };
  const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  enemies[0].gridPosition = { row: 2, col: 2 };
  enemies[1].gridPosition = { row: 0, col: 2 };
  const resolution = resolve(combat, catalog);

  const lineAfter = resolution.state.dice.find((die) => die.typeId === 'NoBeamLine');
  assert.ok(!resolution.events.some((event) => event.text.includes('fires a beam')));
  assert.equal(lineAfter.currentHealth, 1_000, 'the out-of-range line never takes beam damage without the flag');
});

test('charged spear pierces foes behind the primary target', () => {
  const spear = definition('Spear', {
    attack: 1,
    health: 1_000,
    range: 2,
    skills: [{
      type: 'Active',
      title: 'Charged Spear',
      description: '',
      manaNeeded: 1,
      modifiers: { skillDamage: 10, hasPierce: true, pierceBehindDamage: 20, pierceBehindRange: 2 }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const behind = definition('Behind', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([spear], [target, behind]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  player.gridPosition = { row: 2, col: 4 };
  player.mana['Charged Spear:0'] = 1;
  const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  enemies[0].gridPosition = { row: 2, col: 0 };
  enemies[1].gridPosition = { row: 2, col: 1 };
  const resolution = resolve(combat, catalog);

  assert.ok(resolution.state.dice.find((die) => die.typeId === 'Target').currentHealth < 1_000);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'Behind').currentHealth < 1_000);
});

test('server pierce excludes infiltrators on the other board side', () => {
  const attacker = definition('PierceSeam', {
    attack: 5,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Pierce Seam',
      description: '',
      modifiers: { hasPierce: true, pierceBehindRange: 1, pierceBehindDamage: 10 }
    }]
  });
  const target = definition('PierceSeamTarget', { attack: 1, health: 1_000, range: 1 });
  const behind = definition('PierceSeamBehind', { attack: 1, health: 1_000, range: 1 });
  const infiltrator = definition('PierceSeamInfiltrator', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([attacker], [target, behind, infiltrator]);
  const attackerDie = combat.state.dice.find((die) => die.typeId === 'PierceSeam');
  const targetDie = combat.state.dice.find((die) => die.typeId === 'PierceSeamTarget');
  const behindDie = combat.state.dice.find((die) => die.typeId === 'PierceSeamBehind');
  const infiltratorDie = combat.state.dice.find((die) => die.typeId === 'PierceSeamInfiltrator');
  attackerDie.gridPosition = { row: 2, col: 4 };
  targetDie.gridPosition = { row: 2, col: 0 };
  behindDie.gridPosition = { row: 2, col: 1 };
  infiltratorDie.gridPosition = { row: 2, col: 1 };
  infiltratorDie.mana['infiltrated'] = 1;

  const resolution = resolve(combat, catalog);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'PierceSeamTarget').currentHealth < 1_000);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'PierceSeamBehind').currentHealth < 1_000);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'PierceSeamInfiltrator').currentHealth, 1_000);
});

test('summoned dice use their placement pattern and rolled pips', () => {
  const summoner = definition('Summoner', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Rise From Hell',
      description: '',
      manaNeeded: 1,
      modifiers: {
        summonType: 'Minion',
        summonCount: 1,
        summonPattern: [[0, -1]],
        allowSummonedDieToRoll: true
      }
    }]
  });
  const minion = definition('Minion', { attack: 1, health: 10 });
  const target = definition('Target', { attack: 1, health: 1 });
  const { combat, catalog } = setup([summoner], [target], [minion]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  player.gridPosition = { row: 2, col: 4 };
  player.mana['Rise From Hell:0'] = 1;
  const resolution = resolve(combat, catalog);
  const summoned = resolution.state.dice.find((die) => die.typeId === 'Minion');

  assert.ok(summoned);
  assert.deepEqual(summoned.gridPosition, { row: 2, col: 3 });
  assert.ok(summoned.pips >= 1 && summoned.pips <= 6);
});

test('soul dice capture defeated allies and gain their stat boost', () => {
  const soul = definition('Soul', {
    attack: 1,
    health: 100,
    skills: [{
      type: 'Passive',
      title: 'Soul Harvest',
      description: '',
      modifiers: { canConjureSouls: true, conjureType: 'ally', noMaxSouls: true, soulBoostPercent: 0.2 }
    }]
  });
  const ally = definition('Ally', { attack: 1, health: 1 });
  const killer = definition('Killer', {
    attack: 100,
    health: 1_000,
    range: 6,
    targetingMode: 'Weakest',
    skills: [{
      type: 'CombatStart',
      title: 'Ambush',
      description: '',
      modifiers: { strikeFirst: true }
    }]
  });
  const { combat, catalog } = setup([soul, ally], [killer]);
  const playerDice = combat.state.dice.filter((die) => die.ownerId === 'player');
  playerDice[0].gridPosition = { row: 2, col: 4 };
  playerDice[0].currentHealth = 50;
  playerDice[1].gridPosition = { row: 2, col: 3 };
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'Soul');

  assert.equal(survivor.mana.souls, 1);
  assert.equal(survivor.maxHealth, 120);
  assert.equal(survivor.currentHealth, 70);
});


test('on-kill effects fire when a lethal blow revives its target', () => {
  const executioner = definition('Executioner', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'OnKill',
      title: 'Aftermath',
      description: '',
      modifiers: { hasGrowth: true, growthDelta: 1, growthChance: 1 }
    }]
  });
  const reviver = definition('Reviver', {
    attack: 0,
    health: 1_000,
    skills: [{
      type: 'OnDeath',
      title: 'Second Wind',
      description: '',
      modifiers: { hasRevive: true, reviveChance: 1, reviveHealth: 1, maxRevives: 1 }
    }]
  });
  const { combat, catalog } = setup([executioner], [reviver]);
  combat.state.dice.find((die) => die.ownerId === 'enemy').currentHealth = 1;

  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.ownerId === 'player');
  assert.equal(survivor.growth, 1);
  assert.equal(resolution.state.dice.find((die) => die.ownerId === 'enemy').isDestroyed, false);
});

test('soul capture fires when a lethal blow revives its target', () => {
  const soul = definition('SoulHarvester', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Soul Harvest',
      description: '',
      modifiers: { canConjureSouls: true, conjureType: 'enemy', maxSouls: 10 }
    }]
  });
  const reviver = definition('Reviver', {
    attack: 0,
    health: 1_000,
    skills: [{
      type: 'OnDeath',
      title: 'Second Wind',
      description: '',
      modifiers: { hasRevive: true, reviveChance: 1, reviveHealth: 1, maxRevives: 1 }
    }]
  });
  const { combat, catalog } = setup([soul], [reviver]);
  combat.state.dice.find((die) => die.ownerId === 'enemy').currentHealth = 1;

  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.ownerId === 'player');
  assert.equal(survivor.mana.souls, 1);
  assert.equal(resolution.state.dice.find((die) => die.ownerId === 'enemy').isDestroyed, false);
});

test('plague converts a defeated enemy into a scaled allied die', () => {
  const zombie = definition('Zombie', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Zombie Pandemic',
      description: '',
      modifiers: { hasPlague: true, plaguedDieType: 'Zombie', plaguedDieHealth: 0.3, plaguedDieAttack: 0.6 }
    }]
  });
  const fragile = definition('Fragile', { health: 10, attack: 1 });
  const { combat, catalog } = setup([zombie], [fragile]);
  const fragileInstance = combat.state.dice.find((die) => die.ownerId === 'enemy');
  fragileInstance.pips = 5;
  const resolution = resolve(combat, catalog);
  const raised = resolution.state.dice.find((die) => die.instanceId.includes('plague'));
  assert.ok(raised);
  assert.equal(raised.typeId, 'Zombie');
  assert.equal(raised.ownerId, 'player');
  assert.equal(raised.maxHealth, 100);
  assert.equal(raised.currentHealth, 30);
  assert.deepEqual(raised.gridPosition, { row: 1, col: 0 });
  assert.equal(raised.mana.infiltrated, 1);
  assert.equal(combat.definitions.get(raised.instanceId).attack, 300);
  assert.equal(raised.pips, 5);
  assert.ok(resolution.events.some((event) => event.kind === 'summon'));
});

test('plague metadata without hasPlague does not raise a die', () => {
  const zombie = definition('NoPlagueZombie', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Unflagged Pandemic',
      description: '',
      modifiers: { plaguedDieType: 'Zombie', plaguedDieHealth: 0.3, plaguedDieAttack: 0.6 }
    }]
  });
  const fragile = definition('NoPlagueFragile', { health: 10, attack: 1 });
  const { combat, catalog } = setup([zombie], [fragile]);
  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.some((die) => String(die.instanceId).includes('plague')), false);
  assert.ok(!resolution.events.some((event) => event.kind === 'summon'));
});

test('plague does not raise a twenty-sixth living die for a side', () => {
  const zombie = definition('PlagueCapper', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Zombie Pandemic',
      description: '',
      modifiers: { hasPlague: true, plaguedDieType: 'Zombie', plaguedDieHealth: 0.3, plaguedDieAttack: 0.6 }
    }]
  });
  const fragile = definition('PlagueCapTarget', { health: 10, attack: 1 });
  const { combat, catalog } = setup([zombie], [fragile]);
  const source = combat.state.dice.find((die) => die.ownerId === 'player');
  for (let index = 0; index < 24; index += 1) {
    combat.state.dice.push({
      ...source,
      instanceId: `a-extra-${index}`,
      zone: 'hand',
      gridPosition: undefined,
      isDestroyed: false,
      currentHealth: source.maxHealth,
      attacksRemaining: 0,
      hasFinishedAttacking: true,
      mana: {}
    });
  }
  const resolution = resolve(combat, catalog);
  assert.equal(resolution.state.dice.some((die) => String(die.instanceId).includes('plague')), false);
});

test('on-death nuclear strike damages the opposite origin once', () => {
  const nuclear = definition('Nuclear', {
    health: 100,
    attack: 24,
    skills: [{
      type: 'OnDeath',
      title: 'Nuclear Missile',
      description: '',
      modifiers: { hasNuclear: true, nuclearDamage: 600, nuclearArea: '3x3' }
    }]
  });
  const brute = definition('Brute', { health: 1_000, attack: 999 });
  const { combat, catalog } = setup([nuclear], [brute]);
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'Brute');
  assert.equal(survivor.currentHealth, 376);
  assert.ok(resolution.events.some((event) => event.text.includes('nuclear strike')));
});

test('nuclear metadata without hasNuclear does not detonate', () => {
  const nuclear = definition('NoNuclear', {
    health: 100,
    attack: 24,
    skills: [{
      type: 'OnDeath',
      title: 'Unflagged Missile',
      description: '',
      modifiers: { nuclearDamage: 600, nuclearArea: '3x3' }
    }]
  });
  const brute = definition('NoNuclearBrute', { health: 1_000, attack: 999 });
  const { combat, catalog } = setup([nuclear], [brute]);
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'NoNuclearBrute');

  assert.ok(survivor.currentHealth > 900, 'only the ordinary attack should land');
  assert.ok(!resolution.events.some((event) => event.text.includes('nuclear strike')));
});

test('on-death nuclear retriggers after an immediate revive and applies timed counts', () => {
  const nuclear = definition('ReviveNuke', {
    attack: 0,
    health: 10,
    skills: [{
      type: 'OnDeath',
      title: 'Nuclear Revival',
      description: '',
      modifiers: {
        hasNuclear: true,
        nuclearDamage: 1,
        nuclearArea: '1x1',
        hasRevive: true,
        reviveChance: 1,
        maxRevives: 5,
        reviveHealth: 0.5,
        attackCountIncrease: 1,
        projectileCountIncrease: 1,
        skillDuration: 2
      }
    }]
  });
  const tank = definition('Tank', { attack: 1_000, health: 100_000 });
  const { combat, catalog } = setup([tank], [nuclear]);
  const first = resolve(combat, catalog);
  const revived = first.state.dice.find((die) => die.typeId === 'ReviveNuke');
  assert.equal(revived.isDestroyed, false);
  assert.equal(revived.mana.extraAttacks, 1);
  assert.equal(revived.mana.projectileBonus, 1);
  assert.equal(revived.mana.extraAttackTurns, 1);
  assert.equal(revived.mana.projectileBonusTurns, 1);
  assert.equal(first.events.filter((event) => event.text.includes('nuclear strike')).length, 1);

  const tankAfter = first.state.dice.find((die) => die.typeId === 'Tank');
  tankAfter.zone = 'board';
  tankAfter.gridPosition = { row: 1, col: 4 };
  revived.zone = 'board';
  revived.gridPosition = { row: 1, col: 0 };
  const second = resolve(combat, catalog);
  assert.equal(second.events.filter((event) => event.text.includes('nuclear strike')).length, 1);
});

test('class scaling applies to nuclear damage and plague summons', () => {
  const levelRules = { ...rules, useLevelling: true };
  const nuclear = definition('Nuclear', {
    classLevel: 2,
    health: 100,
    attack: 1,
    skills: [{
      type: 'OnDeath',
      title: 'Nuclear Missile',
      description: '',
      modifiers: { hasNuclear: true, nuclearDamage: 600, nuclearArea: '3x3' }
    }]
  });
  const brute = definition('Brute', { health: 1_000, attack: 999 });
  const nuclearSetup = setup([nuclear], [brute], [], levelRules);
  const nuclearResolution = resolve(nuclearSetup.combat, nuclearSetup.catalog, levelRules);
  const survivor = nuclearResolution.state.dice.find((die) => die.typeId === 'Brute');
  assert.equal(survivor.currentHealth, 339);

  const zombie = definition('Zombie', {
    classLevel: 2,
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Zombie Pandemic',
      description: '',
      modifiers: { hasPlague: true, plaguedDieType: 'Zombie', plaguedDieHealth: 0.3, plaguedDieAttack: 0.6 }
    }]
  });
  const fragile = definition('Fragile', { health: 10, attack: 1 });
  const plagueSetup = setup([zombie], [fragile], [], levelRules);
  const plagueResolution = resolve(plagueSetup.combat, plagueSetup.catalog, levelRules);
  const raised = plagueResolution.state.dice.find((die) => die.instanceId.includes('plague'));
  assert.ok(raised);
  assert.equal(raised.maxHealth, 110);
  assert.equal(raised.currentHealth, 33);
  assert.equal(raised.mana.infiltrated, 1);
  assert.equal(plagueSetup.combat.definitions.get(raised.instanceId).attack, 330);
});

test('revenge requires hasRevenge and can trigger from a passive threshold', () => {
  const striker = definition('Striker', { attack: 60, health: 1_000 });
  const makeBasilisk = (hasRevenge) => definition('Basilisk', {
    attack: 1,
    health: 100,
    skills: [{
      type: 'Passive',
      title: 'Rapacious Revenge',
      description: '',
      modifiers: {
        ...(hasRevenge ? { hasRevenge: true } : {}),
        revengeThresholdRate: 0.8,
        revengeHits: 1,
        revengeDamage: 7
      }
    }]
  });
  const withFlag = setup([striker], [makeBasilisk(true)]);
  const flaggedResolution = resolve(withFlag.combat, withFlag.catalog);
  const flaggedSurvivor = flaggedResolution.state.dice.find((die) => die.typeId === 'Striker');
  assert.equal(flaggedSurvivor.currentHealth, 992);
  assert.ok(flaggedResolution.events.some((event) => event.text.includes('Revenge')));

  const withoutFlag = setup([striker], [makeBasilisk(false)]);
  const unflaggedResolution = resolve(withoutFlag.combat, withoutFlag.catalog);
  const unflaggedSurvivor = unflaggedResolution.state.dice.find((die) => die.typeId === 'Striker');
  assert.equal(unflaggedSurvivor.currentHealth, 999);
});

test('revenge with zero configured hits does not trigger', () => {
  const striker = definition('ZeroRevengeStriker', { attack: 60, health: 1_000 });
  const defender = definition('ZeroRevengeDefender', {
    attack: 1,
    health: 100,
    range: 1,
    skills: [{
      type: 'OnDamaged',
      title: 'No Bite',
      description: '',
      modifiers: {
        hasRevenge: true,
        revengeThresholdRate: 0.5,
        revengeHits: 0,
        revengeDamage: 7
      }
    }]
  });
  const { combat, catalog } = setup([striker], [defender]);
  combat.state.dice.find((die) => die.typeId === 'ZeroRevengeDefender').stunTurns = 1;
  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'ZeroRevengeStriker').currentHealth, 1_000);
  assert.ok(!resolution.events.some((event) => event.text.includes('unleashes Revenge!')));
});

test('locked trigger metadata cannot leak nuclear strikes', () => {
  const nuclear = definition('LockedNuclear', {
    health: 100,
    attack: 24,
    skills: [{
      type: 'OnDeath',
      title: 'Locked Missile',
      description: '',
      modifiers: { hasNuclear: true, nuclearDamage: 600, unlockAtClass: 6 }
    }]
  });
  const brute = definition('Brute', { health: 1_000, attack: 999 });
  const { combat, catalog } = setup([nuclear], [brute]);
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'Brute');
  assert.equal(survivor.currentHealth, 976);
});

test('revive requires hasRevive instead of reviveChance alone', () => {
  const striker = definition('Striker', { attack: 500, health: 1_000 });
  const skull = definition('Skull', {
    health: 10,
    skills: [{
      type: 'OnDeath',
      title: 'Last Rattle',
      description: '',
      modifiers: { reviveChance: 1, maxRevives: 5 }
    }]
  });
  const { combat, catalog } = setup([striker], [skull]);
  const skullInstance = combat.state.dice.find((die) => die.ownerId === 'enemy');
  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.instanceId === skullInstance.instanceId).isDestroyed, true);
  assert.equal(resolution.events.filter((event) => event.kind === 'revive').length, 0);
});

test('revive health and attack scale on every successful revival', () => {
  const striker = definition('Striker', { attack: 500, health: 1_000 });
  const reviver = definition('Reviver', {
    attack: 10,
    health: 100,
    skills: [{
      type: 'OnDeath',
      title: 'Come Back',
      description: '',
      modifiers: {
        hasRevive: true,
        reviveChance: 1,
        maxRevives: 2,
        reviveHealth: 0.5,
        reviveAttack: 0.8
      }
    }]
  });
  const { combat, catalog } = setup([striker], [reviver]);
  combat.state.dice.find((die) => die.ownerId === 'player').pips = 3;
  const reviverInstance = combat.state.dice.find((die) => die.ownerId === 'enemy');
  const resolution = resolve(combat, catalog);
  const revived = resolution.state.dice.find((die) => die.instanceId === reviverInstance.instanceId);
  const revivedDefinition = combat.definitions.get(reviverInstance.instanceId);

  const reviveEvents = resolution.events.filter((event) => event.kind === 'revive');
  assert.equal(reviveEvents.length, 2);
  assert.ok(reviveEvents.every((event) => event.text.includes('50 health')));
  assert.equal(revived.maxHealth, 100);
  assert.equal(revivedDefinition.health, 100);
  assert.equal(revivedDefinition.attack, 6);
});

test('class benefits are data-driven and damage bonuses stay compound', () => {
  const definitionWithBenefits = definition('Benefits', {
    skills: [{
      type: 'Passive',
      title: 'Configured Scaling',
      description: '',
      modifiers: { skillDamage: 100, numAttacksBoosted: 2 },
      classBenefits: {
        skillDamage: [0, 99, 99],
        numAttacksBoosted: [0, 0, 0, 0, 1, 1]
      }
    }]
  });

  const scaled = applyClassProgression(definitionWithBenefits, 5);
  assert.equal(scaled.skills[0].modifiers.skillDamage, 146);
  assert.equal(scaled.skills[0].modifiers.numAttacksBoosted, 3);

  const sniper = applyClassProgression(diceCatalog.get('Sniper'), 15);
  assert.equal(sniper.skills[0].modifiers.distanceDamageBonusRatePerTile, 0.27);
});

test('hasLock gates locking and an invalid lockRange falls back to attack range', () => {
  const lockCount = (modifiers) => {
    const locker = definition('Locker', {
      attack: 1,
      range: 3,
      skills: [{
        type: 'CombatStart',
        title: 'Binding Chain',
        description: '',
        modifiers: { ...modifiers, numLocks: 1, lockSideTargeting: 'foes', lockDuration: 2 }
      }]
    });
    const target = definition('LockTarget', { attack: 1, health: 100 });
    const { combat, catalog } = setup([locker], [target]);
    return Object.keys(resolve(combat, catalog).state.lockedBy).length;
  };

  assert.equal(lockCount({ hasLock: true }), 1);
  assert.equal(lockCount({ hasLock: true, lockRange: 0 }), 1);
  assert.equal(lockCount({ hasLock: true, lockRange: -4 }), 1);
  assert.equal(lockCount({ hasLock: false, lockRange: 6 }), 0);
  assert.equal(lockCount({ lockRange: 6 }), 0);
});

test('meteor pool metadata resolves PoolDefinitions damage and status', () => {
  const meteor = definition('PoolMeteor', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Fallout Bomb',
      description: '',
      manaNeeded: 1,
      modifiers: {
        hasMeteor: true,
        meteorDamage: 1,
        meteorCount: 1,
        meteorPoolType: 'Fallout',
        meteorPoolDuration: 2
      }
    }]
  });
  const target = definition('PoolTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([meteor], [target]);
  combat.state.dice.find((die) => die.typeId === 'PoolMeteor').mana['Fallout Bomb:0'] = 1;

  const first = resolveCombat(combat.state, combat.definitions, rules, 'pool-seed-1', catalog);
  assert.equal(first.state.pools.length, 1);
  assert.equal(first.state.pools[0].typeId, 'Fallout');
  assert.equal(first.state.pools[0].damage, 60);
  const placedTarget = first.state.dice.find((die) => die.typeId === 'PoolTarget');
  const healthBefore = placedTarget.currentHealth;
  placedTarget.zone = 'board';
  placedTarget.gridPosition = { row: first.state.pools[0].row, col: first.state.pools[0].col };

  const second = resolveCombat(first.state, combat.definitions, rules, 'pool-seed-2', catalog);
  const damaged = second.state.dice.find((die) => die.typeId === 'PoolTarget');
  assert.ok(damaged.currentHealth < healthBefore);
  assert.equal(damaged.mana['status:poison'], 1);
  assert.equal(damaged.mana.poisonAmount, 60);
});

test('skillHealing works outside Active skills', () => {
  const healer = definition('Recovery', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'CombatEnd',
      title: 'Mend',
      description: '',
      modifiers: { skillHealing: 20 }
    }]
  });
  const enemy = definition('Sparring', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([healer], [enemy]);
  const damagedHealer = combat.state.dice.find((die) => die.typeId === 'Recovery');
  damagedHealer.currentHealth = 50;

  const resolution = resolve(combat, catalog);
  const healed = resolution.state.dice.find((die) => die.typeId === 'Recovery');
  assert.ok(healed.currentHealth > 50);
});

test('nuclear pool modifiers resolve through PoolDefinitions', () => {
  const bomber = definition('PoolNuclear', {
    attack: 1,
    health: 10,
    skills: [{
      type: 'OnDeath',
      title: 'Fallout Strike',
      description: '',
      modifiers: {
        hasNuclear: true,
        nuclearDamage: 1,
        nuclearArea: '1x1',
        nuclearPool: 'Fallout',
        nuclearPoolLifespan: 2
      }
    }]
  });
  const attacker = definition('NuclearAttacker', { attack: 50, health: 1_000 });
  const { combat, catalog } = setup([attacker], [bomber]);

  const resolution = resolve(combat, catalog);
  assert.equal(resolution.state.pools.length, 1);
  assert.equal(resolution.state.pools[0].typeId, 'Fallout');
  assert.equal(resolution.state.pools[0].damage, 60);
  assert.equal(resolution.state.pools[0].turns, 2);
});


test('failed infiltration keeps Execution Rhythm but cannot strike first', () => {
  const assassin = definition('Assassin', {
    attack: 10,
    health: 1_000,
    range: 1,
    skills: [
      {
        type: 'CombatStart',
        title: 'Backline Breach',
        description: '',
        modifiers: { isInfiltrator: true, teleportRange: -1, strikeFirst: true }
      },
      {
        type: 'Passive',
        title: 'Execution Rhythm',
        description: '',
        modifiers: { numAttacksBoosted: 2, numAttacksDamageMult: 2 }
      }
    ]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const blockerA = definition('BlockerA', { attack: 1, health: 1_000 });
  const blockerB = definition('BlockerB', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([assassin], [target, blockerA, blockerB]);
  const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  enemies[0].gridPosition = { row: 0, col: 4 };
  enemies[1].gridPosition = { row: 1, col: 4 };
  enemies[2].gridPosition = { row: 0, col: 3 };
  const player = combat.state.dice.find((die) => die.typeId === 'Assassin');
  player.gridPosition = { row: 1, col: 4 };

  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'Assassin');
  assert.equal(survivor.mana.infiltrated, undefined);
  assert.equal(survivor.mana.strikeFirst, undefined);
  assert.equal(survivor.boostedAttacks, 2);
});

test('infiltration prioritises the backmost column over configured targeting', () => {
  const assassin = definition('Assassin', {
    attack: 10,
    health: 1_000,
    range: 1,
    targetingMode: 'Nearest',
    skills: [{
      type: 'CombatStart',
      title: 'Backline Breach',
      description: '',
      modifiers: { isInfiltrator: true, teleportRange: -1, strikeFirst: true, skillTargeting: 'Nearest' }
    }]
  });
  const front = definition('Front', { attack: 1, health: 1_000 });
  const back = definition('Back', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([assassin], [front, back]);
  const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  enemies[0].gridPosition = { row: 2, col: 1 };
  enemies[1].gridPosition = { row: 2, col: 4 };
  const player = combat.state.dice.find((die) => die.typeId === 'Assassin');
  player.gridPosition = { row: 2, col: 4 };

  const resolution = resolve(combat, catalog);
  const frontAfter = resolution.state.dice.find((die) => die.typeId === 'Front');
  const backAfter = resolution.state.dice.find((die) => die.typeId === 'Back');
  assert.ok(resolution.events.some((event) => event.text.includes('infiltrates')));
  assert.equal(frontAfter.currentHealth, 1_000);
  assert.ok(backAfter.currentHealth < 1_000);
});


test('heatwave pulses around the caster and catches caster-adjacent infiltrators', () => {
  const run = (hasHeatwave) => {
    const solar = definition('HeatSource', {
      attack: 10,
      health: 1_000,
      range: 6,
      targetingMode: 'Weakest',
      skills: [{
        type: 'Passive',
        title: 'Heatwave',
        description: '',
        modifiers: {
          ...(hasHeatwave ? { hasHeatwave: true } : {}),
          heatwaveDamage: 25
        }
      }]
    });
    const target = definition('HeatTarget', { attack: 1, health: 500 });
    const nearCaster = definition('HeatNearCaster', { attack: 1, health: 1_000 });
    const nearTarget = definition('HeatNearTarget', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([solar], [target, nearCaster, nearTarget]);
    const player = combat.state.dice.find((die) => die.typeId === 'HeatSource');
    const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
    player.gridPosition = { row: 2, col: 4 };
    enemies[0].gridPosition = { row: 2, col: 2 };
    enemies[1].gridPosition = { row: 1, col: 4 };
    enemies[1].mana.infiltrated = 1;
    enemies[2].gridPosition = { row: 2, col: 1 };
    const resolution = resolve(combat, catalog);
    return {
      nearCaster: resolution.state.dice.find((die) => die.typeId === 'HeatNearCaster').currentHealth,
      nearTarget: resolution.state.dice.find((die) => die.typeId === 'HeatNearTarget').currentHealth
    };
  };

  assert.deepEqual(run(false), { nearCaster: 1_000, nearTarget: 1_000 });
  const result = run(true);
  assert.ok(result.nearCaster < 1_000);
  assert.equal(result.nearTarget, 1_000);
});


test('piercing basic attacks require hasPierce', () => {
  const run = (hasPierce) => {
    const spear = definition('BasicSpear', {
      attack: 10,
      health: 1_000,
      range: 2,
      skills: [{
        type: 'Passive',
        title: 'Piercing Spear',
        description: '',
        modifiers: { pierceBehindRange: 1, ...(hasPierce ? { hasPierce: true } : {}) }
      }]
    });
    const target = definition('BasicTarget', { attack: 1, health: 1_000 });
    const behind = definition('BasicBehind', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([spear], [target, behind]);
    const player = combat.state.dice.find((die) => die.ownerId === 'player');
    const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
    player.gridPosition = { row: 2, col: 4 };
    enemies[0].gridPosition = { row: 2, col: 0 };
    enemies[1].gridPosition = { row: 2, col: 1 };
    const resolution = resolve(combat, catalog);
    return resolution.state.dice.filter((die) => die.ownerId === 'enemy' && die.currentHealth < 1_000).length;
  };

  assert.equal(run(false), 1);
  assert.equal(run(true), 2);
});

test('splash, chain, and heatwave fall back to the attack stat when payloads are omitted', () => {
  const run = (modifiers) => {
    const attacker = definition('FallbackSource', {
      attack: 10,
      health: 1_000,
      range: 6,
      skills: [{ type: 'Passive', title: 'Fallback', description: '', modifiers }]
    });
    const target = definition('FallbackTarget', { attack: 1, health: 1_000 });
    const neighbor = definition('FallbackNeighbor', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([attacker], [target, neighbor]);
    const player = combat.state.dice.find((die) => die.ownerId === 'player');
    const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
    player.gridPosition = { row: 2, col: 4 };
    enemies[0].gridPosition = { row: 2, col: 0 };
    enemies[1].gridPosition = { row: 1, col: 0 };
    const resolution = resolve(combat, catalog);
    return resolution.state.dice
      .filter((die) => die.ownerId === 'enemy')
      .reduce((total, die) => total + die.currentHealth, 0);
  };

  assert.ok(run({ hasSplash: true }) <= 1_980);
  assert.ok(run({ hasChain: true, chainRange: 2 }) <= 1_980);
  assert.ok(run({ hasHeatwave: true }) <= 1_980);
});

test('ricochet healing requires hasRicochet and applies ricochetDropOff', () => {
  const run = (hasRicochet, ricochetDropOff) => {
    const healer = definition('RicochetHealer', {
      attack: 20,
      health: 1_000,
      range: 6,
      skills: [{
        type: 'Passive',
        title: 'Druidic Essence',
        description: '',
        modifiers: {
          healOnAttack: true,
          ricochetCount: 1,
          ricochetRange: 2,
          ...(ricochetDropOff === undefined ? {} : { ricochetDropOff }),
          ...(hasRicochet ? { hasRicochet: true } : {})
        }
      }]
    });
    const allyA = definition('RicochetAllyA', { attack: 1, health: 100, range: 1 });
    const allyB = definition('RicochetAllyB', { attack: 1, health: 100, range: 1 });
    const enemy = definition('RicochetEnemy', { attack: 1, health: 1_000, range: 1 });
    const { combat, catalog } = setup([healer, allyA, allyB], [enemy]);
    const playerDice = combat.state.dice.filter((die) => die.ownerId === 'player');
    playerDice[0].gridPosition = { row: 2, col: 4 };
    playerDice[1].gridPosition = { row: 2, col: 3 };
    playerDice[2].gridPosition = { row: 2, col: 2 };
    playerDice[1].currentHealth = 30;
    playerDice[2].currentHealth = 50;
    const resolution = resolve(combat, catalog);
    return resolution.state.dice
      .filter((die) => die.ownerId === 'player')
      .map((die) => die.currentHealth);
  };

  const unflagged = run(false);
  const defaulted = run(true);
  const decayed = run(true, 0);
  assert.equal(unflagged[2], 50);
  assert.ok(defaulted[2] > 50);
  assert.ok(decayed[2] > 50);
  assert.ok(decayed[2] - 50 <= 2);
  assert.ok(decayed[2] < defaulted[2]);
});

test('ricochet with zero bounces or no bounce target does not damage', () => {
  const run = (ricochetCount, ricochetRange, bystanderPosition) => {
    const attacker = definition('NoBounceAttacker', {
      attack: 20,
      health: 1_000,
      range: 6,
      skills: [{
        type: 'Passive',
        title: 'Ricochet',
        description: '',
        modifiers: { hasRicochet: true, ricochetCount, ricochetRange, ricochetDropOff: 0 }
      }]
    });
    const target = definition('NoBounceTarget', { attack: 1, health: 1_000, range: 1 });
    const bystander = definition('NoBounceBystander', { attack: 1, health: 1_000, range: 1 });
    const { combat, catalog } = setup([attacker], [target, bystander]);
    combat.state.dice.find((die) => die.ownerId === 'player').gridPosition = { row: 2, col: 4 };
    const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
    enemies[0].gridPosition = { row: 2, col: 2 };
    enemies[1].gridPosition = bystanderPosition;
    const resolution = resolve(combat, catalog);
    return resolution.state.dice.find((die) => die.typeId === 'NoBounceBystander').currentHealth;
  };

  assert.equal(run(0, 2, { row: 2, col: 3 }), 1_000, 'zero bounces must not hit an adjacent bystander');
  assert.equal(run(1, 1, { row: 4, col: 4 }), 1_000, 'a bounce with no in-range victim must not fire');
});

test('ricochet healing stays inactive without healOnAttack', () => {
  const healer = definition('NoHealOnAttack', {
    attack: 20,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Ricochet',
      description: '',
      modifiers: { hasRicochet: true, ricochetCount: 1, ricochetRange: 2, ricochetDropOff: 0.5 }
    }]
  });
  const ally = definition('NoHealAlly', { attack: 1, health: 100, range: 1 });
  const enemy = definition('NoHealEnemy', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([healer, ally], [enemy]);
  const playerDice = combat.state.dice.filter((die) => die.ownerId === 'player');
  playerDice[0].gridPosition = { row: 2, col: 4 };
  playerDice[1].gridPosition = { row: 2, col: 3 };
  playerDice[1].currentHealth = 30;

  const resolution = resolve(combat, catalog);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'NoHealAlly').currentHealth, 30);
  assert.ok(!resolution.events.some((event) => event.kind === 'heal'));
});

test('ricochet damage is available when hasRicochet is enabled', () => {
  const run = (hasRicochet) => {
    const attacker = definition('RicochetAttacker', {
      attack: 20,
      health: 1_000,
      range: 6,
      skills: [{
        type: 'Passive',
        title: 'Ricochet',
        description: '',
        modifiers: {
          ricochetCount: 1,
          ricochetRange: 2,
          ricochetDropOff: 0,
          ...(hasRicochet ? { hasRicochet: true } : {})
        }
      }]
    });
    const target = definition('RicochetTarget', { attack: 1, health: 1_000, range: 1 });
    const bystander = definition('RicochetBystander', { attack: 1, health: 1_000, range: 1 });
    const { combat, catalog } = setup([attacker], [target, bystander]);
    const player = combat.state.dice.find((die) => die.ownerId === 'player');
    const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
    player.gridPosition = { row: 2, col: 4 };
    enemies[0].gridPosition = { row: 2, col: 2 };
    enemies[1].gridPosition = { row: 2, col: 3 };
    const resolution = resolve(combat, catalog);
    return resolution.state.dice.find((die) => die.typeId === 'RicochetBystander').currentHealth;
  };

  assert.equal(run(false), 1_000);
  assert.ok(run(true) < 1_000);
});

test('pip siphon heals from health actually removed, not raw overkill', () => {
  const leech = definition('PipLeech', {
    attack: 100,
    health: 100,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Odd Siphon',
      description: '',
      modifiers: { oddPipSiphonRate: 0.5 }
    }]
  });
  const fragile = definition('PipFragile', { attack: 1, health: 1, range: 1 });
  const { combat, catalog } = setup([leech], [fragile]);
  const leechInstance = combat.state.dice.find((die) => die.typeId === 'PipLeech');
  leechInstance.pips = 1;
  leechInstance.currentHealth = 50;
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.instanceId === leechInstance.instanceId);

  assert.equal(survivor.currentHealth, 50);
});

test('pip siphon history reports the die and actual health gained', () => {
  const leech = definition('PipLeech', {
    attack: 100,
    health: 100,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Odd Siphon',
      description: '',
      modifiers: { oddPipSiphonRate: 0.5 }
    }]
  });
  const durable = definition('PipDurable', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([leech], [durable]);
  const leechInstance = combat.state.dice.find((die) => die.typeId === 'PipLeech');
  leechInstance.pips = 1;
  leechInstance.currentHealth = 50;
  const resolution = resolve(combat, catalog);
  const healEvent = resolution.events.find((event) => event.kind === 'heal' && event.sourceId === leechInstance.instanceId);

  assert.equal(healEvent?.text, 'PipLeech gains 50 health!');
  assert.equal(healEvent?.amount, 50);
});

test('a non-positive attack count does not attack', () => {
  const weak = definition('NoAttacks', { attack: 100, health: 100 });
  const target = definition('AttackTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([weak], [target]);
  const weakInstance = combat.state.dice.find((die) => die.typeId === 'NoAttacks');
  weakInstance.pips = 1;
  weakInstance.attackDelta = -10;
  const resolution = resolve(combat, catalog);

  assert.equal(resolution.events.some((event) => event.kind === 'attack' && event.sourceId === weakInstance.instanceId), false);
});

test('pool damage ticks once per occupied tile and reports each pool type', () => {
  const target = definition('PoolTarget', { attack: 1, health: 100, footprint: 2 });
  const { combat, catalog } = setup([], [target]);
  const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');
  enemy.gridPosition = { row: 0, col: 0 };
  const pool = (typeId, title, row, col) => ({
    typeId,
    title,
    row,
    col,
    damage: 5,
    turns: 2,
    ownerId: 'player',
    sourceTypeId: 'Meteor',
    affects: 'foes'
  });
  combat.state.pools = [
    pool('Lava', 'Lava', 0, 0),
    pool('Lava', 'Lava', 0, 1),
    pool('MagicianLava', 'Magician Lava', 1, 0),
    pool('MagicianLava', 'Magician Lava', 1, 1)
  ];

  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'PoolTarget');
  assert.equal(survivor.currentHealth, 80);
  assert.equal(resolution.events.filter((event) => event.text === 'PoolTarget takes 2 ticks of Lava damage!').length, 1);
  assert.equal(resolution.events.filter((event) => event.text === 'PoolTarget takes 2 ticks of Magician Lava damage!').length, 1);
});

test('chain honors chainTargets and prefers the primary target row', () => {
  const run = (chainTargets) => {
    const chainer = definition('ChainSource', {
      attack: 1,
      health: 1_000,
      range: 6,
      skills: [{
        type: 'Passive',
        title: 'Chain',
        description: '',
        modifiers: { hasChain: true, chainDamage: 10, chainRange: 2, chainTargets }
      }]
    });
    const target = definition('ChainTarget', { attack: 1, health: 1_000 });
    const rowMate = definition('ChainRow', { attack: 1, health: 1_000 });
    const diagonal = definition('ChainDiagonal', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([chainer], [target, rowMate, diagonal]);
    const player = combat.state.dice.find((die) => die.typeId === 'ChainSource');
    const enemies = combat.state.dice.filter((die) => die.ownerId === 'enemy');
    player.gridPosition = { row: 2, col: 4 };
    enemies[0].gridPosition = { row: 2, col: 0 };
    enemies[1].gridPosition = { row: 2, col: 1 };
    enemies[2].gridPosition = { row: 1, col: 1 };
    const resolution = resolve(combat, catalog);
    return {
      rowMate: resolution.state.dice.find((die) => die.typeId === 'ChainRow').currentHealth,
      diagonal: resolution.state.dice.find((die) => die.typeId === 'ChainDiagonal').currentHealth
    };
  };

  const capped = run(1);
  assert.ok(capped.rowMate < 1_000);
  assert.equal(capped.diagonal, 1_000);
  const uncapped = run(-1);
  assert.ok(uncapped.rowMate < 1_000);
  assert.ok(uncapped.diagonal < 1_000);
});

test('chain jumps across the connected boards to an infiltrator', () => {
  const chainer = definition('ChainCrossSource', {
    attack: 1,
    health: 1_000,
    range: 6,
    targetingMode: 'Weakest',
    skills: [{
      type: 'Passive',
      title: 'Chain',
      description: '',
      modifiers: { hasChain: true, chainDamage: 10, chainRange: 1, chainTargets: 1 }
    }]
  });
  const target = definition('ChainCrossTarget', { attack: 1, health: 500 });
  const crossBoard = definition('ChainCrossInfiltrator', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([chainer], [target, crossBoard]);
  const sourceDie = combat.state.dice.find((die) => die.typeId === 'ChainCrossSource');
  const targetDie = combat.state.dice.find((die) => die.typeId === 'ChainCrossTarget');
  const crossBoardDie = combat.state.dice.find((die) => die.typeId === 'ChainCrossInfiltrator');
  sourceDie.gridPosition = { row: 2, col: 3 };
  targetDie.gridPosition = { row: 2, col: 0 };
  crossBoardDie.gridPosition = { row: 2, col: 4 };
  crossBoardDie.mana.infiltrated = 1;

  const resolution = resolve(combat, catalog);
  const chainVictim = resolution.state.dice.find((die) => die.typeId === 'ChainCrossInfiltrator');
  assert.ok(chainVictim.currentHealth < 1_000);
});

test('active skills that require a target do not fire without one', () => {
  const caster = definition('NoTargetCaster', {
    attack: 1,
    health: 1_000,
    range: 1,
    skills: [{
      type: 'Active',
      title: 'Blast',
      description: '',
      manaNeeded: 1,
      modifiers: { skillDamage: 50 }
    }]
  });
  const target = definition('DistantTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([caster], [target]);
  const player = combat.state.dice.find((die) => die.typeId === 'NoTargetCaster');
  const enemy = combat.state.dice.find((die) => die.typeId === 'DistantTarget');
  player.gridPosition = { row: 4, col: 0 };
  enemy.gridPosition = { row: 0, col: 0 };
  player.mana['Blast:0'] = 1;

  const resolution = resolve(combat, catalog);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'NoTargetCaster').mana['Blast:0'], 1);
  assert.equal(resolution.events.some((event) => event.kind === 'skill' && event.text.includes('uses Blast')), false);
});

test('projectile count increase fires extra projectiles and pauses mana for skillDuration turns', () => {
  const wind = definition('WindParity', {
    attack: 10,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Active',
      title: 'Gale Tempo',
      description: '',
      manaNeeded: 1,
      modifiers: {
        projectileCountIncrease: 1,
        skillDuration: 2,
        disableManaGain: true,
        consumeAttack: false
      }
    }]
  });
  const target = definition('WindTarget', { attack: 0, health: 1_000 });
  const { combat, catalog } = setup([wind], [target]);
  combat.state.dice.find((die) => die.typeId === 'WindParity').mana['Gale Tempo:0'] = 1;

  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.typeId === 'WindParity');
  const victim = resolution.state.dice.find((die) => die.typeId === 'WindTarget');

  assert.equal(victim.currentHealth, 980);
  assert.equal(survivor.mana['projectileBonus'], 1);
  assert.equal(survivor.mana['projectileBonusTurns'], 1);
  assert.equal(survivor.mana['manaPausedTurns'], 1);
  assert.equal(survivor.mana['Gale Tempo:0'], 0);
});

test('attack count increase grants immediate and timed extra attacks instead of projectiles', () => {
  const caster = definition('TempoParity', {
    attack: 1,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Active',
      title: 'Surge',
      description: '',
      manaNeeded: 1,
      modifiers: {
        attackCountIncrease: 2,
        skillDuration: 2,
        disableManaGain: true,
        consumeAttack: false
      }
    }]
  });
  const target = definition('TempoTarget', { attack: 0, health: 10_000 });
  const { combat, catalog } = setup([caster], [target]);
  combat.state.dice.find((die) => die.typeId === 'TempoParity').mana['Surge:0'] = 1;

  const first = resolve(combat, catalog);
  const attacker = first.state.dice.find((die) => die.typeId === 'TempoParity');
  const victim = first.state.dice.find((die) => die.typeId === 'TempoTarget');
  assert.equal(victim.currentHealth, 9_997);
  assert.equal(attacker.mana['extraAttacks'], 2);
  assert.equal(attacker.mana['extraAttackTurns'], 1);
  assert.equal(attacker.mana['projectileBonus'] ?? 0, 0);

  attacker.zone = 'board';
  attacker.gridPosition = { row: 1, col: 4 };
  victim.zone = 'board';
  victim.gridPosition = { row: 1, col: 0 };
  const second = resolve(combat, catalog);
  const nextAttacker = second.state.dice.find((die) => die.typeId === 'TempoParity');
  assert.equal(second.state.dice.find((die) => die.typeId === 'TempoTarget').currentHealth, 9_994);
  assert.equal(nextAttacker.mana['extraAttacks'], 0);
  assert.equal(nextAttacker.mana['extraAttackTurns'], 0);
});

test('passive attack and projectile counts add hits without skillDuration', () => {
  const caster = definition('PassiveCounts', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Standing Army',
      description: '',
      modifiers: {
        attackCount: 1,
        projectileCount: 1,
        attackCountIncrease: 9,
        projectileCountIncrease: 9,
        skillDuration: 5
      }
    }]
  });
  const target = definition('CountTarget', { attack: 0, health: 10_000 });
  const { combat, catalog } = setup([caster], [target]);
  const resolution = resolve(combat, catalog);
  const victim = resolution.state.dice.find((die) => die.typeId === 'CountTarget');
  assert.equal(victim.currentHealth, 9_996);
});

test('multi-projectile basic attacks keep every projectile on the selected target', () => {
  const caster = definition('MultiProjectileCaster', {
    attack: 10,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Scatter Shot',
      description: '',
      modifiers: { projectileCount: 2 }
    }]
  });
  const targets = ['MultiProjectileOne', 'MultiProjectileTwo', 'MultiProjectileThree']
    .map((typeId) => definition(typeId, { attack: 0, health: 100 }));
  const { combat, catalog } = setup([caster], targets);
  const resolution = resolve(combat, catalog);
  const health = targets.map(({ typeId }) => resolution.state.dice.find((die) => die.typeId === typeId).currentHealth);
  assert.equal(health.filter((value) => value < 100).length, 1);
  assert.equal(health.filter((value) => value < 100)[0], 70);
});

test('strike-first logs the target and records shield absorption', () => {
  const assassin = definition('StrikeAssassin', {
    attack: 10,
    health: 1_000,
    range: 1,
    skills: [{
      type: 'CombatStart',
      title: 'Backline Breach',
      description: '',
      modifiers: { isInfiltrator: true, teleportRange: -1, strikeFirst: true }
    }]
  });
  const target = definition('ShieldedTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([assassin], [target]);
  combat.state.dice.find((die) => die.typeId === 'ShieldedTarget').shieldHp = 25;
  combat.state.dice.find((die) => die.typeId === 'ShieldedTarget').shieldTurns = 2;
  const resolution = resolve(combat, catalog);
  const strike = resolution.events.find((event) => event.text.includes('strikes') && event.text.includes('first'));

  assert.ok(strike);
  assert.ok(strike.text.includes('ShieldedTarget'));
  assert.ok(strike.text.includes('shield absorbed 10 damage'));
});

test('on-transformed maul teleports beside the nearest foe and applies skill damage modifiers', () => {
  const druid = definition('DruidParity', {
    attack: 1,
    health: 1_000,
    range: 1,
    skills: [{
      type: 'Active',
      title: 'Shift',
      description: '',
      manaNeeded: 1,
      modifiers: { transformToNextForm: true, consumeAttack: false, canFireWithNoTargets: true }
    }],
    transformStats: [{
      title: 'Bear',
      attack: 50,
      health: 1_400,
      range: 1,
      recoveryRate: 1,
      skills: [{
        type: 'OnTransformed',
        title: 'Maul',
        description: '',
        modifiers: {
          skillDamage: 250,
          teleportToTarget: true,
          lowHpThresholdRate: 1,
          lowHpDamageBonusRate: 0.5,
          criticalChanceIncrease: -1
        }
      }]
    }]
  });
  const target = definition('MaulTarget', { attack: 1, health: 10_000 });
  const { combat, catalog } = setup([druid], [target]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 4, col: 4 };
  player.mana['Shift:0'] = 1;
  enemy.gridPosition = { row: 0, col: 0 };
  enemy.currentHealth = 5_000;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 0 });
  const transformed = resolution.state.dice.find((die) => die.ownerId === 'player');
  const survivor = resolution.state.dice.find((die) => die.ownerId === 'enemy');

  assert.equal(Math.max(
    Math.abs(transformed.gridPosition.row - survivor.gridPosition.row),
    Math.abs(transformed.gridPosition.col - survivor.gridPosition.col)
  ), 1);
  assert.ok(resolution.events.some((event) => (
    event.kind === 'damage'
    && event.sourceId === transformed.instanceId
    && event.targetId === survivor.instanceId
    && event.amount === 375
  )));
});

test('turn-limit results compare living dice like PvE', () => {
  const player = definition('TurnLimitPlayer', { attack: 1, health: 10_000 });
  const enemy = definition('TurnLimitEnemy', { attack: 1, health: 10_000 });
  const { combat, catalog } = setup([player, player], [enemy]);
  combat.state.dice
    .filter((die) => die.ownerId === 'player')
    .forEach((die) => { die.currentHealth = 10; });
  combat.state.dice.find((die) => die.ownerId === 'enemy').currentHealth = 9_000;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 0 });
  assert.equal(resolution.result, 'victory');
  assert.equal(resolution.winnerId, 'player');
});

test('hits-all-foes actives require an in-range target unless they can fire without one', () => {
  const rain = (extra = {}) => definition('RainParity', {
    attack: 1,
    health: 1_000,
    range: 1,
    skills: [{
      type: 'Active',
      title: 'Rain',
      description: '',
      manaNeeded: 1,
      modifiers: { skillDamage: 50, hitsAllFoes: true, consumeAttack: false, ...extra }
    }]
  });
  const target = definition('RainTarget', { attack: 1, health: 1_000 });

  const placeOutOfRange = ({ combat }) => {
    combat.state.dice.find((die) => die.ownerId === 'player').gridPosition = { row: 0, col: 0 };
    combat.state.dice.find((die) => die.ownerId === 'enemy').gridPosition = { row: 0, col: 0 };
  };
  const blocked = setup([rain()], [target]);
  placeOutOfRange(blocked);
  blocked.combat.state.dice.find((die) => die.ownerId === 'player').mana['Rain:0'] = 1;
  const blockedResolution = resolve(blocked.combat, blocked.catalog, { ...rules, turnLimit: 0 });
  assert.equal(blockedResolution.events.some((event) => event.text.includes('uses Rain')), false);

  const allowed = setup([rain({ canFireWithNoTargets: true })], [target]);
  placeOutOfRange(allowed);
  const playerId = allowed.combat.state.dice.find((die) => die.ownerId === 'player').instanceId;
  const targetId = allowed.combat.state.dice.find((die) => die.ownerId === 'enemy').instanceId;
  allowed.combat.state.dice.find((die) => die.ownerId === 'player').mana['Rain:0'] = 1;
  const allowedResolution = resolve(allowed.combat, allowed.catalog, { ...rules, turnLimit: 0 });
  assert.ok(allowedResolution.events.some((event) => (
    event.kind === 'damage' && event.sourceId === playerId && event.targetId === targetId
  )));
});

test('judgment hammer falls on the weakest living foe after a kill', () => {
  const judgment = definition('JudgeParity', {
    attack: 500,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'OnKill',
      title: 'Hammer',
      description: '',
      modifiers: {
        hasHammer: true,
        hammerDamage: 150,
        hammerRadius: 1,
        canRetriggerSkill: true,
        maxSkillRetriggers: 10
      }
    }]
  });
  const fragile = definition('HammerVictim', { attack: 1, health: 10 });
  const weak = definition('HammerWeak', { attack: 1, health: 300 });
  const neighbor = definition('HammerNeighbor', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([judgment], [fragile, weak, neighbor]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const [fragileDie, weakDie, neighborDie] = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  fragileDie.gridPosition = { row: 2, col: 0 };
  weakDie.gridPosition = { row: 2, col: 1 };
  neighborDie.gridPosition = { row: 3, col: 1 };

  const resolution = resolve(combat, catalog);
  const weakAfter = resolution.state.dice.find((die) => die.typeId === 'HammerWeak');
  const neighborAfter = resolution.state.dice.find((die) => die.typeId === 'HammerNeighbor');

  assert.equal(resolution.events.filter((event) => event.text.includes('Hammer marks')).length, 1);
  assert.ok(resolution.events.some((event) => event.text.includes('striking HammerNeighbor')));
  assert.ok(weakAfter.currentHealth < 300);
  assert.ok(neighborAfter.currentHealth < 1_000);
});

test('active skill damage applies low-health and distance modifiers', () => {
  const caster = definition('ActiveParity', {
    attack: 1,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Active',
      title: 'Blast',
      description: '',
      manaNeeded: 1,
      modifiers: {
        skillDamage: 100,
        lowHpThresholdRate: 1,
        lowHpDamageBonusRate: 0.5,
        criticalChanceIncrease: -1
      }
    }]
  });
  const target = definition('ActiveTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([caster], [target]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  player.mana['Blast:0'] = 1;
  enemy.gridPosition = { row: 2, col: 0 };
  enemy.currentHealth = 500;

  const resolution = resolve(combat, catalog);
  assert.ok(resolution.events.some((event) => (
    event.kind === 'damage'
    && event.sourceId === player.instanceId
    && event.targetId === enemy.instanceId
    && event.amount === 150
  )));
});

test('timed transformations expire at the end of their configured round', () => {
  const shifter = definition('TimedShifter', {
    attack: 1,
    health: 100,
    range: 1,
    skills: [{
      type: 'Active',
      title: 'Shift',
      description: '',
      manaNeeded: 1,
      modifiers: { transformToNextForm: true, consumeAttack: false }
    }],
    transformStats: [{
      title: 'Beast',
      attack: 50,
      health: 500,
      recoveryRate: 1,
      transformDuration: 1,
      skills: []
    }]
  });
  const target = definition('TimedTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([shifter], [target]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  player.mana['Shift:0'] = 1;
  enemy.gridPosition = { row: 2, col: 0 };

  const resolution = resolve(combat, catalog);
  const transformed = resolution.state.dice.find((die) => die.ownerId === 'player');

  assert.ok(resolution.events.some((event) => event.text.includes('transforms into Beast')));
  assert.equal(transformed.transformIndex, undefined);
  assert.equal(transformed.transformTurns, undefined);
  assert.equal(transformed.maxHealth, 100);
  assert.equal(transformed.currentHealth, 100);
});

test('timed pip transformations refresh when their pip requirement repeats', () => {
  const shifter = definition('PipShifter', {
    attack: 0,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Shift',
      description: '',
      modifiers: { transformPipRequirements: [6] }
    }],
    transformStats: [{
      title: 'Shifted',
      transformDuration: 2,
      skills: []
    }],
    transformFlags: ['shiftForm']
  });
  const target = definition('PipTarget', { attack: 0, health: 1_000 });
  const { combat, catalog } = setup([shifter], [target], [], { ...rules, turnLimit: 10 });
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  player.pips = 6;

  let resolution = resolve(combat, catalog);
  let transformed = resolution.state.dice.find((die) => die.typeId === 'PipShifter');
  assert.equal(transformed.transformIndex, 0);
  assert.equal(transformed.transformTurns, 1);

  for (const die of resolution.state.dice) {
    die.zone = 'board';
    die.gridPosition = die.ownerId === 'player' ? { row: 1, col: 4 } : { row: 1, col: 0 };
  }
  transformed.pips = 6;
  resolution = resolveCombat(resolution.state, combat.definitions, rules, 'parity-seed', catalog);
  transformed = resolution.state.dice.find((die) => die.typeId === 'PipShifter');
  assert.equal(transformed.transformIndex, 0);
  assert.equal(transformed.transformTurns, 1);

  for (const die of resolution.state.dice) {
    die.zone = 'board';
    die.gridPosition = die.ownerId === 'player' ? { row: 1, col: 4 } : { row: 1, col: 0 };
  }
  transformed.pips = 1;
  resolution = resolveCombat(resolution.state, combat.definitions, rules, 'parity-seed', catalog);
  transformed = resolution.state.dice.find((die) => die.typeId === 'PipShifter');
  assert.equal(transformed.transformIndex, undefined);
});

test('timed odd-pip transformations refresh on later odd rolls', () => {
  const shifter = definition('OddShifter', {
    attack: 0,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Shift',
      description: '',
      modifiers: { transformOnOddPip: true }
    }],
    transformStats: [{
      title: 'Shifted',
      transformDuration: 2,
      skills: []
    }],
    transformFlags: ['shiftForm']
  });
  const target = definition('OddTarget', { attack: 0, health: 1_000 });
  const { combat, catalog } = setup([shifter], [target], [], { ...rules, turnLimit: 10 });
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  player.pips = 3;

  let resolution = resolve(combat, catalog);
  let transformed = resolution.state.dice.find((die) => die.typeId === 'OddShifter');
  assert.equal(transformed.transformIndex, 0);
  assert.equal(transformed.transformTurns, 1);

  for (const die of resolution.state.dice) {
    die.zone = 'board';
    die.gridPosition = die.ownerId === 'player' ? { row: 1, col: 4 } : { row: 1, col: 0 };
  }
  transformed.pips = 5;
  resolution = resolveCombat(resolution.state, combat.definitions, rules, 'parity-seed', catalog);
  transformed = resolution.state.dice.find((die) => die.typeId === 'OddShifter');
  assert.equal(transformed.transformIndex, 0);
  assert.equal(transformed.transformTurns, 1);
});

test('timed soul transformations refresh when another soul is captured', () => {
  const death = definition('SoulDeath', {
    attack: 0,
    health: 1_000,
    range: 4,
    skills: [{
      type: 'Passive',
      title: 'Soul Harvest',
      description: '',
      modifiers: { canConjureSouls: true, conjureType: 'ally', maxSouls: 1, transformSoulCount: 1 }
    }],
    transformStats: [{
      title: 'Death',
      transformDuration: 2,
      skills: []
    }],
    transformFlags: ['deathForm']
  });
  const firstAlly = definition('FirstAlly', { attack: 0, health: 1 });
  const secondAlly = definition('SecondAlly', { attack: 0, health: 1 });
  const killer = definition('SoulKiller', {
    attack: 100,
    health: 5_000,
    range: 6,
    targetingMode: 'Weakest',
    skills: [{
      type: 'CombatStart',
      title: 'Ambush',
      description: '',
      modifiers: { strikeFirst: true }
    }]
  });
  const { combat, catalog } = setup([death, firstAlly, secondAlly], [killer], [], { ...rules, turnLimit: 10 });
  const players = combat.state.dice.filter((die) => die.ownerId === 'player');
  const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');
  players.forEach((die, index) => {
    die.zone = 'board';
    die.gridPosition = { row: 2, col: 4 - index };
  });
  enemy.gridPosition = { row: 2, col: 0 };

  let resolution = resolve(combat, catalog);
  let transformed = resolution.state.dice.find((die) => die.typeId === 'SoulDeath');
  assert.equal(transformed.transformIndex, 0);
  assert.equal(transformed.transformTurns, 1);

  for (const die of resolution.state.dice) {
    if (die.isDestroyed) continue;
    die.zone = 'board';
    die.gridPosition = die.ownerId === 'player' ? { row: 2, col: 4 } : { row: 2, col: 0 };
  }
  resolution = resolveCombat(resolution.state, combat.definitions, rules, 'parity-seed', catalog);
  transformed = resolution.state.dice.find((die) => die.typeId === 'SoulDeath');
  assert.equal(transformed.transformIndex, 0);
  assert.equal(transformed.transformTurns, 1);
});

test('timed active transformations refresh when their skill is used again', () => {
  const shifter = definition('TimedActiveShifter', {
    attack: 0,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Shift',
      description: '',
      manaNeeded: 1,
      modifiers: { transformToNextForm: true, consumeAttack: false }
    }],
    transformStats: [{
      title: 'Shifted',
      transformDuration: 2,
      skills: []
    }],
    transformFlags: ['shiftForm']
  });
  const target = definition('ActiveTarget', { attack: 0, health: 1_000 });
  const { combat, catalog } = setup([shifter], [target], [], { ...rules, turnLimit: 10 });
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  player.mana['Shift:0'] = 1;

  let resolution = resolve(combat, catalog);
  let transformed = resolution.state.dice.find((die) => die.typeId === 'TimedActiveShifter');
  assert.equal(transformed.transformIndex, 0);
  assert.equal(transformed.transformTurns, 1);

  for (const die of resolution.state.dice) {
    die.zone = 'board';
    die.gridPosition = die.ownerId === 'player' ? { row: 1, col: 4 } : { row: 1, col: 0 };
  }
  transformed.mana['Shift:0'] = 1;
  resolution = resolveCombat(resolution.state, combat.definitions, rules, 'parity-seed', catalog);
  transformed = resolution.state.dice.find((die) => die.typeId === 'TimedActiveShifter');
  assert.equal(transformed.transformIndex, 0);
  assert.equal(transformed.transformTurns, 1);
});

test('on-kill damage follows the attacker targeting mode', () => {
  const executioner = definition('ModeExecutioner', {
    attack: 50,
    health: 1_000,
    range: 6,
    targetingMode: 'Weakest',
    skills: [{
      type: 'OnKill',
      title: 'Aftermath',
      description: '',
      modifiers: { skillDamage: 4 }
    }]
  });
  const fragile = definition('ModeFragile', { attack: 1, health: 10 });
  const weak = definition('ModeWeak', { attack: 1, health: 500 });
  const strong = definition('ModeStrong', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([executioner], [fragile, weak, strong]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const [fragileDie, weakDie, strongDie] = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  fragileDie.gridPosition = { row: 2, col: 0 };
  weakDie.gridPosition = { row: 1, col: 4 };
  strongDie.gridPosition = { row: 1, col: 3 };

  const resolution = resolve(combat, catalog);
  const weakAfter = resolution.state.dice.find((die) => die.typeId === 'ModeWeak');
  const strongAfter = resolution.state.dice.find((die) => die.typeId === 'ModeStrong');

  assert.ok(weakAfter.currentHealth < 500);
  assert.equal(strongAfter.currentHealth, 1_000);
});

test('combat-end damage follows the die targeting mode', () => {
  const ender = definition('ModeEnder', {
    attack: 1,
    health: 1_000,
    range: 6,
    targetingMode: 'Strongest',
    skills: [{
      type: 'CombatEnd',
      title: 'Final Strike',
      description: '',
      modifiers: { skillDamage: 4 }
    }]
  });
  const weak = definition('EndWeak', { attack: 1, health: 500 });
  const strong = definition('EndStrong', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([ender], [weak, strong]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const [weakDie, strongDie] = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  weakDie.gridPosition = { row: 2, col: 0 };
  strongDie.gridPosition = { row: 1, col: 4 };

  const resolution = resolve(combat, catalog);
  const weakAfter = resolution.state.dice.find((die) => die.typeId === 'EndWeak');
  const strongAfter = resolution.state.dice.find((die) => die.typeId === 'EndStrong');

  assert.equal(weakAfter.currentHealth, 500);
  assert.ok(strongAfter.currentHealth < 1_000);
});

test('revenge uses its configured range and targeting mode', () => {
  const attacker = definition('RevengeAttacker', { attack: 60, health: 1_000 });
  const ally = definition('RevengeAlly', { attack: 1, health: 50 });
  const defender = definition('RevengeDefender', {
    attack: 1,
    health: 100,
    range: 1,
    skills: [{
      type: 'OnDamaged',
      title: 'Retaliate',
      description: '',
      modifiers: {
        hasRevenge: true,
        revengeThresholdRate: 0.5,
        revengeRange: 1,
        revengeDamage: 5,
        revengeHits: 1,
        skillTargeting: 'Weakest'
      }
    }]
  });
  const { combat, catalog } = setup([attacker, ally], [defender]);
  const defenderDie = combat.state.dice.find((die) => die.typeId === 'RevengeDefender');
  const allyDie = combat.state.dice.find((die) => die.typeId === 'RevengeAlly');
  defenderDie.stunTurns = 1;
  allyDie.currentHealth = 50;

  const resolution = resolve(combat, catalog);
  const attackerAfter = resolution.state.dice.find((die) => die.typeId === 'RevengeAttacker');
  const allyAfter = resolution.state.dice.find((die) => die.typeId === 'RevengeAlly');

  assert.equal(attackerAfter.currentHealth, 1_000);
  assert.equal(allyAfter.currentHealth, 45);
});

test('judgment hammer falls back to the attacker attack when damage is omitted', () => {
  const judge = definition('FallbackJudge', {
    attack: 500,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'OnKill',
      title: 'Hammer',
      description: '',
      modifiers: { hasHammer: true, hammerRadius: 1 }
    }]
  });
  const fragile = definition('FallbackFragile', { attack: 1, health: 10 });
  const durable = definition('FallbackDurable', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([judge], [fragile, durable]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const [fragileDie, durableDie] = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  fragileDie.gridPosition = { row: 2, col: 0 };
  durableDie.gridPosition = { row: 2, col: 1 };

  const resolution = resolve(combat, catalog);
  const durableAfter = resolution.state.dice.find((die) => die.typeId === 'FallbackDurable');

  assert.equal(durableAfter.currentHealth, 500);
});

test('hammer metadata without hasHammer does not fall on a kill', () => {
  const judge = definition('NoHammerJudge', {
    attack: 500,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'OnKill',
      title: 'Unflagged Hammer',
      description: '',
      modifiers: { hammerDamage: 150, hammerRadius: 1 }
    }]
  });
  const fragile = definition('NoHammerFragile', { attack: 1, health: 10 });
  const durable = definition('NoHammerDurable', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([judge], [fragile, durable]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const [fragileDie, durableDie] = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  fragileDie.gridPosition = { row: 2, col: 0 };
  durableDie.gridPosition = { row: 2, col: 1 };
  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'NoHammerDurable').currentHealth, 1_000);
  assert.ok(!resolution.events.some((event) => event.text.includes('Hammer marks')));
});

test('judgment hammer does not retrigger when the skill disallows it', () => {
  const judge = definition('RetriggerJudge', {
    attack: 500,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'OnKill',
      title: 'Hammer',
      description: '',
      modifiers: {
        hasHammer: true,
        hammerDamage: 10,
        hammerRadius: 1,
        canRetriggerSkill: false,
        maxSkillRetriggers: 10
      }
    }]
  });
  const first = definition('RetriggerFirst', { attack: 1, health: 10 });
  const second = definition('RetriggerSecond', { attack: 1, health: 10 });
  const durable = definition('RetriggerDurable', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([judge], [first, second, durable]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const [firstDie, secondDie, durableDie] = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  firstDie.gridPosition = { row: 2, col: 0 };
  secondDie.gridPosition = { row: 2, col: 1 };
  durableDie.gridPosition = { row: 2, col: 2 };

  const resolution = resolve(combat, catalog);
  const durableAfter = resolution.state.dice.find((die) => die.typeId === 'RetriggerDurable');
  const hammerEvents = resolution.events.filter((event) => event.text.includes('Hammer marks'));

  assert.equal(durableAfter.currentHealth, 990);
  assert.equal(hammerEvents.length, 1);
});

test('on-kill summon triggers use the combat catalog', () => {
  const summoner = definition('TriggerSummoner', {
    attack: 100,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'OnKill',
      title: 'Rise',
      description: '',
      modifiers: { summonType: 'TriggerMinion', summonCount: 1, summonPattern: [[0, 1]] }
    }]
  });
  const fragile = definition('TriggerFragile', { attack: 1, health: 10 });
  const minion = definition('TriggerMinion', { attack: 1, health: 20 });
  const { combat, catalog } = setup([summoner], [fragile], [minion]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const target = combat.state.dice.find((die) => die.ownerId === 'enemy');
  player.gridPosition = { row: 2, col: 4 };
  target.gridPosition = { row: 2, col: 0 };

  const resolution = resolve(combat, catalog);
  const summoned = resolution.state.dice.find((die) => die.typeId === 'TriggerMinion');

  assert.ok(summoned);
  assert.equal(summoned.ownerId, 'player');
});

test('Druidic Essence heals once per projectile', () => {
  const healer = definition('MultiHeal', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Druidic Essence',
      description: '',
      modifiers: { healOnAttack: true, projectileCount: 1, skillTargeting: 'Weakest' }
    }]
  });
  const ally = definition('Wounded', { attack: 1, health: 100 });
  const enemy = definition('Raider', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([healer, ally], [enemy]);
  const wounded = combat.state.dice.find((die) => die.typeId === 'Wounded');
  wounded.currentHealth = 10;
  wounded.gridPosition = { row: 0, col: 0 };

  const resolution = resolve(combat, catalog);
  const healed = resolution.state.dice.find((die) => die.typeId === 'Wounded');

  assert.ok(healed.currentHealth >= 30);
  assert.ok(resolution.events.some((event) => (
    event.kind === 'attack' && event.text.includes('heals Wounded 2 times')
  )));
});

test('heal feedback reports the full amount even when the target overheals', () => {
  const healer = definition('OverhealHealer', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Druidic Essence',
      description: '',
      modifiers: { healOnAttack: true, skillTargeting: 'Weakest' }
    }]
  });
  const ally = definition('NearlyFull', { attack: 1, health: 100 });
  const enemy = definition('Raider', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([healer, ally], [enemy]);
  const nearlyFull = combat.state.dice.find((die) => die.typeId === 'NearlyFull');
  nearlyFull.currentHealth = 99;
  nearlyFull.gridPosition = { row: 0, col: 0 };

  const resolution = resolve(combat, catalog);
  const healed = resolution.state.dice.find((die) => die.typeId === 'NearlyFull');
  const healEvent = resolution.events.find((event) => (
    event.kind === 'attack' && event.text.includes('heals NearlyFull')
  ));

  assert.equal(healed.currentHealth, 100);
  assert.ok(healEvent);
  assert.match(healEvent.text, /for (10|20) health\./);
});

test('Furious Claw adds its range-gated strike to a normal attack', () => {
  const run = (targetCol) => {
    const leon = definition('LeonNormal', {
      attack: 40,
      health: 1_000,
      range: 4,
      skills: [{
        type: 'Passive',
        title: 'Furious Claw',
        description: '',
        modifiers: { attackCount: 1, criticalChanceIncrease: 0.2, skillRangeThreshold: 2 }
      }]
    });
    const target = definition('Target', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([leon], [target]);
    const player = combat.state.dice.find((die) => die.ownerId === 'player');
    const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');
    player.gridPosition = { row: 2, col: 4 };
    enemy.gridPosition = { row: 2, col: targetCol };
    return resolve(combat, catalog);
  };

  const near = run(1);
  const far = run(2);

  assert.ok(near.events.some((event) => event.text.includes('Furious Claw strikes')));
  assert.equal(far.events.some((event) => event.text.includes('Furious Claw strikes')), false);
});

test('missing-health healing rounds up like PvE', () => {
  const killer = definition('Killer', {
    attack: 10,
    health: 100,
    skills: [{
      type: 'OnKill',
      title: 'Feed',
      description: '',
      modifiers: { missingHealRate: 0.5 }
    }]
  });
  const target = definition('Target', { health: 1 });
  const { combat, catalog } = setup([killer], [target]);
  combat.state.dice.find((die) => die.ownerId === 'player').currentHealth = 99;

  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.ownerId === 'player');

  assert.equal(survivor.currentHealth, 100);
  assert.ok(resolution.events.some((event) => event.kind === 'heal' && event.amount === 1));
});

test('basic healing chooses the lowest health ratio, not the lowest current health', () => {
  const healer = definition('Healer', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Druidic Essence',
      description: '',
      modifiers: { healOnAttack: true, skillTargeting: 'Weakest' }
    }]
  });
  const lowHealth = definition('LowHealth', { health: 100 });
  const lowRatio = definition('LowRatio', { health: 200 });
  const enemy = definition('Raider', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([healer, lowHealth, lowRatio], [enemy]);
  const lowHealthDie = combat.state.dice.find((die) => die.typeId === 'LowHealth');
  const lowRatioDie = combat.state.dice.find((die) => die.typeId === 'LowRatio');
  lowHealthDie.currentHealth = 30;
  lowHealthDie.gridPosition = { row: 0, col: 0 };
  lowRatioDie.currentHealth = 40;
  lowRatioDie.gridPosition = { row: 0, col: 1 };

  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'LowHealth').currentHealth, 30);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'LowRatio').currentHealth, 50);
});

test('untimed on-damaged shields survive the end of the round', () => {
  const plated = definition('Plated', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'OnDamaged',
      title: 'Heavy Plating',
      description: '',
      modifiers: { shield: 20 }
    }]
  });
  const enemy = definition('Raider', { attack: 5, health: 1_000 });
  const { combat, catalog } = setup([plated], [enemy]);

  const resolution = resolve(combat, catalog);
  const target = resolution.state.dice.find((die) => die.typeId === 'Plated');

  assert.equal(target.shieldTurns, 0);
  assert.equal(target.shieldHp, 20);
});

test('on-damaged shields scale with damage buffs', () => {
  const plated = definition('Plated', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'OnDamaged',
      title: 'Heavy Plating',
      description: '',
      modifiers: { shield: 20 }
    }]
  });
  const enemy = definition('Raider', { attack: 5, health: 1_000 });
  const { combat, catalog } = setup([plated], [enemy]);
  combat.state.diceCards.player.push({
    key: 'Type Upgrade:Plated:Bronze',
    title: 'Type Upgrade',
    rarity: 'Bronze',
    kind: 'Type Upgrade',
    typeId: 'Plated'
  });

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const target = resolution.state.dice.find((die) => die.typeId === 'Plated');

  assert.equal(target.shieldHp, 30);
});

test('active Bulwark shields scale with damage buffs', () => {
  const bulwark = definition('BulwarkDie', {
    attack: 1,
    health: 100_000,
    skills: [{
      type: 'Active',
      title: 'Bulwark',
      description: '',
      manaNeeded: 1,
      modifiers: { shield: 300, statusDuration: 2 }
    }]
  });
  const enemy = definition('Raider', { attack: 5, health: 1_000 });
  const { combat, catalog } = setup([bulwark], [enemy]);
  combat.state.dice.find((die) => die.ownerId === 'player').mana['Bulwark:0'] = 1;
  combat.state.diceCards.player.push({
    key: 'Type Upgrade:BulwarkDie:Bronze',
    title: 'Type Upgrade',
    rarity: 'Bronze',
    kind: 'Type Upgrade',
    typeId: 'BulwarkDie'
  });

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const shieldEvents = resolution.events.filter((event) => event.kind === 'shield');

  assert.equal(shieldEvents.length, 1);
  assert.equal(shieldEvents[0].amount, 450);
});

test('typed transform skill rows replace the base skill instead of merging it', () => {
  const shifter = definition('Shifter', {
    attack: 10,
    health: 1_000,
    skills: [
      {
        type: 'Passive',
        title: 'Druidic Essence',
        description: '',
        modifiers: { healOnAttack: true, skillTargeting: 'Weakest' }
      },
      { type: 'Active', title: 'Shift', description: '', manaNeeded: 1, modifiers: { transformToNextForm: true } }
    ],
    transformStats: [{
      title: 'Shifter Form',
      attack: 10,
      health: 1_000,
      skills: [
        { type: 'OnTransformed', title: 'Maul', description: '', modifiers: {} },
        {}
      ]
    }]
  });
  const ally = definition('Wounded', { health: 100 });
  const enemy = definition('Target', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([shifter, ally], [enemy]);
  const player = combat.state.dice.find((die) => die.typeId === 'Shifter');
  const wounded = combat.state.dice.find((die) => die.typeId === 'Wounded');
  player.pips = 1;
  player.mana['Shift:1'] = 1;
  wounded.currentHealth = 50;
  wounded.gridPosition = { row: 0, col: 0 };

  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Target').currentHealth, 990);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Wounded').currentHealth, 50);
});

test('target max health bonuses honor adjacent ally and foe checks', () => {
  const target = definition('Target', { attack: 1, health: 1_000, range: 1 });
  const damageFor = (flags, { ally = false, infiltrator = false } = {}) => {
    const attacker = definition('AdjacentBonus', {
      attack: 1,
      health: 1_000,
      range: 6,
      skills: [{
        type: 'Passive',
        title: 'Lonely Dominion',
        description: '',
        modifiers: { targetMaxHpBonusRate: 0.1, ...flags }
      }]
    });
    const allyDefinition = ally ? definition('Ally', { attack: 1, health: 1_000, range: 1 }) : undefined;
    const infiltratorDefinition = infiltrator ? definition('Infiltrator', { attack: 1, health: 1_000, range: 1 }) : undefined;
    const { combat, catalog } = setup(
      allyDefinition ? [attacker, allyDefinition] : [attacker],
      infiltratorDefinition ? [target, infiltratorDefinition] : [target]
    );
    const attackerDie = combat.state.dice.find((die) => die.typeId === 'AdjacentBonus');
    if (infiltratorDefinition) {
      const infiltratingDie = combat.state.dice.find((die) => die.typeId === 'Infiltrator');
      infiltratingDie.mana = { ...infiltratingDie.mana, infiltrated: 1 };
      infiltratingDie.gridPosition = { row: 0, col: 3 };
    }
    const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
    return resolution.events.find((event) => (
      event.kind === 'damage' && event.sourceId === attackerDie.instanceId
    ))?.amount ?? 0;
  };

  assert.ok(damageFor({}, { ally: true }) >= 100);
  assert.ok(damageFor({ checkForAdjacentAllies: true }, { ally: true }) <= 2);
  assert.ok(damageFor({ checkForAdjacentAllies: true }) >= 100);
  assert.ok(damageFor({ checkForAdjacentFoes: true }, { infiltrator: true }) <= 2);
  assert.ok(damageFor({ checkForAdjacentFoes: true }) >= 100);
});

test('target max health bonuses do not scale with damage multipliers or critical damage', () => {
  const target = definition('Target', { attack: 1, health: 1_000, range: 1 });
  const attacker = definition('AdjacentBonus', {
    attack: 1,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Lonely Dominion',
      description: '',
      modifiers: {
        targetMaxHpBonusRate: 0.1,
        criticalChanceIncrease: 1,
        berserkThresholdRate: 1,
        berserkDamageMultiplier: 5
      }
    }]
  });
  const { combat, catalog } = setup([attacker], [target]);
  const attackerDie = combat.state.dice.find((die) => die.typeId === 'AdjacentBonus');
  attackerDie.currentHealth = 1;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const damage = resolution.events.find((event) => (
    event.kind === 'damage' && event.sourceId === attackerDie.instanceId
  ))?.amount;

  assert.equal(damage, 110);
});

test('target current health bonuses do not scale with damage multipliers or critical damage', () => {
  const target = definition('Target', { attack: 1, health: 1_000, range: 1 });
  const attacker = definition('CurrentHealthBonus', {
    attack: 1,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Crush Armor',
      description: '',
      modifiers: {
        targetCurrentHpBonusRate: 0.5,
        criticalChanceIncrease: 1,
        berserkThresholdRate: 1,
        berserkDamageMultiplier: 5
      }
    }]
  });
  const { combat, catalog } = setup([attacker], [target]);
  const attackerDie = combat.state.dice.find((die) => die.typeId === 'CurrentHealthBonus');
  attackerDie.currentHealth = 1;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const damage = resolution.events.find((event) => (
    event.kind === 'damage' && event.sourceId === attackerDie.instanceId
  ))?.amount;

  assert.equal(damage, 510);
});

test('Giant Hunter bonuses stay proportional in PvP', () => {
  const target = definition('Target', { attack: 1, health: 1_000, range: 1 });
  const attacker = definition('GiantSlayer', {
    attack: 1,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Reckless',
      description: '',
      modifiers: {
        criticalChanceIncrease: 1,
        berserkThresholdRate: 1,
        berserkDamageMultiplier: 5
      }
    }]
  });
  const { combat, catalog } = setup([attacker], [target]);
  combat.state.diceCards.player.push({
    key: 'Giant Hunter:Gold',
    title: 'Giant Hunter',
    rarity: 'Gold',
    kind: 'Giant Hunter'
  });
  const attackerDie = combat.state.dice.find((die) => die.typeId === 'GiantSlayer');
  attackerDie.currentHealth = 1;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const damage = resolution.events.find((event) => (
    event.kind === 'damage' && event.sourceId === attackerDie.instanceId
  ))?.amount;

  assert.equal(damage, 40);
});

test('target health bonuses are reduced against boss dice like PvE', () => {
  const crusher = definition('Crusher', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Crush Armor',
      description: '',
      modifiers: { targetCurrentHpBonusRate: 0.12 }
    }]
  });
  const boss = definition('Boss', { attack: 1, health: 1_000, isBoss: true });
  const { combat, catalog } = setup([crusher], [boss]);

  const resolution = resolve(combat, catalog);
  const target = resolution.state.dice.find((die) => die.typeId === 'Boss');

  assert.ok(target.currentHealth >= 930, `expected boss mitigation, got ${target.currentHealth}`);
  assert.ok(target.currentHealth <= 969, `expected boss mitigation, got ${target.currentHealth}`);
});

test('poison stacks sum their damage and expire independently', () => {
  const poisoner = definition('Poisoner', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Toxic Mark',
      description: '',
      manaNeeded: 1,
      modifiers: {
        poisonDamage: 25,
        statusDuration: 3,
        statusEffect: 'poison',
        criticalChanceIncrease: -1
      }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([poisoner], [target]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');

  const placeForTurn = () => {
    player.zone = 'board';
    player.gridPosition = { row: 1, col: 4 };
    player.pips = 1;
    enemy.zone = 'board';
    enemy.gridPosition = { row: 1, col: 0 };
    enemy.pips = 1;
    player.mana['Toxic Mark:0'] = 1;
    combat.state.turn += 1;
  };

  placeForTurn();
  resolve(combat, catalog);
  assert.equal(enemy.currentHealth, 975);
  assert.equal(enemy.mana['status:poison'], 1);
  assert.equal(enemy.mana.poisonAmount, 25);

  placeForTurn();
  resolve(combat, catalog);
  assert.equal(enemy.currentHealth, 925);
  assert.equal(enemy.mana['status:poison'], 2);
  assert.equal(enemy.mana.poisonAmount, 50);

  placeForTurn();
  resolve(combat, catalog);
  assert.equal(enemy.currentHealth, 850);
  assert.equal(enemy.mana['status:poison'], 2);
  assert.equal(enemy.mana.poisonAmount, 50);
  assert.equal(enemy.poisonStacks.length, 2);
});

test('poison ticks fire on-damaged hooks with the poison source', () => {
  const poisoner = definition('Poisoner', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Toxic Mark',
      description: '',
      manaNeeded: 1,
      modifiers: { poisonDamage: 25, statusDuration: 1, statusEffect: 'poison' }
    }]
  });
  const target = definition('Plated', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'OnDamaged',
      title: 'Heavy Plating',
      description: '',
      modifiers: { shield: 20 }
    }]
  });
  const { combat, catalog } = setup([poisoner], [target]);
  combat.state.dice.find((die) => die.ownerId === 'player').mana['Toxic Mark:0'] = 1;

  const resolution = resolve(combat, catalog);
  const shield = resolution.state.dice.find((die) => die.typeId === 'Plated');

  assert.equal(shield.shieldHp, 20);
});

test('slow stack durations expire independently', () => {
  const freezer = definition('Freezer', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Chill Lock',
      description: '',
      manaNeeded: 1,
      modifiers: { attackDelta: -1, maxStacks: 3, statusDuration: 3, statusEffect: 'slow' }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([freezer], [target]);
  const player = combat.state.dice.find((die) => die.ownerId === 'player');
  const enemy = combat.state.dice.find((die) => die.ownerId === 'enemy');

  const placeForTurn = () => {
    player.zone = 'board';
    player.gridPosition = { row: 1, col: 4 };
    player.pips = 1;
    enemy.zone = 'board';
    enemy.gridPosition = { row: 1, col: 0 };
    enemy.pips = 1;
    player.mana['Chill Lock:0'] = 1;
    combat.state.turn += 1;
  };

  placeForTurn();
  resolve(combat, catalog);
  assert.equal(enemy.attackDelta, -1);

  placeForTurn();
  resolve(combat, catalog);
  assert.equal(enemy.attackDelta, -2);

  placeForTurn();
  resolve(combat, catalog);
  assert.equal(enemy.attackDelta, -2);
  assert.equal(enemy.slowStacks.length, 2);
  assert.equal(enemy.mana['status:slow'], 2);
});

test('basic attacks do not consume rapidFireIncrease as projectiles', () => {
  const shooter = definition('RapidBasic', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Rapid Chamber',
      description: '',
      modifiers: { rapidFireIncrease: 1 }
    }]
  });
  const target = definition('RapidBasicTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([shooter], [target]);

  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'RapidBasicTarget').currentHealth, 990);
});

test('active rapid-fire adds passive rapid-fire increase and fires each shot', () => {
  const shooter = definition('SlugfestParity', {
    attack: 1,
    health: 1_000,
    skills: [
      {
        type: 'Passive',
        title: 'Rapid Chamber',
        description: '',
        modifiers: { rapidFireIncrease: 1 }
      },
      {
        type: 'Active',
        title: 'Slugfest',
        description: '',
        manaNeeded: 1,
        modifiers: { rapidFireCount: 3, skillDamage: 10, projectileCountIncrease: 9, attackCountIncrease: 9 }
      }
    ]
  });
  const target = definition('SlugfestTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([shooter], [target]);
  combat.state.dice.find((die) => die.typeId === 'SlugfestParity').mana['Slugfest:1'] = 1;

  const resolution = resolve(combat, catalog);
  const targetAfter = resolution.state.dice.find((die) => die.typeId === 'SlugfestTarget');

  assert.equal(targetAfter.currentHealth, 960);
  assert.ok(resolution.events.some((event) => event.text.includes('fires 4 shots')));
});

test('Rapid Fire counts only the selected Active plus eligible non-phase skills', () => {
  const shooter = definition('RapidSources', {
    attack: 1,
    health: 1_000,
    skills: [
      { type: 'Passive', title: 'Rapid Chamber', description: '', modifiers: { rapidFireIncrease: 1 } },
      { type: 'Passive', title: 'Locked Chamber', description: '', modifiers: { rapidFireIncrease: 4, unlockAtClass: 5 } },
      { type: 'Passive', title: 'Threshold Chamber', description: '', modifiers: { rapidFireIncrease: 1, skillRangeThreshold: 1 } },
      { type: 'CombatStart', title: 'Opening Burst', description: '', modifiers: { rapidFireIncrease: 5 } },
      { type: 'Active', title: 'Slugfest', description: '', manaNeeded: 1, modifiers: { rapidFireCount: 3, skillDamage: 10 } },
      { type: 'Active', title: 'Other Volley', description: '', manaNeeded: 1, modifiers: { rapidFireIncrease: 4 } },
      { type: 'OnKill', title: 'Finisher', description: '', modifiers: { rapidFireIncrease: 2 } }
    ]
  });
  const target = definition('RapidSourceTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([shooter], [target]);
  combat.state.dice.find((die) => die.typeId === 'RapidSources').mana['Slugfest:4'] = 1;

  const resolution = resolve(combat, catalog);

  assert.ok(resolution.events.some((event) => event.text.includes('fires 7 shots')));
});

test('Rapid Fire requires a target before spending mana', () => {
  const shooter = definition('RapidNoTarget', {
    attack: 1,
    range: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Slugfest',
      description: '',
      manaNeeded: 1,
      modifiers: { rapidFireCount: 2, skillDamage: 10 }
    }]
  });
  const target = definition('RapidNoTargetFoe', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([shooter], [target]);
  const foe = combat.state.dice.find((die) => die.typeId === 'RapidNoTargetFoe');
  foe.gridPosition = { row: 0, col: 4 };
  foe.zone = 'board';
  const caster = combat.state.dice.find((die) => die.typeId === 'RapidNoTarget');
  caster.mana['Slugfest:0'] = 1;

  const resolution = resolve(combat, catalog);

  assert.ok(!resolution.events.some((event) => event.text.includes('uses Slugfest')));
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'RapidNoTarget').mana['Slugfest:0'], 1);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'RapidNoTargetFoe').currentHealth, 1_000, 'the alive but out-of-range foe is not hit');
});

test('Slugfest follows the die targeting mode without skillTargeting', () => {
  const shooter = definition('SlugfestNearest', {
    attack: 1,
    health: 1_000,
    targetingMode: 'Nearest',
    skills: [{
      type: 'Active',
      title: 'Slugfest',
      description: '',
      manaNeeded: 1,
      modifiers: { rapidFireCount: 2, skillDamage: 10, criticalChanceIncrease: -1 }
    }]
  });
  const far = definition('SlugfestFar', { attack: 1, health: 1_000 });
  const near = definition('SlugfestNear', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([shooter], [far, near]);
  combat.state.dice.find((die) => die.typeId === 'SlugfestNearest').mana['Slugfest:0'] = 1;

  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SlugfestFar').currentHealth, 980);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SlugfestNear').currentHealth, 1_000);
});

test('active rapid-fire skips an avoider while selecting each shot', () => {
  const shooter = definition('SlugfestAvoidance', {
    attack: 1,
    health: 1_000,
    range: 6,
    targetingMode: 'Nearest',
    skills: [{
      type: 'Active',
      title: 'Slugfest',
      description: '',
      manaNeeded: 1,
      modifiers: { rapidFireCount: 2, skillDamage: 20, criticalChanceIncrease: -1 }
    }]
  });
  const avoider = definition('SlugfestAvoider', {
    attack: 1,
    health: 1_000,
    skills: [{ type: 'Passive', title: 'Distorting Appearance', description: '', modifiers: { avoidAttackChance: 1 } }]
  });
  const alternate = definition('SlugfestAlternate', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([shooter], [avoider, alternate]);
  combat.state.dice.find((die) => die.typeId === 'SlugfestAvoidance').mana['Slugfest:0'] = 1;

  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SlugfestAvoider').currentHealth, 1_000);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SlugfestAlternate').currentHealth, 960);
});

test('Slugfest re-selects a new target after a kill', () => {
  const shooter = definition('SlugfestRetarget', {
    attack: 1,
    health: 1_000,
    range: 6,
    targetingMode: 'Nearest',
    skills: [{
      type: 'Active',
      title: 'Slugfest',
      description: '',
      manaNeeded: 1,
      modifiers: { rapidFireCount: 2, skillDamage: 20, criticalChanceIncrease: -1 }
    }]
  });
  const weak = definition('SlugfestRetargetWeak', { attack: 1, health: 10 });
  const far = definition('SlugfestRetargetFar', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([shooter], [weak, far]);
  combat.state.dice.find((die) => die.typeId === 'SlugfestRetarget').mana['Slugfest:0'] = 1;

  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SlugfestRetargetWeak').isDestroyed, true);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SlugfestRetargetFar').currentHealth, 980);
});

test('Slugfest prefers skillTargeting over the die targeting mode', () => {
  const shooter = definition('SlugfestFurthest', {
    attack: 1,
    health: 1_000,
    targetingMode: 'Nearest',
    skills: [{
      type: 'Active',
      title: 'Slugfest',
      description: '',
      manaNeeded: 1,
      modifiers: { rapidFireCount: 2, skillDamage: 10, skillTargeting: 'Furthest', criticalChanceIncrease: -1 }
    }]
  });
  const far = definition('SlugfestFurthestFar', { attack: 1, health: 1_000 });
  const near = definition('SlugfestFurthestNear', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([shooter], [far, near]);
  combat.state.dice.find((die) => die.typeId === 'SlugfestFurthest').mana['Slugfest:0'] = 1;

  const resolution = resolve(combat, catalog);

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SlugfestFurthestNear').currentHealth, 980);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SlugfestFurthestFar').currentHealth, 1_000);
});

test('active instakill bypasses shields on non-boss targets', () => {
  const reaper = definition('ReaperParity', {
    attack: 1,
    health: 1_000,
    skills: [{
      type: 'Active',
      title: 'Reap',
      description: '',
      manaNeeded: 1,
      modifiers: { instakill: true }
    }]
  });
  const target = definition('ReapTarget', { attack: 1, health: 5_000 });
  const { combat, catalog } = setup([reaper], [target]);
  const reaperDie = combat.state.dice.find((die) => die.typeId === 'ReaperParity');
  const targetDie = combat.state.dice.find((die) => die.typeId === 'ReapTarget');
  reaperDie.mana['Reap:0'] = 1;
  targetDie.shieldHp = 100;

  const resolution = resolve(combat, catalog);
  const defeatedTarget = resolution.state.dice.find((die) => die.typeId === 'ReapTarget');

  assert.equal(defeatedTarget.isDestroyed, true);
  assert.equal(defeatedTarget.currentHealth, 0);
  assert.ok(resolution.events.some((event) => event.text.includes('instantly defeats ReapTarget')));
});

test('multi-tile attackers keep the range allowed by their range stat', () => {
  const large = definition('LargeRangeParity', { footprint: 2, range: 2, attack: 100 });
  const target = definition('RangeTarget', { attack: 1, health: 100 });
  const shortReach = setup([large], [target]);
  shortReach.combat.state.dice.find((die) => die.typeId === 'LargeRangeParity').gridPosition = { row: 1, col: 1 };
  shortReach.combat.state.dice.find((die) => die.typeId === 'RangeTarget').gridPosition = { row: 1, col: 0 };
  const shortResolution = resolve(shortReach.combat, shortReach.catalog);
  assert.equal(shortResolution.state.dice.find((die) => die.typeId === 'RangeTarget').currentHealth, 100);

  const longReach = setup([definition('LargeRangeParity', { footprint: 2, range: 3, attack: 100 })], [definition('RangeTarget', { attack: 1, health: 100 })]);
  longReach.combat.state.dice.find((die) => die.typeId === 'LargeRangeParity').gridPosition = { row: 1, col: 1 };
  longReach.combat.state.dice.find((die) => die.typeId === 'RangeTarget').gridPosition = { row: 1, col: 0 };
  const longResolution = resolve(longReach.combat, longReach.catalog);
  assert.ok(longResolution.state.dice.find((die) => die.typeId === 'RangeTarget').currentHealth < 100);
});

test('server splash crosses connected boards from the struck target on every trigger', () => {
  const run = (type) => {
    const source = definition('AreaSource', {
      attack: 1,
      health: 1_000,
      range: 6,
      targetingMode: 'Weakest',
      skills: [{
        type,
        title: 'Area',
        description: '',
        ...(type === 'Active' ? { manaNeeded: 1 } : {}),
        modifiers: { hasSplash: true, splashDamage: 20, activeSkillTargeting: 'Weakest' }
      }]
    });
    const target = definition('AreaTarget', { attack: 1, health: 500 });
    const sameBoard = definition('AreaSameBoard', { attack: 1, health: 1_000 });
    const crossBoard = definition('AreaCrossBoard', { attack: 1, health: 1_000 });
    const wrongBoard = definition('AreaWrongBoard', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([source], [target, sameBoard, crossBoard, wrongBoard]);
    const sourceDie = combat.state.dice.find((die) => die.typeId === 'AreaSource');
    const targetDie = combat.state.dice.find((die) => die.typeId === 'AreaTarget');
    const sameBoardDie = combat.state.dice.find((die) => die.typeId === 'AreaSameBoard');
    const crossBoardDie = combat.state.dice.find((die) => die.typeId === 'AreaCrossBoard');
    const wrongBoardDie = combat.state.dice.find((die) => die.typeId === 'AreaWrongBoard');
    sourceDie.gridPosition = { row: 0, col: 2 };
    targetDie.gridPosition = { row: 2, col: 0 };
    sameBoardDie.gridPosition = { row: 2, col: 1 };
    crossBoardDie.gridPosition = { row: 2, col: 4 };
    crossBoardDie.mana.infiltrated = 1;
    wrongBoardDie.gridPosition = { row: 2, col: 2 };
    wrongBoardDie.mana.infiltrated = 1;
    if (type === 'Active') sourceDie.mana['Area:0'] = 1;

    const resolution = resolve(combat, catalog);
    return {
      sameBoardHealth: resolution.state.dice.find((die) => die.typeId === 'AreaSameBoard').currentHealth,
      crossBoardHealth: resolution.state.dice.find((die) => die.typeId === 'AreaCrossBoard').currentHealth,
      wrongBoardHealth: resolution.state.dice.find((die) => die.typeId === 'AreaWrongBoard').currentHealth
    };
  };

  for (const type of ['Active', 'CombatStart', 'Passive']) {
    const splash = run(type);
    assert.ok(splash.sameBoardHealth < 1_000, `${type} splash should hit the target board`);
    assert.ok(splash.crossBoardHealth < 1_000, `${type} splash should hit across the connected seam`);
    assert.equal(splash.wrongBoardHealth, 1_000, `${type} splash should skip foes outside the connected radius`);
  }
});

test('server splash skips own-side infiltrators across the seam on every trigger', () => {
  const run = (type, hasSplash) => {
    const source = definition('SeamOwnSplashSource', {
      attack: 1,
      health: 1_000,
      range: 6,
      targetingMode: 'Weakest',
      skills: [{
        type,
        title: 'Seam Area',
        description: '',
        ...(type === 'Active' ? { manaNeeded: 1 } : {}),
        modifiers: { hasSplash, splashDamage: 20, activeSkillTargeting: 'Weakest' }
      }]
    });
    const target = definition('SeamOwnSplashTarget', { attack: 1, health: 500 });
    const sameBoard = definition('SeamOwnSplashSameBoard', { attack: 1, health: 1_000 });
    const enemyInfiltrator = definition('SeamOwnSplashEnemyInfiltrator', { attack: 1, health: 1_000 });
    const ownInfiltrator = definition('SeamOwnSplashOwnInfiltrator', { attack: 1, health: 1_000 });
    const distant = definition('SeamOwnSplashDistant', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([source, ownInfiltrator], [target, sameBoard, enemyInfiltrator, distant]);
    const sourceDie = combat.state.dice.find((die) => die.typeId === 'SeamOwnSplashSource');
    const targetDie = combat.state.dice.find((die) => die.typeId === 'SeamOwnSplashTarget');
    const sameBoardDie = combat.state.dice.find((die) => die.typeId === 'SeamOwnSplashSameBoard');
    const enemyInfiltratorDie = combat.state.dice.find((die) => die.typeId === 'SeamOwnSplashEnemyInfiltrator');
    const ownInfiltratorDie = combat.state.dice.find((die) => die.typeId === 'SeamOwnSplashOwnInfiltrator');
    const distantDie = combat.state.dice.find((die) => die.typeId === 'SeamOwnSplashDistant');
    sourceDie.gridPosition = { row: 0, col: 4 };
    targetDie.gridPosition = { row: 2, col: 0 };
    sameBoardDie.gridPosition = { row: 2, col: 1 };
    enemyInfiltratorDie.gridPosition = { row: 2, col: 4 };
    enemyInfiltratorDie.mana.infiltrated = 1;
    ownInfiltratorDie.gridPosition = { row: 3, col: 0 };
    ownInfiltratorDie.mana.infiltrated = 1;
    distantDie.gridPosition = { row: 2, col: 2 };
    if (type === 'Active') sourceDie.mana['Seam Area:0'] = 1;

    const resolution = resolve(combat, catalog);
    const health = (typeId) => resolution.state.dice.find((die) => die.typeId === typeId).currentHealth;
    return {
      target: health('SeamOwnSplashTarget'),
      sameBoard: health('SeamOwnSplashSameBoard'),
      enemyInfiltrator: health('SeamOwnSplashEnemyInfiltrator'),
      ownInfiltrator: health('SeamOwnSplashOwnInfiltrator'),
      distant: health('SeamOwnSplashDistant')
    };
  };

  for (const type of ['Active', 'CombatStart', 'Passive']) {
    const withoutSplash = run(type, false);
    const withSplash = run(type, true);
    assert.equal(withoutSplash.target - withSplash.target, 0, `${type} splash should not hit the struck target again`);
    assert.ok(withoutSplash.sameBoard - withSplash.sameBoard > 0, `${type} splash should hit the target board`);
    assert.ok(withoutSplash.enemyInfiltrator - withSplash.enemyInfiltrator > 0, `${type} splash should hit an enemy infiltrator across the seam`);
    assert.equal(withoutSplash.ownInfiltrator - withSplash.ownInfiltrator, 0, `${type} splash must not hit a player-owned infiltrator on the enemy board`);
    assert.equal(withoutSplash.distant - withSplash.distant, 0, `${type} splash should skip foes outside the connected radius`);
  }
});

test('server heatwave pulses from the caster across both connected boards on every trigger', () => {
  const run = (type) => {
    const source = definition('HeatCaster', {
      attack: 1,
      health: 1_000,
      range: 6,
      targetingMode: 'Weakest',
      skills: [{
        type,
        title: 'Heatwave',
        description: '',
        ...(type === 'Active' ? { manaNeeded: 1 } : {}),
        modifiers: { hasHeatwave: true, heatwaveDamage: 20, activeSkillTargeting: 'Weakest' }
      }]
    });
    const target = definition('HeatTarget', { attack: 1, health: 500 });
    const nearCaster = definition('HeatNearCaster', { attack: 1, health: 1_000 });
    const nearTarget = definition('HeatNearTarget', { attack: 1, health: 1_000 });
    const crossSeam = definition('HeatCrossSeam', { attack: 1, health: 1_000 });
    const far = definition('HeatFar', { attack: 1, health: 1_000 });
    const { combat, catalog } = setup([source], [target, nearCaster, nearTarget, crossSeam, far]);
    const sourceDie = combat.state.dice.find((die) => die.typeId === 'HeatCaster');
    const targetDie = combat.state.dice.find((die) => die.typeId === 'HeatTarget');
    const nearCasterDie = combat.state.dice.find((die) => die.typeId === 'HeatNearCaster');
    const nearTargetDie = combat.state.dice.find((die) => die.typeId === 'HeatNearTarget');
    const crossSeamDie = combat.state.dice.find((die) => die.typeId === 'HeatCrossSeam');
    const farDie = combat.state.dice.find((die) => die.typeId === 'HeatFar');
    sourceDie.gridPosition = { row: 2, col: 4 };
    targetDie.gridPosition = { row: 2, col: 2 };
    nearCasterDie.gridPosition = { row: 1, col: 4 };
    nearCasterDie.mana.infiltrated = 1;
    nearTargetDie.gridPosition = { row: 2, col: 1 };
    crossSeamDie.gridPosition = { row: 1, col: 0 };
    farDie.gridPosition = { row: 2, col: 3 };
    if (type === 'Active') sourceDie.mana['Heatwave:0'] = 1;

    const resolution = resolve(combat, catalog);
    return {
      nearCasterHealth: resolution.state.dice.find((die) => die.typeId === 'HeatNearCaster').currentHealth,
      nearTargetHealth: resolution.state.dice.find((die) => die.typeId === 'HeatNearTarget').currentHealth,
      crossSeamHealth: resolution.state.dice.find((die) => die.typeId === 'HeatCrossSeam').currentHealth,
      farHealth: resolution.state.dice.find((die) => die.typeId === 'HeatFar').currentHealth
    };
  };

  for (const type of ['Active', 'CombatStart', 'Passive']) {
    const result = run(type);
    assert.ok(result.nearCasterHealth < 1_000, `${type} heatwave should hit a caster-adjacent infiltrator`);
    assert.ok(result.crossSeamHealth < 1_000, `${type} heatwave should cross the seam from the caster`);
    assert.equal(result.nearTargetHealth, 1_000, `${type} heatwave should not center on the struck target`);
    assert.equal(result.farHealth, 1_000, `${type} heatwave should skip foes outside the caster radius`);
  }
});

test('instakill executes a non-boss target through damage reduction', () => {
  const reaper = definition('Reaper', {
    attack: 10,
    skills: [{
      type: 'Active',
      title: 'Touch',
      description: '',
      manaNeeded: 5,
      modifiers: { instakill: true }
    }]
  });
  const tank = definition('Tank', { attack: 1, health: 500, range: 1 });
  const { combat, catalog } = setup([reaper], [tank]);
  const caster = combat.state.dice.find((die) => die.ownerId === 'player');
  const victim = combat.state.dice.find((die) => die.ownerId === 'enemy');
  caster.mana['Touch:0'] = 5;
  victim.combanityReduction = 0.5;
  const resolution = resolve(combat, catalog);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'Tank').isDestroyed);
});

test('on-kill metadata does not apply status effects', () => {
  const killer = definition('Killer', {
    attack: 500,
    skills: [{
      type: 'OnKill',
      title: 'Toxic Spoils',
      description: '',
      modifiers: { statusEffect: 'poison', poisonDamage: 7, statusDuration: 2 }
    }]
  });
  const victim = definition('Victim', { attack: 1, health: 10 });
  const { combat, catalog } = setup([killer], [victim]);
  const resolution = resolve(combat, catalog);
  const survivor = resolution.state.dice.find((die) => die.ownerId === 'player');
  assert.equal(survivor.poisonStacks?.length ?? 0, 0);
  assert.ok(!resolution.events.some((event) => event.kind === 'status'));
});

test('avoidance only rolls within the avoider\'s own range', () => {
  const avoidSkill = {
    type: 'Passive',
    title: 'Distorting Appearance',
    description: '',
    modifiers: { avoidAttackChance: 1 }
  };
  const attacker = definition('Shooter', { attack: 10, range: 6 });
  const outOfRange = definition('OutOfRangeAvoider', { attack: 1, health: 100, range: 1, skills: [avoidSkill] });
  const outOfRangeCombat = setup([attacker], [outOfRange]);
  outOfRangeCombat.combat.state.dice.find((die) => die.ownerId === 'enemy').gridPosition = { row: 1, col: 2 };
  const outOfRangeResolution = resolve(outOfRangeCombat.combat, outOfRangeCombat.catalog);
  assert.ok(outOfRangeResolution.state.dice.find((die) => die.typeId === 'OutOfRangeAvoider').currentHealth < 100);

  const inRange = definition('InRangeAvoider', { attack: 1, health: 100, range: 6, skills: [avoidSkill] });
  const inRangeCombat = setup([attacker], [inRange]);
  const inRangeResolution = resolve(inRangeCombat.combat, inRangeCombat.catalog);
  assert.equal(inRangeResolution.state.dice.find((die) => die.typeId === 'InRangeAvoider').currentHealth, 100);
});

test('range-threshold bonus strikes ignore the combanity multiplier', () => {
  const claw = definition('Claw', {
    attack: 10,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Furious Claw',
      description: '',
      modifiers: { attackCount: 1, skillRangeThreshold: 2, criticalChanceIncrease: -1 }
    }]
  });
  const target = definition('ClawTarget', { attack: 1, health: 100, range: 1 });
  const { combat, catalog } = setup([claw], [target]);
  combat.state.dice.find((die) => die.typeId === 'Claw').combanityMultiplier = 2;
  const resolution = resolve(combat, catalog);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'ClawTarget').currentHealth, 70);
});

test('duality copies keep independent mana pools', () => {
  const caster = definition('ManaCaster', {
    skills: [{ type: 'Active', title: 'Mana Bolt', description: '', manaNeeded: 5, modifiers: {} }]
  });
  const target = definition('ManaTarget', { attack: 1, health: 1_000 });
  const { combat } = setup([caster], [target], [], { ...rules, randomMode: true, randomModifier: 'Duality' });
  const original = combat.state.dice.find((die) => die.ownerId === 'player' && !die.instanceId.endsWith(':dual'));
  const copy = combat.state.dice.find((die) => die.ownerId === 'player' && die.instanceId.endsWith(':dual'));
  assert.ok(original);
  assert.ok(copy);

  original.mana['Mana Bolt:0'] = 2;
  assert.equal(copy.mana['Mana Bolt:0'], undefined);
  copy.mana['Mana Bolt:0'] = 3;
  assert.equal(original.mana['Mana Bolt:0'], 2);
  assert.notEqual(copy.mana, original.mana);
});

test('taunt pulls a basic attack to the shield within taunt range', () => {
  const attacker = definition('ShortRange', { attack: 20, health: 1_000, range: 1 });
  const shield = definition('TauntShield', {
    attack: 1,
    health: 1_000,
    range: 1,
    skills: [{
      type: 'CombatStart',
      title: 'Taunt',
      description: '',
      modifiers: { tauntRange: 2, tauntDuration: 2 }
    }]
  });
  const { combat, catalog } = setup([attacker], [shield]);
  const attackerDie = combat.state.dice.find((die) => die.typeId === 'ShortRange');
  const shieldDie = combat.state.dice.find((die) => die.typeId === 'TauntShield');
  attackerDie.gridPosition = { row: 1, col: 3 };
  shieldDie.gridPosition = { row: 1, col: 0 };
  attackerDie.tauntedBySourceId = shieldDie.instanceId;
  attackerDie.tauntTurns = 2;

  const resolution = resolve(combat, catalog);
  const damagedShield = resolution.state.dice.find((die) => die.typeId === 'TauntShield');
  assert.ok(damagedShield.currentHealth < 1_000, 'the taunting shield should be attacked outside the attacker range');
});

test('lock selects the nearest target instead of board order', () => {
  const locker = definition('Locker', {
    attack: 1,
    health: 1_000,
    range: 6,
    targetingMode: 'Nearest',
    skills: [{
      type: 'CombatStart',
      title: 'Binding Chain',
      description: '',
      modifiers: { hasLock: true, numLocks: 1, lockRange: 6, lockSideTargeting: 'foes', lockDuration: 2 }
    }]
  });
  const farTarget = definition('FarTarget', { attack: 1, health: 1_000 });
  const nearTarget = definition('NearTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([locker], [farTarget, nearTarget]);
  const lockerDie = combat.state.dice.find((die) => die.typeId === 'Locker');
  const farDie = combat.state.dice.find((die) => die.typeId === 'FarTarget');
  const nearDie = combat.state.dice.find((die) => die.typeId === 'NearTarget');
  lockerDie.gridPosition = { row: 1, col: 4 };
  farDie.gridPosition = { row: 1, col: 2 };
  nearDie.gridPosition = { row: 1, col: 0 };

  const resolution = resolve(combat, catalog);
  assert.equal(resolution.state.lockedBy[nearDie.instanceId], lockerDie.instanceId);
  assert.equal(resolution.state.lockedBy[farDie.instanceId], undefined);
});

test('secondary splash damage can roll a global critical', () => {
  const fire = definition('FireSplash', {
    attack: 100,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Splash',
      description: '',
      modifiers: { hasSplash: true, splashDamage: 50 }
    }]
  });
  const primary = definition('SplashPrimary', { attack: 1, health: 1_000, range: 1 });
  const victim = definition('SplashVictim', { attack: 1, health: 1_000, range: 1 });
  let criticalSplash = false;

  for (let index = 0; index < 400 && !criticalSplash; index += 1) {
    const { combat, catalog } = setup([fire], [primary, victim]);
    combat.state.dice.find((die) => die.typeId === 'FireSplash').gridPosition = { row: 1, col: 4 };
    combat.state.dice.find((die) => die.typeId === 'SplashPrimary').gridPosition = { row: 1, col: 0 };
    combat.state.dice.find((die) => die.typeId === 'SplashVictim').gridPosition = { row: 0, col: 0 };
    const resolution = resolveWithSeed(combat, catalog, `splash-crit-${index}`);
    criticalSplash = resolution.state.dice.find((die) => die.typeId === 'SplashVictim').currentHealth === 900;
  }

  assert.ok(criticalSplash, 'expected a splash roll to critical for at least one deterministic seed');
});

test('discharge counts an active berserk as a status stack', () => {
  const discharge = definition('DischargeBerserk', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Discharge',
      description: '',
      modifiers: { bonusDamagePerStatus: 1, berserkThresholdRate: 1, criticalChanceIncrease: -1 }
    }]
  });
  const target = definition('DischargeTarget', { attack: 1, health: 1_000, range: 1 });
  const run = (currentHealth) => {
    const { combat, catalog } = setup([discharge], [target]);
    combat.state.dice.find((die) => die.typeId === 'DischargeBerserk').currentHealth = currentHealth;
    return resolve(combat, catalog).state.dice.find((die) => die.typeId === 'DischargeTarget').currentHealth;
  };
  const withoutBerserk = run(1_000);
  const withBerserk = run(50);

  assert.ok(withBerserk < withoutBerserk, 'active berserk should increase discharge damage');
});

test('discharge counts time aura statuses', () => {
  const discharge = definition('DischargeTime', {
    attack: 10,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Discharge',
      description: '',
      modifiers: { bonusDamagePerStatus: 0.5, criticalChanceIncrease: -1 }
    }]
  });
  const timeAlly = definition('TimeAlly', {
    attack: 1,
    health: 1_000,
    range: 1,
    skills: [{
      type: 'Passive',
      title: 'Temporal Acceleration',
      description: '',
      modifiers: { pipMatchAllyAttackDelta: 1 }
    }]
  });
  const target = definition('TimeTarget', { attack: 1, health: 1_000, range: 1 });
  let found = false;

  for (let index = 0; index < 200 && !found; index += 1) {
    const { combat, catalog } = setup([discharge, timeAlly], [target]);
    combat.state.dice.find((die) => die.typeId === 'TimeAlly').gridPosition = { row: 0, col: 0 };
    const resolution = resolveWithSeed(combat, catalog, `discharge-time-${index}`);
    found = resolution.state.dice.find((die) => die.typeId === 'TimeTarget').currentHealth === 970;
  }

  assert.ok(found, 'time acceleration should grant discharge one extra status stack of damage');
});

test('discharge counts a directly applied positive acceleration status', () => {
  const discharge = definition('DischargePositiveStatus', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Discharge',
      description: '',
      modifiers: { bonusDamagePerStatus: 0.5, criticalChanceIncrease: -1 }
    }]
  });
  const target = definition('DischargePositiveTarget', { attack: 1, health: 1_000, range: 1 });
  const run = (acceleration) => {
    const { combat, catalog } = setup([discharge], [target]);
    const die = combat.state.dice.find((candidate) => candidate.typeId === 'DischargePositiveStatus');
    if (acceleration) die.mana['status:acceleration'] = 1;
    return resolve(combat, catalog).state.dice.find((candidate) => candidate.typeId === 'DischargePositiveTarget').currentHealth;
  };

  assert.equal(run(false), 990, 'base discharge deals its attack damage');
  assert.equal(run(true), 985, 'a positive acceleration stack adds the per-status bonus');
});

test('equal-distance targets use grid tie-breaking for nearest and furthest', () => {
  const run = (mode) => {
    const attacker = definition('TieAttacker', { attack: 20, health: 1_000, range: 6, targetingMode: mode });
    const high = definition('TieHigh', { attack: 1, health: 1_000, range: 1 });
    const low = definition('TieLow', { attack: 1, health: 1_000, range: 1 });
    const { combat, catalog } = setup([attacker], [high, low]);
    combat.state.dice.find((die) => die.typeId === 'TieAttacker').gridPosition = { row: 1, col: 4 };
    combat.state.dice.find((die) => die.typeId === 'TieHigh').gridPosition = { row: 2, col: 0 };
    combat.state.dice.find((die) => die.typeId === 'TieLow').gridPosition = { row: 0, col: 0 };
    const resolution = resolve(combat, catalog);
    return {
      high: resolution.state.dice.find((die) => die.typeId === 'TieHigh').currentHealth,
      low: resolution.state.dice.find((die) => die.typeId === 'TieLow').currentHealth
    };
  };

  const nearest = run('Nearest');
  assert.equal(nearest.high, 1_000, 'nearest should use the lower grid row to break the tie');
  assert.ok(nearest.low < 1_000);

  const furthest = run('Furthest');
  assert.ok(furthest.high < 1_000, 'furthest should use the higher grid row to break the tie');
  assert.equal(furthest.low, 1_000);
});

test('server healing cannot select an ally across the board seam', () => {
  const healer = definition('SeamHealer', {
    attack: 1,
    health: 100,
    range: 6,
    skills: [{
      type: 'Active',
      title: 'Seam Mend',
      description: '',
      manaNeeded: 1,
      modifiers: { skillHealing: 20, onlyTargetsAllies: true }
    }]
  });
  const ally = definition('SeamAlly', { attack: 1, health: 100, range: 1 });
  const target = definition('SeamTarget', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([healer, ally], [target]);
  const healerDie = combat.state.dice.find((die) => die.typeId === 'SeamHealer');
  const allyDie = combat.state.dice.find((die) => die.typeId === 'SeamAlly');
  const targetDie = combat.state.dice.find((die) => die.typeId === 'SeamTarget');
  healerDie.currentHealth = 50;
  healerDie.mana['Seam Mend:0'] = 1;
  allyDie.currentHealth = 10;
  allyDie.mana['infiltrated'] = 1;
  allyDie.gridPosition = { row: 0, col: 4 };
  targetDie.gridPosition = { row: 0, col: 0 };
  targetDie.range = 1;

  const resolution = resolve(combat, catalog);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SeamAlly').currentHealth, 10);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'SeamHealer').currentHealth > 50);
});

test('server beams exclude infiltrators on the other board side', () => {
  const beam = definition('SeamBeam', {
    attack: 5,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Seam Beam',
      description: '',
      modifiers: { hasBeam: true, beamDamage: 20 }
    }]
  });
  const target = definition('SeamBeamTarget', { attack: 1, health: 1_000, range: 1 });
  const line = definition('SeamBeamLine', { attack: 1, health: 1_000, range: 1 });
  const infiltrator = definition('SeamBeamInfiltrator', {
    attack: 1,
    health: 1_000,
    range: 5,
    skills: [{ type: 'Passive', title: 'Elusive', description: '', modifiers: { avoidAttackChance: 1 } }]
  });
  const { combat, catalog } = setup([beam], [target, line, infiltrator]);
  const beamDie = combat.state.dice.find((die) => die.typeId === 'SeamBeam');
  const targetDie = combat.state.dice.find((die) => die.typeId === 'SeamBeamTarget');
  const lineDie = combat.state.dice.find((die) => die.typeId === 'SeamBeamLine');
  const infiltratorDie = combat.state.dice.find((die) => die.typeId === 'SeamBeamInfiltrator');
  beamDie.gridPosition = { row: 1, col: 4 };
  targetDie.gridPosition = { row: 1, col: 0 };
  lineDie.gridPosition = { row: 0, col: 0 };
  infiltratorDie.gridPosition = { row: 0, col: 0 };
  infiltratorDie.mana['infiltrated'] = 1;

  const resolution = resolve(combat, catalog);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'SeamBeamTarget').currentHealth < 1_000);
  assert.ok(resolution.state.dice.find((die) => die.typeId === 'SeamBeamLine').currentHealth < 1_000);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'SeamBeamInfiltrator').currentHealth, 1_000);
});

test('Card Swarm active unleashes one orbiting-card hit per stack', () => {
  const gambler = definition('Gambler', {
    attack: 10,
    health: 1_000,
    skills: [
      {
        type: 'Passive',
        title: 'Poker Face',
        description: '',
        modifiers: {
          hasCardOrbit: true,
          cardOrbitCount: 3,
          cardOrbitDamageRate: 1.5,
          criticalChanceIncrease: -1
        }
      },
      { type: 'Active', title: 'Card Swarm', description: '', manaNeeded: 2, modifiers: { unleashCardOrbit: true } }
    ]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const spare = definition('Spare', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([gambler], [target, spare]);
  const caster = combat.state.dice.find((die) => die.ownerId === 'player');
  caster.mana['Card Swarm:1'] = 2;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const after = resolution.state.dice.find((die) => die.typeId === 'Target');
  const spareAfter = resolution.state.dice.find((die) => die.typeId === 'Spare');

  assert.equal(after.currentHealth + spareAfter.currentHealth, 1_955, 'three cards at 150% of 10 attack land together');
  assert.ok(
    (after.currentHealth === 955 && spareAfter.currentHealth === 1_000)
    || (after.currentHealth === 1_000 && spareAfter.currentHealth === 955),
    'all cards stay locked to one target'
  );
  assert.equal(caster.mana['Card Swarm:1'], 0, 'the active spends its mana');
  assert.ok(resolution.events.some((event) => event.kind === 'skill' && event.text.includes('unleashes 3 orbiting cards')));
});

test('Card Swarm locks cards to one target and Rapid Fire adds a card hit', () => {
  const gambler = definition('RapidGambler', {
    attack: 10,
    health: 1_000,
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
          criticalChanceIncrease: -1
        }
      },
      { type: 'Active', title: 'Card Swarm', description: '', manaNeeded: 2, modifiers: { unleashCardOrbit: true } }
    ]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([gambler], [target]);
  combat.state.dice.find((die) => die.ownerId === 'player').mana['Card Swarm:1'] = 2;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Target').currentHealth, 940);
  assert.ok(resolution.events.some((event) => event.text.includes('unleashes 4 orbiting cards')));
});

test('Card Swarm heals with heal-on-attack and Rapid Fire', () => {
  const gambler = definition('HealingGambler', {
    attack: 10,
    health: 1_000,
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
  });
  const ally = definition('Wounded', { attack: 1, health: 860, range: 1 });
  const target = definition('Target', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([gambler, ally], [target]);
  const caster = combat.state.dice.find((die) => die.typeId === 'HealingGambler');
  const allyDie = combat.state.dice.find((die) => die.typeId === 'Wounded');
  caster.mana['Card Swarm:1'] = 2;
  allyDie.currentHealth = 800;
  allyDie.pips = 0;
  combat.state.dice.find((die) => die.typeId === 'Target').pips = 0;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Wounded').currentHealth, 860);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Target').currentHealth, 1_000);
  assert.ok(resolution.events.some((event) => event.kind === 'skill' && event.text.includes('mends')));
});

test('Scope shot replaces the basic attack only when the die carries a scope mark', () => {
  const sniper = definition('Sniper', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Marked In',
      description: '',
      modifiers: {
        hasScope: true,
        scopeChance: 1,
        scopeDamageMult: 10,
        criticalChanceIncrease: -1
      }
    }]
  });
  const marked = setup([sniper], [definition('Target', { attack: 1, health: 1_000 })]);
  marked.combat.state.dice.find((die) => die.ownerId === 'player').mana['scopeMarked'] = 1;
  const markedResolution = resolve(marked.combat, marked.catalog, { ...rules, turnLimit: 1 });
  assert.equal(markedResolution.state.dice.find((die) => die.typeId === 'Target').currentHealth, 900);
  assert.ok(markedResolution.events.some((event) => event.kind === 'attack' && event.text.includes('scope shot')));

  const unmarked = setup([sniper], [definition('Target', { attack: 1, health: 1_000 })]);
  const unmarkedResolution = resolve(unmarked.combat, unmarked.catalog, { ...rules, turnLimit: 1 });
  assert.equal(unmarkedResolution.state.dice.find((die) => die.typeId === 'Target').currentHealth, 990);
  assert.ok(!unmarkedResolution.events.some((event) => event.text.includes('scope shot')));
});

test('Scope keeps the basic damage pipeline bonuses on the server', () => {
  const sniper = definition('ScopeBonusSniper', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Marked In',
      description: '',
      modifiers: {
        hasScope: true,
        scopeChance: 1,
        scopeDamageMult: 10,
        lowHpThresholdRate: 0.75,
        lowHpDamageBonusRate: 0.5,
        numAttacksBoosted: 1,
        numAttacksDamageMult: 2,
        criticalChanceIncrease: -1
      }
    }]
  });
  const target = definition('WoundedTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([sniper], [target]);
  const sniperDie = combat.state.dice.find((die) => die.typeId === 'ScopeBonusSniper');
  const targetDie = combat.state.dice.find((die) => die.typeId === 'WoundedTarget');
  sniperDie.mana['scopeMarked'] = 1;
  sniperDie.mana['killDamageBonus'] = 5;
  sniperDie.boostedAttacks = 1;
  sniperDie.mana['boostedAttackMultiplier'] = 2;
  targetDie.currentHealth = 500;
  targetDie.pips = 0;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });

  assert.equal(resolution.state.dice.find((die) => die.typeId === 'WoundedTarget').currentHealth, 50);
  assert.equal(sniperDie.boostedAttacks, 0, 'the scope volley consumes one execution-rhythm boost');
});

test('a multi-projectile scope volley applies once and keeps proportional damage outside the scope multiplier', () => {
  const sniper = definition('ScopeVolleySniper', {
    attack: 7,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Marked In',
      description: '',
      modifiers: {
        hasScope: true,
        scopeChance: 1,
        scopeDamageMult: 1,
        projectileCount: 2,
        targetCurrentHpBonusRate: 0.1,
        criticalChanceIncrease: -1
      }
    }]
  });
  const target = definition('ScopeVolleyTarget', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([sniper], [target]);
  const sniperDie = combat.state.dice.find((die) => die.typeId === 'ScopeVolleySniper');
  const targetDie = combat.state.dice.find((die) => die.typeId === 'ScopeVolleyTarget');
  sniperDie.mana['scopeMarked'] = 1;
  targetDie.pips = 0;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });

  // Per shot: 7 attack + 100 current-HP bonus. Three shots: 321 total, not a single hit at 10x.
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'ScopeVolleyTarget').currentHealth, 679);
  const scopeEvent = resolution.events.find((event) => event.kind === 'attack' && event.text.includes('scope shots'));
  assert.ok(scopeEvent);
  assert.equal(scopeEvent.amount, 321);
});

test('Scope shots heal when heal-on-attack is active', () => {
  const healer = definition('ScopeHealer', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Marked In',
      description: '',
      modifiers: {
        hasScope: true,
        scopeChance: 1,
        scopeDamageMult: 10,
        healOnAttack: true,
        criticalChanceIncrease: -1
      }
    }]
  });
  const ally = definition('Wounded', { attack: 1, health: 1_000, range: 1 });
  const target = definition('Target', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([healer, ally], [target]);
  const healerDie = combat.state.dice.find((die) => die.typeId === 'ScopeHealer');
  const allyDie = combat.state.dice.find((die) => die.typeId === 'Wounded');
  healerDie.mana['scopeMarked'] = 1;
  allyDie.currentHealth = 900;
  allyDie.pips = 0;
  combat.state.dice.find((die) => die.typeId === 'Target').pips = 0;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Wounded').currentHealth, 1_000);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Target').currentHealth, 1_000);
  assert.ok(resolution.events.some((event) => event.kind === 'attack' && event.text.includes('mends') && event.text.includes('health')));
});

test('Scope shots override the basic target with the strongest foe', () => {
  const sniper = definition('Sniper', {
    attack: 10,
    health: 1_000,
    range: 6,
    skills: [{
      type: 'Passive',
      title: 'Marked In',
      description: '',
      modifiers: { hasScope: true, scopeChance: 1, scopeDamageMult: 10, rapidFireIncrease: 1, criticalChanceIncrease: -1 }
    }]
  });
  const weak = definition('Weak', { attack: 1, health: 500, range: 1 });
  const strong = definition('Strong', { attack: 1, health: 1_000, range: 1 });
  const { combat, catalog } = setup([sniper], [weak, strong]);
  const sniperDie = combat.state.dice.find((die) => die.typeId === 'Sniper');
  const weakDie = combat.state.dice.find((die) => die.typeId === 'Weak');
  const strongDie = combat.state.dice.find((die) => die.typeId === 'Strong');
  sniperDie.mana['scopeMarked'] = 1;
  weakDie.gridPosition = { row: 1, col: 3 };
  strongDie.gridPosition = { row: 0, col: 0 };
  weakDie.pips = 0;
  strongDie.pips = 0;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Strong').currentHealth, 800);
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Weak').currentHealth, 500);
});

test('Holy Sword replaces the basic attack with proportional damage', () => {
  const swordsman = definition('Swordsman', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Holy Sword',
      description: '',
      modifiers: {
        hasHolySword: true,
        holySwordChance: 1,
        holySwordProportionalAmount: 0.08,
        holySwordProportionalType: 'current',
        criticalChanceIncrease: -1
      }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([swordsman], [target]);

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const after = resolution.state.dice.find((die) => die.typeId === 'Target');

  assert.equal(after.currentHealth, 920);
  assert.ok(resolution.events.some((event) => event.kind === 'attack' && event.text.includes('Holy Sword')));
  assert.ok(!resolution.events.some((event) => event.kind === 'attack' && event.text.includes('Swordsman attacks')));
});

test('Holy Sword proportional damage cannot crit', () => {
  const swordsman = definition('CriticalSwordsman', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Holy Sword',
      description: '',
      modifiers: {
        hasHolySword: true,
        holySwordChance: 1,
        holySwordProportionalAmount: 0.08,
        holySwordProportionalType: 'current',
        criticalChanceIncrease: 1,
        criticalDamageIncrease: 1
      }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([swordsman], [target]);

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  assert.equal(resolution.state.dice.find((die) => die.typeId === 'Target').currentHealth, 920);
});

test('Holy Sword repeats per projectile and reduces boss damage', () => {
  const swordsman = definition('MultiSwordsman', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Holy Sword',
      description: '',
      modifiers: {
        hasHolySword: true,
        holySwordChance: 1,
        holySwordProportionalAmount: 0.08,
        holySwordProportionalType: 'current',
        rapidFireIncrease: 2,
        criticalChanceIncrease: -1
      }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const boss = definition('BossTarget', { attack: 1, health: 1_000, isBoss: true });
  const first = setup([swordsman], [target]);
  const firstResolution = resolve(first.combat, first.catalog, { ...rules, turnLimit: 1 });
  assert.equal(firstResolution.state.dice.find((die) => die.typeId === 'Target').currentHealth, 760);

  const bossSetup = setup([swordsman], [boss]);
  const bossResolution = resolve(bossSetup.combat, bossSetup.catalog, { ...rules, turnLimit: 1 });
  assert.equal(bossResolution.state.dice.find((die) => die.typeId === 'BossTarget').currentHealth, 940);
});

test('Holy Sword falls back to the basic attack when its chance does not proc', () => {
  const swordsman = definition('FallbackSwordsman', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Holy Sword',
      description: '',
      modifiers: {
        hasHolySword: true,
        holySwordChance: 0,
        holySwordProportionalAmount: 0.08,
        criticalChanceIncrease: -1
      }
    }]
  });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([swordsman], [target]);

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const after = resolution.state.dice.find((die) => die.typeId === 'Target');

  assert.equal(after.currentHealth, 990);
  assert.ok(!resolution.events.some((event) => event.text.includes('Holy Sword')));
});

test('Holy Sword heals the injured ally when heal-on-attack is active', () => {
  const swordsman = definition('HealingSwordsman', {
    attack: 10,
    health: 1_000,
    skills: [{
      type: 'Passive',
      title: 'Holy Sword',
      description: '',
      modifiers: {
        hasHolySword: true,
        holySwordChance: 1,
        holySwordProportionalAmount: 0.08,
        holySwordProportionalType: 'max',
        healOnAttack: true,
        criticalChanceIncrease: -1
      }
    }]
  });
  const ally = definition('Wounded', { attack: 1, health: 1_000 });
  const target = definition('Target', { attack: 1, health: 1_000 });
  const { combat, catalog } = setup([swordsman, ally], [target]);
  combat.state.dice.find((die) => die.typeId === 'Wounded').currentHealth = 420;
  const enemy = combat.state.dice.find((die) => die.typeId === 'Target');
  enemy.pips = 0;

  const resolution = resolve(combat, catalog, { ...rules, turnLimit: 1 });
  const healed = resolution.state.dice.find((die) => die.typeId === 'Wounded');

  assert.equal(healed.currentHealth, 500, 'the 8% max-health heal fills exactly the missing 80 health');
  assert.ok(resolution.events.some((event) => event.kind === 'attack' && event.text.includes('with a Holy Sword')));
});
