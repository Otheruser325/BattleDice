import { toClientState } from './engine.js';
import type { ClientBattleState, CombatDie, CombatEvent, CombatState, DiceDefinition, OwnerId } from './types.js';

const GRID_SIZE = 5;
const MAX_BEATS = 120;
const DEFAULT_ACCENT = '#ffcf7a';

export type ViewerSide = 'self' | 'opponent';

export interface BeatEntity {
  side: ViewerSide;
  instanceId: string;
  typeId: string;
  title: string;
  accent: string;
  gridPosition?: { row: number; col: number };
}

export interface EntitySnapshot {
  instanceId: string;
  hp: number;
  maxHp: number;
  shield: number;
  shieldTurns?: number;
  zone: 'hand' | 'board' | 'eliminated';
  isDestroyed: boolean;
}

export type CombatBeatMotion =
  | 'none'
  | 'strike'
  | 'projectile'
  | 'impact'
  | 'heal'
  | 'shield'
  | 'status'
  | 'defeat'
  | 'revive'
  | 'summon';

export interface CombatBeat {
  id: string;
  sequence: number;
  kind: CombatEvent['kind'];
  motion: CombatBeatMotion;
  text: string;
  actor: BeatEntity | null;
  target: BeatEntity | null;
  amount?: number;
  absorbed?: number;
  critical?: boolean;
  accent: string;
  durationMs: number;
  before?: EntitySnapshot;
  after?: EntitySnapshot;
}

export interface CombatPresentation {
  version: 1;
  matchId: string;
  turn: number;
  startState: ClientBattleState;
  beats: CombatBeat[];
  totalDurationMs: number;
}

type CatalogLookup = { get(typeId: string): DiceDefinition | undefined };

const BEAT_DURATIONS: Record<CombatEvent['kind'], number> = {
  round: 500,
  attack: 350,
  damage: 350,
  heal: 350,
  shield: 300,
  status: 250,
  defeat: 400,
  revive: 400,
  skill: 300,
  summon: 350,
  info: 250
};

const BEAT_MOTIONS: Record<CombatEvent['kind'], CombatBeatMotion> = {
  round: 'none',
  attack: 'projectile',
  damage: 'impact',
  heal: 'heal',
  shield: 'shield',
  status: 'status',
  defeat: 'defeat',
  revive: 'revive',
  skill: 'status',
  summon: 'summon',
  info: 'none'
};

const SNAPSHOT_KINDS = new Set<CombatEvent['kind']>(['damage', 'heal', 'shield', 'defeat', 'revive']);

function sanitizeAccent(value: string | undefined): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : DEFAULT_ACCENT;
}

function snapshotOf(die: CombatDie): EntitySnapshot {
  return {
    instanceId: die.instanceId,
    hp: Math.max(0, die.currentHealth),
    maxHp: Math.max(1, die.maxHealth),
    shield: Math.max(0, die.shieldHp),
    ...(die.shieldHp > 0 ? { shieldTurns: die.shieldTurns } : {}),
    zone: die.zone,
    isDestroyed: die.isDestroyed
  };
}

function entityFor(
  die: CombatDie,
  selfOwner: OwnerId,
  definitions: Map<string, DiceDefinition>,
  catalog: CatalogLookup,
  positionOverride?: CombatDie['gridPosition']
): BeatEntity {
  const definition = definitions.get(die.instanceId) ?? definitions.get(die.typeId) ?? catalog.get(die.typeId);
  const transformed = die.transformIndex !== undefined
    ? definition?.transformStats?.[die.transformIndex]
    : undefined;
  const footprint = Math.max(1, Math.floor(transformed?.footprint ?? definition?.footprint ?? 1));
  const position = positionOverride ?? die.gridPosition;
  const gridPosition = position
    ? {
        row: position.row,
        col: selfOwner === 'enemy'
          ? GRID_SIZE - footprint - position.col
          : position.col
      }
    : undefined;
  return {
    side: die.ownerId === selfOwner ? 'self' : 'opponent',
    instanceId: die.instanceId,
    typeId: die.typeId,
    title: transformed?.title ?? definition?.title ?? die.typeId,
    accent: sanitizeAccent(transformed?.accent ?? definition?.accent),
    ...(gridPosition ? { gridPosition } : {})
  };
}

function findDie(state: CombatState, instanceId: string | undefined): CombatDie | undefined {
  if (!instanceId) return undefined;
  return state.dice.find((die) => die.instanceId === instanceId);
}

