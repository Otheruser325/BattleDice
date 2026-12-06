import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advancePresentationLog,
  applySnapshotToDice,
  canReplayPresentation,
  getPresentationReplayBeats,
  getPresentationReplayScale,
  getUnloggedPresentationLines,
  MAX_PRESENTATION_BEATS
} from '../src/systems/multiplayer/MultiplayerCombatReplay';
import type {
  ArenaCombatBeat,
  ArenaCombatEntitySnapshot,
  ArenaCombatPresentation,
  ArenaMultiplayerCombatEvent
} from '../src/systems/multiplayer/ArenaMultiplayerClient';
import type { DiceInstanceState } from '../src/types/game';
import { classifyPendingTurnResolution } from '../src/systems/multiplayer/TurnResolution';
import { ArenaMultiplayerClient } from '../src/systems/multiplayer/ArenaMultiplayerClient';
import { decodeRivalisFrame, encodeRivalisFrame, RivalisBrowserSocket } from '../src/systems/multiplayer/RivalisBrowserSocket';
import { Serializer } from '@toolcase/serializer';

function beat(sequence: number, overrides: Partial<ArenaCombatBeat> = {}): ArenaCombatBeat {
  return {
    id: `1:${sequence}`,
    sequence,
    kind: 'info',
    motion: 'none',
    text: `event ${sequence}`,
    actor: null,
    target: null,
    accent: '#ffcf7a',
    durationMs: 250,
    ...overrides
  };
}

function presentation(beats: ArenaCombatBeat[], startState: unknown = {}): ArenaCombatPresentation {
  return {
    version: 1,
    matchId: 'match-1',
    turn: 1,
    startState,
    beats,
    totalDurationMs: beats.reduce((sum, entry) => sum + entry.durationMs, 0)
  };
}

function eventWith(presentationValue?: ArenaCombatPresentation): ArenaMultiplayerCombatEvent {
  return {
    status: 'resolved',
    ...(presentationValue ? { presentation: presentationValue } : {})
  };
}

function snapshot(overrides: Partial<ArenaCombatEntitySnapshot> = {}): ArenaCombatEntitySnapshot {
  return {
    instanceId: 'die-1',
    hp: 100,
    maxHp: 100,
    shield: 0,
    zone: 'board',
    isDestroyed: false,
    ...overrides
  };
}

function die(overrides: Partial<DiceInstanceState> = {}): DiceInstanceState {
  return {
    instanceId: 'die-1',
    typeId: 'Fire',
    ownerId: 'player',
    zone: 'board',
    maxHealth: 100,
    currentHealth: 100,
    isDestroyed: false,
    hasFinishedAttacking: false,
    attacksRemaining: 1,
    gridPosition: { row: 1, col: 2 },
    ...overrides
  };
}

test('presentation replay requires a versioned start state and beats', () => {
  const valid = presentation([beat(1)]);
  assert.equal(canReplayPresentation(eventWith(valid)), true);
  assert.equal(canReplayPresentation(eventWith({ ...valid, startState: undefined })), false);
  assert.equal(canReplayPresentation(eventWith({ ...valid, beats: [] })), false);
  assert.equal(canReplayPresentation(eventWith(undefined)), false);
});

test('presentation replay caps beats, keeps priority beats, and accelerates the capped queue', () => {
  const beats = Array.from({ length: MAX_PRESENTATION_BEATS + 10 }, (_, index) => beat(index + 1, { durationMs: 500 }));
  beats.push(beat(MAX_PRESENTATION_BEATS + 11, { kind: 'defeat', motion: 'defeat' }));
  const capped = getPresentationReplayBeats(presentation(beats));
  assert.equal(capped.length, MAX_PRESENTATION_BEATS + 1);
  assert.equal(capped[0]?.sequence, 1);
  assert.equal(capped[MAX_PRESENTATION_BEATS - 1]?.sequence, MAX_PRESENTATION_BEATS);
  assert.equal(capped.at(-1)?.kind, 'defeat');
  assert.ok(getPresentationReplayScale(capped) < 1);
  assert.equal(getPresentationReplayScale([beat(1, { durationMs: 300 })]), 1);
});

