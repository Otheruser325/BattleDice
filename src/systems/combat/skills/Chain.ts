import type { DiceDefinition, DiceInstanceState, DiceTargetingMode, MatchBattleState } from '../../../types/game';
import {
  CHAIN_NO_TARGET_CAP,
  getChainTargetLimit,
  resolvePipScaledDamage,
  type DiceSkillRuntimeMeta
} from '../../DiceSkills';
import { getClosestConnectedBoardOffset, getConnectedBoardDistance } from '../CombatRange';
import { securePick } from '../../../utils/RandomManager';
import { createSkillModule } from './SkillModule';

const chainModule = createSkillModule('chain', 'Chain', (meta) => meta?.hasChain === true);


export const traceChainSkill = chainModule.trace;
export const isChainSkill = chainModule.isActive;

export function resolveChainDamageAmount(
  meta: DiceSkillRuntimeMeta | undefined,
  definition: DiceDefinition,
  pips: number
): number {
  return resolvePipScaledDamage(meta?.chainDamage, definition.attack, meta?.chainDamageRate, meta?.chainDamageRatesByPip, pips);
}

export function selectChainTarget(
  candidates: Array<{ die: DiceInstanceState; distance: number }>,
  mode: DiceTargetingMode
): DiceInstanceState | undefined {
  if (candidates.length === 0) return undefined;
  if (mode === 'Random') return securePick(candidates)?.die;
  const sorted = [...candidates].sort((a, b) => {
    if (mode === 'Strongest') return b.die.currentHealth - a.die.currentHealth || a.distance - b.distance;
    if (mode === 'Weakest') return a.die.currentHealth - b.die.currentHealth || a.distance - b.distance;
    return mode === 'Furthest'
      ? b.distance - a.distance || a.die.instanceId.localeCompare(b.die.instanceId)
      : a.distance - b.distance || a.die.instanceId.localeCompare(b.die.instanceId);
  });
  return sorted[0]?.die;
}

export interface ChainEffectPlan {
  target: DiceInstanceState;
  damage: number;
}

export function planChainEffect(input: {
  meta: DiceSkillRuntimeMeta | undefined;
  definition: DiceDefinition;
  attacker: DiceInstanceState;
  target: DiceInstanceState;
  candidates: readonly DiceInstanceState[];
  pips: number;
  footprintForDie?: (die: DiceInstanceState) => number;
  boardSideForDie?: (die: DiceInstanceState) => DiceInstanceState['ownerId'];
}): ChainEffectPlan | undefined {
  if (!isChainSkill(input.meta)) return undefined;
  const chainRange = Math.max(1, Math.floor(
    typeof input.meta?.chainRange === 'number' && Number.isFinite(input.meta.chainRange)
      ? input.meta.chainRange
      : (typeof input.definition.range === 'number' && Number.isFinite(input.definition.range) ? input.definition.range : 1)
  ));
  const candidates = input.candidates
    .filter((die) => die.instanceId !== input.target.instanceId && die.ownerId !== input.attacker.ownerId && Boolean(die.gridPosition))
    .map((die) => ({
      die,
      distance: getConnectedBoardDistance(input.target, die, input.boardSideForDie, input.footprintForDie)
    }))
    .filter(({ distance }) => distance <= chainRange);
  const target = selectChainTarget(candidates, input.meta?.skillTargeting ?? input.meta?.targetingMode ?? 'Nearest');
  if (!target) return undefined;
  return { target, damage: resolveChainDamageAmount(input.meta, input.definition, input.pips) };
}

export interface BattleChainHost {
  getState(): MatchBattleState;
  getDefinition(die: DiceInstanceState): DiceDefinition | undefined;
  getBoardSide(die: DiceInstanceState): 'player' | 'enemy';
  getFootprint(die: DiceInstanceState): number;
  getHitInstanceIds(): ReadonlySet<string>;
  selectTarget(
    candidates: Array<{ die: DiceInstanceState & { gridPosition: { row: number; col: number } }; distance: number }>,
    mode: DiceTargetingMode
  ): DiceInstanceState | undefined;
}

