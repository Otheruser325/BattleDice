import { autoPlaceBoard, getCombatFootprint, GRID_SIZE } from './engine.js';
import type { CombatState, DiceDefinition, OwnerId } from './types.js';

export function mirrorBoardColumn(owner: OwnerId, footprint: number, column: number): number {
  return owner === 'enemy' ? GRID_SIZE - footprint - column : column;
}

export type BoardSubmission = {
  ownerId: 'player';
  instanceId: string;
  typeId: string;
  gridPosition: { row: number; col: number };
};

export function buildBoardSubmission(
  state: CombatState,
  definitions: Map<string, DiceDefinition>,
  owner: OwnerId,
  seed: string,
  turn: number
): BoardSubmission[] | null {
  const planned = structuredClone(state);
  autoPlaceBoard(planned, definitions, owner, seed, turn);
  const dice: BoardSubmission[] = [];
  for (const die of planned.dice) {
    if (die.ownerId !== owner || die.isDestroyed) continue;
    if (!die.gridPosition) return null;
    const footprint = getCombatFootprint(planned, definitions, die);
    dice.push({
      ownerId: 'player',
      instanceId: die.instanceId,
      typeId: die.typeId,
      gridPosition: {
        row: die.gridPosition.row,
        col: mirrorBoardColumn(owner, footprint, die.gridPosition.col)
      }
    });
  }
  return dice;
}
