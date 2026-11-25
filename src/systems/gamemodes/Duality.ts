export const DUALITY_GAMEMODE = 'Duality';

export function isDualityGamemode(modifier: string | null | undefined): boolean {
  return modifier === DUALITY_GAMEMODE;
}

export interface DualityDieLike {
  instanceId: string;
  ownerId: 'player' | 'enemy';
  zone: 'hand' | 'board' | 'eliminated';
  gridPosition?: { row: number; col: number };
}

export const DUALITY_COPY_SUFFIX = ':dual';

export function isDualityCopy(instanceId: string): boolean {
  return instanceId.endsWith(DUALITY_COPY_SUFFIX);
}

export function duplicateDualityDice<T extends DualityDieLike>(
  dice: readonly T[],
  options: { playerOnly?: boolean } = {}
): T[] {
  return dice.flatMap((die) => {
    if (options.playerOnly && die.ownerId !== 'player') return [die];
    const copy: T = {
      ...die,
      instanceId: `${die.instanceId}${DUALITY_COPY_SUFFIX}`,
      zone: 'hand',
      gridPosition: undefined
    };
    return [die, copy];
  });
}
