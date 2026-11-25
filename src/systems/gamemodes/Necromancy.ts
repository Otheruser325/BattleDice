import type { DiceDefinition, DiceInstanceState, MatchBattleState } from '../../types/game';

export type NecromancyOwner = 'player' | 'enemy';
export const NECROMANCY_GAMEMODE = 'Necromancy';
export const NECROMANCY_INSTANCE_MARKER = '-necro-';

export function isNecromancyGamemode(modifier: string | null | undefined): boolean {
  return modifier === NECROMANCY_GAMEMODE;
}

export function getNecromancyOwners(activeChallenge: string | null): NecromancyOwner[] {
  return activeChallenge === 'dungeon' ? ['player'] : ['player', 'enemy'];
}

export function isNecromancyInstance(instanceId: string): boolean {
  return instanceId.includes(NECROMANCY_INSTANCE_MARKER);
}

export interface NecromancyTurnInput {
  state: MatchBattleState;
  activeChallenge: string | null;
  definitions: readonly DiceDefinition[];
  getDefinition: (die: DiceInstanceState) => DiceDefinition | undefined;
  getClassLevel: (instanceId: string) => number;
  applyClassProgress: (definition: DiceDefinition, classLevel: number) => DiceDefinition | undefined;
  applyDungeonCardDefinitionForOwner: (
    definition: DiceDefinition,
    ownerId: NecromancyOwner,
    classLevel: number
  ) => DiceDefinition;
  randomInt: (min: number, max: number) => number;
  now: number;
}

export interface NecromancySummon {
  die: DiceInstanceState;
  definition: DiceDefinition;
  classLevel: number;
}

export interface NecromancyTurnResult {
  state: MatchBattleState;
  revivedIds: string[];
  summoned: NecromancySummon[];
}

function pickRandomIndex(length: number, randomInt: NecromancyTurnInput['randomInt']): number {
  if (length <= 0) return -1;
  return Math.min(length - 1, Math.max(0, Math.floor(randomInt(0, length - 1))));
}

export function resolveNecromancyTurn(input: NecromancyTurnInput): NecromancyTurnResult {
  let state = input.state;
  const revivedIds: string[] = [];
  const summoned: NecromancySummon[] = [];

  for (const ownerId of getNecromancyOwners(input.activeChallenge)) {
    const destroyed = state.dice.filter((die) => die.ownerId === ownerId && die.isDestroyed);
    if (destroyed.length > 0) {
      const chosen = destroyed[pickRandomIndex(destroyed.length, input.randomInt)];
      if (!chosen) continue;
      const restoredDefinition = input.getDefinition(chosen);
      const restoredMaxHealth = Math.max(
        1,
        Math.floor(chosen.maxHealth),
        restoredDefinition ? Math.max(1, Math.floor(restoredDefinition.health)) : 0
      );
      state = {
        ...state,
        dice: state.dice.map((die) => die.instanceId === chosen.instanceId
          ? {
            ...die,
            isDestroyed: false,
            maxHealth: restoredMaxHealth,
            currentHealth: restoredMaxHealth,
            zone: 'hand',
            gridPosition: undefined
          }
          : die)
      };
      revivedIds.push(chosen.instanceId);
      continue;
    }

    const bestClass = Math.max(1, ...state.dice
      .filter((die) => die.ownerId === ownerId)
      .map((die) => input.getClassLevel(die.instanceId)));
    const baseDefinition = input.definitions[pickRandomIndex(input.definitions.length, input.randomInt)];
    if (!baseDefinition) continue;
    const definition = input.applyClassProgress(baseDefinition, bestClass);
    if (!definition) continue;
    const effectiveDefinition = input.applyDungeonCardDefinitionForOwner(definition, ownerId, bestClass);
    const maxHealth = Math.max(1, Math.floor(effectiveDefinition.health));
    const instanceId = `${ownerId}-${definition.typeId}${NECROMANCY_INSTANCE_MARKER}${input.now}-${input.randomInt(1, 9999)}`;
    const die: DiceInstanceState = {
      instanceId,
      ownerId,
      typeId: definition.typeId,
      maxHealth,
      currentHealth: maxHealth,
      attacksRemaining: 1,
      zone: 'hand',
      gridPosition: undefined,
      isDestroyed: false,
      hasFinishedAttacking: false
    };
    state = { ...state, dice: [...state.dice, die] };
    summoned.push({ die, definition, classLevel: bestClass });
  }

  return { state, revivedIds, summoned };
}

export function getNecromancyLog(activeChallenge: string | null): string {
  return activeChallenge === 'dungeon'
    ? 'Necromancy: a die has been revived or conjured for you.'
    : 'Necromancy: a die has been revived or conjured for both sides.';
}