function applySnapshotEvent(
  snapshots: Map<string, EntitySnapshot>,
  event: CombatEvent,
  afterState: CombatState
): { before?: EntitySnapshot; after?: EntitySnapshot } {
  const instanceId = event.targetId;
  if (!instanceId) return {};
  const current = snapshots.get(instanceId);
  if (!current) return {};
  const before = { ...current };
  const amount = Number.isFinite(event.amount) ? Math.max(0, event.amount ?? 0) : 0;
  const absorbed = Number.isFinite(event.absorbed) ? Math.max(0, event.absorbed ?? 0) : 0;
  let next = current;

  if (event.kind === 'damage') {
    const hp = Math.max(0, before.hp - amount);
    const shield = Math.max(0, before.shield - absorbed);
    next = {
      ...before,
      hp,
      shield,
      ...(shield > 0 ? { shieldTurns: before.shieldTurns } : { shieldTurns: undefined }),
      isDestroyed: hp <= 0,
      zone: hp <= 0 ? 'eliminated' : before.zone
    };
  } else if (event.kind === 'heal') {
    next = { ...before, hp: Math.min(before.maxHp, before.hp + amount) };
  } else if (event.kind === 'shield') {
    next = { ...before, shield: before.shield + amount, shieldTurns: before.shieldTurns ?? 1 };
  } else if (event.kind === 'defeat') {
    next = { ...before, hp: 0, shield: 0, shieldTurns: undefined, isDestroyed: true, zone: 'eliminated' };
  } else if (event.kind === 'revive') {
    const finalDie = findDie(afterState, instanceId);
    const hp = finalDie && !finalDie.isDestroyed && finalDie.currentHealth > 0
      ? finalDie.currentHealth
      : Math.max(1, before.maxHp);
    next = { ...before, hp, shield: 0, shieldTurns: undefined, isDestroyed: false, zone: 'board' };
  }

  snapshots.set(instanceId, next);
  return { before, after: { ...next } };
}

export function buildCombatPresentation(
  matchId: string,
  turn: number,
  selfOwner: OwnerId,
  events: CombatEvent[],
  beforeState: CombatState,
  afterState: CombatState,
  definitions: Map<string, DiceDefinition>,
  catalog: CatalogLookup
): CombatPresentation {
  const snapshots = new Map<string, EntitySnapshot>();
  for (const die of beforeState.dice) snapshots.set(die.instanceId, snapshotOf(die));
  for (const die of afterState.dice) {
    if (!snapshots.has(die.instanceId)) snapshots.set(die.instanceId, snapshotOf(die));
  }

  const beats: CombatBeat[] = [];
  let totalDurationMs = 0;
  let sequence = 0;

  for (const event of events) {
    sequence += 1;
    const isPriority = event.kind === 'round'
      || event.kind === 'defeat'
      || event.kind === 'revive'
      || event.kind === 'summon';
    if (beats.length >= MAX_BEATS && !isPriority) continue;

    const actorDie = findDie(beforeState, event.sourceId) ?? findDie(afterState, event.sourceId);
    const targetDie = event.kind === 'revive'
      ? findDie(afterState, event.targetId) ?? findDie(beforeState, event.targetId)
      : findDie(beforeState, event.targetId) ?? findDie(afterState, event.targetId);
    const actor = actorDie ? entityFor(actorDie, selfOwner, definitions, catalog) : null;
    const target = targetDie
      ? entityFor(targetDie, selfOwner, definitions, catalog, event.kind === 'revive' ? event.position : undefined)
      : null;
    const snapshotsForBeat = SNAPSHOT_KINDS.has(event.kind)
      ? applySnapshotEvent(snapshots, event, afterState)
      : {};
    const durationMs = BEAT_DURATIONS[event.kind];
    beats.push({
      id: `${turn}:${sequence}`,
      sequence,
      kind: event.kind,
      motion: BEAT_MOTIONS[event.kind],
      text: event.text,
      actor,
      target,
      ...(event.amount !== undefined ? { amount: event.amount } : {}),
      ...(event.absorbed !== undefined ? { absorbed: event.absorbed } : {}),
      ...(event.critical !== undefined ? { critical: event.critical } : {}),
      accent: sanitizeAccent(actor?.accent ?? target?.accent ?? DEFAULT_ACCENT),
      durationMs,
      ...snapshotsForBeat
    });
    totalDurationMs += durationMs;
  }

  return {
    version: 1,
    matchId,
    turn,
    startState: toClientState(beforeState, definitions, selfOwner, true),
    beats,
    totalDurationMs
  };
}
