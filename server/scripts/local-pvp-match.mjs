import { pathToFileURL } from 'node:url';
import { ArenaRoom } from '../dist/arena-room.js';
import { TOPICS, encodeJson } from '../dist/protocol.js';
import { buildBoardSubmission } from '../dist/combat/board-submission.js';
import { isPvPTypeIdAllowed, PVP_RANDOM_MODIFIERS } from '../dist/pvp-rules.js';

const DEFAULT_LOADOUT = ['Fire', 'Ice', 'Poison', 'Electric', 'Wind'];
const DEFAULT_TURNS = 10;
const MAX_SIMULATION_STEPS = 250;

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

function usage() {
  return [
    'Usage: node server/scripts/local-pvp-match.mjs [options]',
    '',
    'Runs a real server-authoritative PvP match through ArenaRoom and the',
    'combat engine with two in-process fake actors. No Rivalis or browser is used.',
    '',
    'Options:',
    '  --matches=N          Number of matches to simulates (default 1)',
    '  --turns=N            Turn limit, 1-100 (default 10)',
    '  --loadout=Fire,Ice,Poison,Electric,Wind',
    '                       Five comma-separated PvP dice type IDs',
    '  --mode=Classic|Combanity|Duality|Necromancy|DiceCard',
    '                       Force the random-mode modifier',
    '  --random-loadout     Let the server randomise both loadouts and class levels',
    '  --quiet              Only print the result lines',
    '  --json               Print the full match digest as JSON',
    '  --help                Show this help'
  ].join('\n');
}

