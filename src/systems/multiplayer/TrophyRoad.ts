import type { ChestType } from '../casino/CasinoComboTypes';
import { FormatManager } from '../../utils/FormatManager';

export type TrophyRoadReward =
  | { kind: 'chest'; chest: ChestType; amount: number }
  | { kind: 'tokens'; amount: number }
  | { kind: 'diamonds'; amount: number };

export const TROPHY_ROAD_MARKS = ['Bronze', 'Silver', 'Gold'] as const;
export type TrophyRoadMark = (typeof TROPHY_ROAD_MARKS)[number];
export type TrophyRoadTier = 1 | 2 | 3 | 4 | 5;
export const TROPHY_ROAD_TIERS_PER_MARK = 5;

const TROPHY_ROAD_TIER_LABELS: Readonly<Record<TrophyRoadTier, string>> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V'
};

export interface TrophyRoadRank {
  mark: TrophyRoadMark;
  tier: TrophyRoadTier;
  title: string;
}

export interface TrophyRoadMilestone {
  id: string;
  trophies: number;
  mark: TrophyRoadMark;
  tier: TrophyRoadTier;
  rewards: TrophyRoadReward[];
}

export function getTrophyRoadMilestoneTitle(
  milestone: Pick<TrophyRoadMilestone, 'mark' | 'tier'>
): string {
  return formatTrophyRoadRank(milestone.mark, milestone.tier);
}

export type TrophyRoadClaimStatus = 'locked' | 'claimable' | 'claimed';

export const TROPHY_MATCH_BASE_WIN = 40;
export const TROPHY_MATCH_BASE_LOSS = 20;
export const TROPHY_MATCH_GAP_MIN = 50;
export const TROPHY_MATCH_GAP_MAX = 1_000;
export const TROPHY_MATCH_WIN_BONUS_MAX = 40;
export const TROPHY_MATCH_LOSS_BONUS_MAX = 20;
export const TROPHY_LOSS_FLOOR = 5;

export function getTrophyRoadTierLabel(tier: number): string {
  const normalized = Math.max(
    1,
    Math.min(TROPHY_ROAD_TIERS_PER_MARK, Math.floor(Number.isFinite(tier) ? tier : 1))
  ) as TrophyRoadTier;
  return TROPHY_ROAD_TIER_LABELS[normalized];
}

export function formatTrophyRoadRank(mark: TrophyRoadMark, tier: number): string {
  return `${mark} ${getTrophyRoadTierLabel(tier)}`;
}

function trophyMilestone(
  mark: TrophyRoadMark,
  tier: TrophyRoadTier,
  trophies: number,
  rewards: TrophyRoadReward[]
): TrophyRoadMilestone {
  return {
    id: `road-${trophies}`,
    trophies,
    mark,
    tier,
    rewards
  };
}

export const TROPHY_ROAD_MILESTONES: readonly TrophyRoadMilestone[] = [
  trophyMilestone('Bronze', 1, 0, [{ kind: 'chest', chest: 'Bronze', amount: 5 }]),
  trophyMilestone('Bronze', 2, 50, [{ kind: 'tokens', amount: 2000 }]),
  trophyMilestone('Bronze', 3, 100, [{ kind: 'chest', chest: 'Silver', amount: 5 }, { kind: 'tokens', amount: 1000 }]),
  trophyMilestone('Bronze', 4, 200, [{ kind: 'diamonds', amount: 50 }]),
  trophyMilestone('Bronze', 5, 350, [{ kind: 'chest', chest: 'Gold', amount: 5 }]),
  trophyMilestone('Silver', 1, 500, [{ kind: 'diamonds', amount: 50 }, { kind: 'chest', chest: 'Silver', amount: 10 }]),
  trophyMilestone('Silver', 2, 750, [{ kind: 'chest', chest: 'Diamond', amount: 5 }]),
  trophyMilestone('Silver', 3, 1000, [{ kind: 'tokens', amount: 5000 }, { kind: 'chest', chest: 'Gold', amount: 10 }]),
  trophyMilestone('Silver', 4, 1250, [{ kind: 'diamonds', amount: 100 }, { kind: 'chest', chest: 'Diamond', amount: 5 }]),
  trophyMilestone('Silver', 5, 1500, [{ kind: 'chest', chest: 'Silver', amount: 75 }, { kind: 'diamonds', amount: 200 }]),
  trophyMilestone('Gold', 1, 2000, [{ kind: 'chest', chest: 'Master', amount: 5 }, { kind: 'diamonds', amount: 500 }]),
  trophyMilestone('Gold', 2, 2250, [{ kind: 'chest', chest: 'Gold', amount: 50 }, { kind: 'tokens', amount: 10000 }]),
  trophyMilestone('Gold', 3, 2500, [{ kind: 'chest', chest: 'Diamond', amount: 25 }, { kind: 'diamonds', amount: 300 }]),
  trophyMilestone('Gold', 4, 2750, [{ kind: 'chest', chest: 'Gold', amount: 100 }, { kind: 'tokens', amount: 15000 }]),
  trophyMilestone('Gold', 5, 3000, [{ kind: 'chest', chest: 'Master', amount: 10 }, { kind: 'diamonds', amount: 750 }])
];

