import type { DiceDefinition, DiceInstanceState, DiceOwnerId } from '../../../types/game';
import { getValidSkillDefinitions } from '../../DiceSkills';
import { createSkillModule } from './SkillModule';
import { registerSpawnedDie, type SpawnHostBase } from './SpawnHost';

const summonModule = createSkillModule('summon', 'Summon', (meta) => meta?.hasSummon === true);

export const traceSummonSkill = summonModule.trace;

export function pickRandomSummonTypeId(
  definitions: Iterable<DiceDefinition>,
  excludeTypeId: string,
  randomInt: (min: number, max: number) => number
): string | undefined {
  const candidates = [...definitions].filter((definition) =>
    definition.typeId !== excludeTypeId
    && definition.isBoss !== true
    && definition.isMinion !== true
    && definition.health > 0
  );
  if (candidates.length === 0) return undefined;
  return candidates[randomInt(0, candidates.length - 1)]?.typeId;
}

export interface PatternedSummonPlacementInput {
  pattern?: ReadonlyArray<[number, number]>;
  parentPosition?: { row: number; col: number };
  footprint: number;
  gridSize: number;
  canPlace: (row: number, col: number) => boolean;
  bounds?: { min: number; max: number };
}

function findPatternedSummonPosition(input: PatternedSummonPlacementInput): { row: number; col: number } | undefined {
  if (!input.parentPosition) return undefined;
  for (const [rowOffset, colOffset] of input.pattern ?? []) {
    const row = input.parentPosition.row + Math.trunc(rowOffset);
    const col = input.parentPosition.col + Math.trunc(colOffset);
    const inBounds = row >= 0
      && col >= 0
      && row <= input.gridSize - input.footprint
      && col <= input.gridSize - input.footprint;
    if (inBounds && input.canPlace(row, col) && (!input.bounds || (col >= input.bounds.min && col <= input.bounds.max))) {
      return { row, col };
    }
  }
  return undefined;
}

export interface SummonDiePlacementInput {
  ownerId: DiceOwnerId;
  typeId: string;
  definition: DiceDefinition;
  baseDefinition: DiceDefinition;
  footprint: number;
  gridSize: number;
  pattern?: ReadonlyArray<[number, number]>;
  parentPosition?: { row: number; col: number };
  bounds?: { min: number; max: number };
  canPlace: (row: number, col: number) => boolean;
  findRandomPosition: () => { row: number; col: number } | undefined;
  bodySides: number;
  allowRoll?: boolean;
  instanceId: string;
  randomInt: (min: number, max: number) => number;
  computeAttackCount: (instanceId: string, pips: number) => number;
}

export interface SummonDiePlacementPlan {
  minion: DiceInstanceState;
  pips?: number;
}

export function planSummonedDie(input: SummonDiePlacementInput): SummonDiePlacementPlan | undefined {
  const position = findPatternedSummonPosition({
    pattern: input.pattern,
    parentPosition: input.parentPosition,
    footprint: input.footprint,
    gridSize: input.gridSize,
    canPlace: input.canPlace,
    bounds: input.bounds
  }) ?? input.findRandomPosition();
  if (!position || position.row < 0 || position.col < 0 || position.row >= input.gridSize || position.col >= input.gridSize) return undefined;
  const maxHealth = Math.max(1, Math.floor(input.definition.health ?? input.baseDefinition.health ?? 1));
  const pips = input.allowRoll ? input.randomInt(1, input.bodySides > 0 ? input.bodySides : 6) : undefined;
  const attacksRemaining = pips === undefined ? 0 : input.computeAttackCount(input.instanceId, pips);
  return {
    pips,
    minion: {
      instanceId: input.instanceId,
      ownerId: input.ownerId,
      typeId: input.typeId,
      currentHealth: maxHealth,
      maxHealth,
      attacksRemaining,
      hasFinishedAttacking: attacksRemaining <= 0,
      isDestroyed: false,
      zone: 'board',
      gridPosition: { row: position.row, col: position.col }
    }
  };
}

export interface SummonSpawnHost extends SpawnHostBase {
  hasDefinition(typeId: string): boolean;
  cacheDefinition(typeId: string, definition: DiceDefinition): void;
  findRandomPosition(input: {
    ownerId: DiceOwnerId;
    footprint: number;
    usedCells: Set<string>;
    range: number;
    bounds?: { min: number; max: number };
  }): { row: number; col: number } | undefined;
  bodySides(ownerId: DiceOwnerId, typeId: string): number;
  randomInt(min: number, max: number): number;
  computeAttackCount(instanceId: string, pips: number): number;
}

export interface SummonSpawnOptions {
  parent?: DiceInstanceState;
  pattern?: Array<[number, number]>;
  allowRoll?: boolean;
}

/**
 * Resolves a summoned die end to end: definition, class scale, dungeon-card overlay, placement and
 * all per-instance bookkeeping. The scene only supplies storage and board primitives, so a summon
 * cannot register its die without also registering its definition and class level.
 */
