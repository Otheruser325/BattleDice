import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { secureChance } from '../../../utils/RandomManager';
import { createSkillModule } from './SkillModule';

const growthModule = createSkillModule('growth', 'Growth', (meta) => meta?.hasGrowth === true);

export const traceGrowthSkill = growthModule.trace;
export const isGrowthSkill = growthModule.isActive;

export interface GrowthPlan {
  delta: number;
}

export function planGrowth(meta: DiceSkillRuntimeMeta | undefined): GrowthPlan | undefined {
  if (!isGrowthSkill(meta)) return undefined;
  const delta = Math.max(1, Math.abs(meta?.growthDelta ?? 1));
  const chance = Math.max(0, Math.min(1, meta?.growthChance ?? 1));
  return { delta: secureChance(chance) ? delta : -delta };
}
