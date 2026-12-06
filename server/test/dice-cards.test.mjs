import assert from 'node:assert/strict';
import test from 'node:test';
import { ArenaRoom } from '../dist/arena-room.js';
import { diceCatalog } from '../dist/combat/catalog.js';
import {
  DICE_CARD_OFFER_TURNS,
  DICE_CARD_RARITY_FALLBACKS,
  DICE_CARD_VALUES,
  applyDiceCardToState,
  canOfferDiceCards,
  getDiceCardFireSupportBonus,
  getDiceCardFountainRate,
  getDiceCardGiantHunterBonus,
  getDiceCardManaPotionGain,
  getDiceCardOffenseMultiplier,
  getDiceCardRarityRoll,
  getDiceCardReduction,
  getDiceCardTypeUpgradeRate,
  getDiceCardMagnitude,
  rollDiceCards
} from '../dist/combat/dice-cards.js';
import { CLASSIC_GAMEMODE, isClassicGamemode } from '../dist/combat/gamemodes/Classic.js';
import { COMBANITY_GAMEMODE } from '../dist/combat/gamemodes/Combanity.js';
import { DICECARD_GAMEMODE, isDiceCardGamemode } from '../dist/combat/gamemodes/DiceCard.js';
import { DUALITY_GAMEMODE, isDualityGamemode } from '../dist/combat/gamemodes/Duality.js';
import { NECROMANCY_GAMEMODE, isNecromancyGamemode } from '../dist/combat/gamemodes/Necromancy.js';
import { createCombatSetup, resolveCombat, rollPips } from '../dist/combat/engine.js';
import { TOPICS, encodeJson } from '../dist/protocol.js';
import { PVP_RANDOM_MODIFIERS } from '../dist/pvp-rules.js';

const loadout = ['Fire', 'Ice', 'Poison', 'Electric', 'Wind'].map((typeId) => ({
  typeId,
  classLevel: 5,
  talentIndex: null
}));
const rules = { useLevelling: true, turnLimit: 10, randomMode: true, randomModifier: 'DiceCard' };
const seed = 'dice-card-test-seed';
const getDefinition = (typeId) => diceCatalog.get(typeId);
const makeCard = (kind, rarity = 'Gold', typeId) => ({
  key: `${typeId ?? kind}:${rarity}`,
  title: typeId ? `${typeId} Upgrade` : kind,
  rarity,
  kind,
  ...(typeId ? { typeId } : {})
});

function makeSetup() {
  const setup = createCombatSetup(loadout, loadout, diceCatalog, rules);
  rollPips(setup.state, seed, 1);
  return setup;
}

const roomOptions = {
  maxActors: 16,
  maxQueue: 8,
  maxLobbies: 8,
  maxMatches: 8,
  queueTtlMs: 60_000,
  lobbyTtlMs: 60_000,
  matchTtlMs: 60_000,
  reconnectGraceMs: 25,
  actionLimit: 100,
  actionWindowMs: 60_000,
  lobbyJoinLimit: 100,
  lobbyJoinWindowMs: 60_000
};

function makeRoom() {
  const logger = { info() {}, debug() {}, warning() {}, error() {} };
  const manager = { logging: { getLogger: () => logger } };
  const transport = { send() {}, kick() {} };
  const room = new ArenaRoom('arena', manager, transport);
  room.configure(roomOptions);
  return room;
}

function actorData(playerId, playerName = 'Player') {
  return { playerId, playerName, ticketId: `ticket-${playerId}` };
}

function makeCapturedRoom() {
  const sent = [];
  const logger = { info() {}, debug() {}, warning() {}, error() {} };
  const manager = { logging: { getLogger: () => logger } };
  const transport = {
    send(actorId, topic, payload) {
      sent.push({ actorId, topic, payload: JSON.parse(new TextDecoder().decode(payload)) });
    },
    kick() {}
  };
  const room = new ArenaRoom('arena', manager, transport);
  room.configure({ ...roomOptions, maxActorsPerAddress: 8 });
  return { room, sent };
}

function diceCardJoinRequest() {
  return encodeJson({
    mode: 'matchmaking',
    ruleset: 'classic',
    rules: {
      useLevelling: false,
      turnLimit: 10,
      randomMode: true,
      randomizeLoadout: false
    },
    loadout
  });
}

