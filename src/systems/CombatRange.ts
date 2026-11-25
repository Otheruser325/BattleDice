import type { DiceInstanceState, DiceOwnerId } from '../types/game';

export const ARENA_GRID_SIZE = 5;

function getBoardSideForDistance(die: DiceInstanceState): DiceOwnerId {
  return die.ownerId;
}

function getRelativeEnemyColumn(attacker: DiceInstanceState, target: DiceInstanceState): number {
  const targetCol = target.gridPosition?.col ?? 0;
  if (attacker.ownerId === target.ownerId) return targetCol;
  return (ARENA_GRID_SIZE - 1) - targetCol;
}

export function getCombatDistance(
  attacker: DiceInstanceState,
  target: DiceInstanceState,
  footprintForDie?: (die: DiceInstanceState) => number
): number {
  if (!attacker.gridPosition || !target.gridPosition) return Number.POSITIVE_INFINITY;

  const attackerFootprint = Math.max(1, Math.floor(footprintForDie?.(attacker) ?? 1));
  const targetFootprint = Math.max(1, Math.floor(footprintForDie?.(target) ?? 1));
  let best = Number.POSITIVE_INFINITY;
  for (let attackerRow = 0; attackerRow < attackerFootprint; attackerRow++) {
    for (let attackerCol = 0; attackerCol < attackerFootprint; attackerCol++) {
      for (let targetRow = 0; targetRow < targetFootprint; targetRow++) {
        for (let targetCol = 0; targetCol < targetFootprint; targetCol++) {
          const source = {
            ...attacker,
            gridPosition: { row: attacker.gridPosition.row + attackerRow, col: attacker.gridPosition.col + attackerCol }
          };
          const destination = {
            ...target,
            gridPosition: { row: target.gridPosition.row + targetRow, col: target.gridPosition.col + targetCol }
          };
          const attackerBoardCol = source.gridPosition.col;
          const relativeTargetCol = getRelativeEnemyColumn(source, destination);
          best = Math.min(best, Math.abs(attackerBoardCol - relativeTargetCol) + 1);
        }
      }
    }
  }
  return best;
}

export function getFootprintAdjustedRange(range: number, _footprint: number | undefined): number {
  const baseRange = Number.isFinite(range) ? Math.floor(range) : 1;
  return Math.max(1, baseRange);
}

export function getDisplayedRangeCoverage(
  attacker: DiceInstanceState,
  range: number,
  footprintForDie?: (die: DiceInstanceState) => number
): { columns: number[]; tileCount: number } {
  const columns = getCoveredEnemyColumns(attacker, range, footprintForDie);
  return { columns, tileCount: columns.length * ARENA_GRID_SIZE };
}

export function getBoardSideCombatDistance(
  attacker: DiceInstanceState,
  target: DiceInstanceState,
  getBoardSide: (die: DiceInstanceState) => DiceOwnerId = getBoardSideForDistance,
  footprintForDie?: (die: DiceInstanceState) => number
): number {
  if (!attacker.gridPosition || !target.gridPosition) return Number.POSITIVE_INFINITY;
  const attackerSide = getBoardSide(attacker);
  const targetSide = getBoardSide(target);
  const attackerFootprint = Math.max(1, Math.floor(footprintForDie?.(attacker) ?? 1));
  const targetFootprint = Math.max(1, Math.floor(footprintForDie?.(target) ?? 1));
  const attackerCells = Array.from({ length: attackerFootprint }, (_, rowOffset) => (
    Array.from({ length: attackerFootprint }, (_, colOffset) => ({
      row: attacker.gridPosition!.row + rowOffset,
      col: attacker.gridPosition!.col + colOffset
    }))
  )).flat();
  const targetCells = Array.from({ length: targetFootprint }, (_, rowOffset) => (
    Array.from({ length: targetFootprint }, (_, colOffset) => ({
      row: target.gridPosition!.row + rowOffset,
      col: target.gridPosition!.col + colOffset
    }))
  )).flat();

  if (attackerSide === targetSide) {
    let best = Number.POSITIVE_INFINITY;
    attackerCells.forEach((attackerCell) => {
      targetCells.forEach((targetCell) => {
        best = Math.min(best, Math.abs(attackerCell.col - targetCell.col));
      });
    });
    return best + 1;
  }

  let best = Number.POSITIVE_INFINITY;
  attackerCells.forEach((attackerCell) => {
    const attackerToFrontline = attackerSide === 'player'
      ? ARENA_GRID_SIZE - attackerCell.col
      : attackerCell.col + 1;
    targetCells.forEach((targetCell) => {
      const targetFromFrontline = targetSide === 'player'
        ? ARENA_GRID_SIZE - targetCell.col
        : targetCell.col + 1;
      best = Math.min(best, Math.max(0, attackerToFrontline + targetFromFrontline - 1));
    });
  });
  return best;
}

