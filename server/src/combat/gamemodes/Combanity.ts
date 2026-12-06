import type { DiceZone, OwnerId, RandomModeModifier } from '../types.js';

export const COMBANITY_GAMEMODE: RandomModeModifier = 'Combanity';

export function isCombanityGamemode(modifier: string | null | undefined): boolean {
  return modifier === COMBANITY_GAMEMODE;
}

export function isCombanitySummon(instanceId: string): boolean {
  return instanceId.includes('-summon-') || instanceId.includes('-plague-');
}

export function isCombanitySummonDie(die: { instanceId: string; summoned?: boolean }): boolean {
  return die.summoned === true || isCombanitySummon(die.instanceId);
}

export interface CombanityDieLike {
  instanceId: string;
  ownerId: OwnerId;
  zone: DiceZone;
  isDestroyed: boolean;
  summoned?: boolean;
}

interface CombanityReplacementCredit {
  loadoutId: string;
  summonId?: string;
}

export class CombanityReplacementTracker {
  private readonly loadoutIds: Set<string>;
  private readonly credits: CombanityReplacementCredit[] = [];
  private readonly eligibleSummonIds = new Set<string>();

  constructor(loadoutIds: readonly string[], defeatedLoadoutIds: readonly string[] = []) {
    this.loadoutIds = new Set(loadoutIds);
    for (const instanceId of defeatedLoadoutIds) {
      if (this.loadoutIds.has(instanceId)) this.credits.push({ loadoutId: instanceId });
    }
  }

  recordLoadoutDefeat(instanceId: string): boolean {
    if (!this.loadoutIds.has(instanceId)) return false;
    if (this.credits.some((credit) => credit.loadoutId === instanceId)) return false;
    this.credits.push({ loadoutId: instanceId });
    return true;
  }

  recordLoadoutRevive(instanceId: string): void {
    const creditIndex = this.credits.findIndex((credit) => credit.loadoutId === instanceId);
    if (creditIndex < 0) return;
    const [credit] = this.credits.splice(creditIndex, 1);
    if (credit?.summonId) this.eligibleSummonIds.delete(credit.summonId);
  }

  recordSummon(instanceId: string): boolean {
    if (this.eligibleSummonIds.has(instanceId)) return true;
    const credit = this.credits.find((candidate) => candidate.summonId === undefined);
    if (!credit) return false;
    credit.summonId = instanceId;
    this.eligibleSummonIds.add(instanceId);
    return true;
  }

  removeSummon(instanceId: string): void {
    for (const credit of this.credits) {
      if (credit.summonId === instanceId) delete credit.summonId;
    }
    this.eligibleSummonIds.delete(instanceId);
  }

  isEligible(instanceId: string): boolean {
    return this.eligibleSummonIds.has(instanceId);
  }
}

export function selectCombanityDice<T extends CombanityDieLike>(
  dice: readonly T[],
  ownerId: OwnerId,
  isSummoned: (die: T) => boolean,
  isEligibleSummon: (die: T) => boolean
): T[] {
  return dice.filter((die) =>
    die.ownerId === ownerId
    && !die.isDestroyed
    && (die.zone === 'board' || die.zone === 'hand')
    && (!isSummoned(die) || isEligibleSummon(die))
  );
}

export interface CombanityCombo {
  multiplier: number;
  reduction: number;
  label: string;
}

function hasStraightRun(unique: readonly number[], length: number): boolean {
  let run = 1;
  for (let index = 1; index < unique.length; index += 1) {
    if (unique[index]! === unique[index - 1]! + 1) {
      run += 1;
      if (run >= length) return true;
    } else {
      run = 1;
    }
  }
  return false;
}

export function getCombanityCombo(rawValues: readonly number[]): CombanityCombo {
  const values = [...rawValues].sort((left, right) => left - right);
  const counts = new Map<number, number>();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
  const groups = [...counts.values()].sort((left, right) => right - left);
  const unique = [...counts.keys()].sort((left, right) => left - right);
  if (groups[0] === 5) return { multiplier: 6, reduction: 1, label: 'Five-of-a-kind' };
  if (groups[0] === 4) return { multiplier: 4, reduction: 0.5, label: 'Four-of-a-kind' };
  if (groups[0] === 3 && groups[1] === 2) return { multiplier: 3, reduction: 0.35, label: 'Full House' };
  if (hasStraightRun(unique, 5)) return { multiplier: 2, reduction: 0.25, label: 'Large Straight' };
  if (hasStraightRun(unique, 4)) return { multiplier: 1.5, reduction: 0.2, label: 'Small Straight' };
  if (groups[0] === 3) return { multiplier: 2, reduction: 0, label: 'Three-of-a-kind' };
  if (groups[0] === 2 && groups[1] === 2) return { multiplier: 1.5, reduction: 0, label: 'Two Pair' };
  if (groups[0] === 2) return { multiplier: 1.2, reduction: 0, label: 'Pair' };
  return { multiplier: 1, reduction: 0, label: 'Classic' };
}