function queuePlayers(room, request, first = 'player-1', second = 'player-2') {
  room.handleJoin('actor-1', actorData(first, 'One'));
  room.handleMessage('actor-1', TOPICS.matchmakingJoin, request);
  room.handleJoin('actor-2', actorData(second, 'Two'));
  room.handleMessage('actor-2', TOPICS.matchmakingJoin, request);
  return room.sessions.get(first).matchId;
}

function submitBoard(room, actorId, playerId, requestId, diceCardKey) {
  const session = room.sessions.get(playerId);
  const match = room.matches.get(session.matchId);
  const selfIndex = match.players.findIndex((player) => player.playerId === playerId);
  const owner = selfIndex === 0 ? 'player' : 'enemy';
  const dice = match.setup.state.dice.filter((die) => die.ownerId === owner && !die.isDestroyed);
  const payload = {
    turn: match.setup.state.turn,
    requestId,
    ...(diceCardKey ? { diceCardKey } : {}),
    dice: dice.map((die, index) => ({
      ownerId: 'player',
      instanceId: die.instanceId,
      typeId: die.typeId,
      gridPosition: { row: index, col: 4 }
    }))
  };
  room.handleMessage(actorId, TOPICS.turnSync, encodeJson(payload));
  return payload;
}

function latestTurn(sent, actorId) {
  return [...sent].reverse().find((entry) => entry.actorId === actorId && entry.topic === TOPICS.turnState)?.payload;
}

test('server gamemode identity helpers are exact', () => {
  assert.equal(CLASSIC_GAMEMODE, 'Classic');
  assert.equal(DUALITY_GAMEMODE, 'Duality');
  assert.equal(NECROMANCY_GAMEMODE, 'Necromancy');
  assert.equal(DICECARD_GAMEMODE, 'DiceCard');
  assert.equal(isClassicGamemode(CLASSIC_GAMEMODE), true);
  assert.equal(isDualityGamemode(DUALITY_GAMEMODE), true);
  assert.equal(isNecromancyGamemode(NECROMANCY_GAMEMODE), true);
  assert.equal(isDiceCardGamemode(DICECARD_GAMEMODE), true);
  assert.equal(isClassicGamemode(COMBANITY_GAMEMODE), false);
  assert.equal(isDualityGamemode(null), false);
  assert.equal(isNecromancyGamemode(undefined), false);
  assert.equal(isDiceCardGamemode('Classic'), false);
});

test('Dice Card values and offer turns match the PvE rules', () => {
  assert.deepEqual(DICE_CARD_OFFER_TURNS, [2, 4, 6, 8, 10]);
  assert.deepEqual(DICE_CARD_VALUES.typeUpgradeRate, [0, 0.5, 0.75, 1]);
  assert.deepEqual(DICE_CARD_VALUES.fountainHealRate, [0, 0.1, 0.15, 0.2]);
  assert.deepEqual(DICE_CARD_VALUES.manaPotionGain, [0, 1, 2, 3]);
  assert.deepEqual(DICE_CARD_VALUES.spotlightRate, [0, 0.2, 0.3, 0.4]);
  assert.deepEqual(DICE_CARD_VALUES.giantHunterRate, [0, 0.01, 0.02, 0.03]);
  assert.deepEqual(DICE_CARD_VALUES.investmentDamage, [0, 0.2, 0.3, 0.4]);
  assert.deepEqual(DICE_CARD_VALUES.investmentReduction, [0, 0.1, 0.15, 0.2]);
  assert.deepEqual(DICE_CARD_VALUES.crowdDamage, [0, 0.2, 0.3, 0.4]);
  assert.deepEqual(DICE_CARD_VALUES.crowdReduction, [0, 0.1, 0.15, 0.2]);
  assert.deepEqual(DICE_CARD_VALUES.fireSupportAttacks, [0, 1, 2, 3]);
  assert.deepEqual(DICE_CARD_VALUES.vanguardReduction, [0, 0.2, 0.3, 0.4]);
  assert.deepEqual(DICE_CARD_VALUES.centrelineDamage, [0, 0.2, 0.4, 0.6]);
  assert.deepEqual(DICE_CARD_VALUES.straightFaceRate, [0, 0.2, 0.3, 0.4]);
  assert.deepEqual(DICE_CARD_VALUES.royalObedienceRate, [0, 0.3, 0.45, 0.6]);
  assert.deepEqual(DICE_CARD_RARITY_FALLBACKS, {
    Bronze: ['Bronze', 'Silver', 'Gold'],
    Silver: ['Silver', 'Bronze', 'Gold'],
    Gold: ['Gold', 'Silver', 'Bronze']
  });
  assert.equal(canOfferDiceCards(2, 0), true);
  assert.equal(canOfferDiceCards(2, 1), false);
  assert.equal(canOfferDiceCards(4, 1), true);
  assert.equal(canOfferDiceCards(10, 4), true);
  assert.equal(canOfferDiceCards(12, 5), false);
});