function trophyGapBonus(gap: number, maxBonus: number): number {
  if (gap < TROPHY_MATCH_GAP_MIN) return 0;
  const progress = Math.min(1, (gap - TROPHY_MATCH_GAP_MIN) / (TROPHY_MATCH_GAP_MAX - TROPHY_MATCH_GAP_MIN));
  return Math.max(1, Math.min(maxBonus, Math.round(progress * maxBonus)));
}

export function getTrophyMatchDelta(
  result: 'victory' | 'defeat' | 'draw',
  trophies: number,
  opponentTrophies: number
): number {
  if (result === 'draw') return 0;
  const own = Math.max(0, Math.floor(Number(trophies) || 0));
  const opponent = Math.max(0, Math.floor(Number(opponentTrophies) || 0));
  if (result === 'victory') {
    return TROPHY_MATCH_BASE_WIN + trophyGapBonus(opponent - own, TROPHY_MATCH_WIN_BONUS_MAX);
  }
  return -(TROPHY_MATCH_BASE_LOSS + trophyGapBonus(own - opponent, TROPHY_MATCH_LOSS_BONUS_MAX));
}

export function applyTrophyMatchDelta(trophies: number, delta: number): number {
  const current = Math.max(0, Math.floor(Number(trophies) || 0));
  const next = Math.max(0, current + Math.floor(Number(delta) || 0));
  if (delta >= 0) return next;
  return Math.max(Math.min(current, TROPHY_LOSS_FLOOR), next);
}

function formatRoadNumber(value: number): string {
  const parsed = Number(value);
  return FormatManager.formatWithCommas(Number.isFinite(parsed) ? Math.trunc(parsed) : 0);
}

export function formatTrophyCount(trophies: number): string {
  return formatRoadNumber(trophies);
}

export function formatTrophyMatchDelta(previousTrophies: number, nextTrophies: number): string {
  const previous = Math.max(0, Math.floor(Number(previousTrophies) || 0));
  const next = Math.max(0, Math.floor(Number(nextTrophies) || 0));
  const applied = next - previous;
  const sign = applied > 0 ? '+' : '';
  return `Trophy Road: ${sign}${formatTrophyCount(applied)} trophies (${formatTrophyCount(next)} total)`;
}

export function getTrophyRoadRank(trophies: number): TrophyRoadRank {
  const value = Math.max(0, Math.floor(Number(trophies) || 0));
  let rank = TROPHY_ROAD_MILESTONES[0]!;
  for (const milestone of TROPHY_ROAD_MILESTONES) {
    if (milestone.trophies > value) break;
    rank = milestone;
  }
  return { mark: rank.mark, tier: rank.tier, title: formatTrophyRoadRank(rank.mark, rank.tier) };
}

export function getTrophyRoadClaimStatus(
  milestone: TrophyRoadMilestone,
  trophies: number,
  claimed: readonly string[]
): TrophyRoadClaimStatus {
  if (claimed.includes(milestone.id)) return 'claimed';
  return trophies >= milestone.trophies ? 'claimable' : 'locked';
}

export function getNextTrophyRoadMilestone(
  claimed: readonly string[]
): TrophyRoadMilestone | undefined {
  return TROPHY_ROAD_MILESTONES.find((milestone) => !claimed.includes(milestone.id));
}

export function formatTrophyRoadRewards(rewards: readonly TrophyRoadReward[]): string {
  return rewards.map((reward) => {
    if (reward.kind === 'tokens') return `${formatRoadNumber(reward.amount)} Tokens`;
    if (reward.kind === 'diamonds') return `${formatRoadNumber(reward.amount)} Diamonds`;
    return `${reward.amount} ${reward.chest} Chest${reward.amount === 1 ? '' : 's'}`;
  }).join(' • ');
}
