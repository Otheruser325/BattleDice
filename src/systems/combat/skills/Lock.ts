import type { DiceDefinition, DiceInstanceState, DiceTargetingMode } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import type { StatusEffectApplication } from '../StatusEffects';
import { createSkillModule } from './SkillModule';

const lockModule = createSkillModule('lock', 'Lock', (meta) => meta?.hasLock === true);

export const traceLockSkill = lockModule.trace;
export const isLockSkill = lockModule.isActive;
export type LockUnlockEffect = { effect: StatusEffectApplication['effect']; duration: number; delta?: number };

export function registerLockTarget(
  target: DiceInstanceState,
  source: DiceInstanceState,
  lockDuration: number | undefined,
  persistsAfterSourceDefeat: boolean,
  unlockEffect: LockUnlockEffect | undefined,
  chainedByInstance: Map<string, string>,
  lockTurnsByInstance: Map<string, number>,
  persistentLockSourceIds: Set<string>,
  lockUnlockEffectByInstance: Map<string, LockUnlockEffect>
): void {
  chainedByInstance.set(target.instanceId, source.instanceId);
  if (lockDuration !== undefined) {
    lockTurnsByInstance.set(target.instanceId, lockDuration);
    persistentLockSourceIds.add(source.instanceId);
  } else if (persistsAfterSourceDefeat) {
    persistentLockSourceIds.add(source.instanceId);
  }
  if (unlockEffect) lockUnlockEffectByInstance.set(target.instanceId, unlockEffect);
}

export interface LockCandidate {
  die: DiceInstanceState & { gridPosition: { row: number; col: number } };
  distance: number;
}

export function selectLockCandidates(
  state: { dice: readonly DiceInstanceState[] },
  source: DiceInstanceState,
  sideTargeting: 'allies' | 'foes' | 'both',
  lockRange: number,
  chainedIds: { has(instanceId: string): boolean },
  isBoss: (die: DiceInstanceState) => boolean,
  distanceWithBoardSides: (first: DiceInstanceState, second: DiceInstanceState) => number,
  isImmune: (die: DiceInstanceState) => boolean = () => false
): DiceInstanceState[] {
  return state.dice.filter((die) => {
    if (die.instanceId === source.instanceId || die.zone !== 'board' || die.isDestroyed || !die.gridPosition) return false;
    if (isBoss(die) || isImmune(die)) return false;
    const isFoe = die.ownerId !== source.ownerId;
    const allowedOwner = isFoe ? sideTargeting !== 'allies' : sideTargeting !== 'foes';
    if (!allowedOwner || chainedIds.has(die.instanceId)) return false;
    return distanceWithBoardSides(source, die) <= lockRange;
  });
}

function buildLockUnlockEffect(meta: DiceSkillRuntimeMeta): LockUnlockEffect | undefined {
  if (!meta.lockUnlockApplyStatusEffect || !meta.statusEffect) return undefined;
  return {
    effect: meta.statusEffect,
    duration: Math.max(1, Math.floor(
      meta.disorientationDuration
      ?? meta.statusDuration
      ?? (meta as unknown as Record<string, number | undefined>)[`${meta.statusEffect}Duration`]
      ?? 1
    )),
    delta: meta.attackDelta
  };
}

export interface LockedTile {
  ownerId: 'player' | 'enemy';
  row: number;
  col: number;
  duration: number;
}

export interface LockTargetPlan {
  target: DiceInstanceState;
  duration?: number;
}

export interface SkillLockPlan {
  targets: LockTargetPlan[];
  tiles: LockedTile[];
  unlockEffect?: LockUnlockEffect;
  durationLabel: string;
}

