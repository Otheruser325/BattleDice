import type { RandomModeModifier } from '../types.js';

export const DUALITY_GAMEMODE: RandomModeModifier = 'Duality';

export function isDualityGamemode(modifier: string | null | undefined): boolean {
  return modifier === DUALITY_GAMEMODE;
}
