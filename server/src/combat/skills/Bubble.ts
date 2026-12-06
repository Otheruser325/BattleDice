import type { SkillModifiers } from '../types.js';
import { skillBoolean, skillNumber } from './Modifiers.js';
import { createFlagSkill } from './SkillModule.js';

export interface BubbleShape {
  count: number;
  maxStacks: number;
  criticalChanceIncrease: number;
  criticalDamageIncrease: number;
  castOnSelf: boolean;
  oncePerMatch: boolean;
}

export const bubbleSkill = createFlagSkill('hasBubble');

export function resolveBubbleShape(modifiers: SkillModifiers | undefined): BubbleShape | undefined {
  if (!bubbleSkill.isActive(modifiers)) return undefined;
  const count = Math.max(0, Math.floor(skillNumber(modifiers, 'bubbleCount') ?? 1));
  const maxStacks = Math.max(0, Math.floor(skillNumber(modifiers, 'maxBubbleStacks') ?? 1));
  if (count <= 0 || maxStacks <= 0) return undefined;
  return {
    count,
    maxStacks,
    criticalChanceIncrease: Math.max(0, skillNumber(modifiers, 'bubbleCriticalChanceIncrease') ?? 0),
    criticalDamageIncrease: Math.max(0, skillNumber(modifiers, 'bubbleCriticalDamageIncrease') ?? 0),
    castOnSelf: skillBoolean(modifiers, 'bubbleIsCastOnSelf'),
    oncePerMatch: skillBoolean(modifiers, 'triggersOncePerMatch')
  };
}

export function isActiveBubbleEligible(modifiers: SkillModifiers | undefined): boolean {
  return !bubbleSkill.isActive(modifiers) || resolveBubbleShape(modifiers) !== undefined;
}
