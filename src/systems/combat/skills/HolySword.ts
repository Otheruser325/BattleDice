import type { DiceInstanceState } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { resolveHolySwordDamage } from '../../dungeon/DungeonCards';
import { secureChance } from '../../../utils/RandomManager';
import { createSkillModule } from './SkillModule';

const holySwordModule = createSkillModule('holy-sword', 'Holy Sword', (meta) => meta?.hasHolySword === true);
export const traceHolySwordSkill = holySwordModule.trace;
export const isHolySwordSkill = holySwordModule.isActive;

export interface HolySwordStrikePlan {
  damage: number;
  heal: boolean;
}

export interface HolySwordResult {
  procced: boolean;
  defeated: boolean;
  dealt: number;
  absorbed: number;
  critical: boolean;
  hits: number;
}

export interface HolySwordStrikeHost {
  getLiveTarget(target: DiceInstanceState): DiceInstanceState | undefined;
  isBoss(target: DiceInstanceState): boolean;
  getCardMultiplier(attacker: DiceInstanceState): number;
  heal(target: DiceInstanceState, amount: number, attacker: DiceInstanceState): { healed: number; appliedHealed?: number; critical: boolean };
  applyDamage(target: DiceInstanceState, amount: number, attacker: DiceInstanceState): {
    dealt: number;
    absorbed: number;
    defeated: boolean;
    killed: boolean;
    critical: boolean;
  };
  animate(kind: 'heal' | 'physical', attacker: DiceInstanceState, target: DiceInstanceState): void;
  onDefeat(attacker: DiceInstanceState, target: DiceInstanceState, defeated: boolean): Promise<void>;
  /** Pure read of the projectile count the pending basic attack carries. */
  getProjectileCount(attacker: DiceInstanceState): number;
  getRapidFireIncrease(attacker: DiceInstanceState): number;
  spendAttack(attacker: DiceInstanceState): void;
}

function emptyResult(): HolySwordResult {
  return { procced: false, defeated: false, dealt: 0, absorbed: 0, critical: false, hits: 0 };
}

export function rollHolySwordProc(meta: DiceSkillRuntimeMeta | undefined): boolean {
  if (!isHolySwordSkill(meta)) return false;
  const chance = Math.max(0, Math.min(1, meta.holySwordChance ?? 0));
  return chance > 0 && secureChance(chance);
}

export function planHolySwordStrike(input: {
  meta: DiceSkillRuntimeMeta | undefined;
  currentHealth: number;
  maxHealth: number;
  isBoss: boolean;
  cardMultiplier: number;
}): HolySwordStrikePlan | undefined {
  const damage = resolveHolySwordDamage({
    currentHealth: input.currentHealth,
    maxHealth: input.maxHealth,
    amount: input.meta?.holySwordProportionalAmount ?? 0,
    type: input.meta?.holySwordProportionalType,
    isBoss: input.isBoss
  });
  if (damage <= 0) return undefined;
  if (input.meta?.healOnAttack) return { damage, heal: true };
  return {
    damage: Math.max(1, Math.floor(damage * input.cardMultiplier)),
    heal: false
  };
}

export async function executeHolySwordBasicAttack(
  attacker: DiceInstanceState,
  target: DiceInstanceState,
  meta: DiceSkillRuntimeMeta | undefined,
  host: HolySwordStrikeHost
): Promise<HolySwordResult> {
  if (!rollHolySwordProc(meta)) return emptyResult();
  let liveTarget = host.getLiveTarget(target);
  if (!liveTarget) return emptyResult();
  const plan = planHolySwordStrike({
    meta,
    currentHealth: liveTarget.currentHealth,
    maxHealth: liveTarget.maxHealth,
    isBoss: host.isBoss(liveTarget),
    cardMultiplier: host.getCardMultiplier(attacker)
  });
  if (!plan) return emptyResult();

  const projectileCount = host.getProjectileCount(attacker);
  const rapidFireIncrease = host.getRapidFireIncrease(attacker);
  const shots = (Number.isFinite(projectileCount) ? Math.max(1, Math.floor(projectileCount)) : 1)
    + (Number.isFinite(rapidFireIncrease) ? Math.max(0, Math.floor(rapidFireIncrease)) : 0);
  // The replacement is one simultaneous volley; re-reading health between shots would
  // make later projectiles cheaper and turn the volley into sequential rapid fire.
  if (plan.heal) {
    const heal = host.heal(liveTarget, Math.max(1, plan.damage * shots), attacker);
    if ((heal.appliedHealed ?? heal.healed) <= 0) return emptyResult();
    host.spendAttack(attacker);
    traceHolySwordSkill(meta, { target: liveTarget.instanceId, heal: true, healed: heal.healed });
    host.animate('heal', attacker, liveTarget);
    return { procced: true, defeated: false, dealt: heal.healed, absorbed: 0, critical: heal.critical, hits: shots };
  }
  const hit = host.applyDamage(liveTarget, Math.max(1, plan.damage * shots), attacker);
  host.spendAttack(attacker);
  const defeated = hit.defeated || hit.killed;
  traceHolySwordSkill(meta, { target: liveTarget.instanceId, heal: false, dealt: hit.dealt, absorbed: hit.absorbed });
  host.animate('physical', attacker, liveTarget);
  await host.onDefeat(attacker, liveTarget, defeated);
  return { procced: true, defeated, dealt: hit.dealt, absorbed: hit.absorbed, critical: hit.critical, hits: shots };
}
