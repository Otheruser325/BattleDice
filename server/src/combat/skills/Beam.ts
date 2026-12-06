import type { BattlePosition } from '../types.js';
import { createFlagSkill } from './SkillModule.js';

export interface BeamPattern {
  rowStep: number;
  colStep: number;
}

export const beamSkill = createFlagSkill('hasBeam');

export function beamPattern(
  attacker: { gridPosition?: BattlePosition },
  target: { gridPosition?: BattlePosition }
): BeamPattern | undefined {
  if (!attacker.gridPosition || !target.gridPosition) return undefined;
  const rowDiff = target.gridPosition.row - attacker.gridPosition.row;
  const colDiff = target.gridPosition.col - attacker.gridPosition.col;
  if (rowDiff === 0 && colDiff === 0) return undefined;
  const gcd = (a: number, b: number): number => {
    let left = Math.abs(a);
    let right = Math.abs(b);
    while (right !== 0) {
      const remainder = left % right;
      left = right;
      right = remainder;
    }
    return Math.max(1, left);
  };
  const divisor = gcd(rowDiff, colDiff);
  return {
    rowStep: -Math.trunc(colDiff / divisor),
    colStep: Math.trunc(rowDiff / divisor)
  };
}

export function onBeamLine(
  target: BattlePosition,
  cell: BattlePosition,
  pattern: BeamPattern
): boolean {
  const rowDelta = cell.row - target.row;
  const colDelta = cell.col - target.col;
  const crossProduct = rowDelta * pattern.colStep - colDelta * pattern.rowStep;
  if (crossProduct === 0) return true;
  const lineLength = Math.hypot(pattern.rowStep, pattern.colStep);
  return Math.abs(crossProduct) <= lineLength * 0.5;
}
