import type { RandomModeModifier } from '../types.js';

export const NECROMANCY_GAMEMODE: RandomModeModifier = 'Necromancy';

export function isNecromancyGamemode(modifier: string | null | undefined): boolean {
  return modifier === NECROMANCY_GAMEMODE;
}
