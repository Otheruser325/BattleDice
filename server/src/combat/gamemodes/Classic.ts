import type { RandomModeModifier } from '../types.js';

export const CLASSIC_GAMEMODE: RandomModeModifier = 'Classic';

export function isClassicGamemode(modifier: string | null | undefined): boolean {
  return modifier === CLASSIC_GAMEMODE;
}