test('Dice Card rarity rolls and magnitudes use the PvE thresholds', () => {
  assert.equal(getDiceCardRarityRoll(() => 0), 'Bronze');
  assert.equal(getDiceCardRarityRoll(() => 0.599), 'Bronze');
  assert.equal(getDiceCardRarityRoll(() => 0.6), 'Silver');
  assert.equal(getDiceCardRarityRoll(() => 0.899), 'Silver');
  assert.equal(getDiceCardRarityRoll(() => 0.9), 'Gold');
  assert.equal(getDiceCardMagnitude('Bronze'), 1);
  assert.equal(getDiceCardMagnitude('Silver'), 2);
  assert.equal(getDiceCardMagnitude('Gold'), 3);
});

test('Dice Card draft pools are unique and include eligible type upgrades', () => {
  const setup = makeSetup();
  const cards = rollDiceCards(12, 'Bronze', 'player', setup.state.dice, getDefinition, new Set(), () => 0.999);
  assert.equal(cards.length, 12);
  assert.equal(new Set(cards.map((card) => card.key)).size, cards.length);
  assert.ok(cards.every((card) => card.rarity === 'Bronze' || card.rarity === 'Silver' || card.rarity === 'Gold'));
  assert.ok(cards.some((card) => card.kind === 'Type Upgrade' && card.typeId === 'Fire'));

  const excluded = new Set(cards.map((card) => card.key));
  const fallback = rollDiceCards(3, 'Bronze', 'player', setup.state.dice, getDefinition, excluded, () => 0);
  assert.ok(fallback.every((card) => !excluded.has(card.key)));
});

test('Type Upgrade and Straight Face rebuild max health like PvE', () => {
  const setup = makeSetup();
  const fire = setup.state.dice.find((die) => die.ownerId === 'player' && die.typeId === 'Fire');
  const ice = setup.state.dice.find((die) => die.ownerId === 'player' && die.typeId === 'Ice');
  assert.ok(fire);
  assert.ok(ice);
  const fireHealth = fire.maxHealth;
  const iceHealth = ice.maxHealth;

  applyDiceCardToState(setup.state, setup.definitions, 'player', makeCard('Type Upgrade', 'Gold', 'Fire'));
  assert.equal(fire.maxHealth, Math.floor(fireHealth * 2));
  assert.equal(fire.currentHealth, fireHealth + (fire.maxHealth - fireHealth));
  assert.equal(ice.maxHealth, iceHealth);

  applyDiceCardToState(setup.state, setup.definitions, 'player', makeCard('Straight Face', 'Gold'));
  const iceDefinition = setup.definitions.get(ice.instanceId);
  const belowLegendary = !['Legendary', 'Mythic'].includes(iceDefinition?.rarity ?? '');
  assert.equal(ice.maxHealth, belowLegendary ? Math.floor(iceHealth * 1.4) : iceHealth);
});

