import type { DungeonModifier } from '../dungeon/DungeonEvent';

export const CLASSIC_GAMEMODE: DungeonModifier = 'Classic';

export function isClassicGamemode(modifier: string | null | undefined): boolean {
  return modifier === CLASSIC_GAMEMODE;
}
