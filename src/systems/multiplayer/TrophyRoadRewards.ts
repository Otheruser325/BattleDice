import type Phaser from 'phaser';
import { getDiceTokens, getDiamonds, setDiceTokens, setDiamonds } from '../../data/dice';
import { CasinoProgressStore } from '../casino/CasinoProgressStore';
import { ProfileStore } from '../ProfileStore';
import {
  getTrophyRoadClaimStatus,
  TROPHY_ROAD_MILESTONES,
  type TrophyRoadMilestone,
  type TrophyRoadReward
} from './TrophyRoad';

export type TrophyRoadClaimResult =
  | { status: 'claimed'; milestone: TrophyRoadMilestone; rewards: TrophyRoadReward[] }
  | { status: 'locked' | 'already-claimed' | 'unknown' };

function grantReward(scene: Phaser.Scene, reward: TrophyRoadReward): void {
  if (reward.kind === 'tokens') {
    setDiceTokens(scene, getDiceTokens(scene) + reward.amount);
    return;
  }
  if (reward.kind === 'diamonds') {
    setDiamonds(scene, getDiamonds(scene) + reward.amount);
    return;
  }
  CasinoProgressStore.mutate(scene, (progress) => ({
    ...progress,
    chests: {
      ...progress.chests,
      [reward.chest]: Math.max(0, (progress.chests[reward.chest] ?? 0) + reward.amount)
    }
  }));
}

export function claimTrophyRoadReward(scene: Phaser.Scene, milestoneId: string): TrophyRoadClaimResult {
  const milestone = TROPHY_ROAD_MILESTONES.find((entry) => entry.id === milestoneId);
  if (!milestone) return { status: 'unknown' };

  const profile = ProfileStore.get(scene);
  const claimed = profile.trophyRoadClaimed ?? [];
  const status = getTrophyRoadClaimStatus(milestone, profile.trophies, claimed);
  if (status === 'locked') return { status: 'locked' };
  if (status === 'claimed') return { status: 'already-claimed' };

  milestone.rewards.forEach((reward) => grantReward(scene, reward));
  const nextProfile = ProfileStore.set(scene, { trophyRoadClaimed: [...claimed, milestone.id] });
  if (!nextProfile.trophyRoadClaimed?.includes(milestone.id)) return { status: 'unknown' };

  return { status: 'claimed', milestone, rewards: milestone.rewards };
}