test('the replay log cursor keeps every event when beats skip sequences', () => {
  const lines = Array.from({ length: 125 }, (_, index) => `line ${index + 1}`);
  const beats = [beat(1), beat(2), beat(121)];
  const logged: string[] = [];
  let cursor = 0;
  for (const entry of beats) {
    const step = advancePresentationLog(lines, cursor, entry.sequence);
    logged.push(...step.lines);
    cursor = step.nextIndex;
  }
  const tail = advancePresentationLog(lines, cursor, lines.length);
  logged.push(...tail.lines);

  assert.equal(logged.length, lines.length);
  assert.equal(logged[0], 'line 1');
  assert.equal(logged[2], 'line 3');
  assert.equal(logged[120], 'line 121');
  assert.equal(logged.at(-1), 'line 125');
});

test('fallback logging resumes after the lines the replay already emitted', () => {
  const lines = ['one', 'two', 'three'];
  assert.deepEqual(getUnloggedPresentationLines(lines, 0), lines);
  assert.deepEqual(getUnloggedPresentationLines(lines, 2), ['three']);
  assert.deepEqual(getUnloggedPresentationLines(lines, 99), []);
});

test('snapshot application moves HP, shields, defeat, and revive in order', () => {
  const damaged = applySnapshotToDice(
    [die({ shieldHp: 50, shieldTurns: 3 })],
    snapshot({ hp: 70, shield: 30, shieldTurns: 2 }),
    { row: 1, col: 2 },
    false
  )[0]!;
  assert.equal(damaged.currentHealth, 70);
  assert.equal(damaged.shieldHp, 30);
  assert.equal(damaged.shieldTurns, 2);
  assert.equal(damaged.gridPosition?.col, 2);

  const lethal = applySnapshotToDice(
    [damaged],
    snapshot({ hp: 0, shield: 0, zone: 'eliminated', isDestroyed: true }),
    undefined,
    false
  )[0]!;
  assert.equal(lethal.currentHealth, 0);
  assert.equal(lethal.isDestroyed, false);
  assert.equal(lethal.zone, 'board');
  assert.equal(lethal.gridPosition?.col, 2);

  const defeated = applySnapshotToDice(
    [lethal],
    snapshot({ hp: 0, shield: 0, zone: 'eliminated', isDestroyed: true }),
    undefined,
    true
  )[0]!;
  assert.equal(defeated.isDestroyed, true);
  assert.equal(defeated.zone, 'eliminated');
  assert.equal(defeated.gridPosition, undefined);
  assert.equal(defeated.shieldHp, undefined);

  const revived = applySnapshotToDice(
    [defeated],
    snapshot({ hp: 100, shield: 0, zone: 'board' }),
    { row: 1, col: 2 },
    false
  )[0]!;
  assert.equal(revived.currentHealth, 100);
  assert.equal(revived.isDestroyed, false);
  assert.equal(revived.zone, 'board');
  assert.equal(revived.gridPosition?.col, 2);
});

test('a match-wide resolved event settles a pending turn but a foreign reply does not', () => {
  assert.equal(classifyPendingTurnResolution('request-a', { requestId: 'request-a', status: 'rejected' }), 'same');
  assert.equal(classifyPendingTurnResolution('request-a', { status: 'resolved' }), 'match-wide');
  assert.equal(classifyPendingTurnResolution('request-a', { requestId: 'request-b', status: 'resolved' }), 'match-wide');
  assert.equal(classifyPendingTurnResolution('request-a', { requestId: 'request-b', status: 'waiting' }), 'ignore');
  assert.equal(classifyPendingTurnResolution('request-a', { requestId: 'request-b', status: 'rejected' }), 'ignore');
  assert.equal(classifyPendingTurnResolution('request-a', { requestId: 'request-a', matchId: 'match-b', status: 'resolved' }, 'match-a'), 'ignore');
  assert.equal(classifyPendingTurnResolution('request-a', { status: 'rejected', matchId: 'match-a' }, 'match-a'), 'same');
  assert.equal(classifyPendingTurnResolution('request-a', { status: 'failed' }, 'match-a'), 'same');
  assert.equal(classifyPendingTurnResolution('request-a', { status: 'waiting' }, 'match-a'), 'deliver');
  assert.equal(classifyPendingTurnResolution('request-a', { status: 'waiting' }), 'deliver');
});

