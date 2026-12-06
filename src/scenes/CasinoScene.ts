import Phaser from 'phaser';
import { PALETTE, drawPanel } from '../ui/theme';
import { CasinoProgressStore, type FivesHandState } from '../systems/casino/CasinoProgressStore';
import { evaluateFivesCombo, FIVES_REWARD_DESCRIPTIONS, type ChestType } from '../systems/casino/CasinoComboTypes';
import { CRAPS_MAX_POINT_ROLLS, CRAPS_STAKE, resolveCrapsComeOut, resolveCrapsPointRoll, type CrapsOutcome } from '../systems/casino/CasinoCraps';
import { AlertManager } from '../utils/AlertManager';
import { canReceiveUsefulCopies, getAllDiceDefinitions, getDiceProgress, getDiceTokens, getDiamonds, getRemainingUsefulCopies, grantDiceCopies, setDiceTokens, setDiamonds, DEFAULT_LOADOUT_IDS, getRangeLabel } from '../data/dice';
import { formatSkillInfo, getDiceAlternateFormLabel, getDiceModalDisplayDefinition, getNextDiceFormIndex } from './DiceScene';
import { SCENE_KEYS } from './sceneKeys';
import { AudioManager } from '../utils/AudioManager';
import { AnimationManager } from '../utils/AnimationManager';
import { AchievementStore } from '../systems/AchievementStore';
import { formatCompact, formatPercent } from '../utils/FormatManager';
import { secureChance, secureRandom, secureRandomBetween } from '../utils/RandomManager';
import { getTalentDropRateText, isTalentChest, rollTalentDrop, type TalentDropResult } from '../systems/DiceTalents';

interface ChestRewardEntry {
  typeId: string;
  title: string;
  rarity: string;
  copies: number;
  isNew: boolean;
}

interface ChestOpenRewards {
  entries: ChestRewardEntry[];
  talents: TalentDropResult[];
  diceTokens: number;
  diamonds: number;
}

const CHEST_TYPES: ChestType[] = ['Bronze', 'Silver', 'Gold', 'Diamond', 'Master'];

const CHEST_TOKEN_REWARDS: Record<ChestType, [number, number]> = {
  Bronze: [5, 10],
  Silver: [20, 40],
  Gold: [60, 120],
  Diamond: [150, 360],
  Master: [500, 1500]
};

const CHEST_DIAMOND_REWARDS: Record<ChestType, { chance: number; copies: [number, number] }> = {
  Bronze: { chance: 0.05, copies: [1, 3] },
  Silver: { chance: 0.10, copies: [1, 3] },
  Gold: { chance: 0.15, copies: [1, 5] },
  Diamond: { chance: 0.20, copies: [3, 10] },
  Master: { chance: 0.25, copies: [5, 25] }
};

type RewardRarity = 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary' | 'Mythic';

interface ChestDropRateEntry {
  rarity: RewardRarity;
  rate: number;
  copies: [number, number];
}

const CHEST_DROP_RATES: Record<ChestType, ChestDropRateEntry[]> = {
  Bronze: [
    { rarity: 'Common', rate: 95, copies: [1, 5] },
    { rarity: 'Uncommon', rate: 5, copies: [1, 5] }
  ],
  Silver: [
    { rarity: 'Common', rate: 40, copies: [3, 10] },
    { rarity: 'Uncommon', rate: 50, copies: [3, 10] },
    { rarity: 'Rare', rate: 10, copies: [1, 5] }
  ],
  Gold: [
    { rarity: 'Common', rate: 20, copies: [10, 40] },
    { rarity: 'Uncommon', rate: 35, copies: [5, 25] },
    { rarity: 'Rare', rate: 42, copies: [3, 10] },
    { rarity: 'Epic', rate: 3, copies: [1, 5] }
  ],
  Diamond: [
    { rarity: 'Common', rate: 10, copies: [40, 160] },
    { rarity: 'Uncommon', rate: 15, copies: [20, 80] },
    { rarity: 'Rare', rate: 30, copies: [10, 40] },
    { rarity: 'Epic', rate: 45, copies: [3, 6] },
    { rarity: 'Legendary', rate: 1, copies: [1, 3] }
  ],
  Master: [
    { rarity: 'Common', rate: 5, copies: [250, 750] },
    { rarity: 'Uncommon', rate: 8, copies: [150, 450] },
    { rarity: 'Rare', rate: 22, copies: [50, 200] },
    { rarity: 'Epic', rate: 40, copies: [6, 30] },
    { rarity: 'Legendary', rate: 25, copies: [1, 5] }
  ]
};

const RARITY_RANK: Record<string, number> = { Common: 0, Uncommon: 1, Rare: 2, Epic: 3, Legendary: 4, Mythic: 5 };
const FIVES_GAUGE_MAX = 1000;

export class CasinoScene extends Phaser.Scene {
  static readonly KEY = SCENE_KEYS.Casino;

  constructor() {
    super(CasinoScene.KEY);
  }

  private dice: number[] = [1, 1, 1, 1, 1];
  private locks: boolean[] = [false, false, false, false, false];
  private rollsLeft = 3;
  private isRolling = false;
  private tableActive = false;
  private crapsTableActive = false;
  private crapsPoint: number | null = null;
  private crapsPointRolls = 0;
  private crapsAwaitingRoll = false;

  private diceImages: Phaser.GameObjects.Image[] = [];
  public diceSprites: Phaser.GameObjects.Image[] = [];
  private diceSlots: Phaser.GameObjects.Rectangle[] = [];
  private diceRowCenterX = 640;
  private diceRowY = 0;
  private lockTexts: Phaser.GameObjects.Text[] = [];
  private chestTexts = new Map<ChestType, Phaser.GameObjects.Text>();
  private chipText!: Phaser.GameObjects.Text;
  private comboText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private fivesGaugeFill!: Phaser.GameObjects.Rectangle;
  private fivesGaugeText!: Phaser.GameObjects.Text;
  private rollButton!: Phaser.GameObjects.Text;
  private cashOutButton!: Phaser.GameObjects.Text;
  private fivesButton!: Phaser.GameObjects.Text;
  private crapsButton!: Phaser.GameObjects.Text;
  private activeRewardDetailClose: (() => void) | null = null;
  private casinoGrantChipsHandler: (() => void) | null = null;
  private modalOpen = false;

