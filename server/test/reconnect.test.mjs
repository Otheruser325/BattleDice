import assert from 'node:assert/strict';
import test from 'node:test';
import { ArenaRoom } from '../dist/arena-room.js';
import { TOPICS, encodeJson } from '../dist/protocol.js';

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

function makeRoom(reconnectGraceMs = roomOptions.reconnectGraceMs) {
  const logger = {
    info() {},
    debug() {},
    warning() {},
    error() {}
  };
  const manager = {
    logging: {
      getLogger: () => logger
    }
  };
  const transport = {
    send() {},
    kick() {}
  };
  const room = new ArenaRoom('arena', manager, transport);
  room.configure({ ...roomOptions, reconnectGraceMs });
  return room;
}

function actorData(playerId, playerName = 'Player') {
  return {
    playerId,
    playerName,
    ticketId: `ticket-${playerId}`
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const loadout = ['Fire', 'Ice', 'Poison', 'Electric', 'Wind'].map((typeId) => ({
  typeId,
  classLevel: 5,
  talentIndex: null
}));

function joinRequest(mode = 'matchmaking', trophies = 0) {
  return encodeJson({
    mode,
    ...(mode === 'multiplayer' ? { lobbyAction: 'create' } : {}),
    ruleset: 'classic',
    trophies,
    rules: {
      useLevelling: false,
      turnLimit: 10,
      randomMode: false,
      randomizeLoadout: false
    },
    loadout
  });
}

function makeCapturedRoom(overrides = {}) {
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
  room.configure({ ...roomOptions, maxActorsPerAddress: 8, ...overrides });
  return { room, sent };
}

function queuePlayers(room, first = 'player-1', second = 'player-2') {
  room.handleJoin('actor-1', actorData(first, 'One'));
  room.handleMessage('actor-1', TOPICS.matchmakingJoin, joinRequest());
  room.handleJoin('actor-2', actorData(second, 'Two'));
  room.handleMessage('actor-2', TOPICS.matchmakingJoin, joinRequest());
  return room.sessions.get(first).matchId;
}

function submitBoard(room, actorId, playerId, requestId) {
  const session = room.sessions.get(playerId);
  const match = room.matches.get(session.matchId);
  const selfIndex = match.players.findIndex((player) => player.playerId === playerId);
  const owner = selfIndex === 0 ? 'player' : 'enemy';
  const dice = match.setup.state.dice.filter((die) => die.ownerId === owner && !die.isDestroyed);
  const payload = {
    turn: match.setup.state.turn,
    requestId,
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

test('matched setup carries each opponent\'s trophy count', () => {
  const { room, sent } = makeCapturedRoom();
  room.handleJoin('actor-1', actorData('player-1', 'One'));
  room.handleMessage('actor-1', TOPICS.matchmakingJoin, joinRequest('matchmaking', 120));
  room.handleJoin('actor-2', actorData('player-2', 'Two'));
  room.handleMessage('actor-2', TOPICS.matchmakingJoin, joinRequest('matchmaking', 340));

  const firstSetup = [...sent].reverse().find((entry) => (
    entry.actorId === 'actor-1'
    && entry.payload?.status === 'matched'
  ))?.payload?.match;
  const secondSetup = [...sent].reverse().find((entry) => (
    entry.actorId === 'actor-2'
    && entry.payload?.status === 'matched'
  ))?.payload?.match;
  assert.equal(firstSetup?.opponentTrophies, 340);
  assert.equal(secondSetup?.opponentTrophies, 120);
  room.handleDestroy();
});

test('an exhausted partial board is accepted and keeps the omitted die in hand', () => {
  const { room, sent } = makeCapturedRoom();
  const matchId = queuePlayers(room);
  const match = room.matches.get(matchId);
  assert.ok(match);
  const playerDice = match.setup.state.dice.filter((die) => die.ownerId === 'player' && !die.isDestroyed);
  const submitted = playerDice.slice(0, 4);
  const submittedCells = new Set(submitted.map((die, index) => `${index}:0`));
  match.setup.state.gridLocks = { player: {}, enemy: {} };
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      if (!submittedCells.has(`${row}:${col}`)) match.setup.state.gridLocks.player[`${row}:${col}`] = 1;
    }
  }
  const payload = {
    turn: match.setup.state.turn,
    requestId: 'partial-board-1',
    dice: submitted.map((die, index) => ({
      ownerId: 'player',
      instanceId: die.instanceId,
      typeId: die.typeId,
      gridPosition: { row: index, col: 0 }
    }))
  };

  room.handleMessage('actor-1', TOPICS.turnSync, encodeJson(payload));
  const response = latestTurn(sent, 'actor-1');
  assert.equal(response.accepted, true);
  assert.equal(response.status, 'waiting');
  assert.ok(match.ready.has('player-1'));
  assert.ok(submitted.every((die) => die.zone === 'board'));
  assert.equal(playerDice[4].zone, 'hand', 'the omitted die has no legal cell and remains in hand');
  room.handleDestroy();
});

test('a queue cancel is not blocked by the multiplayer action limit', () => {
  const { room, sent } = makeCapturedRoom({ actionLimit: 1, actionWindowMs: 60_000 });
  room.handleJoin('actor-1', actorData('player-1', 'One'));
  room.handleMessage('actor-1', TOPICS.matchmakingJoin, joinRequest());
  assert.ok(room.queue.some((entry) => entry.profile.playerId === 'player-1'));

  room.handleMessage('actor-1', TOPICS.matchmakingCancel, encodeJson({}));
  assert.equal(room.queue.some((entry) => entry.profile.playerId === 'player-1'), false);
  const idle = [...sent].reverse().find((entry) => entry.actorId === 'actor-1' && entry.topic === TOPICS.matchmakingState)?.payload;
  assert.equal(idle.status, 'idle');
  room.handleDestroy();
});

test('a resolution failure completes the match instead of leaving it stuck', () => {
  const { room, sent } = makeCapturedRoom();
  const matchId = queuePlayers(room);
  const match = room.matches.get(matchId);
  assert.ok(match);
  room.resolveMatchInternal = () => {
    throw new Error('synthetic resolution failure');
  };

  room.resolveMatch(match, false);
  assert.equal(match.phase, 'complete');
  assert.equal(match.result, 'draw');
  const result = latestTurn(sent, 'actor-1');
  assert.equal(result.status, 'resolved');
  assert.equal(result.result, 'draw');
  room.handleDestroy();
});

test('reconnect restores readiness while both players can still submit', () => {
  const { room, sent } = makeCapturedRoom();
  const matchId = queuePlayers(room);
  assert.ok(matchId);

  const firstRequest = submitBoard(room, 'actor-1', 'player-1', 'request-one-1');
  const firstWaiting = latestTurn(sent, 'actor-2');
  assert.equal(firstWaiting.status, 'waiting');
  assert.equal(firstWaiting.selfReady, false, 'the waiting opponent event must not mark the recipient ready');

  room.handleLeave('actor-2');
  room.handleJoin('actor-3', actorData('player-2', 'Two'));
  const opponentResume = latestTurn(sent, 'actor-3');
  // Resume uses the state topic, not the turn topic.
  const opponentSetup = [...sent].reverse().find((entry) => entry.actorId === 'actor-3' && entry.topic === TOPICS.multiplayerState)?.payload;
  assert.equal(opponentSetup?.status, 'matched');
  assert.equal(opponentSetup?.match?.selfReady, false, 'reconnect must not inherit the other player readiness');
  assert.equal(opponentResume, undefined);

  room.handleLeave('actor-1');
  room.handleJoin('actor-4', actorData('player-1', 'One'));
  const ownSetup = [...sent].reverse().find((entry) => entry.actorId === 'actor-4' && entry.topic === TOPICS.multiplayerState)?.payload;
  assert.equal(ownSetup?.status, 'matched');
  assert.equal(ownSetup?.match?.selfReady, true, 'reconnect must restore the local submitted state');

  submitBoard(room, 'actor-3', 'player-2', 'request-two-1');
  const firstResolved = latestTurn(sent, 'actor-4');
  const secondResolved = latestTurn(sent, 'actor-3');
  assert.equal(firstResolved.status, 'resolved');
  assert.equal(secondResolved.status, 'resolved');
  assert.equal(firstResolved.phase, 'placement');
  assert.equal(secondResolved.phase, 'placement');
  assert.equal(firstResolved.turn, firstRequest.turn + 1);
  assert.equal(secondResolved.requestId, 'request-two-1');
  room.handleDestroy();
});

test('a completed match is retained for a disconnected player and delivered on reconnect', () => {
  const { room, sent } = makeCapturedRoom();
  const matchId = queuePlayers(room);
  const match = room.matches.get(matchId);
  assert.ok(match);

  room.handleLeave('actor-2');
  for (const die of match.setup.state.dice) {
    if (die.ownerId === 'enemy') die.isDestroyed = true;
  }
  room.resolveMatch(match, false);

  assert.ok(room.matches.has(matchId), 'the result must survive while the opponent is disconnected');
  assert.equal(match.phase, 'complete');
  assert.equal(match.resultDelivered.has('player-2'), false);

  room.handleJoin('actor-3', actorData('player-2', 'Two'));
  const restored = [...sent].reverse().find((entry) => (
    entry.actorId === 'actor-3'
    && entry.topic === TOPICS.multiplayerState
    && entry.payload?.status === 'matched'
  ))?.payload;
  assert.equal(restored?.status, 'matched');
  assert.equal(restored?.match?.phase, 'complete');
  assert.equal(restored?.match?.result, 'defeat');
  assert.equal(room.sessions.get('player-2').matchId, matchId, 'the result stays replayable after delivery');
  room.handleDestroy();
});

test('a disconnect result is replayable for the remaining player', async () => {
  const { room, sent } = makeCapturedRoom({ reconnectGraceMs: 10 });
  const matchId = queuePlayers(room);
  room.handleLeave('actor-2');
  await delay(30);

  assert.ok(room.matches.has(matchId), 'the disconnect result is retained for replay');
  const result = latestTurn(sent, 'actor-1');
  assert.equal(result.status, 'resolved');
  assert.equal(result.result, 'victory');

  room.handleLeave('actor-1');
  room.handleJoin('actor-3', actorData('player-1', 'One'));
  const replay = [...sent].reverse().find((entry) => (
    entry.actorId === 'actor-3'
    && entry.topic === TOPICS.multiplayerState
    && entry.payload?.status === 'matched'
  ))?.payload;
  assert.equal(replay?.match?.phase, 'complete');
  assert.equal(replay?.match?.result, 'victory');
  room.handleDestroy();
});

test('a delivered completed result replays after a reconnect', () => {
  const { room, sent } = makeCapturedRoom();
  const matchId = queuePlayers(room);
  const match = room.matches.get(matchId);
  assert.ok(match);
  for (const die of match.setup.state.dice) {
    if (die.ownerId === 'enemy') die.isDestroyed = true;
  }
  room.resolveMatch(match, false);
  assert.ok(room.matches.has(matchId), 'the result is briefly retained after delivery');

  room.handleLeave('actor-1');
  room.handleJoin('actor-3', actorData('player-1', 'One'));
  const replay = [...sent].reverse().find((entry) => (
    entry.actorId === 'actor-3'
    && entry.topic === TOPICS.multiplayerState
    && entry.payload?.status === 'matched'
  ))?.payload;
  assert.equal(replay?.match?.phase, 'complete');
  assert.equal(replay?.match?.result, 'victory');
  assert.equal(replay?.message, 'Match result restored.');
  room.handleDestroy();
});

test('a completed result survives the disconnected session grace window', async () => {
  const { room, sent } = makeCapturedRoom({ reconnectGraceMs: 10 });
  const matchId = queuePlayers(room);
  const match = room.matches.get(matchId);
  room.handleLeave('actor-2');
  for (const die of match.setup.state.dice) {
    if (die.ownerId === 'enemy') die.isDestroyed = true;
  }
  room.resolveMatch(match, false);
  await delay(30);

  assert.ok(room.sessions.has('player-2'));
  assert.ok(room.matches.has(matchId));
  room.handleJoin('actor-3', actorData('player-2', 'Two'));
  const restored = [...sent].reverse().find((entry) => (
    entry.actorId === 'actor-3'
    && entry.topic === TOPICS.multiplayerState
    && entry.payload?.status === 'matched'
  ))?.payload;
  assert.equal(restored?.match?.phase, 'complete');
  room.handleDestroy();
});

test('a kicked actor does not release another actor\'s address slot', () => {
  const kicked = [];
  const logger = { info() {}, debug() {}, warning() {}, error() {} };
  const manager = { logging: { getLogger: () => logger } };
  const transport = { send() {}, kick(actorId, reason) { kicked.push({ actorId, reason: reason.toString() }); } };
  const room = new ArenaRoom('arena', manager, transport);
  room.configure({ ...roomOptions, maxActorsPerAddress: 2 });
  const data = { ...actorData('player-1'), clientAddress: '198.51.100.7' };

  room.handleJoin('actor-1', data);
  room.handleJoin('actor-2', { ...data, playerId: 'player-2' });
  room.handleJoin('actor-3', { ...data, playerId: 'player-3' });
  assert.equal(room.actorsByAddress.get('198.51.100.7'), 2);

  // Rivalis closes actors rejected by onJoin, which calls onLeave.
  room.handleLeave('actor-3');
  assert.equal(room.actorsByAddress.get('198.51.100.7'), 2, 'a rejected actor must not free a slot');

  room.handleJoin('actor-4', { ...data, playerId: 'player-4' });
  assert.equal(room.actorPlayers.has('actor-4'), false);
  assert.deepEqual(kicked.map((entry) => entry.actorId), ['actor-3', 'actor-4']);
  room.handleDestroy();
});

test('a disconnected session cannot reconnect through a saturated address', () => {
  const kicked = [];
  const logger = { info() {}, debug() {}, warning() {}, error() {} };
  const manager = { logging: { getLogger: () => logger } };
  const transport = { send() {}, kick(actorId, reason) { kicked.push({ actorId, reason: reason.toString() }); } };
  const room = new ArenaRoom('arena', manager, transport);
  room.configure({ ...roomOptions, maxActorsPerAddress: 2 });
  const originalAddress = '198.51.100.7';
  const saturatedAddress = '203.0.113.9';

  room.handleJoin('actor-1', { ...actorData('player-1'), clientAddress: originalAddress });
  room.handleLeave('actor-1');
  assert.ok(room.sessions.has('player-1'));

  const data = { ...actorData('player-2'), clientAddress: saturatedAddress };
  room.handleJoin('actor-2', data);
  room.handleJoin('actor-3', { ...data, playerId: 'player-3' });
  assert.equal(room.actorsByAddress.get(saturatedAddress), 2);

  room.handleJoin('actor-4', { ...actorData('player-1'), clientAddress: saturatedAddress });
  assert.equal(room.sessions.get('player-1').actorId, 'actor-1', 'the capped reconnect must not replace the session');
  assert.deepEqual(kicked, [{ actorId: 'actor-4', reason: 'address_limit' }]);

  room.handleJoin('actor-5', { ...actorData('player-1'), clientAddress: originalAddress });
  assert.equal(room.sessions.get('player-1').actorId, 'actor-5');
  room.handleDestroy();
});

test('a disconnected session stays resumable during the reconnect grace window', () => {
  const room = makeRoom();
  room.handleJoin('actor-1', actorData('player-1'));
  room.handleLeave('actor-1');

  assert.ok(room.sessions.has('player-1'));
  assert.equal(room.sessions.get('player-1').actorId, 'actor-1');

  room.handleJoin('actor-2', actorData('player-1'));
  assert.equal(room.sessions.get('player-1').actorId, 'actor-2');
  assert.equal(room.actorCount, 1);
  room.handleDestroy();
});

test('an expired completed match releases the disconnected session', async () => {
  const { room } = makeCapturedRoom({ reconnectGraceMs: 10, matchTtlMs: 10 });
  const matchId = queuePlayers(room);
  const match = room.matches.get(matchId);
  room.handleLeave('actor-2');
  for (const die of match.setup.state.dice) {
    if (die.ownerId === 'enemy') die.isDestroyed = true;
  }
  room.resolveMatch(match, false);
  await delay(30);

  assert.ok(room.sessions.has('player-2'), 'the result is retained for the reconnect window');
  match.updatedAt = Date.now() - 1_000;
  room.cleanup();

  assert.equal(room.matches.has(matchId), false);
  assert.equal(room.sessions.has('player-2'), false, 'the expired result session must not leak');
  room.handleDestroy();
});

test('an abandoned session is removed after the reconnect grace window', async () => {
  const room = makeRoom(10);
  room.handleJoin('actor-1', actorData('player-1'));
  room.handleLeave('actor-1');

  await delay(40);
  assert.equal(room.sessions.has('player-1'), false);
  room.handleDestroy();
});

test('limits concurrent actors from one client address', () => {
  const kicked = [];
  const logger = { info() {}, debug() {}, warning() {}, error() {} };
  const manager = { logging: { getLogger: () => logger } };
  const transport = { send() {}, kick(actorId, reason) { kicked.push({ actorId, reason: reason.toString() }); } };
  const room = new ArenaRoom('arena', manager, transport);
  room.configure({ ...roomOptions, maxActorsPerAddress: 2 });
  const data = { ...actorData('player-1'), clientAddress: '198.51.100.7' };

  room.handleJoin('actor-1', data);
  room.handleJoin('actor-2', { ...data, playerId: 'player-2' });
  room.handleJoin('actor-3', { ...data, playerId: 'player-3' });

  assert.equal(room.actorPlayers.size, 2);
  assert.deepEqual(kicked, [{ actorId: 'actor-3', reason: 'address_limit' }]);
  room.handleDestroy();
});

test('a live session cannot be replaced from another address', () => {
  const kicked = [];
  const logger = { info() {}, debug() {}, warning() {}, error() {} };
  const manager = { logging: { getLogger: () => logger } };
  const transport = { send() {}, kick(actorId, reason) { kicked.push({ actorId, reason: reason.toString() }); } };
  const room = new ArenaRoom('arena', manager, transport);
  room.configure({ ...roomOptions, maxActorsPerAddress: 8 });
  const data = { ...actorData('player-1'), clientAddress: '198.51.100.7' };

  room.handleJoin('actor-1', data);
  room.handleJoin('actor-2', { ...data, clientAddress: '203.0.113.9' });
  assert.deepEqual(kicked, [{ actorId: 'actor-2', reason: 'session_address_mismatch' }]);

  room.handleLeave('actor-1');
  room.handleJoin('actor-3', { ...data, clientAddress: '203.0.113.9' });
  assert.equal(room.sessions.get('player-1').actorId, 'actor-3');
  room.handleDestroy();
});

test('cancelling matchmaking during an active match keeps the match', () => {
  const { room, sent } = makeCapturedRoom();
  const matchId = queuePlayers(room);
  assert.ok(matchId);

  room.handleMessage('actor-1', TOPICS.matchmakingCancel, new Uint8Array());
  assert.equal(room.sessions.get('player-1').matchId, matchId);
  assert.ok(room.matches.has(matchId));
  const state = [...sent].reverse().find((entry) => (
    entry.actorId === 'actor-1' && entry.topic === TOPICS.multiplayerState
  ))?.payload;
  assert.equal(state?.status, 'matched');
  assert.equal(state?.match?.matchId, matchId);
  room.handleDestroy();
});

test('cancelling matchmaking removes the queue entry and reports idle', () => {
  const { room, sent } = makeCapturedRoom();
  room.handleJoin('actor-1', actorData('player-1', 'One'));
  room.handleMessage('actor-1', TOPICS.matchmakingJoin, joinRequest());
  assert.equal(room.queue.length, 1);

  room.handleMessage('actor-1', TOPICS.matchmakingCancel, new Uint8Array());
  assert.equal(room.queue.length, 0);
  const state = [...sent].reverse().find((entry) => entry.actorId === 'actor-1' && entry.topic === TOPICS.matchmakingState)?.payload;
  assert.equal(state?.status, 'idle');
  room.handleDestroy();
});

test('leaving an active match forfeits it to the connected opponent', () => {
  const { room, sent } = makeCapturedRoom();
  queuePlayers(room);

  room.handleMessage('actor-1', TOPICS.multiplayerLeave, new Uint8Array());
  const result = latestTurn(sent, 'actor-2');
  assert.equal(result.status, 'resolved');
  assert.equal(result.phase, 'complete');
  assert.equal(result.result, 'victory');
  assert.match(result.message ?? '', /forfeited/);
  assert.equal(room.matches.get(room.sessions.get('player-2').matchId)?.phase, 'complete');
  room.handleDestroy();
});

test('leaving a lobby closes it and reports idle', () => {
  const { room, sent } = makeCapturedRoom();
  room.handleJoin('actor-1', actorData('player-1', 'One'));
  room.handleMessage('actor-1', TOPICS.multiplayerCreate, joinRequest('multiplayer'));
  assert.equal(room.lobbies.size, 1);

  room.handleMessage('actor-1', TOPICS.multiplayerLeave, new Uint8Array());
  assert.equal(room.lobbies.size, 0);
  const state = [...sent].reverse().find((entry) => entry.actorId === 'actor-1' && entry.topic === TOPICS.multiplayerState)?.payload;
  assert.equal(state?.status, 'idle');
  assert.equal(room.sessions.get('player-1').lobbyCode, null);
  room.handleDestroy();
});
