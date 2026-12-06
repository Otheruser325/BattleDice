import assert from 'node:assert/strict';
import test from 'node:test';
import { ArenaRoom } from '../dist/arena-room.js';
import { TOPICS, encodeJson } from '../dist/protocol.js';

const loadout = ['Reverse', 'Fire', 'Ice', 'Poison', 'Electric'].map((typeId) => ({
  typeId,
  classLevel: 5,
  talentIndex: null
}));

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

function actorData(playerId, playerName = 'Player') {
  return { playerId, playerName, ticketId: `ticket-${playerId}` };
}

function joinRequest() {
  return encodeJson({
    mode: 'matchmaking',
    ruleset: 'classic',
    rules: {
      useLevelling: false,
      turnLimit: 10,
      randomMode: false,
      randomizeLoadout: false
    },
    loadout
  });
}

function queuePlayers(room) {
  room.handleJoin('actor-1', actorData('player-1', 'One'));
  room.handleMessage('actor-1', TOPICS.matchmakingJoin, joinRequest());
  room.handleJoin('actor-2', actorData('player-2', 'Two'));
  room.handleMessage('actor-2', TOPICS.matchmakingJoin, joinRequest());
  return room.sessions.get('player-1').matchId;
}

function submitBoard(room, actorId, playerId, requestId) {
  const session = room.sessions.get(playerId);
  const match = room.matches.get(session.matchId);
  const selfIndex = match.players.findIndex((player) => player.playerId === playerId);
  const owner = selfIndex === 0 ? 'player' : 'enemy';
  const dice = match.setup.state.dice.filter((die) => die.ownerId === owner && !die.isDestroyed);
  room.handleMessage(actorId, TOPICS.turnSync, encodeJson({
    turn: match.setup.state.turn,
    requestId,
    dice: dice.map((die, index) => ({
      ownerId: 'player',
      instanceId: die.instanceId,
      typeId: die.typeId,
      gridPosition: { row: index, col: 4 }
    }))
  }));
}

function sendReverseSwap(room, actorId, playerId, reverseInstanceId, targetInstanceId, requestId) {
  const session = room.sessions.get(playerId);
  const match = room.matches.get(session.matchId);
  room.handleMessage(actorId, TOPICS.turnReverse, encodeJson({
    turn: match.setup.state.turn,
    instanceId: reverseInstanceId,
    targetInstanceId,
    requestId
  }));
}

function latestTurn(sent, actorId) {
  return [...sent].reverse().find((entry) => entry.actorId === actorId && entry.topic === TOPICS.turnState)?.payload;
}

function ownReverseAndTarget(match) {
  const own = match.setup.state.dice.filter((die) => die.ownerId === 'player' && !die.isDestroyed);
  const reverse = own.find((die) => die.typeId === 'Reverse');
  const target = own.find((die) => die.instanceId !== reverse?.instanceId && die.pips !== reverse?.pips)
    ?? own.find((die) => die.instanceId !== reverse?.instanceId);
  // Keep the test deterministic if the roll gives every own die the same pip.
  if (reverse && target && target.pips === reverse.pips) {
    target.pips = (reverse.pips % 6) + 1;
  }
  return { reverse, target };
}

