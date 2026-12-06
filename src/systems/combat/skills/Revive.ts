import type { DiceInstanceState, MatchBattleState } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';

import { secureChance } from '../../../utils/RandomManager';
import { createSkillModule } from './SkillModule';

const reviveModule = createSkillModule('revive', 'Revive', (meta) => meta?.hasRevive === true);


export const traceReviveSkill = reviveModule.trace;
export const isReviveSkill = reviveModule.isActive;

export function resolveReviveChance(meta: DiceSkillRuntimeMeta | undefined, previousRevives: number): number | undefined {
  if (!meta || meta.reviveChance === undefined) return undefined;
  const chance = meta.reviveChance * Math.pow(meta.reviveChanceRate ?? 1, Math.max(0, previousRevives));
  return Number.isFinite(chance) ? Math.max(0, Math.min(1, chance)) : undefined;
}

export function canReviveFromSkill(
  meta: DiceSkillRuntimeMeta | undefined,
  previousRevives: number,
  hasOtherLiving: boolean
): boolean {
  return Boolean(
    isReviveSkill(meta)
    && resolveReviveChance(meta, previousRevives) !== undefined
    && (meta?.maxRevives === undefined || previousRevives < meta.maxRevives)
    && (!meta?.dontReviveWhenLastOneStanding || hasOtherLiving)
  );
}

export interface ReviveApplicationInput {
  meta: DiceSkillRuntimeMeta | undefined;
  previousRevives: number;
  hasOtherLiving: boolean;
  cardRevives: number;
  maxHealth: number;
  baseAttack?: number;
  healthRate?: number;
  attackRate?: number;
}

export interface ReviveApplication {
  revived: boolean;
  cardRevive: boolean;
  nextReviveCount: number;
  chance?: number;
  stats?: ReviveStats;
}

export function resolveReviveApplication(input: ReviveApplicationInput): ReviveApplication {
  const previousRevives = Math.max(0, input.previousRevives);
  const cardRevive = previousRevives < Math.max(0, Math.floor(input.cardRevives));
  const chance = resolveReviveChance(input.meta, previousRevives);
  const canBaseRevive = canReviveFromSkill(input.meta, previousRevives, input.hasOtherLiving);
  if (!cardRevive && (!canBaseRevive || chance === undefined || !secureChance(chance))) {
    return { revived: false, cardRevive: false, nextReviveCount: previousRevives };
  }
  return {
    revived: true,
    cardRevive,
    nextReviveCount: previousRevives + 1,
    chance,
    stats: resolveReviveStats({
      maxHealth: input.maxHealth,
      baseAttack: input.baseAttack,
      healthRate: input.healthRate ?? input.meta?.reviveHealth,
      attackRate: input.attackRate ?? input.meta?.reviveAttack
    })
  };
}

export interface RevivePlacement {
  /** Overrides where the die returns; hand revives clear their grid tile. */
  zone?: DiceInstanceState['zone'];
  attacksRemaining?: number;
  hasFinishedAttacking?: boolean;
}

export function reviveDiceInState(
  state: MatchBattleState,
  die: DiceInstanceState,
  application: ReviveApplication,
  position?: { row: number; col: number },
  placement: RevivePlacement = {}
): MatchBattleState {
  if (!application.revived || !application.stats) return state;
  const zone = placement.zone ?? (die.zone === 'board' ? 'board' : die.zone);
  return {
    ...state,
    reviveCounts: { ...state.reviveCounts, [die.instanceId]: application.nextReviveCount },
    dice: state.dice.map((candidate) => candidate.instanceId === die.instanceId
      ? {
          ...candidate,
          isDestroyed: false,
          zone,
          maxHealth: application.stats!.maxHealth,
          currentHealth: application.stats!.currentHealth,
          attacksRemaining: placement.attacksRemaining ?? die.attacksRemaining,
          hasFinishedAttacking: placement.hasFinishedAttacking ?? die.hasFinishedAttacking,
          gridPosition: zone === 'hand' ? undefined : position
        }
      : candidate)
  };
}

export interface ReviveStatsInput {
  maxHealth: number;
  baseAttack?: number;
  healthRate?: number;
  attackRate?: number;
}

export interface ReviveStats {
  maxHealth: number;
  currentHealth: number;
  attack: number;
}

export function resolveReviveStats(input: ReviveStatsInput): ReviveStats {
  const maxHealth = Math.max(1, Math.round(Number.isFinite(input.maxHealth) ? input.maxHealth : 1));
  const baseAttack = Number.isFinite(input.baseAttack) ? input.baseAttack! : 1;
  const healthRate = Number.isFinite(input.healthRate) ? Math.max(0, Math.min(1, input.healthRate!)) : 1;
  const attackRate = Number.isFinite(input.attackRate) ? Math.max(0, Math.min(1, input.attackRate!)) : 1;
  return {
    maxHealth,
    currentHealth: Math.max(1, Math.round(maxHealth * healthRate)),
    attack: Math.max(1, Math.round(baseAttack * attackRate))
  };
}
