import Phaser from 'phaser';
import { ProfileStore } from '../systems/ProfileStore';
import {
  TROPHY_ROAD_MILESTONES,
  formatTrophyCount,
  formatTrophyRoadRewards,
  getNextTrophyRoadMilestone,
  getTrophyRoadClaimStatus,
  getTrophyRoadMilestoneTitle,
  getTrophyRoadRank,
  type TrophyRoadMilestone
} from '../systems/multiplayer/TrophyRoad';
import { claimTrophyRoadReward } from '../systems/multiplayer/TrophyRoadRewards';
import { PALETTE } from '../ui/theme';
import { SCENE_KEYS } from './sceneKeys';

const PANEL_WIDTH = 760;
const PANEL_HEIGHT = 620;
const ROW_HEIGHT = 88;

interface ClaimButtonView {
  top: number;
  bottom: number;
  button: Phaser.GameObjects.Text;
}

export class TrophyScene extends Phaser.Scene {
  static readonly KEY = SCENE_KEYS.Trophy;

  private roadContainer: Phaser.GameObjects.Container | null = null;
  private roadMask: Phaser.GameObjects.Graphics | null = null;
  private roadMaskGeometry: Phaser.Display.Masks.GeometryMask | null = null;
  private claimButtons: ClaimButtonView[] = [];
  private progressText: Phaser.GameObjects.Text | null = null;
  private statusText: Phaser.GameObjects.Text | null = null;
  private scrollThumb: Phaser.GameObjects.Rectangle | null = null;
  private viewLeft = 0;
  private viewTop = 0;
  private viewHeight = 0;
  private viewWidth = 0;
  private scrollY = 0;
  private maxScroll = 0;
  private wheelHandler: ((pointer: Phaser.Input.Pointer, gameObjects: Phaser.GameObjects.GameObject[], dx: number, dy: number) => void) | null = null;
  private readonly escHandler = () => this.close();

  constructor() {
    super(TrophyScene.KEY);
  }