test('Dice Card combat stats apply offense, reduction, support, and Giant Hunter', () => {
  const setup = makeSetup();
  const die = setup.state.dice.find((candidate) => candidate.ownerId === 'player');
  assert.ok(die);
  const definition = setup.definitions.get(die.instanceId);
  die.pips = 3;
  die.gridPosition = { row: 0, col: 0 };
  applyDiceCardToState(setup.state, setup.definitions, 'player', makeCard('Spotlight', 'Gold'));
  applyDiceCardToState(setup.state, setup.definitions, 'player', makeCard('Fire Support', 'Gold'));
  applyDiceCardToState(setup.state, setup.definitions, 'player', makeCard('Vanguard', 'Gold'));
  applyDiceCardToState(setup.state, setup.definitions, 'player', makeCard('Giant Hunter', 'Gold'));
  applyDiceCardToState(setup.state, setup.definitions, 'player', makeCard('Mana Potion', 'Gold'));
  applyDiceCardToState(setup.state, setup.definitions, 'player', makeCard('Fountain of Love', 'Gold'));

  assert.ok(Math.abs(getDiceCardOffenseMultiplier(setup.state, die, definition) - 1.4) < 0.0001);
  assert.ok(Math.abs(getDiceCardReduction(setup.state, die) - 0.4) < 0.0001);
  assert.equal(getDiceCardFireSupportBonus(setup.state, die), 3);
  assert.equal(getDiceCardManaPotionGain(setup.state, 'player'), 3);
  assert.ok(Math.abs(getDiceCardFountainRate(setup.state, 'player') - 0.2) < 0.0001);
  assert.equal(getDiceCardGiantHunterBonus(setup.state, 'player', 1000, 1), 30);
  assert.equal(getDiceCardGiantHunterBonus(setup.state, 'player', 1000, 0.25), 7);
  assert.equal(getDiceCardTypeUpgradeRate(setup.state, die), 0);

  const vanguardDie = { ...die, gridPosition: { row: 0, col: 4 } };
  assert.ok(Math.abs(getDiceCardReduction(setup.state, vanguardDie) - 0.64) < 0.0001);
});

function makeCardCombatSetup(card, pips = 1) {
  const playerDefinition = {
    typeId: 'CardAttacker',
    title: 'CardAttacker',
    attack: 10,
    health: 100,
    range: 6,
    targetingMode: 'Nearest',
    rarity: 'Common',
    skills: [],
    accent: '#ffffff'
  };
  const enemyDefinition = {
    typeId: 'CardTarget',
    title: 'CardTarget',
    attack: 1,
    health: 1_000,
    range: 6,
    targetingMode: 'Nearest',
    rarity: 'Common',
    skills: [],
    accent: '#ffffff'
  };
  const definitions = new Map([
    [playerDefinition.typeId, playerDefinition],
    [enemyDefinition.typeId, enemyDefinition]
  ]);
  const catalog = { get: (typeId) => definitions.get(typeId) };
  const setup = createCombatSetup(
    [{ typeId: playerDefinition.typeId, classLevel: 1, talentIndex: null }],
    [{ typeId: enemyDefinition.typeId, classLevel: 1, talentIndex: null }],
    catalog,
    { ...rules, randomMode: false }
  );
  const player = setup.state.dice.find((die) => die.ownerId === 'player');
  const enemy = setup.state.dice.find((die) => die.ownerId === 'enemy');
  player.zone = 'board';
  player.gridPosition = { row: 0, col: 0 };
  player.pips = pips;
  enemy.zone = 'board';
  enemy.gridPosition = { row: 0, col: 0 };
  enemy.pips = 1;
  if (card) applyDiceCardToState(setup.state, setup.definitions, 'player', card);
  return { setup, catalog, player, enemy };
}

test('PvP combat applies Fire Support attacks and Fountain of Love healing', () => {
  const { setup, catalog, player } = makeCardCombatSetup(makeCard('Fire Support', 'Gold'));
  applyDiceCardToState(setup.state, setup.definitions, 'player', makeCard('Fountain of Love', 'Gold'));
  player.currentHealth = 50;

  const resolution = resolveCombat(setup.state, setup.definitions, { ...rules, randomMode: false }, seed, catalog);
  const playerAttacks = resolution.events.filter((event) => event.kind === 'attack' && event.ownerId === 'player');
  assert.equal(playerAttacks.length, 4);
  assert.ok(resolution.events.some((event) => event.kind === 'heal' && event.text.includes('Fountain of Love')));
  assert.equal(resolution.state.dice.find((die) => die.ownerId === 'player').currentHealth, 69);
});

test('PvP combat applies Spotlight damage to the next attack', () => {
  const { setup, catalog } = makeCardCombatSetup(makeCard('Spotlight', 'Gold'), 3);
  const resolution = resolveCombat(setup.state, setup.definitions, { ...rules, randomMode: false }, seed, catalog);
  const playerAttacks = resolution.events.filter((event) => event.kind === 'attack' && event.ownerId === 'player');
  assert.equal(playerAttacks.length, 3);
  assert.ok(playerAttacks.every((event) => event.amount >= 14));
});

