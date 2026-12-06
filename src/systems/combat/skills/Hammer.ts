import type { DiceDefinition, DiceInstanceState, MatchBattleState } from '../../../types/game';
import type { DiceSkillRuntimeMeta } from '../../DiceSkills';
import { createSkillModule } from './SkillModule';

const hammerModule = createSkillModule('hammer', 'Judgment Hammer', (meta) => meta?.hasHammer === true);


export const traceHammerSkill = hammerModule.trace;
export const isHammerSkill = hammerModule.isActive;

export interface HammerOnKillPlan {
  target: DiceInstanceState;
  damage: number;
  radius: number;
  canRetrigger: boolean;
  maxRetriggers: number;
}

export function planHammerOnKill(
  meta: DiceSkillRuntimeMeta | undefined,
  definition: DiceDefinition,
  defeated: DiceInstanceState
): HammerOnKillPlan | undefined {
  if (!isHammerSkill(meta)) return undefined;
  return {
    target: defeated,
    damage: meta!.hammerDamage ?? definition.attack,
    radius: Math.max(0, Math.floor(meta!.hammerRadius ?? 1)),
    canRetrigger: meta!.canRetriggerSkill === true,
    maxRetriggers: Math.max(0, Math.floor(meta!.maxSkillRetriggers ?? 10))
  };
}

export interface JudgmentHammerPlan {
  center: DiceInstanceState;
  victims: DiceInstanceState[];
  damage: number;
}

export function selectJudgmentHammerPlan(
  state: MatchBattleState,
  attacker: DiceInstanceState,
  damage: number,
  radius: number,
  victimsWithin: (
    center: DiceInstanceState,
    candidates: DiceInstanceState[],
    radius: number,
    includeCenter: boolean
  ) => DiceInstanceState[]
): JudgmentHammerPlan | undefined {
  const enemyOwner = attacker.ownerId === 'player' ? 'enemy' : 'player';
  const enemies = state.dice.filter((die) =>
    die.ownerId === enemyOwner
    && die.zone === 'board'
    && !die.isDestroyed
    && Boolean(die.gridPosition)
  );
  const center = [...enemies].sort((a, b) => a.currentHealth - b.currentHealth || a.maxHealth - b.maxHealth)[0];
  if (!center) return undefined;
  return {
    center,
    victims: victimsWithin(center, enemies, radius, true),
    damage: Math.max(1, Math.floor(damage))
  };
}