  create() {
    const { width, height } = this.scale;
    const centerX = width / 2;
    const centerY = height / 2;
    const panelWidth = Math.min(PANEL_WIDTH, width - 32);
    const panelHeight = Math.min(PANEL_HEIGHT, height - 32);
    const panelLeft = centerX - panelWidth / 2;
    const panelTop = centerY - panelHeight / 2;
    const panelRight = centerX + panelWidth / 2;
    const panelBottom = centerY + panelHeight / 2;
    const profile = ProfileStore.get(this);
    const claimed = profile.trophyRoadClaimed ?? [];
    const rank = getTrophyRoadRank(profile.trophies);
    this.scrollY = 0;

    const overlay = this.add.rectangle(centerX, centerY, width, height, 0x000000, 0.76).setInteractive();
    overlay.on('pointerdown', () => this.close());

    const panel = this.add.rectangle(centerX, centerY, panelWidth, panelHeight, 0x102434, 1)
      .setStrokeStyle(2, 0xb87545)
      .setInteractive();
    panel.on('pointerdown', (pointer: Phaser.Input.Pointer) => pointer.event.stopPropagation());

    this.add.text(centerX, panelTop + 32, 'TROPHY ROAD', {
      fontFamily: 'Orbitron',
      fontSize: '26px',
      color: PALETTE.accent
    }).setOrigin(0.5);

    const closeButton = this.add.text(panelRight - 24, panelTop + 28, 'CLOSE', {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: PALETTE.textMuted,
      backgroundColor: '#173247',
      padding: { left: 9, right: 9, top: 5, bottom: 5 }
    }).setOrigin(1, 0.5).setInteractive({ useHandCursor: true });
    closeButton.on('pointerdown', () => this.close());

    const trophyTotal = this.add.text(panelLeft + 26, panelTop + 70, `🏆 ${formatTrophyCount(profile.trophies)}`, {
      fontFamily: 'Orbitron',
      fontSize: '24px',
      color: PALETTE.text
    }).setOrigin(0, 0.5);
    this.add.text(panelLeft + 26 + trophyTotal.width + 12, panelTop + 70, rank.title.toUpperCase(), {
      fontFamily: 'Orbitron',
      fontSize: '10px',
      color: rank.mark === 'Gold' ? '#ffd84d' : rank.mark === 'Silver' ? '#d7dee8' : '#c98a5b',
      backgroundColor: '#173247',
      padding: { left: 9, right: 9, top: 5, bottom: 5 }
    }).setOrigin(0, 0.5);

    this.add.text(panelRight - 26, panelTop + 72, 'Earn trophies in PvP matches', {
      fontFamily: 'Orbitron',
      fontSize: '10px',
      color: PALETTE.textMuted
    }).setOrigin(1, 0.5);

    this.progressText = this.add.text(panelLeft + 26, panelTop + 100, '', {
      fontFamily: 'Orbitron',
      fontSize: '10px',
      color: PALETTE.accentSoft
    }).setOrigin(0, 0.5);

    this.add.rectangle(centerX, panelTop + 122, panelWidth - 40, 1, 0x335770, 1);

    this.viewLeft = panelLeft + 20;
    this.viewTop = panelTop + 138;
    this.viewWidth = panelWidth - 52;
    this.viewHeight = panelBottom - this.viewTop - 58;
    this.roadMask = this.make.graphics({ x: 0, y: 0 }, false);
    this.roadMask.fillStyle(0xffffff, 1);
    this.roadMask.fillRect(this.viewLeft, this.viewTop, this.viewWidth, this.viewHeight);
    this.roadMaskGeometry = this.roadMask.createGeometryMask();

    this.add.rectangle(panelRight - 22, this.viewTop, 4, this.viewHeight, 0x173247, 1).setOrigin(0, 0);
    this.scrollThumb = this.add.rectangle(panelRight - 22, this.viewTop, 4, 40, 0x8fd5ff, 0.85).setOrigin(0, 0);

    this.statusText = this.add.text(centerX, panelBottom - 25, 'ESC or CLOSE to exit', {
      fontFamily: 'Orbitron',
      fontSize: '10px',
      color: PALETTE.textMuted
    }).setOrigin(0.5);

    const scrollUp = this.add.text(panelLeft + 24, panelBottom - 25, '▲', {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: PALETTE.accentSoft,
      backgroundColor: '#173247',
      padding: { left: 7, right: 7, top: 4, bottom: 4 }
    }).setOrigin(0, 0.5).setInteractive({ useHandCursor: true });
    const scrollDown = this.add.text(panelLeft + 56, panelBottom - 25, '▼', {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: PALETTE.accentSoft,
      backgroundColor: '#173247',
      padding: { left: 7, right: 7, top: 4, bottom: 4 }
    }).setOrigin(0, 0.5).setInteractive({ useHandCursor: true });
    scrollUp.on('pointerdown', () => this.scrollBy(140));
    scrollDown.on('pointerdown', () => this.scrollBy(-140));

    this.buildRoad();

    this.wheelHandler = (_pointer, _gameObjects, _dx, dy) => this.scrollBy(-dy * 0.65);
    this.input.on('wheel', this.wheelHandler);
    this.input.keyboard?.on('keydown-ESC', this.escHandler);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.wheelHandler) this.input.off('wheel', this.wheelHandler);
      this.input.keyboard?.off('keydown-ESC', this.escHandler);
      this.roadMask?.destroy();
      this.roadMask = null;
      this.roadMaskGeometry = null;
      this.roadContainer = null;
      this.claimButtons = [];
    });

    this.updateTrophyRoadSummary(claimed);
  }

  private updateTrophyRoadSummary(claimed: readonly string[]) {
    if (!this.progressText) return;
    const profile = ProfileStore.get(this);
    const next = getNextTrophyRoadMilestone(claimed);
    if (!next) {
      this.progressText.setText('Every Trophy Road reward is claimed.');
      return;
    }
    if (next.trophies <= profile.trophies) {
      this.progressText.setText(`Reward ready: ${getTrophyRoadMilestoneTitle(next)}.`);
      return;
    }
    this.progressText.setText(`${formatTrophyCount(next.trophies - profile.trophies)} trophies until ${getTrophyRoadMilestoneTitle(next)}.`);
  }

  private buildRoad() {
    this.roadContainer?.destroy(true);
    this.claimButtons = [];
    const profile = ProfileStore.get(this);
    const claimed = profile.trophyRoadClaimed ?? [];
    const contentTop = this.viewTop + 8;
    const contentBottom = contentTop + TROPHY_ROAD_MILESTONES.length * ROW_HEIGHT;
    this.maxScroll = Math.max(0, contentBottom + 8 - (this.viewTop + this.viewHeight));
    this.scrollY = Phaser.Math.Clamp(this.scrollY, -this.maxScroll, 0);

    const container = this.add.container(this.viewLeft, this.scrollY);
    this.roadContainer = container;
    if (this.roadMaskGeometry) container.setMask(this.roadMaskGeometry);

    const timeline = this.add.graphics();
    timeline.lineStyle(2, 0x335770, 1);
    timeline.lineBetween(
      44,
      contentTop + ROW_HEIGHT / 2,
      44,
      contentTop + (TROPHY_ROAD_MILESTONES.length - 1) * ROW_HEIGHT + ROW_HEIGHT / 2
    );
    container.add(timeline);

    TROPHY_ROAD_MILESTONES.forEach((milestone, index) => {
      const rowTop = contentTop + index * ROW_HEIGHT;
      const cardY = rowTop + ROW_HEIGHT / 2;
      const status = getTrophyRoadClaimStatus(milestone, profile.trophies, claimed);
      const nodeColor = status === 'claimed' ? 0x2ecc71 : status === 'claimable' ? 0xf4b860 : 0x335770;
      const cardColor = status === 'claimed' ? 0x173247 : status === 'claimable' ? 0x1f4460 : 0x12293a;
      const strokeColor = status === 'claimable' ? 0xf4b860 : 0x335770;

      const node = this.add.circle(44, cardY, 11, nodeColor, 1).setStrokeStyle(2, 0x0a1925);
      const card = this.add.rectangle(66, cardY, this.viewWidth - 80, ROW_HEIGHT - 14, cardColor, 0.98)
        .setOrigin(0, 0.5)
        .setStrokeStyle(1, strokeColor);
      const title = this.add.text(86, cardY - 19, `🏆 ${formatTrophyCount(milestone.trophies)}  ${getTrophyRoadMilestoneTitle(milestone)}`, {
        fontFamily: 'Orbitron',
        fontSize: '14px',
        color: status === 'locked' ? PALETTE.textMuted : PALETTE.text
      });
      const rewards = this.add.text(86, cardY + 5, formatTrophyRoadRewards(milestone.rewards), {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: status === 'locked' ? '#708b9d' : PALETTE.accentSoft,
        wordWrap: { width: this.viewWidth - 240 }
      });

      const buttonX = this.viewWidth - 54;
      const buttonLabel = status === 'claimed'
        ? 'CLAIMED'
        : status === 'claimable'
        ? 'CLAIM'
        : `${formatTrophyCount(Math.max(0, milestone.trophies - profile.trophies))} TO GO`;
      const button = this.add.text(buttonX, cardY, buttonLabel, {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: status === 'claimable' ? '#071018' : PALETTE.textMuted,
        backgroundColor: status === 'claimable' ? '#f4b860' : '#173247',
        padding: { left: 10, right: 10, top: 6, bottom: 6 }
      }).setOrigin(1, 0.5);

      if (status === 'claimable') {
        button.setInteractive({ useHandCursor: true });
        button.on('pointerdown', () => this.claim(milestone));
        this.claimButtons.push({ top: rowTop, bottom: rowTop + ROW_HEIGHT, button });
      }

      container.add([node, card, title, rewards, button]);
    });

    this.updateClaimButtonInteractivity();
    this.updateScrollThumb();
    this.updateTrophyRoadSummary(claimed);
  }

  private claim(milestone: TrophyRoadMilestone) {
    const result = claimTrophyRoadReward(this, milestone.id);
    if (result.status === 'claimed') {
      this.statusText?.setText(`Claimed ${getTrophyRoadMilestoneTitle(milestone)}: ${formatTrophyRoadRewards(result.rewards)}.`);
      this.statusText?.setColor(PALETTE.success);
      this.buildRoad();
      return;
    }
    this.statusText?.setColor(PALETTE.textMuted);
    if (result.status === 'locked') {
      this.statusText?.setText(`Reach ${formatTrophyCount(milestone.trophies)} trophies to claim ${getTrophyRoadMilestoneTitle(milestone)}.`);
    } else if (result.status === 'already-claimed') {
      this.statusText?.setText(`${getTrophyRoadMilestoneTitle(milestone)} has already been claimed.`);
    } else {
      this.statusText?.setText('That Trophy Road reward could not be claimed.');
    }
  }

  private scrollBy(amount: number) {
    if (this.maxScroll <= 0) return;
    this.scrollY = Phaser.Math.Clamp(this.scrollY + amount, -this.maxScroll, 0);
    if (this.roadContainer) this.roadContainer.y = this.scrollY;
    this.updateClaimButtonInteractivity();
    this.updateScrollThumb();
  }

  private updateClaimButtonInteractivity() {
    const offset = this.roadContainer?.y ?? 0;
    for (const entry of this.claimButtons) {
      const visible = entry.bottom + offset >= this.viewTop && entry.top + offset <= this.viewTop + this.viewHeight;
      if (visible) entry.button.setInteractive({ useHandCursor: true });
      else entry.button.disableInteractive();
    }
  }

  private updateScrollThumb() {
    if (!this.scrollThumb) return;
    const trackHeight = this.viewHeight;
    const thumbHeight = this.maxScroll > 0
      ? Math.max(28, (trackHeight * trackHeight) / (trackHeight + this.maxScroll))
      : trackHeight;
    this.scrollThumb.setDisplaySize(4, thumbHeight);
    const progress = this.maxScroll > 0 ? -this.scrollY / this.maxScroll : 0;
    this.scrollThumb.y = this.viewTop + progress * (trackHeight - thumbHeight);
    this.scrollThumb.setVisible(this.maxScroll > 0);
  }

  private close() {
    this.scene.stop();
  }
}