export interface ConnectedBoardTile {
  boardSide: DiceOwnerId;
  row: number;
  col: number;
}

export interface ConnectedBoardOffset {
  rowOffset: number;
  colOffset: number;
  distance: number;
}

export function getConnectedBoardColumn(boardSide: DiceOwnerId, col: number): number {
  return (boardSide === 'enemy' ? ARENA_GRID_SIZE : 0) + col;
}

export function getConnectedBoardTile(row: number, connectedColumn: number): ConnectedBoardTile | undefined {
  if (row < 0 || row >= ARENA_GRID_SIZE || connectedColumn < 0 || connectedColumn >= ARENA_GRID_SIZE * 2) return undefined;
  const boardSide: DiceOwnerId = connectedColumn < ARENA_GRID_SIZE ? 'player' : 'enemy';
  return {
    boardSide,
    row,
    col: connectedColumn - (boardSide === 'enemy' ? ARENA_GRID_SIZE : 0)
  };
}

export function getConnectedPlusPatternTiles(origin: ConnectedBoardTile): ConnectedBoardTile[] {
  const originColumn = getConnectedBoardColumn(origin.boardSide, origin.col);
  return [
    [origin.row, originColumn],
    [origin.row - 1, originColumn],
    [origin.row + 1, originColumn],
    [origin.row, originColumn - 1],
    [origin.row, originColumn + 1]
  ]
    .map(([row, column]) => getConnectedBoardTile(row!, column))
    .filter((tile): tile is ConnectedBoardTile => tile !== undefined);
}

export function getClosestConnectedBoardOffset(
  first: DiceInstanceState,
  second: DiceInstanceState,
  getBoardSide: (die: DiceInstanceState) => DiceOwnerId = getBoardSideForDistance,
  footprintForDie?: (die: DiceInstanceState) => number
): ConnectedBoardOffset {
  if (!first.gridPosition || !second.gridPosition) return { rowOffset: 0, colOffset: 0, distance: Number.POSITIVE_INFINITY };
  const firstColumnOffset = getConnectedBoardColumn(getBoardSide(first), 0);
  const secondColumnOffset = getConnectedBoardColumn(getBoardSide(second), 0);
  const firstFootprint = Math.max(1, Math.floor(footprintForDie?.(first) ?? 1));
  const secondFootprint = Math.max(1, Math.floor(footprintForDie?.(second) ?? 1));
  let best: ConnectedBoardOffset = { rowOffset: 0, colOffset: 0, distance: Number.POSITIVE_INFINITY };
  for (let firstRow = 0; firstRow < firstFootprint; firstRow++) {
    for (let firstCol = 0; firstCol < firstFootprint; firstCol++) {
      for (let secondRow = 0; secondRow < secondFootprint; secondRow++) {
        for (let secondCol = 0; secondCol < secondFootprint; secondCol++) {
          const rowOffset = second.gridPosition.row + secondRow - (first.gridPosition.row + firstRow);
          const colOffset = secondColumnOffset + second.gridPosition.col + secondCol
            - (firstColumnOffset + first.gridPosition.col + firstCol);
          const distance = Math.max(Math.abs(rowOffset), Math.abs(colOffset));
          const betterTieBreak = distance === best.distance
            && Math.abs(rowOffset) + Math.abs(colOffset) < Math.abs(best.rowOffset) + Math.abs(best.colOffset);
          if (distance < best.distance || betterTieBreak) best = { rowOffset, colOffset, distance };
        }
      }
    }
  }
  return best;
}

