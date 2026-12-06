import type { BossfightBossType } from '../BossStore';
import type { ChallengeKey } from '../ChallengeStore';
import type { DungeonWaveState } from '../dungeon/DungeonWaveState';
import type { ArenaMultiplayerMatchSetup } from '../multiplayer/ArenaMultiplayerClient';
import type { BotDifficulty } from '../singleplayer/SingleplayerStore';

export interface BattleConfig {
  difficulty: BotDifficulty;
  useLevelling: boolean;
  randomMode: boolean;
  randomizeLoadoutAndClassUps: boolean;
  turnCount: number;
}

export interface BattleSetup {
  multiplayerMatch: ArenaMultiplayerMatchSetup | null;
  turnLimit: number;
  challenge: ChallengeKey;
  dailyKey: string;
  dailyHard: boolean;
  enemyDisplayName: string;
  playerDisplayName: string;
  bossfightBoss: BossfightBossType;
  bossfightLevel: number;
  dungeon: DungeonWaveState;
  config: BattleConfig;
  handoff?: boolean;
}

export function buildBattleSetup(input: BattleSetup): BattleSetup {
  return {
    ...input,
    dungeon: input.dungeon.clone()
  };
}
