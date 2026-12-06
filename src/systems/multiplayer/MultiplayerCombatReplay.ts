import type {
  ArenaCombatBeat,
  ArenaCombatEntitySnapshot,
  ArenaCombatPresentation,
  ArenaMultiplayerCombatEvent
} from './ArenaMultiplayerClient';
import type { DiceInstanceState } from '../../types/game';

export const MAX_PRESENTATION_BEATS = 120;
export const PRESENTATION_REPLAY_CAP_MS = 2_800;

export function canReplayPresentation(event: ArenaMultiplayerCombatEvent): boolean {
  const presentation = event.presentation;
  return presentation?.version === 1
    && presentation.startState !== undefined
    && presentation.startState !== null
    && presentation.beats.length > 0;
}

const PRIORITY_BEAT_KINDS = new Set<ArenaCombatBeat['kind']>(['round', 'defeat', 'revive', 'summon']);

export function getPresentationReplayBeats(presentation: ArenaCombatPresentation): ArenaCombatBeat[] {
  if (presentation.version !== 1) return [];
  const beats: ArenaCombatBeat[] = [];
  for (const beat of presentation.beats) {
    if (beats.length >= MAX_PRESENTATION_BEATS && !PRIORITY_BEAT_KINDS.has(beat.kind)) continue;
    beats.push(beat);
  }
  return beats;
}

export function getPresentationReplayScale(
  beats: ArenaCombatBeat[],
  capMs = PRESENTATION_REPLAY_CAP_MS
): number {
  const totalDuration = beats.reduce((sum, beat) => sum + Math.max(1, beat.durationMs || 1), 0);
  return totalDuration > capMs ? capMs / totalDuration : 1;
}

export function advancePresentationLog(
  lines: readonly string[],
  fromIndex: number,
  throughSequence: number
): { lines: string[]; nextIndex: number } {
  const start = Math.max(0, Math.min(lines.length, Math.floor(fromIndex)));
  const end = Math.max(start, Math.min(lines.length, Math.floor(throughSequence)));
  return { lines: lines.slice(start, end), nextIndex: end };
}

export function getUnloggedPresentationLines(lines: readonly string[], loggedCount: number): string[] {
  const start = Math.max(0, Math.min(lines.length, Math.floor(loggedCount)));
  return lines.slice(start);
}

export function applySnapshotToDice(
  dice: readonly DiceInstanceState[],
  snapshot: ArenaCombatEntitySnapshot,
  gridPosition?: { row: number; col: number },
  destroyOnZero = true
): DiceInstanceState[] {
  const destroyed = snapshot.isDestroyed || snapshot.hp <= 0;
  return dice.map((die) => {
    if (die.instanceId !== snapshot.instanceId) return die;
    const shield = Math.max(0, snapshot.shield);
    const removed = destroyOnZero && destroyed;
    return {
      ...die,
      maxHealth: Math.max(1, snapshot.maxHp),
      currentHealth: destroyed ? 0 : Math.max(0, snapshot.hp),
      isDestroyed: removed,
      zone: removed ? 'eliminated' : (destroyed ? die.zone : snapshot.zone),
      gridPosition: removed ? undefined : (gridPosition ?? die.gridPosition),
      ...(shield > 0
        ? { shieldHp: shield, shieldTurns: snapshot.shieldTurns ?? die.shieldTurns ?? 1 }
        : { shieldHp: undefined, shieldTurns: undefined })
    };
  });
}