export function getConnectedBoardDistance(
  first: DiceInstanceState,
  second: DiceInstanceState,
  getBoardSide: (die: DiceInstanceState) => DiceOwnerId = getBoardSideForDistance,
  footprintForDie?: (die: DiceInstanceState) => number
): number {
  return getClosestConnectedBoardOffset(first, second, getBoardSide, footprintForDie).distance;
}

export function getCoveredEnemyColumns(
  attacker: DiceInstanceState,
  range: number,
  footprintForDie?: (die: DiceInstanceState) => number
): number[] {
  if (!attacker.gridPosition) return [];

  const attackerFootprint = Math.max(1, Math.floor(footprintForDie?.(attacker) ?? 1));
  const columns: number[] = [];
  for (let col = 0; col < ARENA_GRID_SIZE; col++) {
    const proxyTarget: DiceInstanceState = {
      ...attacker,
      instanceId: `${attacker.instanceId}:range-proxy:${col}`,
      ownerId: attacker.ownerId === 'player' ? 'enemy' : 'player',
      gridPosition: { row: 0, col }
    };
    const distance = getBoardSideCombatDistance(
      attacker,
      proxyTarget,
      undefined,
      (die) => die === attacker ? attackerFootprint : 1
    );
    if (distance <= Math.max(1, range)) {
      columns.push(col);
    }
  }
  return columns;
}

export function getCoveredEnemyRows(
  attacker: DiceInstanceState,
  range: number,
  footprintForDie?: (die: DiceInstanceState) => number
): number[] {
  if (getCoveredEnemyColumns(attacker, range, footprintForDie).length === 0) return [];
  return Array.from({ length: ARENA_GRID_SIZE }, (_, row) => row);
}

export function getCoveredEnemyTileCount(
  attacker: DiceInstanceState,
  range: number,
  footprintForDie?: (die: DiceInstanceState) => number
): number {
  return getCoveredEnemyColumns(attacker, range, footprintForDie).length * ARENA_GRID_SIZE;
}

export function getGridChebyshevDistance(
  first: Pick<DiceInstanceState, 'gridPosition'>,
  second: Pick<DiceInstanceState, 'gridPosition'>,
  firstFootprint = 1,
  secondFootprint = 1
): number {
  if (!first.gridPosition || !second.gridPosition) return Number.POSITIVE_INFINITY;
  let best = Number.POSITIVE_INFINITY;
  for (let firstRow = 0; firstRow < Math.max(1, Math.floor(firstFootprint)); firstRow++) {
    for (let firstCol = 0; firstCol < Math.max(1, Math.floor(firstFootprint)); firstCol++) {
      for (let secondRow = 0; secondRow < Math.max(1, Math.floor(secondFootprint)); secondRow++) {
        for (let secondCol = 0; secondCol < Math.max(1, Math.floor(secondFootprint)); secondCol++) {
          best = Math.min(best, Math.max(
            Math.abs(first.gridPosition.row + firstRow - (second.gridPosition.row + secondRow)),
            Math.abs(first.gridPosition.col + firstCol - (second.gridPosition.col + secondCol))
          ));
        }
      }
    }
  }
  return best;
}

export function isWithinGridRadius(
  first: Pick<DiceInstanceState, 'gridPosition'>,
  second: Pick<DiceInstanceState, 'gridPosition'>,
  radius: number | undefined,
  footprintForDie?: (die: Pick<DiceInstanceState, 'gridPosition'>) => number
): boolean {
  if (radius === undefined) return true;
  const resolvedRadius = Math.max(0, Math.floor(radius));
  return getGridChebyshevDistance(first, second, footprintForDie?.(first) ?? 1, footprintForDie?.(second) ?? 1) <= resolvedRadius;
}
