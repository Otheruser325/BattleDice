import { getDungeonMaxWaves } from './DungeonEvent';

export type DungeonResultStage = 'victory' | 'defeat' | 'draw';

export interface DungeonResultTransition {
  completed: boolean;
  clearedWave: number;
  rewardWave: number | null;
  captureCarryover: boolean;
  persistWave: number | null;
  nextWave: number | null;
  clearRun: boolean;
}

export function getDungeonResultTransition(
  stage: DungeonResultStage,
  wave: number,
  hard = false
): DungeonResultTransition {
  const maxWaves = getDungeonMaxWaves(hard);
  const boundedWave = Math.max(1, Math.min(maxWaves, Math.floor(wave)));
  if (stage !== 'victory') {
    return {
      completed: false,
      clearedWave: Math.max(0, boundedWave - 1),
      rewardWave: null,
      captureCarryover: false,
      persistWave: null,
      nextWave: null,
      clearRun: true
    };
  }

  const completed = boundedWave >= maxWaves;
  return {
    completed,
    clearedWave: boundedWave,
    rewardWave: boundedWave,
    captureCarryover: !completed,
    persistWave: completed ? null : boundedWave + 1,
    nextWave: completed ? null : boundedWave + 1,
    clearRun: completed
  };
}

export function getDungeonQuitRewardWave(wave: number, hard = false): number | null {
  const boundedWave = Math.max(1, Math.min(getDungeonMaxWaves(hard), Math.floor(wave)));
  return boundedWave % (hard ? 10 : 5) === 0 ? boundedWave : null;
}
