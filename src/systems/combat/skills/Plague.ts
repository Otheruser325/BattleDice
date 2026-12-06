import type { DiceDefinition, DiceInstanceState, DiceOwnerId } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { applyClassProgression } from '../../ClassProgression';
import { createSkillModule } from './SkillModule';
import { registerSpawnedDie, type SpawnHostBase } from './SpawnHost';

const plagueModule = createSkillModule('plague', 'Plague', (meta) => meta?.hasPlague === true);

export const tracePlagueSkill = plagueModule.trace;
export const isPlagueSkill = plagueModule.isActive;

export interface PlagueOnKillPlan {
  typeId: string;
  healthRate: number;
  attackRate: number;
}

export function planPlagueOnKill(
  meta: DiceSkillRuntimeMeta | undefined,
  attacker: DiceInstanceState
): PlagueOnKillPlan | undefined {
  if (!isPlagueSkill(meta)) return undefined;
  const configuredType = meta!.plaguedDieType?.trim();
  return {
    typeId: !configuredType || configuredType === '{instanceId}' ? attacker.typeId : configuredType,
    healthRate: Math.max(0, Math.min(1, meta!.plaguedDieHealth ?? 1)),
    attackRate: Math.max(0, Math.min(1, meta!.plaguedDieAttack ?? 1))
  };
}

export interface PlagueSpawnInput {
  baseDefinition: DiceDefinition;
  classLevel: number;
  healthRate: number;
  attackRate: number;
  defeatedPips: number;
  defeatedPosition?: { row: number; col: number };
  defeatedBoardSide: 'player' | 'enemy';
  footprint: number;
  gridSize: number;
  isAvailable?: (row: number, col: number) => boolean;
  applyClassProgression?: (definition: DiceDefinition, classLevel: number) => DiceDefinition;
}

export interface PlagueSpawnResult {
  definition: DiceDefinition;
  pips: number;
  position: { row: number; col: number };
  boardSide: 'player' | 'enemy';
}

export function resolvePlagueSpawn(input: PlagueSpawnInput): PlagueSpawnResult | undefined {
  const gridSize = Math.max(1, Math.floor(input.gridSize));
  const footprint = Math.max(1, Math.min(gridSize, Math.floor(input.footprint)));
  const classLevel = Number.isFinite(input.classLevel) ? Math.floor(input.classLevel) : 1;
  const healthRate = Number.isFinite(input.healthRate) ? Math.max(0, Math.min(1, input.healthRate)) : 1;
  const attackRate = Number.isFinite(input.attackRate) ? Math.max(0, input.attackRate) : 1;
  const pips = Number.isFinite(input.defeatedPips) ? Math.max(1, Math.floor(input.defeatedPips)) : 1;
  const position = input.defeatedPosition;
  if (!position) return undefined;
  const row = Math.floor(position.row);
  const col = Math.floor(position.col);
  if (row < 0 || col < 0 || row + footprint > gridSize || col + footprint > gridSize) return undefined;
  if (input.isAvailable && !input.isAvailable(row, col)) return undefined;

  const scaleDefinition = input.applyClassProgression ?? applyClassProgression;
  const base = scaleDefinition(input.baseDefinition, classLevel);
  const maxHealth = Math.max(1, Math.round(Number.isFinite(base.health) ? base.health : 1));

  return {
    definition: {
      ...base,
      attack: Math.max(1, Math.round(base.attack * attackRate)),
      health: maxHealth
    },
    pips,
    position: { row, col },
    boardSide: input.defeatedBoardSide
  };
}

export interface PlagueSpawnHost extends SpawnHostBase {
  getClassLevel(attacker: DiceInstanceState): number;
  getBoardSide(die: DiceInstanceState): DiceOwnerId;
  getPips(die: DiceInstanceState): number;
}

export function spawnPlagueDie(
  attacker: DiceInstanceState,
  defeated: DiceInstanceState,
  plague: { typeId: string; healthRate: number; attackRate: number },
  host: PlagueSpawnHost
): DiceInstanceState | undefined {
  const classLevel = Math.max(1, Math.min(15, Math.floor(host.getClassLevel(attacker) || 1)));
  const base = host.readDefinition(plague.typeId);
  if (!base) return undefined;
  const ownerId = attacker.ownerId;
  const boardSide = host.getBoardSide(defeated);
  const footprint = host.getFootprint(base);
  const usedCells = host.collectOccupiedCells(boardSide);
  const spawn = resolvePlagueSpawn({
    baseDefinition: base,
    classLevel,
    healthRate: plague.healthRate,
    attackRate: plague.attackRate,
    defeatedPips: host.getPips(defeated),
    defeatedPosition: defeated.gridPosition,
    defeatedBoardSide: boardSide,
    footprint,
    gridSize: host.gridSize,
    isAvailable: (row, col) => host.canPlace(row, col, footprint, usedCells),
    applyClassProgression: (definition, level) => host.applyClassProgression(definition, level)
  });
  if (!spawn) return undefined;
  plagueModule.traceEvent({
    attacker: attacker.instanceId,
    defeated: defeated.instanceId,
    typeId: plague.typeId,
    healthRate: plague.healthRate,
    position: spawn.position
  });
  const effectiveDefinition = host.applyDungeonCardDefinition(spawn.definition, ownerId, classLevel);
  const maxHealth = Math.max(1, Math.floor(effectiveDefinition.health));
  const currentHealth = Math.max(1, Math.min(maxHealth, Math.round(maxHealth * plague.healthRate)));
  const spawned: DiceInstanceState = {
    instanceId: host.nextInstanceId(ownerId, plague.typeId),
    typeId: plague.typeId,
    ownerId,
    zone: 'board',
    maxHealth,
    currentHealth,
    isDestroyed: false,
    hasFinishedAttacking: true,
    attacksRemaining: 0,
    gridPosition: spawn.position
  };
  host.addDie(spawned);
  registerSpawnedDie(host.spawnStore, spawned, {
    classLevel,
    definition: spawn.definition,
    pips: spawn.pips,
    parentInstanceId: attacker.instanceId,
    boardSide: spawn.boardSide
  });
  return spawned;
}