/** Chain jumps are a battle rule: the scene supplies targeting callbacks but the module owns the sequence. */
export class BattleChainController {
  constructor(private readonly host: BattleChainHost) {}

  getSequence(
    attacker: DiceInstanceState,
    firstTarget: DiceInstanceState | undefined,
    meta: DiceSkillRuntimeMeta
  ): DiceInstanceState[] {
    if (!firstTarget?.gridPosition) return [];
    const limit = getChainTargetLimit(meta);
    const hitInstanceIds = this.host.getHitInstanceIds();
    if (limit === 0) return hitInstanceIds.has(firstTarget.instanceId) ? [] : [firstTarget];
    const maxExtraJumps = limit === CHAIN_NO_TARGET_CAP ? Number.POSITIVE_INFINITY : Math.max(0, limit - 1);
    const visited = new Set<string>([attacker.instanceId, ...hitInstanceIds]);
    const sequence: DiceInstanceState[] = [];
    let extraJumps = 0;
    let current: DiceInstanceState | undefined = firstTarget;
    while (current) {
      const isPrimary = current.instanceId === firstTarget.instanceId;
      if (!isPrimary && extraJumps >= maxExtraJumps) break;
      if (!visited.has(current.instanceId)) {
        sequence.push(current);
        visited.add(current.instanceId);
        if (!isPrimary) extraJumps += 1;
      }
      current = this.findNext(attacker, current, meta, visited);
    }
    return sequence;
  }

  getNext(attacker: DiceInstanceState, primaryTarget: DiceInstanceState, meta: DiceSkillRuntimeMeta): DiceInstanceState | undefined {
    return this.findNext(attacker, primaryTarget, meta, this.host.getHitInstanceIds());
  }

  private findNext(
    attacker: DiceInstanceState,
    primaryTarget: DiceInstanceState,
    meta: DiceSkillRuntimeMeta,
    excludeInstanceIds: ReadonlySet<string>
  ): DiceInstanceState | undefined {
    const definition = this.host.getDefinition(attacker);
    if (!definition || !primaryTarget.gridPosition) return undefined;
    const chainRange = Math.max(1, Math.floor(
      typeof meta.chainRange === 'number' && Number.isFinite(meta.chainRange)
        ? meta.chainRange
        : (typeof definition.range === 'number' && Number.isFinite(definition.range) ? definition.range : 1)
    ));
    const mode = meta.activeSkillTargeting ?? meta.skillTargeting ?? meta.targetingMode ?? definition.targetingMode ?? 'Nearest';
    const hitInstanceIds = this.host.getHitInstanceIds();
    const inRange = this.host.getState().dice
      .filter((die): die is DiceInstanceState & { gridPosition: { row: number; col: number } } =>
        die.instanceId !== primaryTarget.instanceId
        && !excludeInstanceIds.has(die.instanceId)
        && !hitInstanceIds.has(die.instanceId)
        && die.ownerId === primaryTarget.ownerId
        && die.ownerId !== attacker.ownerId
        && die.zone === 'board'
        && !die.isDestroyed
        && Boolean(die.gridPosition)
      )
      .map((die) => ({
        die,
        ...getClosestConnectedBoardOffset(
          primaryTarget,
          die,
          (candidate) => this.host.getBoardSide(candidate),
          (candidate) => this.host.getFootprint(candidate)
        )
      }))
      .filter(({ distance }) => distance <= chainRange);

    const rowCandidates = inRange.filter(({ rowOffset }) => rowOffset === 0);
    const candidates = (rowCandidates.length > 0
      ? rowCandidates
      : inRange.filter(({ rowOffset, colOffset }) =>
        rowOffset !== 0 && (colOffset === 0 || Math.abs(rowOffset) === Math.abs(colOffset))
      ))
      .map(({ die, distance }) => ({ die, distance }));
    return this.host.selectTarget(candidates, mode as DiceTargetingMode);
  }
}
