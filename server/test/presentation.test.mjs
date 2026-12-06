import assert from 'node:assert/strict';
import test from 'node:test';
import { createCombatSetup, resolveCombat } from '../dist/combat/engine.js';
import { buildCombatPresentation } from '../dist/combat/presentation.js';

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

function setup(playerDefinitions, enemyDefinitions) {
  const definitions = new Map([...playerDefinitions, ...enemyDefinitions].map((entry) => [entry.typeId, entry]));
  const catalog = { get: (typeId) => definitions.get(typeId) };
  const combat = createCombatSetup(
    playerDefinitions.map((entry) => ({ typeId: entry.typeId, classLevel: 1, talentIndex: null })),
    enemyDefinitions.map((entry) => ({ typeId: entry.typeId, classLevel: 1, talentIndex: null })),
    catalog,
    rules
  );
  const playerDice = combat.state.dice.filter((die) => die.ownerId === 'player');
  const enemyDice = combat.state.dice.filter((die) => die.ownerId === 'enemy');
  playerDice.forEach((die) => {
    die.pips = 1;
    die.zone = 'board';
    die.gridPosition = { row: 1, col: 4 };
  });
  enemyDice.forEach((die) => {
    die.pips = 1;
    die.zone = 'board';
    die.gridPosition = { row: 1, col: 0 };
  });
  return { combat, catalog };
}

test('PvP presentation projects stable beat IDs, snapshots, and viewer mirroring', () => {
  const attacker = definition('Striker', { attack: 500 });
  const target = definition('Target', { attack: 1 });
  const { combat, catalog } = setup([attacker], [target]);
  const before = JSON.parse(JSON.stringify(combat.state));
  const resolution = resolveCombat(combat.state, combat.definitions, rules, 'presentation-seed', catalog);
  const presentation = buildCombatPresentation(
    'match-1',
    before.turn,
    'player',
    resolution.events,
    before,
    resolution.state,
    combat.definitions,
    catalog
  );

  assert.equal(presentation.version, 1);
  assert.equal(presentation.matchId, 'match-1');
  assert.equal(presentation.turn, before.turn);
  assert.equal(presentation.beats.length, resolution.events.length);
  assert.ok(presentation.totalDurationMs > 0);
  assert.equal(presentation.startState.dice.length, 2);
  assert.equal(presentation.startState.dice.find((die) => die.ownerId === 'enemy')?.currentHealth, 100);
  presentation.beats.forEach((beat, index) => {
    assert.equal(beat.sequence, index + 1);
    assert.equal(beat.id, `${presentation.turn}:${index + 1}`);
  });

  const round = presentation.beats.find((beat) => beat.kind === 'round');
  assert.ok(round);
  assert.equal(round.motion, 'none');

  const attack = presentation.beats.find((beat) => beat.kind === 'attack');
  assert.ok(attack);
  assert.equal(attack.actor?.side, 'self');
  assert.equal(attack.target?.side, 'opponent');
  assert.equal(attack.actor?.gridPosition?.col, 4);
  assert.equal(attack.target?.gridPosition?.col, 0);

  const damage = presentation.beats.find((beat) => beat.kind === 'damage');
  assert.ok(damage);
  assert.equal(damage.before?.hp, 100);
  assert.equal(damage.after?.hp, 0);
  assert.equal(damage.after?.isDestroyed, true);
  assert.equal(damage.after?.zone, 'eliminated');

  const defeat = presentation.beats.find((beat) => beat.kind === 'defeat');
  assert.ok(defeat);
  assert.equal(defeat.target?.instanceId, damage.target?.instanceId);

  const mirrored = buildCombatPresentation(
    'match-1',
    before.turn,
    'enemy',
    resolution.events,
    before,
    resolution.state,
    combat.definitions,
    catalog
  );
  const mirroredAttack = mirrored.beats.find((beat) => beat.kind === 'attack');
  assert.equal(mirroredAttack.actor?.side, 'opponent');
  assert.equal(mirroredAttack.actor?.gridPosition?.col, 0);
  assert.equal(mirroredAttack.target?.side, 'self');
  assert.equal(mirroredAttack.target?.gridPosition?.col, 4);
});

test('PvP presentation restores a revived die at its board position', () => {
  const attacker = definition('Striker', { attack: 500 });
  const reviver = definition('Reviver', {
    attack: 1,
    skills: [{
      type: 'OnDeath',
      title: 'Revive',
      description: '',
      modifiers: { hasRevive: true, reviveChance: 1, reviveHealth: 0.5 }
    }]
  });
  const { combat, catalog } = setup([attacker], [reviver]);
  const before = JSON.parse(JSON.stringify(combat.state));
  const resolution = resolveCombat(combat.state, combat.definitions, rules, 'presentation-revive-seed', catalog);
  const presentation = buildCombatPresentation(
    'match-3',
    before.turn,
    'player',
    resolution.events,
    before,
    resolution.state,
    combat.definitions,
    catalog
  );
  const revive = presentation.beats.find((beat) => beat.kind === 'revive');
  assert.ok(revive);
  assert.equal(revive.target?.gridPosition?.col, 0);
  assert.equal(revive.after?.hp, 50);
  assert.equal(revive.after?.isDestroyed, false);
  assert.equal(revive.after?.zone, 'board');
});

test('PvP presentation carries shield absorption into the damage snapshot', () => {
  const attacker = definition('Striker', { attack: 50 });
  const shielded = definition('Shielded', { attack: 1 });
  const { combat, catalog } = setup([attacker], [shielded]);
  const target = combat.state.dice.find((die) => die.ownerId === 'enemy');
  target.shieldHp = 100;
  target.shieldTurns = 2;
  const before = JSON.parse(JSON.stringify(combat.state));
  const resolution = resolveCombat(combat.state, combat.definitions, rules, 'presentation-shield-seed', catalog);
  const presentation = buildCombatPresentation(
    'match-2',
    before.turn,
    'player',
    resolution.events,
    before,
    resolution.state,
    combat.definitions,
    catalog
  );
  const damage = presentation.beats.find((beat) => beat.kind === 'damage' && beat.amount === 0);
  assert.ok(damage);
  assert.equal(damage.absorbed, 50);
  assert.equal(damage.before?.hp, 100);
  assert.equal(damage.after?.hp, 100);
  assert.equal(damage.before?.shield, 100);
  assert.equal(damage.after?.shield, 50);
  const startTarget = presentation.startState.dice.find((entry) => entry.instanceId === target.instanceId);
  assert.equal(startTarget?.shieldHp, 100);
  assert.equal(startTarget?.shieldTurns, 2);
});
