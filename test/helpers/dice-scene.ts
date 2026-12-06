import { DiceScene } from '../../src/scenes/DiceScene';
import type { DiceDefinition } from '../../src/types/game';

export interface FakeSceneObject {
  kind: string;
  text?: string;
  children: FakeSceneObject[];
  handlers: Map<string, Array<() => void>>;
  destroyed: boolean;
  height: number;
  displayHeight: number;
  y: number;
  fire(event: string): void;
}

export function createFakeSceneObject(kind: string, initialText?: string): FakeSceneObject {
  const object: FakeSceneObject & Record<string, unknown> = {
    kind,
    text: initialText,
    children: [],
    handlers: new Map<string, Array<() => void>>(),
    destroyed: false,
    height: 40,
    displayHeight: 0,
    y: 0,
    add(children: FakeSceneObject | FakeSceneObject[]) {
      this.children.push(...(Array.isArray(children) ? children : [children]));
      return this;
    },
    on(event: string, handler: () => void) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
      return this;
    },
    off() { return this; },
    fire(event: string) {
      (this.handlers.get(event) ?? []).forEach((handler) => handler());
    },
    setOrigin() { return this; },
    setDepth() { return this; },
    setVisible() { return this; },
    setInteractive() { return this; },
    setStrokeStyle() { return this; },
    setFillStyle() { return this; },
    setText(value: string) { this.text = value; return this; },
    setPosition() { return this; },
    setData() { return this; },
    setMask() { return this; },
    createGeometryMask() { return {}; },
    destroy() { this.destroyed = true; }
  };
  return object;
}

export interface DiceSceneModalHarness {
  openDiceModal(typeId: string, onUpdate: () => void, onEquip: () => void, formIndex?: number): void;
  modalElements(): FakeSceneObject[];
  tokenText: FakeSceneObject;
}

interface DiceSceneInternals {
  openDiceModal(typeId: string, tokenText: FakeSceneObject, onUpdate: () => void, onEquip: () => void, formIndex?: number): void;
  modalElements: FakeSceneObject[];
}

export function createDiceSceneModalHarness(
  definitions: DiceDefinition[],
  registryEntries: Array<[string, unknown]>
): DiceSceneModalHarness {
  const cacheStore = new Map<string, unknown>([
    ['dice:flags', { fetchableTypeIds: definitions.map((die) => die.typeId) }],
    ...definitions.map((die) => [`dice:${die.typeId}`, die] as [string, unknown])
  ]);
  const registryStore = new Map<string, unknown>(registryEntries);
  const scene = new DiceScene();
  Object.assign(scene as unknown as Record<string, unknown>, {
    add: {
      text: (_x: number, _y: number, text: string) => createFakeSceneObject('text', text),
      rectangle: () => createFakeSceneObject('rectangle'),
      container: () => createFakeSceneObject('container')
    },
    input: { on: () => undefined, off: () => undefined, keyboard: { on: () => undefined, off: () => undefined } },
    scale: { width: 1600, height: 900 },
    events: { once: () => undefined },
    cache: {
      json: {
        get: (key: string) => cacheStore.get(key),
        add: (key: string, value: unknown) => { cacheStore.set(key, value); },
        exists: (key: string) => cacheStore.has(key)
      }
    },
    registry: {
      get: (key: string) => registryStore.get(key),
      set: (key: string, value: unknown) => { registryStore.set(key, value); }
    }
  });
  const internals = scene as unknown as DiceSceneInternals;
  const tokenText = createFakeSceneObject('text', '');
  return {
    openDiceModal: (typeId, onUpdate, onEquip, formIndex) =>
      internals.openDiceModal(typeId, tokenText, onUpdate, onEquip, formIndex),
    modalElements: () => internals.modalElements,
    tokenText
  };
}