  create() {
    this.modalOpen = false;
    this.activeRewardDetailClose = null;
    if (this.casinoGrantChipsHandler) this.registry.events.off('casino:grantChips', this.casinoGrantChipsHandler);
    this.casinoGrantChipsHandler = () => {
      if (this.chipText?.scene) this.render();
    };
    this.registry.events.on('casino:grantChips', this.casinoGrantChipsHandler);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.casinoGrantChipsHandler) this.registry.events.off('casino:grantChips', this.casinoGrantChipsHandler);
      this.casinoGrantChipsHandler = null;
    });
    this.resetRuntimeUiState();

    const panel = drawPanel(this, 'CASINO', 'TABLES + CHESTS');
    this.add.rectangle(panel.centerX, panel.centerY - 10, 780, 360, 0x173247, 0.92)
      .setStrokeStyle(1, 0x4f7ea1);

    this.add.rectangle(panel.centerX, panel.y + 62, 180, 30, 0x0d2231, 0.95)
      .setStrokeStyle(1, 0xf4b860);

    this.chipText = this.add.text(panel.centerX, panel.y + 62, '', {
      fontFamily: 'Orbitron',
      fontSize: '16px',
      color: PALETTE.accentSoft
    }).setOrigin(0.5);

    this.add.rectangle(panel.centerX, panel.y + 84, 180, 10, 0x0d2231, 0.95).setStrokeStyle(1, 0xf4b860);
    this.fivesGaugeFill = this.add.rectangle(panel.centerX - 89, panel.y + 84, 0, 8, 0xf4b860, 0.95).setOrigin(0, 0.5);
    this.fivesGaugeText = this.add.text(panel.centerX, panel.y + 98, '', {
      fontFamily: 'Orbitron',
      fontSize: '10px',
      color: PALETTE.textMuted
    }).setOrigin(0.5);

    this.statusText = this.add.text(panel.centerX, panel.y + 112, '', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.textMuted
    }).setOrigin(0.5);

    this.drawDiceRow(panel.centerX, panel.centerY - 60);

    this.comboText = this.add.text(panel.centerX, panel.centerY - 6, '', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.success,
      align: 'center'
    }).setOrigin(0.5);

    this.drawButtons(panel.centerX, panel.centerY + 32);
    this.drawChestSidebar(panel.right - 145, panel.y + 112);
    this.drawTableInfoButton(panel.centerX - 270, panel.y + 62, 'FIVES INFO');
    this.drawTableInfoButton(panel.centerX + 270, panel.y + 62, 'CRAPS INFO');

    this.render();
  }


  private resetRuntimeUiState() {
    this.diceImages = [];
    this.diceSprites = this.diceImages;
    this.diceSlots = [];
    this.lockTexts = [];
    this.chestTexts.clear();

    const savedHand = CasinoProgressStore.get(this).fivesHand;
    if (savedHand?.tableActive) {
      this.restoreFivesHand(savedHand);
      return;
    }

    this.clearFivesHandRuntime();
  }

  private restoreFivesHand(hand: FivesHandState) {
    this.dice = [...hand.dice];
    this.locks = [...hand.locks];
    this.rollsLeft = hand.rollsLeft;
    this.tableActive = hand.tableActive;
    this.isRolling = false;
    this.resetCrapsRound();
    if (this.hasCompletedFiveOfAKind()) this.locks = [true, true, true, true, true];
  }

  private resetCrapsRound() {
    this.crapsTableActive = false;
    this.crapsPoint = null;
    this.crapsPointRolls = 0;
    this.crapsAwaitingRoll = false;
  }

  private clearFivesHandRuntime() {
    this.tableActive = false;
    this.isRolling = false;
    this.resetCrapsRound();
    this.rollsLeft = 3;
    this.locks = [false, false, false, false, false];
    this.dice = [1, 1, 1, 1, 1];
  }

  private saveFivesHand() {
    CasinoProgressStore.mutate(this, (current) => ({
      ...current,
      fivesHand: {
        dice: [...this.dice],
        locks: [...this.locks],
        rollsLeft: this.rollsLeft,
        tableActive: this.tableActive
      }
    }));
  }

  private clearSavedFivesHand() {
    CasinoProgressStore.mutate(this, (current) => ({ ...current, fivesHand: null }));
  }

  private drawDiceRow(cx: number, y: number) {
    this.diceRowCenterX = cx;
    this.diceRowY = y;
    for (let i = 0; i < 5; i++) {
      const x = cx - 160 + i * 80;
      const slot = this.add.rectangle(x, y, 62, 62, 0x183447, 1).setStrokeStyle(1, 0x3a6688);
      const die = this.add.image(x, y - 6, this.getDiceTextureKey(this.dice[i]))
        .setDisplaySize(43, 43);
      const lock = this.add.text(x, y + 22, 'UNLOCK', {
        fontFamily: 'Orbitron',
        fontSize: '9px',
        color: PALETTE.textMuted,
        backgroundColor: '#173247',
        padding: { left: 4, right: 4, top: 2, bottom: 2 }
      }).setOrigin(0.5).setInteractive({ useHandCursor: true });

      lock.on('pointerdown', () => {
        if (this.modalOpen || this.activeRewardDetailClose) return;
        if (!this.tableActive || this.rollsLeft >= 3 || this.rollsLeft <= 0 || this.isRolling || this.hasCompletedFiveOfAKind()) return;
        this.locks[i] = !this.locks[i];
        this.saveFivesHand();
        this.render();
      });

      this.diceSlots.push(slot);
      this.diceImages.push(die);
      this.lockTexts.push(lock);
    }
  }

  private drawButtons(cx: number, y: number) {
    const makeButton = (x: number, label: string, onClick: () => void) => {
      const button = this.add.text(x, y, label, {
        fontFamily: 'Orbitron',
        fontSize: '12px',
        color: '#000000',
        backgroundColor: '#f4b860',
        padding: { left: 10, right: 10, top: 6, bottom: 6 }
      }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      button.on('pointerdown', onClick);
      return button;
    };

    this.fivesButton = makeButton(cx - 180, 'START FIVES (10)', () => this.startFives());
    this.rollButton = makeButton(cx - 40, 'ROLL', () => this.rollDice());
    this.cashOutButton = makeButton(cx + 70, 'CASH OUT', () => this.cashOut());
    this.crapsButton = makeButton(cx + 190, 'CRAPS (2)', () => this.playCraps());
  }

  private updateTableStartButtons() {
    const busy = this.isRolling;
    [this.fivesButton, this.crapsButton].forEach((button) => {
      if (!button?.scene) return;
      button.setColor(busy ? PALETTE.textMuted : '#000000');
      button.setBackgroundColor(busy ? '#3e4f5c' : '#f4b860');
      if (busy && button.input?.enabled) button.disableInteractive();
      else if (!busy && !button.input?.enabled) button.setInteractive({ useHandCursor: true });
    });
  }

  private drawTableInfoButton(x: number, y: number, label: string) {
    const info = this.add.text(x, y, 'INFO', {
      fontFamily: 'Orbitron',
      fontSize: '10px',
      color: '#0b1520',
      backgroundColor: PALETTE.accent,
      padding: { left: 8, right: 8, top: 4, bottom: 4 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    info.setText(label);
    const section = label.startsWith('FIVES') ? 'fives' : 'craps';
    info.on('pointerdown', () => this.showTableInfoModal(section));
  }

  private showTableInfoModal(section: 'fives' | 'craps') {
    if (this.modalOpen || this.activeRewardDetailClose) return;
    this.modalOpen = true;
    const { width, height } = this.scale;
    const overlay = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.62)
      .setInteractive()
      .setDepth(500);
    const isCraps = section === 'craps';
    const panelHeight = isCraps ? 540 : 570;
    const panel = this.add.rectangle(width / 2, height / 2, 900, panelHeight, 0x153449, 0.98)
      .setStrokeStyle(2, 0x4f7ea1)
      .setDepth(501);
    const title = this.add.text(width / 2, height / 2 - panelHeight / 2 + 30, isCraps ? 'CRAPS — PASS LINE RULES' : 'CASINO TABLE REWARDS', {
      fontFamily: 'Orbitron',
      fontSize: '23px',
      color: PALETTE.accent
    }).setOrigin(0.5).setDepth(502);
    const content: Phaser.GameObjects.GameObject[] = [];
    if (isCraps) {
      const contentTop = height / 2 - 190;
      content.push(this.add.text(width / 2 - 420, contentTop, [
        'CRAPS — PASS LINE  •  2 chips',
        '',
        '1 · COME-OUT ROLL',
        '   7 or 11 ............... NATURAL — WIN',
        '   2, 3, or 12 ........... CRAPS — LOSS',
        '   4, 5, 6, 8, 9, or 10 → THE POINT',
        '            ▼ point set',
        '2 · POINT ROLLS  (click ROLL POINT)',
        '   Point repeats ......... WIN',
        '   7 ..................... SEVEN-OUT — LOSS',
        '',
        'PAYOUTS — CHESTS DOUBLED',
        '   Natural 7/11 .......... GOLD × total × 2',
        '   Hard point (pair) ..... GOLD × point × 2',
        '   Easy point (mixed) .... SILVER × point × 2',
        '   Craps / seven-out ..... no chest',
        '   60-roll table limit ... 2-chip stake returned'
      ].join('\n'), {
        fontFamily: 'Orbitron',
        fontSize: '12px',
        color: PALETTE.text,
        lineSpacing: 6,
        wordWrap: { width: 470 }
      }).setOrigin(0, 0).setDepth(502));

      const diagramX = width / 2 + 60;
      const headerY = contentTop;
      content.push(
        this.add.text(diagramX, headerY, 'HARD', {
          fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.accent
        }).setOrigin(0, 0).setDepth(502),
        this.add.text(diagramX + 55, headerY + 1, '(matching pair)', {
          fontFamily: 'Orbitron', fontSize: '10px', color: PALETTE.textMuted
        }).setOrigin(0, 0).setDepth(502),
        this.add.text(diagramX + 165, headerY, 'EASY', {
          fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.accentSoft
        }).setOrigin(0, 0).setDepth(502),
        this.add.text(diagramX + 210, headerY + 1, '(mixed pair)', {
          fontFamily: 'Orbitron', fontSize: '10px', color: PALETTE.textMuted
        }).setOrigin(0, 0).setDepth(502)
      );
      const ways: Array<{ point: number; hard: [number, number]; easy: [number, number] }> = [
        { point: 4, hard: [2, 2], easy: [1, 3] },
        { point: 6, hard: [3, 3], easy: [1, 5] },
        { point: 8, hard: [4, 4], easy: [2, 6] },
        { point: 10, hard: [5, 5], easy: [4, 6] }
      ];
      ways.forEach((way, index) => {
        const y = headerY + 34 + index * 34;
        content.push(
          this.add.text(diagramX, y, `${way.point}`, {
            fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.accent
          }).setOrigin(0, 0.5).setDepth(502),
          this.add.image(diagramX + 34, y, this.getDiceTextureKey(way.hard[0])).setDisplaySize(22, 22).setDepth(502),
          this.add.image(diagramX + 59, y, this.getDiceTextureKey(way.hard[1])).setDisplaySize(22, 22).setDepth(502),
          this.add.text(diagramX + 74, y, `${way.hard[0]}+${way.hard[1]}`, {
            fontFamily: 'Orbitron', fontSize: '10px', color: PALETTE.text
          }).setOrigin(0, 0.5).setDepth(502),
          this.add.text(diagramX + 165, y, `${way.point}`, {
            fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.accentSoft
          }).setOrigin(0, 0.5).setDepth(502),
          this.add.image(diagramX + 199, y, this.getDiceTextureKey(way.easy[0])).setDisplaySize(22, 22).setDepth(502),
          this.add.image(diagramX + 224, y, this.getDiceTextureKey(way.easy[1])).setDisplaySize(22, 22).setDepth(502),
          this.add.text(diagramX + 239, y, `${way.easy[0]}+${way.easy[1]}`, {
            fontFamily: 'Orbitron', fontSize: '10px', color: PALETTE.text
          }).setOrigin(0, 0.5).setDepth(502)
        );
      });
      content.push(this.add.text(diagramX, headerY + 176, [
        'A point made with a matching pair is HARD.',
        'Any other pair is EASY. Only 4, 6, 8 and 10',
        'can be hard.',
        '',
        'The point stays live between rolls —',
        'keep clicking ROLL POINT until it repeats',
        'or a 7 ends the round.'
      ].join('\n'), {
        fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted,
        lineSpacing: 5, wordWrap: { width: 330 }
      }).setOrigin(0, 0).setDepth(502));
    } else {
      const body = [
        'FIVES — roll five dice, lock dice between rolls, then CASH OUT.',
        ...FIVES_REWARD_DESCRIPTIONS.map((reward) =>
          `${reward.combo} → ${reward.combo === 'No combo' ? `${reward.chestType} chest ×5` : `${reward.chestType} chest × pip sum`} (${reward.description})`),
        '',
        'CHEST DIAMOND BONUS (chance per chest):',
        'Bronze 5%: 1–3  •  Silver 10%: 1–3  •  Gold 15%: 1–5',
        'Diamond 20%: 3–10  •  Master 25%: 5–25'
      ].join('\n');
      content.push(this.add.text(width / 2, height / 2 - 8, body, {
        fontFamily: 'Orbitron',
        fontSize: '11px',
        color: PALETTE.text,
        lineSpacing: 7,
        align: 'center',
        wordWrap: { width: 820 }
      }).setOrigin(0.5).setDepth(502));
    }
    let close = () => undefined;
    const closeButton = this.add.text(width / 2, height / 2 + panelHeight / 2 - 30, 'CLOSE', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.textMuted,
      backgroundColor: '#173247',
      padding: { left: 10, right: 10, top: 5, bottom: 5 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true }).setDepth(502);
    const escHandler = () => close();
    this.input.keyboard?.on('keydown-ESC', escHandler);
    close = () => {
      this.input.keyboard?.off('keydown-ESC', escHandler);
      [overlay, panel, title, ...content, closeButton].forEach((element) => element.destroy());
      this.modalOpen = false;
    };
    overlay.on('pointerdown', close);
    closeButton.on('pointerdown', close);
  }

  private getLockedDiceCount(): number {
    return this.locks.filter(Boolean).length;
  }

  private getLockedDiceRerollCost(): number {
    return this.getLockedDiceCount() * 5;
  }

  private hasCompletedFiveOfAKind(): boolean {
    return this.tableActive && this.rollsLeft < 3 && evaluateFivesCombo(this.dice).combo === 'Five-of-a-kind';
  }

  private canRollFives(progress = CasinoProgressStore.get(this)): boolean {
    return this.tableActive && this.rollsLeft > 0 && !this.isRolling && !this.hasCompletedFiveOfAKind() && this.getLockedDiceCount() < 5 && progress.chips >= this.getLockedDiceRerollCost();
  }

  private drawChestSidebar(x: number, y: number) {
    this.add.text(x, y - 26, 'CHESTS', {
      fontFamily: 'Orbitron',
      fontSize: '14px',
      color: PALETTE.accent
    }).setOrigin(0.5);

    CHEST_TYPES.forEach((type, idx) => {
      const rowY = y + idx * 48;
      const label = this.add.text(x - 30, rowY, `${type}: 0`, {
        fontFamily: 'Orbitron',
        fontSize: '11px',
        color: PALETTE.text
      }).setOrigin(0, 0.5).setInteractive({ useHandCursor: true });
      const openBtn = this.add.text(x + 70, rowY - 10, 'Open', {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: '#dff4ff',
        backgroundColor: '#2878b8',
        padding: { left: 6, right: 6, top: 3, bottom: 3 }
      }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      const allBtn = this.add.text(x + 70, rowY + 10, 'Open All!', {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: '#eaffea',
        backgroundColor: '#2c9b52',
        padding: { left: 6, right: 6, top: 3, bottom: 3 }
      }).setOrigin(0.5).setInteractive({ useHandCursor: true });

      label.on('pointerdown', () => this.openChestModal(type));
      openBtn.on('pointerdown', () => this.openChestModal(type));
      allBtn.on('pointerdown', () => this.openChestModal(type));
      this.chestTexts.set(type, label);
    });
  }

  private startFives() {
    if (this.modalOpen || this.activeRewardDetailClose || this.isRolling) return;
    const progress = CasinoProgressStore.get(this);
    if (this.tableActive) return AlertManager.toast(this, { type: 'warning', message: 'Finish current table first.' });
    if (this.crapsAwaitingRoll) return AlertManager.toast(this, { type: 'warning', message: 'Finish the craps point first.' });
    if (progress.chips < 10) return AlertManager.toast(this, { type: 'warning', message: 'Need 10 chips for Fives.' });

    this.dice = [1, 1, 1, 1, 1];
    this.locks = [false, false, false, false, false];
    this.rollsLeft = 3;
    this.tableActive = true;
    this.resetCrapsRound();
    CasinoProgressStore.mutate(this, (current) => ({ ...current, chips: current.chips - 10 }));
    this.trackCasinoTablePlay();
    this.render();
    this.rollDice();
    this.render();
  }

  private async rollDice() {
    if (this.modalOpen || this.activeRewardDetailClose) return;
    if (this.crapsAwaitingRoll) return this.rollCrapsPoint();
    const lockedCost = this.getLockedDiceRerollCost();
    const progress = CasinoProgressStore.get(this);
    if (!this.tableActive || this.rollsLeft <= 0 || this.isRolling) return;
    if (this.hasCompletedFiveOfAKind()) return AlertManager.toast(this, { type: 'success', message: 'Five-of-a-kind secured — cash out to claim the jackpot.' });
    if (this.getLockedDiceCount() >= 5) return AlertManager.toast(this, { type: 'warning', message: 'Unlock at least one die before re-rolling.' });
    if (progress.chips < lockedCost) return AlertManager.toast(this, { type: 'warning', message: `Need ${lockedCost} chips to re-roll with locked dice.` });
    if (lockedCost > 0) CasinoProgressStore.mutate(this, (current) => ({ ...current, chips: current.chips - lockedCost }));
    this.isRolling = true;
    this.updateTableStartButtons();
    AudioManager.playSfx(this, 'chest-open');
    const isGuaranteed = progress.fivesGauge >= FIVES_GAUGE_MAX;
    if (isGuaranteed) {
      const guaranteedPip = secureRandomBetween(1, 6);
      this.dice = [guaranteedPip, guaranteedPip, guaranteedPip, guaranteedPip, guaranteedPip];
      this.locks = [false, false, false, false, false];
    } else {
      this.dice = this.dice.map((pip, i) => (this.locks[i] ? pip : secureRandomBetween(1, 6)));
    }

    this.rollsLeft -= 1;
    const animationLocks = [...this.locks];
    const combo = evaluateFivesCombo(this.dice);
    if (combo.combo === 'Five-of-a-kind') this.locks = [true, true, true, true, true];

    CasinoProgressStore.mutate(this, (current) => ({
      ...current,
      fivesGauge: isGuaranteed ? 0 : current.fivesGauge,
      fivesHand: {
        dice: [...this.dice],
        locks: [...this.locks],
        rollsLeft: this.rollsLeft,
        tableActive: this.tableActive
      }
    }));

    try {
      await AnimationManager.animateDiceRoll(this, this.dice, this.diceSprites, {
        locked: isGuaranteed ? [false, false, false, false, false] : animationLocks,
        jitter: 8
      });
    } finally {
      this.isRolling = false;
    }
    const comboSfxKey = this.getComboSfxKey(combo.combo);
    if (comboSfxKey) AudioManager.playSfx(this, comboSfxKey);
    this.render();
  }

  private cashOut() {
    if (this.modalOpen || this.activeRewardDetailClose) return;
    if (!this.tableActive || this.rollsLeft === 3 || this.isRolling) return;
    const payout = evaluateFivesCombo(this.dice);
    CasinoProgressStore.mutate(this, (current) => ({
      ...current,
      fivesGauge: payout.combo === 'Five-of-a-kind' ? 0 : Math.min(FIVES_GAUGE_MAX, current.fivesGauge + payout.pipSum),
      chests: { ...current.chests, [payout.chestType]: current.chests[payout.chestType] + payout.chestCount }
    }));
    this.clearFivesHandRuntime();
    this.clearSavedFivesHand();
    if (payout.combo === 'Five-of-a-kind') AchievementStore.unlock(this, 'jackpot');
    this.render();
  }

  private playCraps() {
    if (this.modalOpen || this.activeRewardDetailClose || this.isRolling) return;
    const progress = CasinoProgressStore.get(this);
    if (this.tableActive) return AlertManager.toast(this, { type: 'warning', message: 'Finish current table first.' });
    if (this.crapsAwaitingRoll) return AlertManager.toast(this, { type: 'warning', message: 'Finish the current point first.' });
    if (progress.chips < CRAPS_STAKE) return AlertManager.toast(this, { type: 'warning', message: `Need ${CRAPS_STAKE} chips for Craps.` });

    const roll = this.rollCrapsDice();
    const outcome = resolveCrapsComeOut(roll);
    this.crapsTableActive = true;
    this.crapsPoint = outcome.point;
    this.crapsPointRolls = 0;
    this.crapsAwaitingRoll = !outcome.resolved;
    this.dice = [roll[0], roll[1], 1, 1, 1];
    this.locks = [true, true, false, false, false];

    CasinoProgressStore.mutate(this, (current) => ({
      ...current,
      chips: current.chips - CRAPS_STAKE + (outcome.refund ? CRAPS_STAKE : 0),
      fivesGauge: 0,
      chests: outcome.chestType
        ? { ...current.chests, [outcome.chestType]: current.chests[outcome.chestType] + outcome.chestCount }
        : current.chests
    }));
    this.trackCasinoTablePlay();
    AudioManager.playSfx(this, 'chest-open');
    this.presentCrapsRoll(outcome);
  }

  private rollCrapsPoint() {
    if (this.modalOpen || this.activeRewardDetailClose) return;
    if (!this.crapsTableActive || !this.crapsAwaitingRoll || this.isRolling || this.crapsPoint === null) return;
    const point = this.crapsPoint;
    const roll = this.rollCrapsDice();
    const outcome = resolveCrapsPointRoll(roll, point, this.crapsPointRolls);
    this.crapsPointRolls += 1;
    this.crapsPoint = outcome.point;
    this.crapsAwaitingRoll = !outcome.resolved;
    this.dice = [roll[0], roll[1], 1, 1, 1];
    this.locks = [true, true, false, false, false];
    if (outcome.chestType || outcome.refund) {
      CasinoProgressStore.mutate(this, (current) => ({
        ...current,
        chips: current.chips + (outcome.refund ? CRAPS_STAKE : 0),
        chests: outcome.chestType
          ? { ...current.chests, [outcome.chestType]: current.chests[outcome.chestType] + outcome.chestCount }
          : current.chests
      }));
    }
    AudioManager.playSfx(this, 'chest-open');
    this.presentCrapsRoll(outcome);
  }

  private presentCrapsRoll(outcome: CrapsOutcome) {
    const chestText = outcome.chestType
      ? `${outcome.chestType} x${outcome.chestCount}`
      : outcome.refund ? '' : outcome.resolved ? 'no chest' : '';
    this.isRolling = true;
    this.updateTableStartButtons();
    this.render(outcome.summary, chestText);
    void AnimationManager.animateDiceRoll(this, this.dice.slice(0, 2), this.diceSprites.slice(0, 2), { locked: [false, false], jitter: 8 })
      .finally(() => {
        this.isRolling = false;
        if (this.sys.isActive()) this.render(outcome.summary, chestText);
      });
  }

  private trackCasinoTablePlay() {
    const next = AchievementStore.mutate(this, (state) => ({ ...state, casinoTablesPlayed: state.casinoTablesPlayed + 1 }));
    AchievementStore.unlock(this, 'vegas_boy');
    if (next.casinoTablesPlayed >= 10) AchievementStore.unlock(this, 'gambolic');
    if (next.casinoTablesPlayed >= 50) AchievementStore.unlock(this, 'risksino');
    if (next.casinoTablesPlayed >= 250) AchievementStore.unlock(this, 'aced_it');
  }

  private getComboSfxKey(combo: string): string | null {
    switch (combo) {
      case 'Pair': return 'combo_pair';
      case 'Two Pair': return 'combo_twoPair';
      case 'Three-of-a-kind': return 'combo_triple';
      case 'Small Straight':
      case 'Large Straight': return 'combo_straight';
      case 'Full House': return 'combo_fullHouse';
      case 'Four-of-a-kind': return 'combo_fourOfAKind';
      case 'Five-of-a-kind': return 'combo_fiveOfAKind';
      default: return null;
    }
  }

  private rollCrapsDice(): [number, number] {
    return [secureRandomBetween(1, 6), secureRandomBetween(1, 6)];
  }


  private getChestDropRateText(type: ChestType) {
    const [minTokens, maxTokens] = CHEST_TOKEN_REWARDS[type];
    const diamondReward = CHEST_DIAMOND_REWARDS[type];
    const cardRates = CHEST_DROP_RATES[type]
      .map((entry) => `${entry.rarity}: ${formatPercent(entry.rate / 100, 2)} • ${formatCompact(entry.copies[0])}-${formatCompact(entry.copies[1])} cards`)
      .join('\n');
    const talentRates = isTalentChest(type) ? `\nTalents — ${getTalentDropRateText(type)}` : '';
    return `${cardRates}${talentRates}\nDice Tokens: +${formatCompact(minTokens)}-${formatCompact(maxTokens)}\nDiamonds: ${formatPercent(diamondReward.chance, 2)} • ${formatCompact(diamondReward.copies[0])}-${formatCompact(diamondReward.copies[1])}`;
  }

  private openChestModal(type: ChestType) {
    if (this.modalOpen || this.activeRewardDetailClose) return;
    this.modalOpen = true;
    const amount = CasinoProgressStore.get(this).chests[type];
    let close = () => undefined;
    const { width, height } = this.scale;
    const overlay = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.55).setInteractive();
    const panel = this.add.rectangle(width / 2, height / 2, 680, 420, 0x153449, 0.97).setStrokeStyle(2, 0x4f7ea1);
    const title = this.add.text(width / 2, height / 2 - 170, `${type} Chest`, {
      fontFamily: 'Orbitron',
      fontSize: '24px',
      color: PALETTE.accent
    }).setOrigin(0.5);
    const chest = this.add.rectangle(width / 2, height / 2 - 62, 120, 90, 0x2f5f80, 0.95).setStrokeStyle(2, 0x8fd5ff);
    const count = this.add.text(width / 2, height / 2 + 0, `Available: ${amount}`, {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.textMuted
    }).setOrigin(0.5);

    const dropInfo = this.add.text(width / 2, height / 2 + 74, this.getChestDropRateText(type), {
      fontFamily: 'Orbitron',
      fontSize: '10px',
      color: PALETTE.success,
      align: 'center',
      backgroundColor: '#0d2231',
      padding: { left: 8, right: 8, top: 6, bottom: 6 },
      wordWrap: { width: 560 }
    }).setOrigin(0.5).setVisible(false);
    const ratesBtn = this.add.text(width / 2 + 160, height / 2 - 170, '?', {
      fontFamily: 'Orbitron',
      fontSize: '15px',
      color: '#0b1520',
      backgroundColor: PALETTE.accent,
      padding: { left: 7, right: 7, top: 2, bottom: 2 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    let dropInfoPinned = false;
    const toggleDropInfo = () => {
      dropInfoPinned = !dropInfoPinned;
      dropInfo.setVisible(dropInfoPinned);
    };
    ratesBtn.on('pointerover', () => dropInfo.setVisible(true));
    ratesBtn.on('pointerout', () => { if (!dropInfoPinned) dropInfo.setVisible(false); });
    ratesBtn.on('pointerdown', toggleDropInfo);

    const escHandler = () => {
      if (this.activeRewardDetailClose) {
        this.activeRewardDetailClose();
        return;
      }
      close();
    };
    this.input.keyboard?.on('keydown-ESC', escHandler);
    close = () => {
      this.input.keyboard?.off('keydown-ESC', escHandler);
      [overlay, panel, title, chest, count, dropInfo, ratesBtn, open, openAll, closeBtn].forEach((o) => o.destroy());
      this.modalOpen = false;
    };
    const doOpen = (all: boolean) => {
      const latest = CasinoProgressStore.get(this).chests[type];
      const openCount = all ? latest : Math.min(1, latest);
      if (openCount <= 0) return AlertManager.toast(this, { type: 'warning', message: `No ${type} chests available.` });
      close();
      this.openChests(type, openCount, all);
    };

    const open = this.add.text(width / 2 - 100, height / 2 + 146, 'Open', {
      fontFamily: 'Orbitron',
      fontSize: '13px',
      color: '#dff4ff',
      backgroundColor: amount > 0 ? '#2878b8' : '#5d6770',
      padding: { left: 12, right: 12, top: 6, bottom: 6 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    const openAll = this.add.text(width / 2 + 100, height / 2 + 146, 'Open All!', {
      fontFamily: 'Orbitron',
      fontSize: '13px',
      color: '#eaffea',
      backgroundColor: amount > 0 ? '#2c9b52' : '#5d6770',
      padding: { left: 12, right: 12, top: 6, bottom: 6 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    const closeBtn = this.add.text(width / 2, height / 2 + 184, 'CLOSE', {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: PALETTE.textMuted,
      backgroundColor: '#173247',
      padding: { left: 8, right: 8, top: 4, bottom: 4 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });

    open.on('pointerdown', () => doOpen(false));
    openAll.on('pointerdown', () => doOpen(true));
    closeBtn.on('pointerdown', close);
    overlay.on('pointerdown', close);
  }

  private openChests(type: ChestType, openCount: number, isAll: boolean) {
    CasinoProgressStore.mutate(this, (progress) => ({
      ...progress,
      chests: { ...progress.chests, [type]: Math.max(0, progress.chests[type] - openCount) }
    }));
    AudioManager.playSfx(this, 'chest-open');
    const rewards = this.rollChestOpenRewards(type, openCount);
    const entries = rewards.entries.sort((a, b) => (
      RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity] || a.title.localeCompare(b.title)
    ));
    const burst = this.add.rectangle(this.scale.width / 2, this.scale.height / 2, 120, 90, 0x8fd5ff, 0.25)
      .setStrokeStyle(2, 0xffffff)
      .setDepth(9999);
    this.tweens.add({ targets: burst, scale: isAll ? 4 : 2, alpha: 0, duration: isAll ? 520 : 320, onComplete: () => burst.destroy() });
    this.showRewardsModal(type, entries, rewards.diceTokens, rewards.diamonds, rewards.talents);
    this.render();
  }

  private rollChestOpenRewards(type: ChestType, openCount: number): ChestOpenRewards {
    const merged = new Map<string, ChestRewardEntry>();
    const tokenRange = CHEST_TOKEN_REWARDS[type];
    const diamondReward = CHEST_DIAMOND_REWARDS[type];
    const talentDrops: TalentDropResult[] = [];
    let diceTokens = 0;
    let diamonds = 0;
    let emptyRewardRolls = 0;

    for (let i = 0; i < openCount; i++) {
      diceTokens += secureRandomBetween(tokenRange[0], tokenRange[1]);
      if (secureChance(diamondReward.chance)) {
        diamonds += secureRandomBetween(diamondReward.copies[0], diamondReward.copies[1]);
      }
      if (isTalentChest(type)) {
        const talent = rollTalentDrop(this, type, getAllDiceDefinitions(this));
        if (talent) talentDrops.push(talent);
      }
      const reward = this.rollChestReward(type);
      if (!reward) {
        emptyRewardRolls += 1;
        continue;
      }

      const current = merged.get(reward.typeId);
      merged.set(reward.typeId, current
        ? { ...current, copies: current.copies + reward.copies, isNew: current.isNew || reward.isNew }
        : reward);
    }

    if (emptyRewardRolls > 0) {
      const fallbackMin = Math.max(10, Math.floor(tokenRange[0] * 0.5));
      const fallbackMax = Math.max(fallbackMin, Math.floor(tokenRange[1] * 0.5));
      for (let i = 0; i < emptyRewardRolls; i++) diceTokens += secureRandomBetween(fallbackMin, fallbackMax);
    }

    setDiceTokens(this, getDiceTokens(this) + diceTokens);
    if (diamonds > 0) setDiamonds(this, getDiamonds(this) + diamonds);

    return { entries: [...merged.values()], talents: talentDrops, diceTokens, diamonds };
  }

  private getRemainingChestCopyCapacity(typeId: string): number {
    const progress = getDiceProgress(this, typeId);
    const unlockCopy = progress.unlocked || DEFAULT_LOADOUT_IDS.has(typeId) ? 0 : 1;
    return getRemainingUsefulCopies(this, typeId) + unlockCopy;
  }

  private rollChestReward(type: ChestType): ChestRewardEntry | null {
    const defs = getAllDiceDefinitions(this).filter((definition) => {
      if (!canReceiveUsefulCopies(this, definition.typeId)) return false;
      return this.getRemainingChestCopyCapacity(definition.typeId) > 0;
    });
    const byRarity = (rarity: string, pool = defs) => pool.filter((definition) => definition.rarity === rarity);
    const table = CHEST_DROP_RATES[type];

    // Calculate remaining useful copies per rarity for smarter roll distribution
    const rarityRemainingCapacity = new Map<string, number>();
    for (const entry of table) {
      const pool = byRarity(entry.rarity);
      let totalRemaining = 0;
      for (const def of pool) {
        totalRemaining += this.getRemainingChestCopyCapacity(def.typeId);
      }
      rarityRemainingCapacity.set(entry.rarity, totalRemaining);
    }

    const tryGrantFromPool = (pool: typeof defs, rarity: string, copyRange: [number, number]): ChestRewardEntry | null => {
      const remainingPool = [...pool];
      while (remainingPool.length > 0) {
        remainingPool.sort((a, b) => {
          return this.getRemainingChestCopyCapacity(b.typeId) - this.getRemainingChestCopyCapacity(a.typeId);
        });
        const die = remainingPool[0];
        const capacity = this.getRemainingChestCopyCapacity(die.typeId);
        const copies = Math.min(secureRandomBetween(copyRange[0], copyRange[1]), capacity);
        if (copies <= 0) {
          remainingPool.shift();
          continue;
        }
        const progress = getDiceProgress(this, die.typeId);
        const beforeCopies = progress.copies;
        const wasUnlocked = progress.unlocked || DEFAULT_LOADOUT_IDS.has(die.typeId);
        grantDiceCopies(this, die.typeId, copies);
        const afterProgress = getDiceProgress(this, die.typeId);
        const afterCopies = afterProgress.copies;
        const grantedCopies = Math.max(0, afterCopies - beforeCopies);
        const unlockedNow = !wasUnlocked && afterProgress.unlocked;
        const effectiveCopies = grantedCopies + (unlockedNow ? 1 : 0);
        if (effectiveCopies > 0) return { typeId: die.typeId, title: die.title, rarity, copies: effectiveCopies, isNew: unlockedNow };
        remainingPool.shift();
      }
      return null;
    };

    const availableTable = table.filter((entry) => byRarity(entry.rarity).length > 0);
    if (availableTable.length === 0) return null;

    // Use remaining capacity to weight rarity selection
    const weightedTable = availableTable.map(entry => ({
      ...entry,
      adjustedRate: entry.rate
    }));

    let remainingEntries = [...weightedTable];
    while (remainingEntries.length > 0) {
      const totalRate = remainingEntries.reduce((sum, entry) => sum + entry.adjustedRate, 0);
      let roll = secureRandom() * totalRate;
      const selected = remainingEntries.find((entry) => {
        roll -= entry.adjustedRate;
        return roll < 0;
      }) ?? remainingEntries[remainingEntries.length - 1];

      const reward = tryGrantFromPool(byRarity(selected.rarity), selected.rarity, selected.copies);
      if (reward) return reward;
      remainingEntries = remainingEntries.filter((entry) => entry.rarity !== selected.rarity);
    }

    return null;
  }

  private showRewardsModal(type: ChestType, entries: ChestRewardEntry[], diceTokens: number, diamonds: number, talents: TalentDropResult[] = []) {
    if (this.modalOpen || this.activeRewardDetailClose) return;
    this.modalOpen = true;
    const { width, height } = this.scale;
    const overlay = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.58).setInteractive();
    const panel = this.add.rectangle(width / 2, height / 2, 930, 560, 0x153449, 0.98).setStrokeStyle(2, 0x4f7ea1);
    const title = this.add.text(width / 2, height / 2 - 250, `${type} Rewards`, {
      fontFamily: 'Orbitron',
      fontSize: '28px',
      color: PALETTE.accent
    }).setOrigin(0.5);
    const tokenSummary = this.add.text(width / 2, height / 2 - 214, `Dice Tokens: +${formatCompact(diceTokens)} (now ${formatCompact(getDiceTokens(this))})`, {
      fontFamily: 'Orbitron',
      fontSize: '16px',
      color: PALETTE.accentSoft
    }).setOrigin(0.5);
    const talentSummary = this.add.text(width / 2, height / 2 - 188, talents.length > 0
      ? `TALENTS UNLOCKED: ${talents.length}`
      : '', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: '#fff1c2',
      align: 'center',
      wordWrap: { width: 820 }
    }).setOrigin(0.5);
    const diamondSummary = this.add.text(width / 2, height / 2 - 168, `Diamonds: +${formatCompact(diamonds)} (now ${formatCompact(getDiamonds(this))})`, {
      fontFamily: 'Orbitron',
      fontSize: '14px',
      color: '#7ddcff'
    }).setOrigin(0.5);
    const closeBtn = this.add.text(width / 2, height / 2 + 252, 'CLOSE', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.textMuted,
      backgroundColor: '#173247',
      padding: { left: 10, right: 10, top: 5, bottom: 5 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });

    const rewardsTop = height / 2 - 146;
    const rewardsHeight = 394;
    const container = this.add.container(width / 2 - 430, rewardsTop);
    const mask = this.add.rectangle(width / 2 - 430, rewardsTop, 860, rewardsHeight, 0xffffff, 0).setOrigin(0, 0).setVisible(false);
    container.setMask(mask.createGeometryMask());

    const rarityColors: Record<string, string> = {
      Common: '#ffffff',
      Uncommon: '#3dc45d',
      Rare: '#5ba3ff',
      Epic: '#b96cff',
      Legendary: '#ffd84d',
      Mythic: '#ff4d4d'
    };

    entries.forEach((entry, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = col * 280;
      const y = row * 92;
      const rarityColor = rarityColors[entry.rarity] ?? PALETTE.text;
      const accentHex = Phaser.Display.Color.HexStringToColor(rarityColor).color;
      const card = this.add.rectangle(x + 132, y + 38, 264, 76, 0x204d6a, 0.95)
        .setStrokeStyle(2, accentHex)
        .setInteractive({ useHandCursor: true });
      const header = this.add.rectangle(x + 132, y + 18, 264, 28, accentHex, 0.15);
      const titleText = this.add.text(x + 16, y + 10, entry.title.toUpperCase(), {
        fontFamily: 'Orbitron',
        fontSize: '13px',
        color: rarityColor
      });
      const copiesText = this.add.text(x + 16, y + 50, `+${formatCompact(entry.copies)} copies`, {
        fontFamily: 'Orbitron',
        fontSize: '12px',
        color: PALETTE.accentSoft
      });
      const newBadge = entry.isNew ? this.add.text(x + 190, y + 50, 'NEW', {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: '#000000',
        backgroundColor: '#2ecc71',
        padding: { left: 6, right: 6, top: 2, bottom: 2 }
      }) : null;
      card.on('pointerover', () => card.setFillStyle(0x2a6080, 0.95));
      card.on('pointerout', () => card.setFillStyle(0x204d6a, 0.95));
      card.on('pointerdown', () => {
        if (this.activeRewardDetailClose) return;
        this.showRewardDiceDetails(entry.typeId);
      });
      container.add([card, header, titleText, copiesText]);
      if (newBadge) container.add(newBadge);
    });

    talents.forEach((talent, index) => {
      const rewardIndex = entries.length + index;
      const col = rewardIndex % 3;
      const row = Math.floor(rewardIndex / 3);
      const x = col * 280;
      const y = row * 92;
      const card = this.add.rectangle(x + 132, y + 38, 264, 76, 0x3a2c4f, 0.95)
        .setStrokeStyle(2, 0xf4b860)
        .setInteractive({ useHandCursor: true });
      const header = this.add.rectangle(x + 132, y + 18, 264, 28, 0xf4b860, 0.18);
      const titleText = this.add.text(x + 16, y + 10, `${talent.title.toUpperCase()} — ${talent.talentTitle.toUpperCase()}`, {
        fontFamily: 'Orbitron',
        fontSize: '11px',
        color: '#fff1c2',
        wordWrap: { width: 232 }
      });
      const kindText = this.add.text(x + 16, y + 50, 'TALENT UNLOCKED', {
        fontFamily: 'Orbitron',
        fontSize: '12px',
        color: PALETTE.accentSoft
      });
      card.on('pointerover', () => card.setFillStyle(0x4a3a63, 0.95));
      card.on('pointerout', () => card.setFillStyle(0x3a2c4f, 0.95));
      card.on('pointerdown', () => {
        if (this.activeRewardDetailClose) return;
        this.showRewardDiceDetails(talent.typeId);
      });
      container.add([card, header, titleText, kindText]);
    });

    const totalRewardRows = Math.ceil((entries.length + talents.length) / 3);
    const maxScroll = Math.max(0, totalRewardRows * 92 - rewardsHeight);
    let offset = 0;
    const scrollBounds = new Phaser.Geom.Rectangle(width / 2 - 430, rewardsTop, 860, rewardsHeight);
    const wheelHandler = (pointer: Phaser.Input.Pointer, _go: Phaser.GameObjects.GameObject[], _dx: number, dy: number) => {
      if (!overlay.active || !Phaser.Geom.Rectangle.Contains(scrollBounds, pointer.x, pointer.y)) return;
      offset = Phaser.Math.Clamp(offset - dy * 0.8, -maxScroll, 0);
      container.y = rewardsTop + offset;
    };
    this.input.on('wheel', wheelHandler);

    let close = () => undefined;
    const escHandler = () => {
      if (this.activeRewardDetailClose) {
        this.activeRewardDetailClose();
        return;
      }
      close();
    };
    this.input.keyboard?.on('keydown-ESC', escHandler);
    close = () => {
      this.input.off('wheel', wheelHandler);
      this.input.keyboard?.off('keydown-ESC', escHandler);
      [overlay, panel, title, tokenSummary, talentSummary, diamondSummary, closeBtn, container, mask].forEach((obj) => obj.destroy());
      this.modalOpen = false;
    };
    closeBtn.on('pointerdown', close);
    overlay.on('pointerdown', () => undefined);
  }

  private showRewardDiceDetails(typeId: string, formIndex = 0) {
    if (this.activeRewardDetailClose) return;
    const definition = getAllDiceDefinitions(this).find((d) => d.typeId === typeId);
    if (!definition) return;
    const progress = getDiceProgress(this, definition.typeId);
    const { width, height } = this.scale;
    
    const displayDie = getDiceModalDisplayDefinition(definition, progress.classLevel, formIndex);
    
    const overlay = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.55).setInteractive();
    const panel = this.add.rectangle(width / 2, height / 2, 540, 340, 0x163246, 0.96).setStrokeStyle(2, 0x4f7ea1);
    
    const rarityColors: Record<string, string> = {
      Common: '#ffffff',
      Uncommon: '#3dc45d',
      Rare: '#5ba3ff',
      Epic: '#b96cff',
      Legendary: '#ffd84d',
      Mythic: '#ff4d4d'
    };
    const rarityColor = rarityColors[displayDie.rarity] ?? PALETTE.text;
    
    const cls = progress.classLevel;
    
    // Title with class level
    const title = this.add.text(width / 2, height / 2 - 140, `${displayDie.title} • CLASS ${cls}/15`, {
      fontFamily: 'Orbitron',
      fontSize: '20px',
      color: displayDie.accent
    }).setOrigin(0.5);
    
    // Stats with class progression
    const stats = this.add.text(width / 2, height / 2 - 106, `ATK ${formatCompact(displayDie.attack)}  |  HP ${formatCompact(displayDie.health)}  |  RANGE ${displayDie.range} (${getRangeLabel(displayDie.range)})`, {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.text,
      align: 'center'
    }).setOrigin(0.5);
    
    // Rarity label and colored rarity text
    const rarityLabel = this.add.text(width / 2 - 140, height / 2 - 84, 'RARITY', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.text,
      align: 'right'
    }).setOrigin(1, 0.5);
    const rarityStats = this.add.text(width / 2 - 126, height / 2 - 84, displayDie.rarity.toUpperCase(), {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: rarityColor,
      align: 'left'
    }).setOrigin(0, 0.5);
    
    // Target and copies
    const targetStats = this.add.text(width / 2 + 12, height / 2 - 84, `TARGET ${displayDie.targetingMode.toUpperCase()}  |  COPIES ${formatCompact(progress.copies)}`, {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.text,
      align: 'left'
    }).setOrigin(0, 0.5);
    
    // Skill info with scrolling
    const skillViewportWidth = 470;
    const skillViewportHeight = 132;
    const skillViewportTop = height / 2 - 70;
    const skillTextContent = formatSkillInfo(displayDie, false, 1, formIndex > 0 ? formIndex - 1 : undefined, definition, cls, this);
    const skillContainer = this.add.container(width / 2, skillViewportTop);
    const skill = this.add.text(0, 0, skillTextContent, {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.textMuted,
      align: 'center',
      wordWrap: { width: 440 }
    }).setOrigin(0.5, 0);
    skillContainer.add(skill);
    const skillMaskShape = this.add.rectangle(width / 2 - skillViewportWidth / 2, skillViewportTop, skillViewportWidth, skillViewportHeight, 0xffffff, 0)
      .setOrigin(0, 0)
      .setVisible(false);
    skillContainer.setMask(skillMaskShape.createGeometryMask());
    const maxSkillScroll = Math.max(0, skill.height - skillViewportHeight);
    const skillScrollHint = this.add.text(width / 2, skillViewportTop + skillViewportHeight + 4, maxSkillScroll > 0 ? 'Scroll for more skill info' : '', {
      fontFamily: 'Orbitron',
      fontSize: '10px',
      color: PALETTE.textMuted
    }).setOrigin(0.5);
    
    // Scroll handler
    let skillScrollOffset = 0;
    const wheelHandler = (pointer: Phaser.Input.Pointer, _go: Phaser.GameObjects.GameObject[], _dx: number, dy: number) => {
      const withinX = pointer.worldX >= width / 2 - skillViewportWidth / 2 && pointer.worldX <= width / 2 + skillViewportWidth / 2;
      const withinY = pointer.worldY >= skillViewportTop && pointer.worldY <= skillViewportTop + skillViewportHeight;
      if (!withinX || !withinY || maxSkillScroll <= 0) return;
      skillScrollOffset = Phaser.Math.Clamp(skillScrollOffset - dy * 0.35, -maxSkillScroll, 0);
      skillContainer.y = skillViewportTop + skillScrollOffset;
    };
    this.input.on('wheel', wheelHandler);
    
    let close = () => undefined;
    const alternateLabel = getDiceAlternateFormLabel(definition, formIndex);
    const altBtn = this.add.text(width / 2, height / 2 + 120, alternateLabel ?? '', {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: PALETTE.accentSoft,
      backgroundColor: '#224b66',
      padding: { left: 8, right: 8, top: 4, bottom: 4 }
    }).setOrigin(0.5);
    if (alternateLabel) {
      altBtn.setInteractive({ useHandCursor: true });
      altBtn.on('pointerdown', () => {
        close();
        this.showRewardDiceDetails(typeId, getNextDiceFormIndex(definition, formIndex));
      });
    } else {
      altBtn.setVisible(false);
    }
    const closeBtn = this.add.text(width / 2, height / 2 + 146, 'CLOSE', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.textMuted,
      backgroundColor: '#173247',
      align: 'center',
      padding: { left: 8, right: 8, top: 4, bottom: 4 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    
    const escHandler = () => close();
    this.input.keyboard?.on('keydown-ESC', escHandler);
    close = () => {
      this.input.off('wheel', wheelHandler);
      this.input.keyboard?.off('keydown-ESC', escHandler);
      [overlay, panel, title, stats, rarityLabel, rarityStats, targetStats, skillContainer, skillMaskShape, skillScrollHint, altBtn, closeBtn].forEach((obj) => obj.destroy());
      this.activeRewardDetailClose = null;
    };
    this.activeRewardDetailClose = close;
    closeBtn.on('pointerdown', close);
    overlay.on('pointerdown', () => undefined);
    
    // Set depth for all elements
    [overlay, panel, title, stats, rarityLabel, rarityStats, targetStats, skillContainer, skillMaskShape, skillScrollHint, altBtn, closeBtn].forEach((el) => (el as any).setDepth?.(450));
  }

  private getDiceTextureKey(pip: number) {
    return `dice-face-${Phaser.Math.Clamp(Math.floor(pip), 1, 6)}`;
  }

  private render(crapsSummary?: string, crapsChestText?: string) {
    this.updateTableStartButtons();
    const showFivesDice = this.tableActive;
    const showCrapsDice = !this.tableActive && this.crapsTableActive;
    const diceX = (index: number) => showCrapsDice
      ? this.diceRowCenterX + (index === 0 ? -45 : 45)
      : this.diceRowCenterX - 160 + index * 80;

    this.diceSlots.forEach((slot, i) => {
      if (!slot?.scene) return;
      slot.setVisible(this.tableActive || (this.crapsTableActive ? i < 2 : true));
      slot.setPosition(diceX(i), this.diceRowY);
    });
    this.diceImages.forEach((image, i) => {
      if (!image?.scene) return;
      image.setTexture(this.getDiceTextureKey(this.dice[i] ?? 1));
      image.setPosition(diceX(i), this.diceRowY - 6);
      image.setVisible(showFivesDice || (showCrapsDice && i < 2));
    });
    this.lockTexts.forEach((text, i) => {
      if (!text?.scene) return;
      text.setVisible(showFivesDice);
      text.setPosition(this.diceRowCenterX - 160 + i * 80, this.diceRowY + 22);
      text.setText(this.locks[i] ? 'LOCKED' : 'UNLOCK');
      text.setColor(this.locks[i] ? PALETTE.accentSoft : PALETTE.textMuted);
    });
    const progress = CasinoProgressStore.get(this);
    this.chipText.setText(`CHIPS: ${formatCompact(progress.chips)}`);
    const gaugeWidth = Math.round(178 * Phaser.Math.Clamp(progress.fivesGauge / FIVES_GAUGE_MAX, 0, 1));
    this.fivesGaugeFill.setDisplaySize(gaugeWidth, 8);
    this.fivesGaugeText.setText(`FIVES GAUGE: ${formatCompact(progress.fivesGauge)}/${formatCompact(FIVES_GAUGE_MAX)}`);
    const lockedCost = this.getLockedDiceRerollCost();
    const canRoll = this.tableActive ? this.canRollFives(progress) : this.crapsAwaitingRoll && !this.isRolling;
    this.rollButton.setText(this.crapsAwaitingRoll
      ? 'ROLL POINT'
      : this.tableActive
        ? lockedCost > 0 ? `ROLL (-${lockedCost})` : 'ROLL'
        : 'ROLL');
    this.rollButton.setColor(canRoll ? '#000000' : PALETTE.textMuted);
    this.rollButton.setBackgroundColor(canRoll ? '#f4b860' : '#3e4f5c');
    if (canRoll && !this.rollButton.input?.enabled) this.rollButton.setInteractive({ useHandCursor: true });
    else if (!canRoll && this.rollButton.input?.enabled) this.rollButton.disableInteractive();
    const canCashOut = this.tableActive && this.rollsLeft < 3 && !this.isRolling;
    this.cashOutButton.setColor(canCashOut ? '#000000' : PALETTE.textMuted);
    this.cashOutButton.setBackgroundColor(canCashOut ? '#f4b860' : '#3e4f5c');
    if (canCashOut && !this.cashOutButton.input?.enabled) this.cashOutButton.setInteractive({ useHandCursor: true });
    else if (!canCashOut && this.cashOutButton.input?.enabled) this.cashOutButton.disableInteractive();
    if (this.tableActive) {
      const currentCombo = evaluateFivesCombo(this.dice);
      this.comboText.setText(
        `Current Fives: ${currentCombo.combo} — ${currentCombo.layout} • ${currentCombo.chestType} x${currentCombo.chestCount} (sum ${currentCombo.pipSum})`
      );
    } else if (this.crapsTableActive) {
      this.comboText.setText(this.crapsAwaitingRoll && this.crapsPoint !== null
        ? `Craps — POINT ${this.crapsPoint} • ${this.crapsPointRolls}/${CRAPS_MAX_POINT_ROLLS} point rolls • a 7 ends the round`
        : 'Craps table resolved. Play again or start Fives.');
    } else {
      this.comboText.setText('Start Fives or Craps to roll dice.');
    }
    this.statusText.setText(crapsSummary
      ? `Craps: ${crapsSummary}${crapsChestText ? ` • ${crapsChestText}` : ''}`
      : this.tableActive
        ? `Rolls left: ${this.rollsLeft}  •  Locked dice reroll cost: ${lockedCost} chips`
        : this.crapsAwaitingRoll && this.crapsPoint !== null
          ? `Craps: Point ${this.crapsPoint} is live — click ROLL POINT.`
          : `CHIPS AVAILABLE: ${formatCompact(progress.chips)}  •  Fives: pay 10 chips. Craps: pay ${CRAPS_STAKE} chips — natural 7/11 wins, make your point before a 7.`);
    this.chestTexts.forEach((text, type) => text.setText(`${type}: ${progress.chests[type]}`));

    if (progress.fivesGauge >= FIVES_GAUGE_MAX) {
      this.fivesGaugeFill.setFillStyle(0x27ae60, 0.9);
      this.fivesGaugeText.setColor('#b8ffd1');
    } else {
      this.fivesGaugeFill.setFillStyle(0xf4b860, 0.95);
      this.fivesGaugeText.setColor(PALETTE.textMuted);
    }
  }

}