export function spawnSummonedDie(
  ownerId: DiceOwnerId,
  typeId: string,
  classLevel: number,
  options: SummonSpawnOptions,
  host: SummonSpawnHost
): DiceInstanceState | undefined {
  const cached = host.readDefinition(typeId);
  if (!cached) return undefined;
  const isCached = host.hasDefinition(typeId);
  const baseDefinition = isCached ? cached : { ...cached, skills: getValidSkillDefinitions(cached) };
  if (!isCached) host.cacheDefinition(typeId, baseDefinition);
  const safeClassLevel = Math.max(1, Math.min(15, Math.floor(classLevel || 1)));
  const classDefinition = host.applyClassProgression(baseDefinition, safeClassLevel);
  const definition = host.applyDungeonCardDefinition(classDefinition, ownerId, safeClassLevel);
  const footprint = host.getFootprint(definition);
  const usedCells = host.collectOccupiedCells(ownerId);
  const range = Math.max(1, Math.floor(definition.range ?? baseDefinition.range ?? 1));
  const bounds = ownerId === 'enemy'
    ? { min: range >= 7 ? 2 : range >= 6 ? 1 : 0, max: host.gridSize - footprint }
    : undefined;
  const instanceId = host.nextInstanceId(ownerId, typeId);
  const plan = planSummonedDie({
    ownerId,
    typeId,
    definition,
    baseDefinition,
    footprint,
    gridSize: host.gridSize,
    pattern: options.pattern,
    parentPosition: options.parent?.gridPosition,
    bounds,
    canPlace: (row, col) => host.canPlace(row, col, footprint, usedCells),
    findRandomPosition: () => host.findRandomPosition({ ownerId, footprint, usedCells, range, bounds }),
    bodySides: host.bodySides(ownerId, typeId),
    allowRoll: options.allowRoll,
    instanceId,
    randomInt: host.randomInt,
    computeAttackCount: host.computeAttackCount
  });
  if (!plan) return undefined;

  const minion = plan.minion;
  host.addDie(minion);
  registerSpawnedDie(host.spawnStore, minion, {
    classLevel: safeClassLevel,
    definition: classDefinition,
    pips: plan.pips,
    parentInstanceId: options.parent?.instanceId
  });
  return minion;
}

export interface SummonPlacementHost {
  getClassLevel(parent: DiceInstanceState): number;
  pickRandomType(parent: DiceInstanceState): string | undefined;
  summon(
    parent: DiceInstanceState,
    typeId: string,
    classLevel: number,
    options: { parent: DiceInstanceState; pattern?: Array<[number, number]>; allowRoll?: boolean }
  ): DiceInstanceState | undefined;
  rollback(instanceIds: string[]): void;
}

interface SummonPlacementOutcome {
  dice: DiceInstanceState[];
  requested: number;
  summonType: string;
  partial: boolean;
}

export interface SummonOutcomeHost extends SummonPlacementHost {
  destroySummoner(parent: DiceInstanceState): void;
  log(message: string): void;
  render(): void;
  getDieName(die: DiceInstanceState): string;
}

export interface SummonPlacementResult {
  summonType: string;
  summonCount?: number;
  summonPattern?: Array<[number, number]>;
  summonAllowRoll?: boolean;
}

export interface SummonOutcomeResult extends Partial<SummonPlacementResult> {
  summonSelfTransform?: boolean;
}

export function applySummonPlacement(
  parent: DiceInstanceState,
  result: SummonPlacementResult,
  host: SummonPlacementHost
): SummonPlacementOutcome {
  const requested = Math.max(1, Math.floor(result.summonCount ?? 1));
  const summonedDice: DiceInstanceState[] = [];
  for (let summonIndex = 0; summonIndex < requested; summonIndex++) {
    const typeId = result.summonType === 'Random'
      ? host.pickRandomType(parent)
      : result.summonType;
    if (!typeId) continue;
    const summoned = host.summon(parent, typeId, host.getClassLevel(parent), {
      parent,
      pattern: result.summonPattern,
      allowRoll: result.summonAllowRoll
    });
    if (summoned) summonedDice.push(summoned);
  }
  if (summonedDice.length > 0 && summonedDice.length < requested) {
    host.rollback(summonedDice.map((die) => die.instanceId));
    return { dice: [], requested, summonType: result.summonType, partial: true };
  }
  if (summonedDice.length > 0) {
    summonModule.traceEvent({ source: parent.instanceId, summonType: result.summonType, count: summonedDice.length });
  }
  return { dice: summonedDice, requested, summonType: result.summonType, partial: false };
}

export function applySummonOutcome(
  parent: DiceInstanceState,
  result: SummonOutcomeResult,
  host: SummonOutcomeHost
): DiceInstanceState[] {
  if (!result.summonType) return [];
  const placement = applySummonPlacement(parent, { ...result, summonType: result.summonType }, host);
  const summonCount = placement.requested;
  const summonedDice = placement.dice;
  if (placement.partial) {
    host.log(`${host.getDieName(parent)} could not summon all ${summonCount} ${result.summonType === 'Random' ? 'random dice' : result.summonType + 's'} (no room).`);
    return [];
  }
  if (summonedDice.length === 0) {
    host.log(`${host.getDieName(parent)} failed to summon ${result.summonType} (no room).`);
    return [];
  }
  host.log(`✨ ${host.getDieName(parent)} summons ${summonedDice.length} ${result.summonType === 'Random' ? 'random die' : result.summonType}${summonedDice.length === 1 ? '' : 's'}!`);
  if (result.summonSelfTransform && summonedDice.length >= summonCount) {
    host.destroySummoner(parent);
    host.log(`${host.getDieName(parent)} transforms into ${summonedDice.map((die) => host.getDieName(die)).join(' and ')}!`);
    host.render();
  }
  return summonedDice;
}
