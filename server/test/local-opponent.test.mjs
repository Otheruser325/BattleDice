import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaRoom } from '../dist/arena-room.js';
import { buildBoardSubmission } from '../dist/combat/board-submission.js';
import { getCombatFootprint } from '../dist/combat/engine.js';
import { TOPICS, encodeJson } from '../dist/protocol.js';

const DEFAULT_LOADOUT = ['Fire', 'Ice', 'Poison', 'Electric', 'Wind'];

const roomOptions = {
  maxActors: 16,
  maxQueue: 8,
  maxLobbies: 8,
  maxMatches: 8,
  queueTtlMs: 60_000,
  lobbyTtlMs: 60_000,
  matchTtlMs: 60_000,
  reconnectGraceMs: 25,
  actionLimit: 1_000,
  actionWindowMs: 60_000,
  lobbyJoinLimit: 1_000,
  lobbyJoinWindowMs: 60_000,
  maxActorsPerAddress: 8
};

function createRoom() {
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
  room.configure(roomOptions);
  return { room, sent };
}

function joinRequest(rules = {}) {
  return encodeJson({
    mode: 'matchmaking',
    ruleset: 'classic',
    trophies: 0,
    rules: {
      useLevelling: false,
      turnLimit: 10,
      randomMode: false,
      randomizeLoadout: false,
      ...rules
    },
    loadout: DEFAULT_LOADOUT.map((typeId) => ({ typeId, classLevel: 1, talentIndex: null }))
  });
}

function joinHuman(room) {
  room.handleJoin('human-actor', {
    playerId: 'human-player',
    playerName: 'Human',
    ticketId: 'human-ticket',
    clientAddress: '127.0.0.1'
  });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function boardSubmission(match, playerId) {
  const owner = match.players[0]?.playerId === playerId ? 'player' : 'enemy';
  const dice = buildBoardSubmission(
    match.setup.state,
    match.setup.definitions,
    owner,
    match.seed,
    match.setup.state.turn
  );
  if (!dice) throw new Error(`No legal placement for ${owner}.`);
  return dice;
}

test('the local opponent matches a client actor and plays a complete server-validated match', async () => {
  const { room, sent } = createRoom();
  try {
    assert.equal(room.addLocalOpponent({ name: 'Sparring Partner', delayMs: 0 }), 'local-opponent');
    joinHuman(room);
    room.handleMessage('human-actor', TOPICS.matchmakingJoin, joinRequest());

    const session = room.sessions.get('human-player');
    const match = session?.matchId ? room.matches.get(session.matchId) : null;
    assert.ok(match, 'matchmaking created a match');
    assert.deepEqual(
      match.players.map((player) => player.playerId).sort(),
      ['human-player', 'local-opponent']
    );
    const matched = sent.find((entry) => (
      entry.actorId === 'human-actor'
      && entry.topic === TOPICS.multiplayerState
      && entry.payload.status === 'matched'
    ));
    assert.equal(matched?.payload.opponentName, 'Sparring Partner');

    for (let step = 0; step < 80 && match.phase !== 'complete'; step += 1) {
      if (match.phase === 'placement' && !match.ready.has('human-player')) {
        room.handleMessage('human-actor', TOPICS.turnSync, encodeJson({
          turn: match.setup.state.turn,
          dice: boardSubmission(match, 'human-player')
        }));
      }
      await delay(10);
    }

    assert.equal(match.phase, 'complete', 'the match completed with the local opponent');
    assert.ok(match.record.some((line) => line.startsWith('Result:')), 'the server recorded a result');
    const humanRejections = sent.filter((entry) => (
      entry.actorId === 'human-actor'
      && entry.topic === TOPICS.turnState
      && entry.payload.status === 'rejected'
    ));
    assert.equal(humanRejections.length, 0);

    room.cleanup();
    assert.equal(
      room.queue.some((entry) => entry.profile.playerId === 'local-opponent'),
      true,
      'the opponent returns to matchmaking after the match'
    );
  } finally {
    room.handleDestroy();
  }
});

test('the local opponent plays the mirrored second-player path', async () => {
  const { room } = createRoom();
  try {
    joinHuman(room);
    room.handleMessage('human-actor', TOPICS.matchmakingJoin, joinRequest());
    await delay(10);
    assert.equal(room.sessions.get('human-player')?.matchId, null, 'the human waits alone first');

    room.addLocalOpponent({ delayMs: 0 });
    const session = room.sessions.get('human-player');
    const match = session?.matchId ? room.matches.get(session.matchId) : null;
    assert.ok(match, 'the opponent joins the waiting human');
    assert.equal(match.players[0]?.playerId, 'human-player');
    assert.equal(match.players[1]?.playerId, 'local-opponent');

    for (let step = 0; step < 80 && match.phase !== 'complete'; step += 1) {
      if (match.phase === 'placement' && !match.ready.has('human-player')) {
        room.handleMessage('human-actor', TOPICS.turnSync, encodeJson({
          turn: match.setup.state.turn,
          dice: boardSubmission(match, 'human-player')
        }));
      }
      await delay(10);
    }

    assert.equal(match.phase, 'complete', 'the mirrored opponent match completed');
  } finally {
    room.handleDestroy();
  }
});

test('a placement timeout resolves against the local opponent', async () => {
  const { room } = createRoom();
  try {
    room.addLocalOpponent({ delayMs: 30_000 });
    joinHuman(room);
    room.handleMessage('human-actor', TOPICS.matchmakingJoin, joinRequest());
    const session = room.sessions.get('human-player');
    const match = session?.matchId ? room.matches.get(session.matchId) : null;
    assert.ok(match, 'matchmaking created a match');

    match.deadlineAt = Date.now() - 1;
    room.cleanup();

    assert.ok(
      match.phase === 'complete' || match.setup.state.turn > 1,
      'the timed-out turn resolved instead of waiting for a human submission'
    );
    const start = match.presentationStartState;
    assert.ok(start, 'the pre-combat snapshot was captured');
    const cellsByOwner = { player: new Set(), enemy: new Set() };
    for (const owner of ['player', 'enemy']) {
      const boardDice = start.dice.filter((die) => (
        die.ownerId === owner && !die.isDestroyed && die.zone === 'board' && die.gridPosition
      ));
      assert.equal(boardDice.length, 5, 'every living die is auto-placed at the deadline');
      for (const die of boardDice) {
        const footprint = getCombatFootprint(start, match.setup.definitions, die);
        for (let row = die.gridPosition.row; row < die.gridPosition.row + footprint; row += 1) {
          for (let col = die.gridPosition.col; col < die.gridPosition.col + footprint; col += 1) {
            const cell = `${row}:${col}`;
            assert.equal(cellsByOwner[owner].has(cell), false, `${owner} dice overlap at ${cell}`);
            cellsByOwner[owner].add(cell);
          }
        }
      }
    }
  } finally {
    room.handleDestroy();
  }
});

test('the local opponent stays queued for compatible rules and is registered once', async () => {
  const { room, sent } = createRoom();
  try {
    room.addLocalOpponent({ delayMs: 0 });
    room.addLocalOpponent({ delayMs: 0 });
    joinHuman(room);
    room.handleMessage('human-actor', TOPICS.matchmakingJoin, joinRequest({ turnLimit: 12 }));
    await delay(20);

    assert.equal(room.queue.filter((entry) => entry.profile.playerId === 'local-opponent').length, 1);
    assert.equal(room.sessions.get('human-player')?.matchId, null);
    assert.equal(sent.some((entry) => entry.payload?.status === 'matched'), false);
  } finally {
    room.handleDestroy();
  }
});
