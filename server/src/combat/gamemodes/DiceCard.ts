import type { RandomModeModifier } from '../types.js';

export const DICECARD_GAMEMODE: RandomModeModifier = 'DiceCard';

export function isDiceCardGamemode(modifier: string | null | undefined): boolean {
  return modifier === DICECARD_GAMEMODE;
}