test('a no-ID rejection settles the pending turn and a different match reply is ignored', () => {
  const client = Object.create(ArenaMultiplayerClient.prototype) as unknown as {
    decoder: TextDecoder;
    debug: { warn: () => void };
    handlers: { onCombat: (event: unknown) => void };
    pendingTurnResolution: {
      requestId: string;
      matchId?: string;
      timeout: ReturnType<typeof setTimeout>;
      resolve: (event: unknown) => void;
    } | null;
    handleTurnResolution(payload: Uint8Array): void;
  };
  client.decoder = new TextDecoder();
  client.debug = { warn: () => {} };
  const handled: unknown[] = [];
  client.handlers = { onCombat: (event) => handled.push(event) };

  let rejection: unknown;
  client.pendingTurnResolution = {
    requestId: 'request-a',
    matchId: 'match-a',
    timeout: setTimeout(() => {}, 1_000),
    resolve: (event) => { rejection = event; }
  };
  client.handleTurnResolution(new TextEncoder().encode(JSON.stringify({ status: 'rejected', message: 'Too many turn submissions.' })));
  assert.equal((rejection as { status?: string } | undefined)?.status, 'rejected');
  assert.equal(client.pendingTurnResolution, null);
  assert.equal(handled.length, 1);

  let stale: unknown;
  const staleTimeout = setTimeout(() => {}, 1_000);
  client.pendingTurnResolution = {
    requestId: 'request-b',
    matchId: 'match-a',
    timeout: staleTimeout,
    resolve: (event) => { stale = event; }
  };
  client.handleTurnResolution(new TextEncoder().encode(JSON.stringify({ status: 'resolved', matchId: 'match-b' })));
  assert.equal(stale, undefined);
  assert.equal(handled.length, 1);
  assert.ok(client.pendingTurnResolution);
  clearTimeout(staleTimeout);
});

test('Rivalis frames round-trip without protobufjs codegen', () => {
  const payload = new TextEncoder().encode(`{"status":"matched","text":"${'x'.repeat(200)}"}`);
  const frame = encodeRivalisFrame('arena:turn:state', payload);
  assert.equal(frame[0], 0x0a, 'topic uses protobuf field 1');
  const decoded = decodeRivalisFrame(frame);
  assert.equal(decoded.topic, 'arena:turn:state');
  assert.deepEqual(decoded.payload, payload);
  const empty = decodeRivalisFrame(encodeRivalisFrame('t', new Uint8Array()));
  assert.equal(empty.topic, 't');
  assert.equal(empty.payload.length, 0);
});

test('the browser frame matches the server serializer byte for byte', () => {
  const serializer = new Serializer('@rivalis/message');
  serializer.define('realtime_message', [
    { key: 'topic', type: 'string', rule: 'required' },
    { key: 'payload', type: 'bytes', rule: 'required' }
  ]);
  const payload = new Uint8Array([0, 1, 2, 250, 255]);
  const reference = serializer.encode('realtime_message', { topic: 'arena:turn:sync', payload });
  assert.deepEqual(encodeRivalisFrame('arena:turn:sync', payload), reference);
  const decoded = serializer.decode('realtime_message', encodeRivalisFrame('arena:turn:state', payload));
  assert.equal(decoded.topic, 'arena:turn:state');
  assert.deepEqual(new Uint8Array(decoded.payload), payload);
});

