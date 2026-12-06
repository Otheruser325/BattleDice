import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleScene } from '../src/scenes/BattleScene';
import { getBattleHudHistoryLayout, HISTORY_HAND_RESERVE } from '../src/systems/combat/BattleHud.ts';
import type { BattleHud } from '../src/systems/combat/BattleHud.ts';

type Handler = (...args: unknown[]) => void;

class FakeText {
  text = '';
  width = 0;
  height = 14;
  visible = true;
  active = true;
  interactive = false;
  private readonly handlers = new Map<string, Handler>();

  setText(value: string) {
    this.text = value;
    this.width = value.length * 7;
    return this;
  }

  setOrigin() { return this; }
  setVisible(value: boolean) { this.visible = value; return this; }
  setInteractive() { this.interactive = true; return this; }
  disableInteractive() { this.interactive = false; return this; }
  setDepth() { return this; }
  setAlign() { return this; }
  setFixedSize() { return this; }
  setStrokeStyle() { return this; }
  setFillStyle() { return this; }
  setAlpha() { return this; }
  setMask() { return this; }

  on(event: string, handler: Handler) {
    this.handlers.set(event, handler);
    return this;
  }

  fire(event: string) {
    this.handlers.get(event)?.();
  }

  destroy() {
    this.active = false;
  }
}

class FakeRectangle {
  active = true;
  visible = true;
  interactive = false;

  setInteractive() { this.interactive = true; return this; }
  disableInteractive() { this.interactive = false; return this; }
  setStrokeStyle() { return this; }
  setOrigin() { return this; }
  setVisible(value: boolean) { this.visible = value; return this; }
  setDepth() { return this; }
  setFillStyle() { return this; }
  setAlpha() { return this; }
  createGeometryMask() { return {}; }
  on(_event: string, _handler: Handler) { return this; }
  destroy() { this.active = false; }
}

class FakeContainer {
  active = true;
  visible = true;
  depth = 0;
  parent: FakeContainer | null = null;
  children: Array<FakeText | FakeRectangle | FakeContainer> = [];

  add(children: FakeText | FakeRectangle | FakeContainer | Array<FakeText | FakeRectangle | FakeContainer>) {
    const list = Array.isArray(children) ? children : [children];
    list.forEach((child) => {
      if (child instanceof FakeContainer) child.parent = this;
      this.children.push(child);
    });
    return this;
  }

  removeAll(destroyChildren = false) {
    const children = [...this.children];
    this.children = [];
    if (destroyChildren) children.forEach((child) => child.destroy());
    return this;
  }

  setDepth(value = 0) { this.depth = value; return this; }
  setVisible(value: boolean) { this.visible = value; return this; }
  setMask() { return this; }

  destroy(destroyChildren = false) {
    this.active = false;
    if (this.parent) {
      this.parent.children = this.parent.children.filter((child) => child !== this);
      this.parent = null;
    }
    const children = [...this.children];
    this.children = [];
    if (!destroyChildren) return;
    children.forEach((child) => {
      if (child instanceof FakeContainer) child.destroy(true);
      else child.destroy();
    });
  }
}

class FakeScene {
  readonly texts: FakeText[] = [];
  readonly containers: FakeContainer[] = [];
  readonly wheelHandlers: Handler[] = [];
  readonly input = {
    on: (event: string, handler: Handler) => {
      if (event === 'wheel') this.wheelHandlers.push(handler);
    },
    off: (event: string, handler: Handler) => {
      if (event !== 'wheel') return;
      const index = this.wheelHandlers.indexOf(handler);
      if (index >= 0) this.wheelHandlers.splice(index, 1);
    },
    keyboard: { on: () => undefined, off: () => undefined }
  };
  readonly events = { on: () => undefined, off: () => undefined };
  readonly scale = { width: 1280, height: 720 };
  readonly add = {
    text: (_x: number, _y: number, value = '') => {
      const text = new FakeText().setText(value);
      this.texts.push(text);
      return text;
    },
    rectangle: () => new FakeRectangle(),
    container: (_x: number, _y: number, children?: Array<FakeText | FakeRectangle | FakeContainer>) => {
      const container = new FakeContainer();
      if (children) container.add(children);
      this.containers.push(container);
      return container;
    }
  };
}

