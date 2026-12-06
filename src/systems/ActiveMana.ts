export interface ActiveManaSlot {
  key: string;
  manaNeeded: number;
}

export function clampActiveMana(current: number, manaNeeded: number): number {
  return Math.min(Math.max(0, Math.floor(current)), Math.max(1, Math.floor(manaNeeded)));
}

export function clampActiveManaToSlots(
  slots: readonly ActiveManaSlot[],
  current: ReadonlyMap<string, number>
): Map<string, number> {
  const next = new Map(current);
  for (const slot of slots) {
    const value = next.get(slot.key);
    if (value !== undefined) next.set(slot.key, clampActiveMana(value, slot.manaNeeded));
  }
  return next;
}

export function resolveActiveManaAggregate(
  slots: readonly ActiveManaSlot[],
  current: ReadonlyMap<string, number>
): number {
  return Math.max(0, ...slots.map((slot) => current.get(slot.key) ?? 0));
}

export interface ManaChargeDetail {
  title: string;
  amount: number;
}

export function formatManaChargeDetails(details: readonly ManaChargeDetail[]): string {
  const parts = details.map(({ title, amount }) => `${amount} mana on ${title}`);
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export interface ActiveManaChange {
  key: string;
  amount: number;
}

export function splitActiveManaGain(
  slots: ActiveManaSlot[],
  currentMana: (key: string) => number,
  amount: number
): ActiveManaChange[] {
  let remaining = Math.max(0, Math.floor(amount));
  const additions = new Map<string, number>();
  while (remaining > 0) {
    let added = false;
    for (const slot of slots) {
      const current = Math.max(0, Math.floor(currentMana(slot.key))) + (additions.get(slot.key) ?? 0);
      if (current >= Math.max(1, slot.manaNeeded)) continue;
      additions.set(slot.key, (additions.get(slot.key) ?? 0) + 1);
      remaining -= 1;
      added = true;
      if (remaining <= 0) break;
    }
    if (!added) break;
  }
  return [...additions.entries()].map(([key, value]) => ({ key, amount: value }));
}

export function splitActiveManaDrain(
  slots: ActiveManaSlot[],
  currentMana: (key: string) => number,
  amount: number
): ActiveManaChange[] {
  let remaining = Math.max(0, Math.floor(amount));
  const removals = new Map<string, number>();
  while (remaining > 0) {
    let removed = false;
    for (const slot of slots) {
      const current = Math.max(0, Math.floor(currentMana(slot.key))) - (removals.get(slot.key) ?? 0);
      if (current <= 0) continue;
      removals.set(slot.key, (removals.get(slot.key) ?? 0) + 1);
      remaining -= 1;
      removed = true;
      if (remaining <= 0) break;
    }
    if (!removed) break;
  }
  return [...removals.entries()].map(([key, value]) => ({ key, amount: value }));
}