class FakeWebSocket {
  static readonly OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  binaryType = 'blob';
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: ArrayBuffer }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: Uint8Array[] = [];

  constructor(
    readonly url: string,
    readonly protocols?: string[]
  ) {
    FakeWebSocket.instances.push(this);
  }

  send(data: Uint8Array): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  receive(topic: string, payload: Uint8Array): void {
    const frame = encodeRivalisFrame(topic, payload);
    this.onmessage?.({ data: frame.buffer as ArrayBuffer });
  }

  finish(code: number, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

test('a terminal kick keeps the failed status after the follow-up disconnect', async () => {
  const globals = globalThis as unknown as { WebSocket?: unknown };
  const originalWebSocket = globals.WebSocket;
  globals.WebSocket = FakeWebSocket;
  FakeWebSocket.instances = [];
  try {
    const client = new ArenaMultiplayerClient();
    Object.assign(client as unknown as Record<string, unknown>, {
      endpoint: 'ws://local/ws',
      endpointError: '',
      runtimeTicket: 'test-ticket'
    });
    const statuses: string[] = [];
    await client.connect((status) => statuses.push(status.state));
    const socket = FakeWebSocket.instances[0]!;
    socket.open();
    assert.equal(client.getStatus().state, 'connected');

    socket.finish(4003, 'kicked');
    assert.equal(client.getStatus().state, 'failed');
    assert.equal(statuses.at(-1), 'failed', 'the disconnect event must not overwrite the kick status');
    assert.equal(FakeWebSocket.instances.length, 1, 'a terminal kick does not reconnect');
  } finally {
    if (originalWebSocket === undefined) delete globals.WebSocket;
    else globals.WebSocket = originalWebSocket;
    FakeWebSocket.instances = [];
  }
});

test('the browser socket sends frames, refreshes tickets, and stops on kicks', async () => {
  const globals = globalThis as unknown as { WebSocket?: unknown };
  const originalWebSocket = globals.WebSocket;
  globals.WebSocket = FakeWebSocket;
  FakeWebSocket.instances = [];
  try {
    const client = new RivalisBrowserSocket<'arena:turn:state'>('ws://local/ws', {
      ticketSource: 'protocol',
      reconnect: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0 },
      getTicket: () => 'fresh-ticket'
    });
    const events: string[] = [];
    const received: Uint8Array[] = [];
    client.on('client:connect', () => events.push('connect'));
    client.on('client:kicked', (info) => events.push(`kick:${info.code}`));
    client.on('client:reconnect_failed', () => events.push('failed'));
    client.on('arena:turn:state', (payload) => received.push(payload));

    client.connect('first-ticket');
    const first = FakeWebSocket.instances[0]!;
    assert.equal(first.protocols?.[0], 'first-ticket');
    first.open();
    assert.deepEqual(events, ['connect']);

    first.receive('arena:turn:state', new Uint8Array([7, 8]));
    assert.deepEqual(received, [new Uint8Array([7, 8])]);
    client.send('arena:turn:sync', new Uint8Array([1, 2]));
    assert.equal(decodeRivalisFrame(first.sent[0]!).topic, 'arena:turn:sync');

    first.finish(1006, 'network');
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(FakeWebSocket.instances.length, 2, 'a transient close reconnects');
    assert.equal(FakeWebSocket.instances[1]?.protocols?.[0], 'fresh-ticket');

    FakeWebSocket.instances[1]!.open();
    FakeWebSocket.instances[1]!.finish(4003, 'kicked');
    assert.ok(events.includes('kick:4003'));
    assert.equal(FakeWebSocket.instances.length, 2, 'a terminal kick does not reconnect');
    assert.equal(events.includes('failed'), false);
  } finally {
    if (originalWebSocket === undefined) delete globals.WebSocket;
    else globals.WebSocket = originalWebSocket;
    FakeWebSocket.instances = [];
  }
});

test('the multiplayer client stamps the active match onto a pending turn', async () => {
  const client = Object.create(ArenaMultiplayerClient.prototype) as unknown as {
    decoder: TextDecoder;
    encoder: TextEncoder;
    debug: { warn: () => void };
    setStatus: () => void;
    handlers: { onMatch?: (match: unknown) => void; onCombat?: (event: unknown) => void };
    pendingJoin: unknown;
    activeMatchId?: string;
    socketOpen: boolean;
    client: { send: () => void };
    pendingTurnResolution: { matchId?: string } | null;
    createRequestId: () => string;
    submitTurn(payload: unknown): Promise<{ status: string }>;
    handleTurnResolution(payload: Uint8Array): void;
    handleServerState(payload: Uint8Array): void;
  };
  client.decoder = new TextDecoder();
  client.encoder = new TextEncoder();
  client.debug = { warn: () => {} };
  client.setStatus = () => {};
  client.pendingJoin = { mode: 'matchmaking' };
  const matched: unknown[] = [];
  client.handlers = { onMatch: (match) => matched.push(match), onCombat: () => {} };

  client.handleServerState(new TextEncoder().encode(JSON.stringify({ status: 'matched', match: { matchId: 'match-a' } })));
  assert.equal(client.pendingJoin, null, 'a matched client must not resend its old queue join on reconnect');
  assert.equal(client.activeMatchId, 'match-a');
  assert.equal(matched.length, 1);

  client.socketOpen = true;
  client.client = { send: () => {} };
  client.pendingTurnResolution = null;
  client.createRequestId = () => 'request-a';
  Object.defineProperty(client, 'configured', { value: true });
  const pending = client.submitTurn({ turn: 1 });
  assert.equal(client.pendingTurnResolution?.matchId, 'match-a');

  client.handleTurnResolution(new TextEncoder().encode(JSON.stringify({ status: 'rejected', message: 'No active match.' })));
  assert.equal((await pending).status, 'rejected');
  assert.equal(client.pendingTurnResolution, null);

  client.handleServerState(new TextEncoder().encode(JSON.stringify({ status: 'idle' })));
  assert.equal(client.activeMatchId, undefined);
});
