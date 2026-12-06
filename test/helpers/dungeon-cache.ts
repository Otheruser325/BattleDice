import type { ArenaScene } from '../../src/scenes/ArenaScene';
import { createTestDiceCache } from './dice-cache';

/** Minimal loaded dice cache needed by prepareDungeonWave() and loadout capture. */
export function installDungeonTestCache(
  arena: ArenaScene,
  registryStore: Map<string, unknown> = new Map()
): Map<string, unknown> {
  Object.assign(arena, {
    cache: { json: createTestDiceCache() },
    registry: {
      get: (key: string) => registryStore.get(key),
      set: (key: string, value: unknown) => { registryStore.set(key, value); },
      remove: (key: string) => { registryStore.delete(key); }
    }
  });
  return registryStore;
}