test('PvP draft generation and picks use the authoritative card state', () => {
  const room = makeRoom();
  const setup = makeSetup();
  setup.state.turn = 2;
  const match = {
    id: 'm_card_test',
    players: [
      { playerId: 'p1', actorId: 'a1', name: 'One', loadout, rules },
      { playerId: 'p2', actorId: 'a2', name: 'Two', loadout, rules }
    ],
    rules,
    phase: 'placement',
    setup,
    diceCards: setup.state.diceCards,
    diceCardPicksUsed: 0,
    diceCardOffer: null,
    diceCardPicks: {},
    record: []
  };

  room.maybeOfferDiceCards(match);
  assert.ok(match.diceCardOffer);
  assert.equal(match.diceCardOffer.player.length, 3);
  assert.equal(match.diceCardOffer.enemy.length, 3);
  assert.equal(match.diceCardPicksUsed, 0);

  const selected = match.diceCardOffer.player[1];
  match.diceCardPicks.player = selected.key;
  room.applyDiceCardPicks(match);

  assert.equal(match.diceCardPicksUsed, 1);
  assert.equal(match.diceCardOffer, null);
  assert.equal(match.setup.state.diceCards.player.length, 1);
  assert.equal(match.setup.state.diceCards.enemy.length, 1);
  assert.equal(match.setup.state.diceCards.player[0].key, selected.key);
  assert.ok(match.record.some((line) => line.includes('picked')));
  room.handleDestroy();
});

test('PvP Dice Card draft runs end-to-end through matchmaking and turn sync', () => {
  const originalModifiers = [...PVP_RANDOM_MODIFIERS];
  PVP_RANDOM_MODIFIERS.splice(0, PVP_RANDOM_MODIFIERS.length, DICECARD_GAMEMODE);
  const { room, sent } = makeCapturedRoom();

  try {
    const matchId = queuePlayers(room, diceCardJoinRequest());
    assert.ok(matchId);
    const match = room.matches.get(matchId);
    assert.ok(match);
    assert.equal(match.rules.randomMode, true);
    assert.equal(match.rules.randomModifier, DICECARD_GAMEMODE);

    submitBoard(room, 'actor-1', 'player-1', 'request-turn-1-one');
    submitBoard(room, 'actor-2', 'player-2', 'request-turn-1-two');

    const firstDraft = latestTurn(sent, 'actor-1');
    const secondDraft = latestTurn(sent, 'actor-2');
    assert.equal(firstDraft.status, 'resolved');
    assert.equal(firstDraft.turn, 2);
    assert.equal(firstDraft.presentation?.version, 1);
    assert.equal(firstDraft.presentation?.turn, 1);
    assert.ok(firstDraft.presentation?.startState?.dice?.length > 0);
    assert.equal(firstDraft.presentation?.beats[0]?.id, '1:1');
    assert.ok(firstDraft.presentation?.beats.some((beat) => beat.kind === 'round'));
    assert.ok(Array.isArray(firstDraft.events));
    assert.equal(firstDraft.diceCardPicksUsed, 0);
    assert.equal(firstDraft.diceCardOffer.length, 3);
    assert.equal(secondDraft.diceCardOffer.length, 3);

    const playerCard = firstDraft.diceCardOffer[0];
    const enemyCard = secondDraft.diceCardOffer[2];
    assert.ok(playerCard);
    assert.ok(enemyCard);

    submitBoard(room, 'actor-1', 'player-1', 'request-turn-2-one', playerCard.key);
    assert.equal(match.diceCardPicks.player, playerCard.key);
    assert.equal(match.diceCardPicksUsed, 0);

    submitBoard(room, 'actor-2', 'player-2', 'request-turn-2-two', enemyCard.key);
    assert.equal(match.diceCardPicksUsed, 1);
    assert.equal(match.diceCardOffer, null);
    assert.deepEqual(match.diceCardPicks, {});
    assert.deepEqual(match.setup.state.diceCards.player.map((card) => card.key), [playerCard.key]);
    assert.deepEqual(match.setup.state.diceCards.enemy.map((card) => card.key), [enemyCard.key]);

    const nextTurn = latestTurn(sent, 'actor-1');
    assert.equal(nextTurn.status, 'resolved');
    assert.equal(nextTurn.phase, 'placement');
    assert.equal(nextTurn.turn, 3);
    assert.equal(nextTurn.diceCardPicksUsed, 1);
    assert.equal(nextTurn.diceCardOffer, undefined);
  } finally {
    room.handleDestroy();
    PVP_RANDOM_MODIFIERS.splice(0, PVP_RANDOM_MODIFIERS.length, ...originalModifiers);
  }
});
