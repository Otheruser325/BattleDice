import type { DiceDefinition } from '../../src/types/game';

export const TEST_LOADOUT_IDS = ['Fire', 'Ice', 'Poison', 'Electric', 'Wind'] as const;

export function createTestDiceDefinitions(): DiceDefinition[] {
  return [
    ...TEST_LOADOUT_IDS.map((typeId) => ({
      typeId,
      title: `${typeId} Dice`,
      attack: 10,
      health: 100,
      range: 3,
      rarity: 'Common' as const,
      accent: '#ffffff',
      targetingMode: 'Nearest' as const,
      skills: []
    })),
    {
      typeId: 'Death',
      title: 'Death Dice',
      attack: 24,
      health: 640,
      range: 4,
      rarity: 'Epic' as const,
      accent: '#000000',
      targetingMode: 'Nearest' as const,
      skills: []
    }
  ];
}

export interface TestDiceCache {
  get(key: string): unknown;
}

export function createTestDiceCache(definitions: DiceDefinition[] = createTestDiceDefinitions()): TestDiceCache {
  const byTypeId = new Map(definitions.map((definition) => [definition.typeId, definition] as const));
  return {
    get(key: string) {
      if (key === 'dice:flags') {
        return {
          fetchableTypeIds: definitions.map((definition) => definition.typeId),
          exclusiveTypeIds: []
        };
      }
      return key.startsWith('dice:') ? byTypeId.get(key.slice(5)) : undefined;
    }
  };
}
