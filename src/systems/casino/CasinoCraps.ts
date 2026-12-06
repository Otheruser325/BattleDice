import type { ChestType } from './CasinoComboTypes';

export const CRAPS_STAKE = 2;
export const CRAPS_CHEST_MULTIPLIER = 2;
export const CRAPS_MAX_POINT_ROLLS = 60;

export type CrapsRoll = readonly [number, number];

export interface CrapsOutcome {
  dice: CrapsRoll;
  total: number;
  point: number | null;
  win: boolean;
  chestType: ChestType | null;
  chestCount: number;
  refund: boolean;
  resolved: boolean;
  summary: string;
}

function pay(type: ChestType, baseCount: number): Pick<CrapsOutcome, 'chestType' | 'chestCount'> {
  return { chestType: type, chestCount: Math.max(1, baseCount * CRAPS_CHEST_MULTIPLIER) };
}

// Come-out: 7/11 wins, 2/3/12 loses, everything else becomes the point.
export function resolveCrapsComeOut(roll: CrapsRoll): CrapsOutcome {
  const total = roll[0] + roll[1];
  if (total === 7 || total === 11) {
    return {
      dice: roll,
      total,
      point: null,
      win: true,
      ...pay('Gold', total),
      refund: false,
      resolved: true,
      summary: `Natural ${total} — pass line wins`
    };
  }
  if (total === 2 || total === 3 || total === 12) {
    return {
      dice: roll,
      total,
      point: null,
      win: false,
      chestType: null,
      chestCount: 0,
      refund: false,
      resolved: true,
      summary: `Craps ${total} — pass line loses`
    };
  }
  return {
    dice: roll,
    total,
    point: total,
    win: false,
    chestType: null,
    chestCount: 0,
    refund: false,
    resolved: false,
    summary: `Point ${total} established — roll again`
  };
}

// Point phase: repeat the point to win, or roll a 7 and seven-out. A table limit returns the stake
// instead of paying a consolation prize, so every resolved chest is a real pass-line result.
export function resolveCrapsPointRoll(roll: CrapsRoll, point: number, priorPointRolls: number): CrapsOutcome {
  const total = roll[0] + roll[1];
  if (total === point) {
    const hard = roll[0] === roll[1];
    return {
      dice: roll,
      total,
      point: null,
      win: true,
      ...pay(hard ? 'Gold' : 'Silver', point),
      refund: false,
      resolved: true,
      summary: `${hard ? 'Hard' : 'Easy'} point ${point} made with ${roll[0]}+${roll[1]}`
    };
  }
  if (total === 7) {
    return {
      dice: roll,
      total,
      point: null,
      win: false,
      chestType: null,
      chestCount: 0,
      refund: false,
      resolved: true,
      summary: `Seven-out — point ${point} lost on ${roll[0]}+${roll[1]}`
    };
  }
  if (priorPointRolls + 1 >= CRAPS_MAX_POINT_ROLLS) {
    return {
      dice: roll,
      total,
      point: null,
      win: false,
      chestType: null,
      chestCount: 0,
      refund: true,
      resolved: true,
      summary: `Table limit after ${CRAPS_MAX_POINT_ROLLS} point rolls — stake returned`
    };
  }
  return {
    dice: roll,
    total,
    point,
    win: false,
    chestType: null,
    chestCount: 0,
    refund: false,
    resolved: false,
    summary: `Point ${point} — rolled ${total}, keep rolling`
  };
}