const mountBattle = (overlay: FakeScene, adapterOverride?: unknown) => {
  const runtime = new FakeScene();
  let prepared = 0;
  const battle = Object.create(BattleScene.prototype) as BattleScene;
  Object.assign(battle, {
    sys: { isActive: () => true },
    ui: {},
    adapter: adapterOverride ?? {
      getCombatLogOverlayScene: () => overlay,
      normalizeCombatLogText: (message: string) => message,
      getCombatLogFooterLabel: () => 'TURN 1',
      prepareCombatLogHistory: () => { prepared += 1; },
      canOpenExitPrompt: () => false,
      isHudBlocked: () => false
    },
    actions: { rollAll: () => undefined, startCombat: () => undefined, confirmExit: () => undefined },
    combatSkillController: { clear: () => undefined },
    backgroundObjects: [],
    gridLockOverlays: [],
    dungeonScopeMarkers: [],
    dungeonCardOrbitObjects: [],
    rangeHighlightObjects: [],
    highlightedRangeInstanceId: null,
    battlefield: null,
    tweens: { killTweensOf: () => undefined },
    scale: runtime.scale,
    add: runtime.add,
    input: runtime.input,
    events: runtime.events
  });
  battle.mountBattleHud();
  return {
    battle,
    runtime,
    hud: battle.combatHud as BattleHud,
    prepared: () => prepared
  };
};

const arenaOverlayFooter = (scene: FakeScene) => scene.texts.find((text) => /^\d+ entr/.test(text.text))?.text ?? '';

const toggleHistory = (hud: BattleHud) => {
  (hud as unknown as { toggleHistory: () => void }).toggleHistory();
};

test('BattleScene history modal opens and closes on the Arena overlay', () => {
  const arenaOverlay = new FakeScene();
  const { battle, runtime, hud, prepared } = mountBattle(arenaOverlay);
  hud.log('alpha event');
  hud.log('beta event');

  toggleHistory(hud);
  assert.equal(hud.isHistoryOpen, true);
  assert.equal(prepared(), 1);
  assert.ok(arenaOverlay.texts.some((text) => text.text === 'COMBAT LOG HISTORY'));
  assert.equal(runtime.texts.some((text) => text.text === 'COMBAT LOG HISTORY'), false);
  assert.equal(arenaOverlay.wheelHandlers.length, 1);

  const modalRoot = arenaOverlay.containers.find((container) => container.depth === 3000);
  assert.ok(modalRoot);
  const modalObjects = [modalRoot, ...descendants(modalRoot)];
  const modalOverlay = modalRoot.children[0];
  assert.ok(modalOverlay instanceof FakeRectangle);
  const close = arenaOverlay.texts.find((text) => text.text === 'CLOSE');
  assert.ok(close);
  close.fire('pointerdown');

  assert.equal(battle.combatHud?.isHistoryOpen, false);
  assert.equal(arenaOverlay.wheelHandlers.length, 0);
  assert.equal(modalRoot.visible, false);
  assert.equal(modalOverlay.interactive, false);
  assert.equal(close.interactive, false);
  assert.ok(modalObjects.every((object) => object.active));

  toggleHistory(hud);
  assert.equal(hud.isHistoryOpen, true);
  assert.equal(modalRoot.visible, true);
  assert.equal(modalOverlay.interactive, true);
  assert.equal(close.interactive, true);
  assert.equal(arenaOverlay.containers.filter((container) => container.depth === 3000).length, 1);
});

const descendants = (container: FakeContainer): Array<FakeText | FakeRectangle | FakeContainer> =>
  container.children.flatMap((child) => child instanceof FakeContainer ? [child, ...descendants(child)] : [child]);

test('BattleScene mounts its own history overlay through the HUD', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  hud.log('battle event');

  toggleHistory(hud);
  assert.equal(hud.isHistoryOpen, true);
  assert.ok(overlay.texts.some((text) => text.text === 'COMBAT LOG HISTORY'));
  assert.ok(overlay.texts.some((text) => text.text.includes('1 entry')));
  const close = overlay.texts.find((text) => text.text === 'CLOSE');
  assert.ok(close);
  close.fire('pointerdown');
  assert.equal(hud.isHistoryOpen, false);
  assert.equal(overlay.wheelHandlers.length, 0);
});

