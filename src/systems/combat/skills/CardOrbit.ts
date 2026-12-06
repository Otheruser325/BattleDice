import { resolveSkillHookFlags, type DiceSkillRuntimeMeta } from '../../DiceSkills';
import { selectCardSwarmTarget, type CardSwarmHitResult, type CardSwarmSequenceResult } from '../../../../server/src/shared/combatContracts';
import { createSkillModule } from './SkillModule';

export { selectCardSwarmTarget };

export function isCardOrbitSkill(meta: DiceSkillRuntimeMeta | undefined): boolean {
  return resolveSkillHookFlags(meta).hasCardOrbit && meta?.unleashCardOrbit === true;
}

const cardSwarmModule = createSkillModule('card-swarm', 'Card Swarm', isCardOrbitSkill);

export const traceCardSwarmSkill = cardSwarmModule.trace;

export interface CardSwarmPlan {
  hits: number;
  damageRate: number;
}

export function planCardSwarm(meta: DiceSkillRuntimeMeta | undefined): CardSwarmPlan | undefined {
  if (!isCardOrbitSkill(meta)) return undefined;
  const hits = Math.max(0, Math.floor(meta.cardOrbitCount ?? 0));
  if (hits <= 0) return undefined;
  return {
    hits,
    damageRate: Math.max(0.01, meta.cardOrbitDamageRate ?? 1)
  };
}

export interface CardSwarmExecutionHost<Die> {
  liveTarget: (target: Die) => Die | undefined;
  isFullHealth: (target: Die) => boolean;
  damageForHit: () => number;
  heal: (target: Die, amount: number) => { healed: number; appliedHealed: number; critical: boolean };
  damage: (target: Die, amount: number, hitIndex: number, hitCount: number) => Promise<CardSwarmHitResult>;
}

export type CardSwarmExecutionResult = CardSwarmSequenceResult;

export async function executeCardSwarmSequence<Die>(input: {
  target: Die;
  healing: boolean;
  hits: number;
  host: CardSwarmExecutionHost<Die>;
}): Promise<CardSwarmExecutionResult> {
  const result: CardSwarmExecutionResult = {
    totalAmount: 0,
    hits: 0,
    defeatedCount: 0,
    anyCritical: false
  };
  let liveTarget = input.host.liveTarget(input.target) ?? input.target;
  for (let hitIndex = 0; hitIndex < input.hits; hitIndex++) {
    const current = input.host.liveTarget(liveTarget);
    if (!current) break;
    liveTarget = current;
    const amount = input.host.damageForHit();
    if (input.healing) {
      if (input.host.isFullHealth(liveTarget)) break;
      const heal = input.host.heal(liveTarget, amount);
      if (heal.appliedHealed <= 0) break;
      result.totalAmount += heal.healed;
      result.hits += 1;
      result.anyCritical = result.anyCritical || heal.critical;
      liveTarget = input.host.liveTarget(liveTarget) ?? liveTarget;
      if (input.host.isFullHealth(liveTarget)) break;
      continue;
    }
    const hit = await input.host.damage(liveTarget, amount, hitIndex, input.hits);
    result.totalAmount += hit.dealt;
    result.hits += 1;
    result.anyCritical = result.anyCritical || hit.critical;
    if (hit.defeated || hit.killed) result.defeatedCount += 1;
    if (hit.defeated || hit.killed) break;
  }
  return result;
}