test('Reverse pip swaps are validated per turn, reject opponent dice, and reset after the cooldown', () => {
  const { room, sent } = makeCapturedRoom();

  try {
    const matchId = queuePlayers(room);
    const match = room.matches.get(matchId);
    assert.ok(match);
    assert.equal(match.phase, 'placement');
    assert.equal(match.setup.state.turn, 1);

    const first = ownReverseAndTarget(match);
    const opponent = match.setup.state.dice.find((die) => die.ownerId === 'enemy');
    assert.ok(first.reverse);
    assert.ok(first.target);
    assert.ok(opponent);
    assert.notEqual(first.reverse.pips, first.target.pips);

    const pipsBeforeOpponentRejection = [first.reverse.pips, first.target.pips];
    sendReverseSwap(room, 'actor-1', 'player-1', first.reverse.instanceId, opponent.instanceId, 'reverse-opponent');
    const opponentRejection = latestTurn(sent, 'actor-1');
    assert.equal(opponentRejection.status, 'rejected');
    assert.equal(opponentRejection.requestId, 'reverse-opponent');
    assert.match(opponentRejection.message, /not on your side/);
    assert.equal(match.reverseUses.size, 0);
    assert.equal(first.reverse.pips, pipsBeforeOpponentRejection[0]);
    assert.equal(first.target.pips, pipsBeforeOpponentRejection[1]);

    const reversePips = first.reverse.pips;
    const targetPips = first.target.pips;
    sendReverseSwap(room, 'actor-1', 'player-1', first.reverse.instanceId, first.target.instanceId, 'reverse-1');
    const accepted = latestTurn(sent, 'actor-1');
    assert.equal(accepted.status, 'accepted');
    assert.equal(accepted.accepted, true);
    assert.equal(accepted.requestId, 'reverse-1');
    assert.equal(accepted.pips[first.reverse.instanceId], targetPips);
    assert.equal(accepted.pips[first.target.instanceId], reversePips);
    assert.equal(first.reverse.pips, targetPips);
    assert.equal(first.target.pips, reversePips);
    assert.equal(match.reverseUses.get(first.reverse.instanceId), 1);
    assert.equal(match.reverseCooldownUntil.get(first.reverse.instanceId), 2);
    const recordLine = match.record.find((line) => line.includes('pip swap'));
    assert.ok(recordLine, 'the swap is recorded for reconnect restoration');
    assert.equal(recordLine.includes('Reverse'), false, 'the record must not reveal the swapped die types');
    assert.equal(recordLine.includes(String(reversePips)), false, 'the record must not reveal the old pips');
    assert.equal(recordLine.includes(String(targetPips)), false, 'the record must not reveal the new pips');

    const secondTarget = match.setup.state.dice.find((die) => (
      die.ownerId === 'player' && die.instanceId !== first.reverse.instanceId && !die.isDestroyed
    ));
    assert.ok(secondTarget);
    const pipsBeforeSecond = [first.reverse.pips, secondTarget.pips];
    sendReverseSwap(room, 'actor-1', 'player-1', first.reverse.instanceId, secondTarget.instanceId, 'reverse-2');
    const secondRejection = latestTurn(sent, 'actor-1');
    assert.equal(secondRejection.status, 'rejected');
    assert.match(secondRejection.message, /recovering|once per turn/);
    assert.equal(first.reverse.pips, pipsBeforeSecond[0]);
    assert.equal(secondTarget.pips, pipsBeforeSecond[1]);

    // Keep the Reverse die alive across the turn so the cooldown reset reuses the same instance.
    first.reverse.maxHealth = 100_000;
    first.reverse.currentHealth = 100_000;
    submitBoard(room, 'actor-1', 'player-1', 'turn-1-one');
    submitBoard(room, 'actor-2', 'player-2', 'turn-1-two');

    const nextTurn = latestTurn(sent, 'actor-1');
    assert.equal(nextTurn.status, 'resolved');
    assert.equal(nextTurn.phase, 'placement');
    assert.equal(nextTurn.turn, 2);
    assert.equal(match.setup.state.turn, 2);
    assert.equal(match.phase, 'placement');

    const next = ownReverseAndTarget(match);
    assert.ok(next.reverse);
    assert.ok(next.target);
    assert.equal(next.reverse.instanceId, first.reverse.instanceId);
    assert.notEqual(next.reverse.pips, next.target.pips);

    const nextReversePips = next.reverse.pips;
    const nextTargetPips = next.target.pips;
    sendReverseSwap(room, 'actor-1', 'player-1', next.reverse.instanceId, next.target.instanceId, 'reverse-3');
    const reset = latestTurn(sent, 'actor-1');
    assert.equal(reset.status, 'accepted');
    assert.equal(reset.turn, 2);
    assert.equal(reset.pips[next.reverse.instanceId], nextTargetPips);
    assert.equal(reset.pips[next.target.instanceId], nextReversePips);
    assert.equal(match.reverseUses.get(next.reverse.instanceId), 1);
    assert.equal(match.reverseCooldownUntil.get(next.reverse.instanceId), 3);
  } finally {
    room.handleDestroy();
  }
});