test('BattleScene reset tears down the Arena overlay history and remounts cleanly', () => {
  const overlay = new FakeScene();
  const first = mountBattle(overlay);
  first.hud.log('before restart');
  toggleHistory(first.hud);
  const firstRoot = overlay.containers.find((container) => container.depth === 3000);
  assert.ok(firstRoot);
  const firstObjects = [firstRoot, ...descendants(firstRoot)];
  assert.equal(overlay.wheelHandlers.length, 1);

  first.battle.resetBattlefield();
  assert.equal(first.battle.combatHud, null);
  assert.equal(overlay.wheelHandlers.length, 0);
  assert.ok(firstObjects.every((object) => object.active === false));

  first.battle.mountBattleHud();
  const remounted = first.battle.combatHud;
  assert.ok(remounted);
  remounted.log('after restart');
  toggleHistory(remounted);
  assert.equal(remounted.isHistoryOpen, true);
  assert.equal(overlay.wheelHandlers.length, 1);
  toggleHistory(remounted);
  assert.equal(remounted.isHistoryOpen, false);
  assert.equal(overlay.wheelHandlers.length, 0);
});

const historyModalView = (hud: BattleHud) => (hud as unknown as {
  historyModal: {
    maxScroll: number;
    scrollOffset: number;
    contentTop: number;
    content: { y: number; list: unknown[] };
    wasNearBottom: boolean;
    pendingBelowFold: number;
    jumpButton: { text: string; visible: boolean };
    entries: Array<{ text: string; container: { y: number }; height: number }>;
    startIndex: number;
  } | null;
}).historyModal;

const historyEntryTexts = (scene: FakeScene) => scene.texts.filter((text) => text.active && /^\[\d{3}\]/.test(text.text));

test('history modal leaves the hand strip visible', () => {
  const layout = getBattleHudHistoryLayout(1280, 720);
  assert.ok(layout.panelTop + layout.panelHeight <= 720 - HISTORY_HAND_RESERVE);
  assert.ok(layout.viewportHeight >= 300);
  assert.equal(layout.contentTop, layout.panelTop + 76);
  assert.ok(layout.closeY < layout.panelTop + layout.panelHeight);
  assert.ok(layout.closeY > layout.contentTop);
});

test('history modal appends new entries without rebuilding the rendered log', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 40; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const before = historyEntryTexts(overlay);
  assert.equal(before.length, 40);
  const firstEntry = before[0];
  assert.ok(firstEntry);

  hud.log('event 40');

  const after = historyEntryTexts(overlay);
  assert.equal(after.length, 41);
  assert.ok(after.includes(firstEntry));
  assert.ok(before.every((text) => text.active));
  assert.ok(after.some((text) => text.text.startsWith('[041]')));
});

test('history modal re-pins to the bottom when the newest line grows', () => {
  const overlay = new FakeScene();
  const sorted = mountBattle(overlay);
  const { hud } = sorted;
  for (let index = 0; index < 30; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const view = historyModalView(hud);
  assert.ok(view);
  assert.equal(view.scrollOffset, -view.maxScroll);
  const last = hud.entries[hud.entries.length - 1];
  assert.ok(last);

  assert.equal(hud.replaceHistoryEntry(last, `${last} ${'and a folded tail '.repeat(12)}`), true);
  assert.equal(view.wasNearBottom, true);
  assert.equal(view.scrollOffset, -view.maxScroll);
  assert.equal(view.content.y, view.contentTop + view.scrollOffset);
  const newest = view.entries[view.entries.length - 1];
  assert.ok(newest);
  assert.ok(newest.container.y + newest.height <= view.contentHeight);
});

test('history modal opens a bounded window and appends across the 200-entry cap', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 200; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const view = historyModalView(hud);
  assert.ok(view);
  assert.equal(view.entries.length, 40);
  assert.equal(view.entries[0]?.text, 'event 160');
  assert.equal(view.startIndex, 161);

  hud.log('event 200');

  assert.equal(hud.entries.length, 200);
  assert.equal(view.entries.length, 41);
  assert.equal(view.entries[0]?.text, 'event 160');
  assert.equal(view.startIndex, 161);
  assert.ok(historyEntryTexts(overlay).some((text) => text.text.startsWith('[161] event 160')));
  assert.ok(historyEntryTexts(overlay).some((text) => text.text.startsWith('[201] event 200')));
  assert.equal(historyEntryTexts(overlay).some((text) => text.text.startsWith('[160]')), false);
  assert.ok(arenaOverlayFooter(overlay).includes('200 entries'));
  assert.ok(arenaOverlayFooter(overlay).includes('#002\u2013#201'));
  assert.ok(view.entries.every((entry) => entry.container.y >= 0));
});

