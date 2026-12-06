import type { DiceDefinition, DiceInstanceState, DiceOwnerId } from '../../../types/game';

export interface SpawnedDieRegistration {
  classLevel: number;
  definition: DiceDefinition;
  pips?: number;
  parentInstanceId?: string;
  boardSide?: DiceOwnerId;
}

export interface SpawnHostBase {
  gridSize: number;
  readDefinition(typeId: string): DiceDefinition | undefined;
  getFootprint(definition: DiceDefinition): number;
  collectOccupiedCells(ownerId: DiceOwnerId): Set<string>;
  canPlace(row: number, col: number, footprint: number, usedCells: Set<string>): boolean;
  nextInstanceId(ownerId: DiceOwnerId, typeId: string): string;
  addDie(die: DiceInstanceState): void;
  applyClassProgression(definition: DiceDefinition, classLevel: number): DiceDefinition;
  applyDungeonCardDefinition(definition: DiceDefinition, ownerId: DiceOwnerId, classLevel: number): DiceDefinition;
  spawnStore: SpawnedDieStore;
}

export interface SpawnedDieStore {
  instanceClassLevels: Map<string, number>;
  instanceDefinitionOverrides: Map<string, DiceDefinition>;
  summonedByInstance: Map<string, string>;
  infiltratedBoardSideByInstance: Map<string, DiceOwnerId>;
  playerPips: Map<string, number>;
  enemyPips: Map<string, number>;
  recordCombanitySummon(instanceId: string, ownerId: DiceOwnerId): void;
}

export function registerSpawnedDie(
  store: SpawnedDieStore,
  die: DiceInstanceState,
  registration: SpawnedDieRegistration
): void {
  store.instanceClassLevels.set(die.instanceId, registration.classLevel);
  store.instanceDefinitionOverrides.set(die.instanceId, registration.definition);
  if (registration.parentInstanceId !== undefined) {
    store.summonedByInstance.set(die.instanceId, registration.parentInstanceId);
  }
  store.recordCombanitySummon(die.instanceId, die.ownerId);
  if (registration.boardSide !== undefined) {
    if (registration.boardSide === die.ownerId) store.infiltratedBoardSideByInstance.delete(die.instanceId);
    else store.infiltratedBoardSideByInstance.set(die.instanceId, registration.boardSide);
  }
  if (registration.pips !== undefined) {
    if (die.ownerId === 'player') store.playerPips.set(die.instanceId, registration.pips);
    else store.enemyPips.set(die.instanceId, registration.pips);
  }
}
