import Phaser from 'phaser';
import { AnimationManager } from '../utils/AnimationManager';
import { DebugManager } from '../utils/DebugManager';
import { MENU_TABS, PALETTE, getLayout } from '../ui/theme';
import { SCENE_KEYS, type SceneKey } from './sceneKeys';
import { AudioManager } from '../utils/AudioManager';
import { ProfileStore } from '../systems/ProfileStore';
import { DEV_MENU_AVAILABLE } from '../utils/BuildFlags';
import { AlertManager } from '../utils/AlertManager';

type MenuTab = (typeof MENU_TABS)[number];

export class MenuScene extends Phaser.Scene {
  static readonly KEY = SCENE_KEYS.Menu;

  private activeSceneKey: SceneKey = SCENE_KEYS.Shop;
  private tabButtons: Array<{ tab: MenuTab; container: Phaser.GameObjects.Container; hit: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text; chip: Phaser.GameObjects.Text; }> = [];
  private tabsBlockedByPopup = false;
  private lastTabCursor = false;
  private readonly debug = DebugManager.attachScene(MenuScene.KEY);
  private cursorRefreshTimer: Phaser.Time.TimerEvent | null = null;

  constructor() {
    super(MenuScene.KEY);
  }

  create() {
    this.activeSceneKey = SCENE_KEYS.Shop;
    this.tabButtons = [];
    const { width, height, dockY } = getLayout(this);
    this.debug.log('Menu scene created.');
    AudioManager.playMusic(this, 'menu-music');

    const backdrop = this.add.container(0, 0);
    const backdropImage = this.add.image(width / 2, height / 2, 'menu-bg')
      .setDisplaySize(width, height)
      .setTint(0x3d6f9a)
      .setAlpha(0.18);
    const backdropTint = this.add.rectangle(width / 2, height / 2, width, height, 0x0b2535, 0.55);
    const backdropGlow = this.add.circle(width * 0.18, height * 0.24, 180, 0x1c4f71, 0.12);
    const backdropWarmGlow = this.add.circle(width * 0.82, height * 0.18, 120, 0xf4b860, 0.08);
    backdrop.add([backdropImage, backdropTint, backdropGlow, backdropWarmGlow]);

    this.add.text(40, 28, 'BATTLE DICE: AUTOROLLER', {
      fontFamily: 'Orbitron',
      fontSize: '32px',
      color: PALETTE.text
    });

    this.add.text(42, 62, 'Random Dice-inspired lane battler', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.textMuted
    });


    const dock = this.add.rectangle(width / 2, dockY, width - 72, 66, 0x112638, 0.95)
      .setStrokeStyle(1, 0x3f627c);

    dock.setDepth(10);

    const slotWidth = (width - 144) / MENU_TABS.length;
    MENU_TABS.forEach((tab, index) => {
      const x = 72 + slotWidth * index + slotWidth / 2;
      const container = this.add.container(x, dockY);
      const hit = this.add.rectangle(0, 0, slotWidth - 10, 52, 0x000000, 0.001)
        .setInteractive({ useHandCursor: true });
      const label = this.add.text(0, -7, tab.label.toUpperCase(), {
        fontFamily: 'Orbitron',
        fontSize: '16px',
        color: PALETTE.textMuted
      }).setOrigin(0.5);
      const chip = this.add.text(0, 12, tab.status.toUpperCase(), {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: PALETTE.textMuted,
        backgroundColor: '#173247',
        padding: { left: 8, right: 8, top: 4, bottom: 4 }
      }).setOrigin(0.5);

      hit.on('pointerdown', () => this.openTab(tab));
      hit.on('pointerover', () => {
        if (this.activeSceneKey !== tab.sceneKey) {
          label.setColor(PALETTE.text);
          chip.setColor(PALETTE.text);
        }
      });
      hit.on('pointerout', () => this.refreshTabs());

      container.add([hit, label, chip]);
      container.setDepth(11);
      this.tabButtons.push({ tab, container, hit, label, chip });
    });

    if (!this.scene.isActive(SCENE_KEYS.Settings)) {
      this.scene.launch(SCENE_KEYS.Settings);
    }

    this.ensureUsername();
    this.openTab(MENU_TABS.find((tab) => tab.sceneKey === this.activeSceneKey) ?? MENU_TABS[2]);
    