export interface LockPlanHost {
  state: { dice: readonly DiceInstanceState[] };
  source: DiceInstanceState;
  definition: DiceDefinition;
  meta: DiceSkillRuntimeMeta;
  chainedIds: { has(instanceId: string): boolean };
  isBoss: (die: DiceInstanceState) => boolean;
  isImmune: (die: DiceInstanceState) => boolean;
  distance: (first: DiceInstanceState, second: DiceInstanceState) => number;
  effectiveRange: (source: DiceInstanceState, definition: DiceDefinition) => number;
  selectTarget: (candidates: LockCandidate[], mode: DiceTargetingMode) => DiceInstanceState | undefined;
  randomInt: (min: number, max: number) => number;
  gridSize: number;
  activeGridLockKeys: (ownerId: 'player' | 'enemy') => ReadonlySet<string>;
}

/**
 * Lock bookkeeping is a battle rule: this decides who is chained, which tiles are locked and which
 * unlock status rides along. The scene only writes the returned plan into its maps and renders it.
 */
export function planSkillLocks(host: LockPlanHost): SkillLockPlan | undefined {
  const { meta, source } = host;
  if (!isLockSkill(meta) || !source.gridPosition) return undefined;
  const sideTargeting = meta.lockSideTargeting ?? 'foes';
  const lockRange = meta.lockRange === -1
    ? Number.POSITIVE_INFINITY
    : Math.max(1, meta.lockRange ?? host.effectiveRange(source, host.definition));
  const numLocks = Math.max(1, Math.floor(meta.numLocks ?? 1));
  const unlockEffect = buildLockUnlockEffect(meta);
  const targets: LockTargetPlan[] = [];
  const tiles: LockedTile[] = [];

  if (meta.onlyLockGridTiles !== true) {
    const candidates: LockCandidate[] = selectLockCandidates(
      host.state,
      source,
      sideTargeting,
      lockRange,
      host.chainedIds,
      host.isBoss,
      host.distance,
      host.isImmune
    ).map((die) => ({
      die: die as DiceInstanceState & { gridPosition: { row: number; col: number } },
      distance: host.distance(source, die)
    }));
    const mode = meta.activeSkillTargeting ?? meta.skillTargeting ?? meta.targetingMode ?? host.definition.targetingMode ?? 'Nearest';
    for (let index = 0; index < numLocks && candidates.length > 0; index++) {
      const target = host.selectTarget(candidates, mode);
      if (!target) break;
      targets.push({ target, duration: meta.lockDuration });
      const candidateIndex = candidates.findIndex((candidate) => candidate.die.instanceId === target.instanceId);
      if (candidateIndex >= 0) candidates.splice(candidateIndex, 1);
    }
  }

  if (meta.canLockGridTiles === true) {
    const opposingOwner: 'player' | 'enemy' = source.ownerId === 'player' ? 'enemy' : 'player';
    const gridOwner: 'player' | 'enemy' = sideTargeting === 'both'
      ? (host.randomInt(0, 1) === 0 ? source.ownerId : opposingOwner)
      : sideTargeting === 'allies' ? source.ownerId : opposingOwner;
    const activeKeys = host.activeGridLockKeys(gridOwner);
    const tileDuration = meta.gridLockDuration ?? meta.lockDuration ?? 1;
    const available: Array<{ row: number; col: number }> = [];
    for (let index = 0; index < host.gridSize * host.gridSize; index++) {
      const tile = { row: Math.floor(index / host.gridSize), col: index % host.gridSize };
      if (!activeKeys.has(`${tile.row},${tile.col}`)) available.push(tile);
    }
    const tileCount = Math.min(numLocks, available.length);
    for (let index = 0; index < tileCount; index++) {
      const pickIndex = host.randomInt(0, available.length - 1);
      const tile = available.splice(pickIndex, 1)[0];
      if (!tile) continue;
      tiles.push({ ownerId: gridOwner, ...tile, duration: tileDuration });
    }
  }

  if (targets.length === 0 && tiles.length === 0) return undefined;
  return {
    targets,
    tiles,
    unlockEffect,
    durationLabel: meta.lockDuration !== undefined ? ` for ${meta.lockDuration} turns` : ''
  };
}
