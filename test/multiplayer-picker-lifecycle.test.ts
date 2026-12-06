import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleScene } from '../src/scenes/BattleScene';
import type { DiceCard } from '../src/systems/DiceCards';

interface MockObject {
  active: boolean;
  listeners: Map<string, () => void>;
  list: MockObject[];
  setDepth(): MockObject;
  setOrigin(): MockObject;
  setStrokeStyle(): MockObject;
  setInteractive(): MockObject;
  on(event: string, handler: () => void): MockObject;
  destroy(): void;
  add(children?: unknown): void;
}

function mockObject(container?: MockObject): MockObject {
  const object: MockObject = {
    active: true,
    listeners: new Map(),
    list: [],
    setDepth() { return object; },
    setOrigin() { return object; },
    setStrokeStyle() { return object; },
    setInteractive() { return object; },
    on(event, handler) {
      object.listeners.set(event, handler);
      return object;
    },
    destroy() { object.active = false; },
    add(children) {
      if (Array.isArray(children)) object.list.push(...children as MockObject[]);
      if (container) container.active = true;
    }
  };
  return object;
}

function makeScene() {
  const containers: MockObject[] = [];
  const scene = Object.create(BattleScene.prototype) as BattleScene & Record<string, unknown>;
  Object.assign(scene, {
    scale: { width: 800, height: 600 },
    definitions: new Map(),
    sys: { isActive: () => true },
    multiplayer: { isActive: true },
    diceCardPicksUsed: 0,
    activeDiceCardKeys: new Set<string>(),
    activeDiceCards: [],
    activeDiceCardKeysByOwner: { player: new Set<string>(), enemy: new Set<string>() },
    multiplayerDiceCardKey: null,
    multiplayerDiceCardOfferSignature: '',
    multiplayerDiceCardDraftOpen: false,
    multiplayerDiceCardPickerCancel: null,
    multiplayerDiceCardDraftGeneration: 0,
    resetDiceCardRuntimeEffects: () => {},
    applyDiceCardRuntimeEffects: () => {},
    renderDiceCardInfoPanel: () => {},
    add: {
      container: () => {
        const container = mockObject();
        container.add = (children) => {
          if (Array.isArray(children)) container.list.push(...children as MockObject[]);
        };
        containers.push(container);
        return container;
      },
      rectangle: () => mockObject(),
      text: () => mockObject()
    }
  });
  return { scene, containers };
}

const card = (key: string): DiceCard => ({ key, title: key, rarity: 'Bronze', kind: 'Fountain of Love' });

test('a multiplayer Dice Card picker can be cancelled without selecting a card', async () => {
  const { scene, containers } = makeScene();
  const picker = (scene as unknown as {
    showDiceCardPicker(cards: DiceCard[], cancelable?: boolean): Promise<DiceCard | null>;
  }).showDiceCardPicker([card('Fountain of Love:Bronze')], true);
  assert.equal(containers.length, 1);
  const cancel = (scene as unknown as { multiplayerDiceCardPickerCancel: (() => void) | null }).multiplayerDiceCardPickerCancel;
  assert.equal(typeof cancel, 'function');
  cancel?.();
  assert.equal(await picker, null);
  assert.equal(containers[0]?.active, false);
});

test('a new offer replaces the previous multiplayer Dice Card picker', () => {
  const { scene, containers } = makeScene();
  const apply = (scene as unknown as {
    applyMultiplayerDiceCardState(
      cards: Partial<Record<'player' | 'enemy', DiceCard[]>> | undefined,
      offer: DiceCard[] | undefined,
      turn: number | undefined,
      picksUsed: number | undefined,
      selfReady?: boolean
    ): void;
  }).applyMultiplayerDiceCardState.bind(scene);

  apply({ player: [], enemy: [] }, [card('Fountain of Love:Bronze')], 2, 0, false);
  assert.equal(containers.length, 1);
  const first = containers[0];

  apply({ player: [], enemy: [] }, [card('Dice Attack:Rare')], 4, 0, false);
  assert.equal(first?.active, false);
  assert.equal(containers.length, 2);
  assert.equal((scene as unknown as { multiplayerDiceCardKey: string | null }).multiplayerDiceCardKey, null);
});

test('a self-ready state cancels an open multiplayer Dice Card picker', () => {
  const { scene, containers } = makeScene();
  const apply = (scene as unknown as {
    applyMultiplayerDiceCardState(
      cards: Partial<Record<'player' | 'enemy', DiceCard[]>> | undefined,
      offer: DiceCard[] | undefined,
      turn: number | undefined,
      picksUsed: number | undefined,
      selfReady?: boolean
    ): void;
  }).applyMultiplayerDiceCardState.bind(scene);

  apply({ player: [], enemy: [] }, [card('Fountain of Love:Bronze')], 2, 0, false);
  apply({ player: [], enemy: [] }, [card('Fountain of Love:Bronze')], 2, 0, true);
  assert.equal(containers[0]?.active, false);
});

test('a late selection from a replaced picker cannot set the new offer', async () => {
  const { scene, containers } = makeScene();
  const apply = (scene as unknown as {
    applyMultiplayerDiceCardState(
      cards: Partial<Record<'player' | 'enemy', DiceCard[]>> | undefined,
      offer: DiceCard[] | undefined,
      turn: number | undefined,
      picksUsed: number | undefined,
      selfReady?: boolean
    ): void;
  }).applyMultiplayerDiceCardState.bind(scene);

  apply({ player: [], enemy: [] }, [card('Fountain of Love:Bronze')], 2, 0, false);
  const firstButton = containers[0]?.list.find((object) => object.listeners.has('pointerdown'));
  assert.ok(firstButton);
  firstButton.listeners.get('pointerdown')?.();

  apply({ player: [], enemy: [] }, [card('Dice Attack:Rare')], 4, 0, false);
  await Promise.resolve();
  assert.equal((scene as unknown as { multiplayerDiceCardKey: string | null }).multiplayerDiceCardKey, null);
});