    if (!this.scene.isActive(SCENE_KEYS.AchievementPopup)) {
      this.scene.launch(SCENE_KEYS.AchievementPopup);
    }
    this.scene.bringToTop(SCENE_KEYS.AchievementPopup);

    this.cursorRefreshTimer = this.time.addEvent({
      delay: 100,
      loop: true,
      callback: () => this.refreshTabCursor()
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.tabButtons = [];
      this.cursorRefreshTimer?.destroy();
      this.cursorRefreshTimer = null;
      this.input.setDefaultCursor('default');
    });
  }

  private hasBlockingPopup(): boolean {
    if (AlertManager.isOpen()) return true;
    const activeScene = this.scene.get(this.activeSceneKey) as Phaser.Scene & {
      modalOpen?: boolean;
      subModalOpen?: boolean;
      modalContainer?: unknown;
      exitPromptOpen?: boolean;
      modalElements?: unknown[];
    };
    return Boolean(
      activeScene?.modalOpen
      || activeScene?.subModalOpen
      || activeScene?.modalContainer
      || activeScene?.exitPromptOpen
      || (activeScene?.modalElements?.length ?? 0) > 0
    );
  }

  private refreshTabCursor() {
    const blocked = this.hasBlockingPopup();
    if (blocked !== this.tabsBlockedByPopup) {
      this.tabsBlockedByPopup = blocked;
      this.tabButtons.forEach(({ hit }) => {
        if (hit.input) hit.input.cursor = blocked ? 'not-allowed' : 'pointer';
      });
    }
    const pointer = this.input.activePointer;
    const overTab = Boolean(pointer) && this.tabButtons.some(({ hit }) => (
      hit.active && Phaser.Geom.Rectangle.Contains(hit.getBounds(), pointer.x, pointer.y)
    ));
    const wantsBlockedCursor = this.tabsBlockedByPopup && overTab;
    if (wantsBlockedCursor === this.lastTabCursor) return;
    this.lastTabCursor = wantsBlockedCursor;
    this.input.setDefaultCursor(wantsBlockedCursor ? 'not-allowed' : 'default');
    this.game.canvas.style.cursor = wantsBlockedCursor ? 'not-allowed' : 'default';
  }

  private openTab(tab: MenuTab) {
    if (this.hasBlockingPopup()) return;
    if (tab.sceneKey === SCENE_KEYS.Dev && !DEV_MENU_AVAILABLE) return;
    AudioManager.playSfx(this, 'ui-click');
    if (this.scene.isActive(this.activeSceneKey)) {
      this.scene.stop(this.activeSceneKey);
    }
    AudioManager.playMusic(this, 'menu-music');

    this.activeSceneKey = tab.sceneKey;
    this.debug.event('Opening tab.', { tab: tab.label, sceneKey: tab.sceneKey, status: tab.status });
    this.scene.launch(tab.sceneKey);
    this.scene.bringToTop(MenuScene.KEY);
    // Keep Settings scene running - it will hide its button during actual matches
    if (!this.scene.isActive(SCENE_KEYS.Settings)) this.scene.launch(SCENE_KEYS.Settings);
    this.scene.bringToTop(SCENE_KEYS.Settings);
    if (this.scene.isActive(SCENE_KEYS.AchievementPopup)) this.scene.bringToTop(SCENE_KEYS.AchievementPopup);
    this.refreshTabs();

  }

  private ensureUsername() {
    const profile = ProfileStore.get(this);
    if (profile.username.trim()) return;
    const entry = window.prompt('Create your username (1-18 chars)', 'Player');
    const username = (entry ?? '').trim().slice(0, 18) || 'Player';
    ProfileStore.set(this, { username });
  }

  private refreshTabs() {
    this.tabButtons.forEach(({ tab, label, chip }) => {
      if (!label?.scene || !chip?.scene) return;
      const active = tab.sceneKey === this.activeSceneKey;
      label.setColor(active ? PALETTE.text : PALETTE.textMuted);
      chip.setColor(active ? '#0b1520' : PALETTE.textMuted);
      chip.setBackgroundColor(active ? PALETTE.accent : '#173247');
      label.setScale(active ? 1.04 : 1);
      if (active) {
        AnimationManager.pulse(this, label, 1.03, 120);
      }
    });
  }

}