function parseArgs(argv) {
  const options = {
    matches: 1,
    turns: DEFAULT_TURNS,
    loadout: [...DEFAULT_LOADOUT],
    mode: null,
    randomLoadout: false,
    quiet: false,
    json: false
  };
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--quiet') options.quiet = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--random-loadout') options.randomLoadout = true;
    else if (arg.startsWith('--matches=')) {
      const value = Number(arg.slice('--matches='.length));
      if (!Number.isInteger(value) || value < 1 || value > 20) throw new Error('--matches must be 1-20.');
      options.matches = value;
    } else if (arg.startsWith('--turns=')) {
      const value = Number(arg.slice('--turns='.length));
      if (!Number.isInteger(value) || value < 1 || value > 100) throw new Error('--turns must be 1-100.');
      options.turns = value;
    } else if (arg.startsWith('--loadout=')) {
      const loadout = arg.slice('--loadout='.length).split(',').map((typeId) => typeId.trim()).filter(Boolean);
      if (loadout.length !== 5) throw new Error('--loadout must contain exactly five dice type IDs.');
      options.loadout = loadout;
    } else if (arg.startsWith('--mode=')) {
      options.mode = arg.slice('--mode='.length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  if (options.mode && !PVP_RANDOM_MODIFIERS.includes(options.mode)) {
    throw new Error(`--mode must be one of: ${PVP_RANDOM_MODIFIERS.join(', ')}.`);
  }
  options.loadout.forEach((typeId) => {
    if (!isPvPTypeIdAllowed(typeId)) throw new Error(`Dice type is not legal in PvP: ${typeId}.`);
  });
  return options;
}

function joinRequest(options) {
  return encodeJson({
    mode: 'matchmaking',
    ruleset: 'classic',
    trophies: 0,
    rules: {
      useLevelling: options.randomLoadout,
      turnLimit: options.turns,
      randomMode: options.mode !== null,
      randomizeLoadout: options.randomLoadout
    },
    loadout: options.loadout.map((typeId) => ({ typeId, classLevel: 1, talentIndex: null }))
  });
}

function actorData(playerId, playerName) {
  return { playerId, playerName, ticketId: `local-${playerId}` };
}

function latestTurn(sent, actorId) {
  return [...sent].reverse().find((entry) => entry.actorId === actorId && entry.topic === TOPICS.turnState)?.payload;
}

function boardSubmission(match, owner) {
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
  room.configure(roomOptions);
  return { room, sent };
}

export async function runLocalPvpMatch(options = {}) {
  const settings = {
    turns: DEFAULT_TURNS,
    loadout: [...DEFAULT_LOADOUT],
    mode: null,
    randomLoadout: false,
    ...options
  };
  const previousModifiers = [...PVP_RANDOM_MODIFIERS];
  if (settings.mode) PVP_RANDOM_MODIFIERS.splice(0, PVP_RANDOM_MODIFIERS.length, settings.mode);

  const { room, sent } = makeCapturedRoom();
  try {
    room.handleJoin('actor-1', actorData('player-1', 'One'));
    room.handleMessage('actor-1', TOPICS.matchmakingJoin, joinRequest(settings));
    room.handleJoin('actor-2', actorData('player-2', 'Two'));
    room.handleMessage('actor-2', TOPICS.matchmakingJoin, joinRequest(settings));

    const firstSession = room.sessions.get('player-1');
    const match = firstSession?.matchId ? room.matches.get(firstSession.matchId) : null;
    if (!match) throw new Error('Matchmaking did not create a match.');
    const matchId = match.id;

    let steps = 0;
    while (match.phase !== 'complete' && steps < MAX_SIMULATION_STEPS) {
      steps += 1;
      const pending = match.players
        .map((player, index) => ({ player, owner: index === 0 ? 'player' : 'enemy', actorId: index === 0 ? 'actor-1' : 'actor-2' }))
        .filter(({ player }) => !match.ready.has(player.playerId));
      if (pending.length === 0) break;

      for (const { player, owner, actorId } of pending) {
        if (match.phase === 'complete') break;
        const turn = match.setup.state.turn;
        const offer = match.diceCardOffer?.[owner] ?? [];
        const diceCardKey = offer[0]?.key;
        const payload = {
          turn,
          requestId: `local-${turn}-${owner}`,
          ...(diceCardKey ? { diceCardKey } : {}),
          dice: boardSubmission(match, owner)
        };
        room.handleMessage(actorId, TOPICS.turnSync, encodeJson(payload));
        const reply = latestTurn(sent, actorId);
        if (!reply || reply.status === 'rejected' || reply.status === 'failed') {
          throw new Error(`Turn ${turn} ${owner} submission failed: ${reply?.message ?? 'no server reply'} (${JSON.stringify(payload.dice)})`);
        }
        if (reply.status === 'resolved' && reply.phase === 'placement') break;
      }

      if (match.phase !== 'complete' && match.setup.state.turn === 1 && steps > 3) {
        throw new Error('Match did not advance past turn 1.');
      }
    }

    if (match.phase !== 'complete') {
      throw new Error(`Match did not complete within ${MAX_SIMULATION_STEPS} submission steps.`);
    }
    return {
      matchId,
      result: match.result ?? 'draw',
      turns: match.presentationTurn ?? match.setup.state.turn,
      record: [...match.record],
      rules: { ...match.rules },
      events: match.events.map((event) => event.text)
    };
  } finally {
    room.handleDestroy();
    PVP_RANDOM_MODIFIERS.splice(0, PVP_RANDOM_MODIFIERS.length, ...previousModifiers);
  }
}

function printResult(result, options) {
  console.log(`Local PvP match ${result.matchId}`);
  console.log(`  Rules: randomMode=${result.rules.randomMode}${result.rules.randomModifier ? ` (${result.rules.randomModifier})` : ''}, turnLimit=${result.rules.turnLimit}, randomizeLoadout=${result.rules.randomizeLoadout}`);
  if (!options.quiet) result.record.forEach((line) => console.log(`  ${line}`));
  console.log(`  Result: ${result.result} after ${result.turns} turn${result.turns === 1 ? '' : 's'}.`);
}

async function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(usage());
      return;
    }
    const results = [];
    for (let index = 0; index < options.matches; index += 1) {
      if (options.matches > 1 && !options.json) console.log(`\n=== Match ${index + 1}/${options.matches} ===`);
      results.push(await runLocalPvpMatch(options));
    }
    if (options.json) {
      console.log(JSON.stringify(options.matches === 1 ? results[0] : results, null, 2));
      return;
    }
    results.forEach((result) => printResult(result, options));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(usage());
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
