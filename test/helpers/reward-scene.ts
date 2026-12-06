import type Phaser from 'phaser';

export interface RewardSceneFixture {
  scene: Phaser.Scene;
  registry: Map<string, unknown>;
}

/** The reward service only needs registry/cache access; this keeps the assertions out of BattleScene. */
export function createRewardScene(options: { progress?: Record<string, unknown> } = {}): RewardSceneFixture {
  const registry = new Map<string, unknown>([
    ['dice:tokens', 100],
    ['shop:diamonds', 20],
    ['dice:progress', options.progress ?? {}],
    ['casinoProgress', { chips: 50, chests: { Bronze: 0, Silver: 0, Gold: 0, Diamond: 0, Master: 0 }, fivesHand: null, fivesGauge: 0 }]
  ]);
  const scene = {
    registry: {
      get: (key: string) => registry.get(key),
      set: (key: string, value: unknown) => registry.set(key, value)
    },
    cache: {
      json: {
        get: (key: string) => {
          if (key === 'dice:flags') return { fetchableTypeIds: ['Sniper'], exclusiveTypeIds: [] };
          if (key === 'dice:Sniper') {
            return {
              typeId: 'Sniper',
              title: 'Sniper Dice',
              attack: 100,
              health: 100,
              range: 3,
              rarity: 'Common',
              accent: '#ff0000',
              targetingMode: 'Nearest',
              skills: []
            };
          }
          return undefined;
        }
      }
    }
  } as unknown as Phaser.Scene;
  return { scene, registry };
}