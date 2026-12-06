import type { ArenaScene } from '../../src/scenes/ArenaScene';
import { createArenaLaunchHarness } from './handoff-harness';
import { installDungeonTestCache } from './dungeon-cache';

export interface DungeonLaunchFixture {
  arena: ArenaScene;
  registry: Map<string, unknown>;
  calls: Array<[string, unknown]>;
}

export function createDungeonLaunchFixture(eventKey = 'launch-event'): DungeonLaunchFixture {
  const { arena, calls } = createArenaLaunchHarness();
  const registry = installDungeonTestCache(arena);
  arena.dungeon.hydrateRun({
    eventKey,
    configSnapshot: { randomMode: true, randomizeLoadout: false, useLevelling: true }
  });
  return { arena, registry, calls };
}