const prependHistory = (hud: BattleHud, view: NonNullable<ReturnType<typeof historyModalView>>) =>
  (hud as unknown as { prependHistoryEntries: (candidate: unknown) => boolean }).prependHistoryEntries(view);

test('history modal updates the newest line inside a bounded window', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 200; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  assert.equal(hud.replaceHistoryEntry('event 199', 'event 199 replaced at the bottom'), true);

  const view = historyModalView(hud);
  assert.ok(view);
  assert.equal(view.entries.length, 40);
  assert.equal(view.entries[39]?.text, 'event 199 replaced at the bottom');
  assert.ok(historyEntryTexts(overlay).some((text) => text.text.startsWith('[200] event 199 replaced at the bottom')));
});

test('history modal prepends older entries when the reader reaches the top', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 200; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const view = historyModalView(hud);
  assert.ok(view);
  const oldFirst = view.entries[0]?.container;
  const oldFirstY = oldFirst?.y ?? 0;
  const oldHeight = view.contentHeight;
  for (let step = 0; step < 4; step += 1) {
    view.scrollOffset = 0;
    view.content.y = view.contentTop;
    view.wasNearBottom = false;
    assert.equal(prependHistory(hud, view), true);
  }

  assert.equal(view.entries.length, 200);
  assert.equal(view.entries[0]?.text, 'event 0');
  assert.equal(view.startIndex, 1);
  assert.equal(view.entries[0]?.container.y, 0);
  assert.equal(oldFirst?.active, true);
  assert.equal(oldFirst?.y, oldFirstY + (view.contentHeight - oldHeight));
  assert.ok(historyEntryTexts(overlay).some((text) => text.text.startsWith('[001] event 0')));
});

test('history modal reuses its rendered view and only appends entries added while closed', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 30; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const modalRoot = overlay.containers.find((container) => container.depth === 3000);
  assert.ok(modalRoot);
  const firstEntry = historyEntryTexts(overlay)[0];
  assert.ok(firstEntry);

  toggleHistory(hud);
  assert.equal(modalRoot.visible, false);
  hud.log('event 30');
  toggleHistory(hud);

  assert.equal(modalRoot.visible, true);
  assert.equal(overlay.containers.filter((container) => container.depth === 3000).length, 1);
  assert.equal(firstEntry.active, true);
  assert.equal(firstEntry.text, '[001] event 0');
  assert.ok(historyEntryTexts(overlay).some((text) => text.text.startsWith('[031]')));
});

test('history modal updates a replaced line while cached and closed', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 30; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const modalRoot = overlay.containers.find((container) => container.depth === 3000);
  assert.ok(modalRoot);
  const marker = historyEntryTexts(overlay).find((text) => text.text.includes('event 20'));
  assert.ok(marker);
  toggleHistory(hud);

  assert.equal(hud.replaceHistoryEntry('event 29', 'event 29 replaced while closed'), true);
  toggleHistory(hud);

  assert.equal(modalRoot.visible, true);
  assert.equal(marker.active, true);
  assert.ok(historyEntryTexts(overlay).some((text) => text.text.endsWith('event 29 replaced while closed')));
});

test('history modal drops a cached view when history is restored while closed', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 3; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const oldRoot = overlay.containers.find((container) => container.depth === 3000);
  assert.ok(oldRoot);
  toggleHistory(hud);
  hud.restoreHistory(['restored alpha', 'restored beta']);

  assert.equal(oldRoot.active, false);
  toggleHistory(hud);

  const view = historyModalView(hud);
  assert.ok(view);
  assert.deepEqual(view.entries.map((entry) => entry.text), ['restored alpha', 'restored beta']);
  assert.ok(overlay.containers.some((container) => container.depth === 3000 && container !== oldRoot && container.active));
  assert.ok(historyEntryTexts(overlay).some((text) => text.text.startsWith('[001] restored alpha')));
});

test('history modal counts every entry added while cached', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 40; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const view = historyModalView(hud);
  assert.ok(view);
  view.scrollOffset = -300;
  view.content.y = view.contentTop + view.scrollOffset;
  view.wasNearBottom = false;
  toggleHistory(hud);
  hud.log('event 40');
  hud.log('event 41');
  hud.log('event 42');
  toggleHistory(hud);

  assert.equal(view.pendingBelowFold, 3);
  assert.equal(view.jumpButton.text, '\u2191 3 NEW');
  assert.equal(view.jumpButton.visible, true);
});

test('history modal rebuilds event labels when history is restored while open', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 5; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  hud.restoreHistory(['restored alpha', 'restored beta']);

  const view = historyModalView(hud);
  assert.ok(view);
  assert.deepEqual(view.entries.map((entry) => entry.text), ['restored alpha', 'restored beta']);
  assert.ok(historyEntryTexts(overlay).some((text) => text.text.startsWith('[001] restored alpha')));
  assert.ok(historyEntryTexts(overlay).some((text) => text.text.startsWith('[002] restored beta')));
});

test('history modal keeps the reader position when a line above the viewport changes', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 40; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const view = historyModalView(hud);
  assert.ok(view);
  view.scrollOffset = -300;
  view.content.y = view.contentTop + view.scrollOffset;
  view.wasNearBottom = false;
  const before = view.content.y + (view.entries[20]?.container.y ?? 0);

  assert.equal(hud.replaceHistoryEntry('event 0', `event 0 ${'grown '.repeat(120)}`), true);

  const after = view.content.y + (view.entries[20]?.container.y ?? 0);
  assert.equal(after, before);
});

test('history modal keeps the reader position when the oldest entries are evicted', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 200; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const view = historyModalView(hud);
  assert.ok(view);
  while (view.startIndex > 1) {
    view.scrollOffset = 0;
    view.content.y = view.contentTop;
    view.wasNearBottom = false;
    assert.equal(prependHistory(hud, view), true);
  }
  assert.equal(view.entries.length, 200);
  view.scrollOffset = -300;
  view.content.y = view.contentTop + view.scrollOffset;
  view.wasNearBottom = false;
  const tracked = view.entries[10];
  assert.ok(tracked);
  const before = view.content.y + tracked.container.y;

  hud.log('event 200');

  const after = view.content.y + (view.entries[9]?.container.y ?? 0);
  assert.equal(after, before);
  assert.equal(tracked.container.active, true);
});

test('restoring history while open clears a pending NEW badge', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 40; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const view = historyModalView(hud);
  assert.ok(view);
  view.pendingBelowFold = 2;
  view.jumpButton.setText('\u2191 2 NEW');
  view.jumpButton.setVisible(true);

  hud.restoreHistory(['restored alpha']);

  assert.equal(view.pendingBelowFold, 0);
  assert.equal(view.jumpButton.visible, false);
  assert.equal(view.entries[0]?.text, 'restored alpha');
});

test('history modal shifts following entries when a middle replacement grows', () => {
  const overlay = new FakeScene();
  const { hud } = mountBattle(overlay);
  for (let index = 0; index < 20; index += 1) hud.log(`event ${index}`);
  toggleHistory(hud);

  const view = historyModalView(hud);
  assert.ok(view);
  const nextY = view.entries[11]?.container.y ?? 0;
  const oldHeight = view.entries[10]?.height ?? 0;

  assert.equal(hud.replaceHistoryEntry('event 10', `event 10 ${'folded tail '.repeat(20)}`), true);

  assert.ok((view.entries[10]?.height ?? 0) > oldHeight);
  assert.ok((view.entries[11]?.container.y ?? 0) > nextY);
});
