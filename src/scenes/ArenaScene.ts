import Phaser from 'phaser';
import { getActiveLoadoutSlot, getAllDiceDefinitions, getDiceDefinitions, getDiceProgress, getExclusiveDiceDefinitions, getRangeLabel, LOADOUT_SLOT_COUNT, RARITY_TEXT_COLORS, setActiveLoadoutSlot } from '../data/dice';

import { DebugManager } from '../utils/DebugManager';
import { AlertManager } from '../utils/AlertManager';
import { PALETTE, getLayout } from '../ui/theme';
import type { DiceTypeId, DiceDefinition } from '../types/game';
import { buildSkillIndex } from '../data/SkillLoader';
import { getValidSkillDefinitions } from '../systems/DiceSkills';

import { CLASSIC_GAMEMODE } from '../systems/gamemodes/Classic';
import { getDiceCardModeDisplayName, isDiceCardGamemode } from '../systems/gamemodes/DiceCard';

import { SCENE_KEYS } from './sceneKeys';
import { DungeonWaveState } from '../systems/dungeon/DungeonWaveState';
import { getDungeonRewardText } from '../systems/dungeon/DungeonRewards';

import { AUDIO_KEYS, AudioManager } from '../utils/AudioManager';

import { createDungeonCardState, type DungeonCardState } from '../systems/dungeon/DungeonCards';
import { ProfileStore } from '../systems/ProfileStore';
import { formatTrophyCount } from '../systems/multiplayer/TrophyRoad';
import { CalendarStore, LOGIN_REWARD_DAYS, LOGIN_REWARD_TOTAL_DAYS } from '../systems/CalendarStore';

import { AchievementStore } from '../systems/AchievementStore';
import { BOSSFIGHT_BOSSES, BOSSFIGHT_BOSS_METADATA, getBossfightHighestUnlockedLevel, getBossfightMenuState, getBossfightProgress, getBossfightRewards, saveBossfightMenuState, type BossfightBossType } from '../systems/BossStore';
import { type ArenaMultiplayerMatchSetup } from '../systems/multiplayer/ArenaMultiplayerClient';

import { normalizeLobbyCode } from '../systems/multiplayer/MultiplayerStore';
import { multiplayerSession } from '../systems/multiplayer/MultiplayerSession';
import { SingleplayerStore, type BotDifficulty } from '../systems/singleplayer/SingleplayerStore';
import { formatSkillInfo, getDiceAlternateFormLabel, getDiceModalDisplayDefinition, getNextDiceFormIndex } from './DiceScene';
import { applyDiceTalent, areTalentsSuppressedForChallenge } from '../systems/DiceTalents';
import { getEquippedTalentIndex } from '../data/dice';

import { formatCompact } from '../utils/FormatManager';
import { DUNGEON_DAILY_TICKETS, getDungeonMaxWaves, getDungeonRewardWaves, getDungeonModifier, getDungeonStageReward, getDungeonWindowDayLabel, normalizeDungeonSessionSeed, type DungeonBossMinionType, type DungeonBossRole, type DungeonBossType, type DungeonCarryover, type DungeonCarryoverEnemyDie, type DungeonConfigSnapshot, type DungeonLoadoutEntry, type DungeonModifier } from '../systems/dungeon/DungeonEvent';
import { describeDungeonDebuff, getDungeonDebuffSchedule, type DungeonDebuff } from '../systems/dungeon/DungeonDebuffs';

import { getChallengeStartConfig, getChallengeStatus, getChallengeStatusLabel, getChallengeUIConfig, getDailyChallengeKey, isHardDaily, setChallengeStatus, type ChallengeKey, type ChallengeMode } from '../systems/ChallengeStore';
import { clearDungeonRun, createDungeonSessionSeed, getDungeonEventWindowForScene, getDungeonProgress, getDungeonRun, isDungeonHardUnlocked } from '../systems/dungeon/DungeonStore';
import { applyDungeonLaunchState, launchDungeonWave, restoreDungeonConfig, rollbackDungeonLaunch } from '../systems/dungeon/DungeonLaunch';
import { buildBattleSetup, type BattleSetup } from '../systems/combat/BattleSetup.ts';

type MatchResultStage = 'victory' | 'defeat' | 'draw';
type RandomModeModifier = DungeonModifier;
interface GamePhase {
  stage: 'lobby' | 'placement' | 'combat' | 'resolved' | MatchResultStage;
}

const DUNGEON_OPEN_MODAL_KEY = 'arena:dungeonOpenModal';

export class ArenaScene extends Phaser.Scene {
  static readonly KEY = SCENE_KEYS.Arena;
  private readonly debug = DebugManager.attachScene(ArenaScene.KEY);
  private definitions!: Map<DiceTypeId, DiceDefinition>;
  private skillIndex: ReturnType<typeof buildSkillIndex> = new Map();
  private gamePhase: GamePhase = { stage: 'lobby' };

  private uiContainer!: Phaser.GameObjects.Container;
  private lobbyBackgroundObjects: Phaser.GameObjects.GameObject[] = [];
  private playerManaChargedAccrued = 0;
  private sessionStartedAtMs = 0;
  private modalContainer: Phaser.GameObjects.Container | null = null;
  private modalEscHandler: (() => void) | null = null;
  private modalWheelHandler: ((pointer: Phaser.Input.Pointer, gameObjects: Phaser.GameObjects.GameObject[], dx: number, dy: number) => void) | null = null;
  private readonly singleplayer = new SingleplayerStore();
  activeChallenge: ChallengeKey = null;
  private dailyHard = false;
  turnLimit: number = -1;
  activeDailyKey = '';
  private readonly multiplayer = multiplayerSession;
  private handingOffToBattle = false;
  private playerDisplayName = 'Player';
  enemyDisplayName = 'Opponent';
  private bossfightLevel = 1;
  private bossfightCurrentBoss: BossfightBossType = 'Magician';
  private bossfightMenuBoss: BossfightBossType = 'Magician';
  private bossfightMenuLevel = 1;
  private bossfightMenuLevels: Record<BossfightBossType, number> = { Magician: 1, Leon: 1, Basilisk: 1, Silence: 1 };
  readonly dungeon = new DungeonWaveState();
  private dungeonModalHard = false;
  private multiplayerCountdownEvent: Phaser.Time.TimerEvent | null = null;
  private multiplayerTimerText: Phaser.GameObjects.Text | null = null;
  private multiplayerLobbyCodeText: Phaser.GameObjects.Text | null = null;

  private get configDifficulty(): BotDifficulty {
    return this.singleplayer.difficulty;
  }

  private set configDifficulty(value: BotDifficulty) {
    this.singleplayer.difficulty = value;
  }

  get configUseLevelling(): boolean {
    return this.singleplayer.useLevelling;
  }

  set configUseLevelling(value: boolean) {
    this.singleplayer.useLevelling = value;
  }

  get configRandomMode(): boolean {
    return this.singleplayer.randomMode;
  }

  set configRandomMode(value: boolean) {
    this.singleplayer.randomMode = value;
  }

  get configRandomizeLoadoutAndClassUps(): boolean {
    return this.singleplayer.randomizeLoadoutAndClassUps;
  }

  set configRandomizeLoadoutAndClassUps(value: boolean) {
    this.singleplayer.randomizeLoadoutAndClassUps = value;
  }

  private get configTurnCount(): number {
    return this.singleplayer.turnCount;
  }

  private set configTurnCount(value: number) {
    this.singleplayer.turnCount = value;
  }

  private get multiplayerMatch(): ArenaMultiplayerMatchSetup | null {
    return this.multiplayer.match;
  }

  constructor() {
    super(ArenaScene.KEY);
  }

  private resetLobbyState() {
    this.gamePhase = { stage: 'lobby' };
    this.clearModeModal();
    this.turnLimit = -1;
    this.activeChallenge = null;
    this.activeDailyKey = '';
    this.dailyHard = false;
    this.enemyDisplayName = 'Opponent';
    this.bossfightLevel = 1;
    this.bossfightCurrentBoss = 'Magician';
    const bossfightMenu = getBossfightMenuState(this);
    this.bossfightMenuBoss = bossfightMenu.boss;
    this.bossfightMenuLevel = bossfightMenu.level;
    this.bossfightMenuLevels = bossfightMenu.levels;
    this.dungeon.reset();
    this.dungeonModalHard = false;
  }

  /** A recreated Arena must be able to start again after Battle aborted its handoff. */
  resetHandoffState() {
    this.handingOffToBattle = false;
  }

  get handoffInProgress(): boolean {
    return this.handingOffToBattle;
  }

  create() {
    this.resetHandoffState();
    this.resetLobbyState();
    this.multiplayer.setHandlers({
      onMatch: (match) => this.handleMultiplayerMatch(match)
    });
    this.sessionStartedAtMs = Date.now();
    this.playerDisplayName = ProfileStore.get(this).username || 'Player';

    this.definitions = new Map([
      ...getAllDiceDefinitions(this),
      ...getExclusiveDiceDefinitions(this)
    ].filter((die): die is DiceDefinition => Boolean(die)).map((die) => [
      die.typeId,
      { ...die, skills: getValidSkillDefinitions(die) }
    ]));
    this.skillIndex = buildSkillIndex([...this.definitions.values()]);

    AudioManager.playMusic(this, AUDIO_KEYS.menuMusic);
    this.createBackground(getLayout(this));
    this.createLobbyUI();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      const elapsed = Math.max(0, Date.now() - this.sessionStartedAtMs);
      const charged = this.playerManaChargedAccrued;
      this.playerManaChargedAccrued = 0;
      const next = AchievementStore.mutate(this, (state) => ({ ...state, playtimeMs: state.playtimeMs + elapsed, manaCharged: state.manaCharged + charged }));
      if (next.manaCharged >= 100) AchievementStore.unlock(this, 'magical_cycle');
      if (next.playtimeMs >= 3_600_000) AchievementStore.unlock(this, 'sweatin_it');
      if (next.playtimeMs >= 43_200_000) AchievementStore.unlock(this, 'cant_keep_up');
      if (next.playtimeMs >= 86_400_000) AchievementStore.unlock(this, 'diceaholic');
      this.scene.stop(SCENE_KEYS.Trophy);
      this.tweens.killAll();
      this.multiplayerCountdownEvent?.remove(false);
      this.multiplayerCountdownEvent = null;
      AudioManager.resetMusicEffects(this);
      this.time.removeAllEvents();
      if (!this.handingOffToBattle) this.multiplayer.disconnect();
      this.multiplayerTimerText?.destroy();
      this.multiplayerTimerText = null;
    });

    this.debug.log('Arena scene created', { phase: this.gamePhase.stage, skillCount: this.skillIndex.size });
  }

  private createBackground(layout: ReturnType<typeof getLayout>) {
    const { width, height } = this.scale;

    this.destroyLobbyBackground();

    const arenaX = width / 2;
    const arenaY = height / 2;
    const arenaWidth = layout.content.width;
    const arenaHeight = layout.content.height;

    this.lobbyBackgroundObjects = [
      this.add.rectangle(arenaX, arenaY, arenaWidth, arenaHeight, 0x2f5f80, 0.78)
        .setStrokeStyle(2, 0x335770)
    ];
  }

  private destroyLobbyBackground() {
    this.lobbyBackgroundObjects.forEach((object) => object.destroy());
    this.lobbyBackgroundObjects = [];
  }

  private createLobbyUI() {
    const { width, height } = this.scale;
    const centerX = width / 2;
    const centerY = height / 2;
    const eventTileY = getLayout(this).content.y + 64;

    this.uiContainer = this.add.container(0, 0);

    const title = this.add.text(centerX, centerY - 80, 'BATTLE ARENA', {
      fontFamily: 'Orbitron',
      fontSize: '36px',
      color: PALETTE.accent
    }).setOrigin(0.5);

    const profile = ProfileStore.get(this);
    const playerHeader = this.add.text(centerX, centerY - 152, `${profile.username || 'Player'}  •  🏆 ${formatTrophyCount(profile.trophies)}`, {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.text, backgroundColor: '#173247', padding: { left: 12, right: 12, top: 7, bottom: 7 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    playerHeader.on('pointerdown', () => this.openTrophyRoad());

    const subtitle = this.add.text(centerX, centerY - 40, 'Random Combat Mode', {
      fontFamily: 'Orbitron',
      fontSize: '16px',
      color: PALETTE.textMuted
    }).setOrigin(0.5);

    const playButton = this.add.rectangle(centerX, centerY + 40, 160, 48, 0x2ecc71, 0.9)
      .setInteractive({ useHandCursor: true });
    const playLabel = this.add.text(centerX, centerY + 40, 'PLAY!', {
      fontFamily: 'Orbitron',
      fontSize: '20px',
      color: '#ffffff'
    }).setOrigin(0.5);

    playButton.on('pointerover', () => playButton.setFillStyle(0x27ae60, 1));
    playButton.on('pointerout', () => playButton.setFillStyle(0x2ecc71, 0.9));
    playButton.on('pointerdown', () => this.openModeSelectModal());

    const loginRewardComplete = CalendarStore.isComplete(this);
    const loginBtnX = width - 98;
    const loginBtnY = eventTileY;
    const loginRewardBtn = this.add.rectangle(loginBtnX, loginBtnY, 118, 118, loginRewardComplete ? 0x3e4f5c : 0xf4b860, 0.96)
      .setStrokeStyle(2, loginRewardComplete ? 0x8ea1b2 : 0xffffff);
    const loginRewardLabel = this.add.text(loginBtnX, loginBtnY - 18, '7-DAY\nLOGIN', {
      fontFamily: 'Orbitron',
      fontSize: '14px',
      color: loginRewardComplete ? '#c8d2da' : '#111111',
      align: 'center'
    }).setOrigin(0.5);
    const loginRewardSub = this.add.text(loginBtnX, loginBtnY + 24, loginRewardComplete ? 'COMPLETE' : 'REWARDS', {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: loginRewardComplete ? '#c8d2da' : '#111111'
    }).setOrigin(0.5);
    if (!loginRewardComplete) {
      loginRewardBtn.setInteractive({ useHandCursor: true });
      loginRewardBtn.on('pointerover', () => loginRewardBtn.setAlpha(1));
      loginRewardBtn.on('pointerout', () => loginRewardBtn.setAlpha(0.96));
      loginRewardBtn.on('pointerdown', () => this.openLoginRewardModal());
    }

    const dungeonEvent = getDungeonEventWindowForScene(this);
    const dungeonProgress = getDungeonProgress(this);
    const savedDungeonRun = getDungeonRun(this);
    const dungeonVisible = dungeonEvent.active || Boolean(savedDungeonRun);
    const dungeonTickets = dungeonEvent.active ? dungeonProgress.ticketsRemaining : 0;
    const dungeonObjects: Phaser.GameObjects.GameObject[] = [];
    if (dungeonVisible) {
      const dungeonLive = Boolean(savedDungeonRun) || (dungeonEvent.active && dungeonTickets > 0);
      const dungeonBtn = this.add.rectangle(98, eventTileY, 118, 118, dungeonLive ? 0xc96b3a : 0x3e4f5c, 0.96)
        .setStrokeStyle(2, dungeonLive ? 0xffd7a3 : 0x8ea1b2)
        .setInteractive({ useHandCursor: true });
      const dungeonLabel = this.add.text(98, eventTileY - 18, 'DUNGEONS', {
        fontFamily: 'Orbitron',
        fontSize: '14px',
        color: dungeonLive ? '#fff7e8' : '#c8d2da',
        align: 'center'
      }).setOrigin(0.5);
      const dungeonSub = this.add.text(98, eventTileY + 24, savedDungeonRun
        ? `${savedDungeonRun.hard ? 'HARD' : 'WAVE'} ${savedDungeonRun.wave}/${getDungeonMaxWaves(savedDungeonRun.hard === true)}`
        : `${dungeonTickets}/${DUNGEON_DAILY_TICKETS} TICKETS`, {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: dungeonLive ? '#ffe3b8' : '#c8d2da'
      }).setOrigin(0.5);
      dungeonBtn.on('pointerover', () => dungeonBtn.setAlpha(1));
      dungeonBtn.on('pointerout', () => dungeonBtn.setAlpha(0.96));
      dungeonBtn.on('pointerdown', () => this.openDungeonsModal());
      dungeonObjects.push(dungeonBtn, dungeonLabel, dungeonSub);
    }

    const lineupObjects = this.buildLobbyLineupPreview(centerX, centerY + 98);

    const rules = this.add.text(centerX, centerY + 192, [
      'Win: Defeat all enemy dice',
      'Lose: All your dice are defeated',
      '',
      '5x5 Grid • Turn-based Combat'
    ].join('\n'), {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.textMuted,
      align: 'center'
    }).setOrigin(0.5);

    this.uiContainer.add([playerHeader, title, subtitle, playButton, playLabel, ...lineupObjects, ...dungeonObjects, rules, loginRewardBtn, loginRewardLabel, loginRewardSub]);

    if (this.registry.get(DUNGEON_OPEN_MODAL_KEY) === true) {
      this.registry.remove(DUNGEON_OPEN_MODAL_KEY);
      this.time.delayedCall(0, () => this.openDungeonsModal());
    }
  }

  private openTrophyRoad() {
    if (this.scene.isActive(SCENE_KEYS.Trophy)) return;
    this.scene.launch(SCENE_KEYS.Trophy);
    this.scene.bringToTop(SCENE_KEYS.Trophy);
  }

  private buildLobbyLineupPreview(centerX: number, startY: number): Phaser.GameObjects.GameObject[] {
    const objects: Phaser.GameObjects.GameObject[] = [];
    const activeDeckSlot = getActiveLoadoutSlot(this);
    const definitions = getDiceDefinitions(this);

    for (let i = 0; i < LOADOUT_SLOT_COUNT; i++) {
      const x = centerX - 54 + i * 42;
      const deckBtn = this.add.rectangle(x, startY - 22, 32, 28, 0x173247, 0.96)
        .setStrokeStyle(2, i === activeDeckSlot ? 0xf4b860 : 0x406987)
        .setInteractive({ useHandCursor: true });
      const deckText = this.add.text(x, startY - 22, `${i + 1}`, {
        fontFamily: 'Orbitron', fontSize: '12px', color: i === activeDeckSlot ? '#ffd84d' : PALETTE.text
      }).setOrigin(0.5);
      deckBtn.on('pointerdown', () => {
        setActiveLoadoutSlot(this, i);
        this.scene.restart();
      });
      objects.push(deckBtn, deckText);
    }

    definitions.forEach((definition, index) => {
      const x = centerX - 132 + index * 66;
      objects.push(...this.buildLoadoutDiceCard(definition, x, startY + 22));
    });

    return objects;
  }

  private buildLoadoutDiceCard(definition: DiceDefinition, x: number, y: number, onClose?: () => void): Phaser.GameObjects.GameObject[] {
    const progress = getDiceProgress(this, definition.typeId);
    const accent = Phaser.Display.Color.HexStringToColor(definition.accent).color;
    const card = this.add.rectangle(x, y, 54, 46, 0x173247, 0.96)
      .setStrokeStyle(2, accent)
      .setInteractive({ useHandCursor: true });
    const label = this.add.text(x, y - 10, definition.typeId.slice(0, 4).toUpperCase(), {
      fontFamily: 'Orbitron', fontSize: '10px', color: definition.accent
    }).setOrigin(0.5);
    const rarityColor = RARITY_TEXT_COLORS[definition.rarity] ?? PALETTE.text;
    const rarityFill = Phaser.Display.Color.HexStringToColor(rarityColor).color;
    const classCircle = this.add.circle(x + 17, y + 11, 11, rarityFill, 0.95)
      .setStrokeStyle(1, 0xffffff, 0.55);
    const classText = this.add.text(x + 17, y + 11, `${progress.classLevel}`, {
      fontFamily: 'Orbitron',
      fontSize: '9px',
      color: definition.rarity === 'Common' || definition.rarity === 'Legendary' ? '#111111' : '#ffffff'
    }).setOrigin(0.5);
    card.on('pointerdown', () => this.openArenaDiceStatsModal(definition.typeId, 0, onClose));
    return [card, label, classCircle, classText];
  }

  private openArenaDiceStatsModal(typeId: DiceTypeId, formIndex = 0, returnTo?: () => void) {
    this.clearModeModal();
    const definition = getAllDiceDefinitions(this).find((die) => die.typeId === typeId);
    if (!definition) return;
    const progress = getDiceProgress(this, typeId);
    const talentIndex = areTalentsSuppressedForChallenge(this.activeChallenge)
      ? null
      : getEquippedTalentIndex(this, definition, progress.classLevel);
    const talentDefinition = applyDiceTalent(definition, talentIndex, progress.classLevel);
    const scaled = getDiceModalDisplayDefinition(talentDefinition, progress.classLevel, formIndex);
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const overlay = this.add.rectangle(cx, cy, width, height, 0x000000, 0.55).setInteractive();
    const panel = this.add.rectangle(cx, cy, 540, 340, 0x163246, 0.96).setStrokeStyle(2, 0x4f7ea1);
    const title = this.add.text(cx, cy - 140, `${scaled.title} • CLASS ${progress.classLevel}/15`, { fontFamily: 'Orbitron', fontSize: '20px', color: scaled.accent }).setOrigin(0.5);
    const stats = this.add.text(cx, cy - 106, `ATK ${formatCompact(scaled.attack)}  |  HP ${formatCompact(scaled.health)}  |  RANGE ${scaled.range} (${getRangeLabel(scaled.range)})`, { fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.text, align: 'center' }).setOrigin(0.5);
    const rarityColor = RARITY_TEXT_COLORS[scaled.rarity] ?? PALETTE.text;
    const rarityLabel = this.add.text(cx - 140, cy - 84, 'RARITY', { fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.text, align: 'right' }).setOrigin(1, 0.5);
    const rarityStats = this.add.text(cx - 126, cy - 84, scaled.rarity.toUpperCase(), { fontFamily: 'Orbitron', fontSize: '12px', color: rarityColor, align: 'left' }).setOrigin(0, 0.5);
    const targetStats = this.add.text(cx + 12, cy - 84, `TARGET ${scaled.targetingMode.toUpperCase()}  |  COPIES ${formatCompact(progress.copies)}`, { fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.text, align: 'left' }).setOrigin(0, 0.5);
    const skillViewportWidth = 470;
    const skillViewportHeight = 132;
    const skillViewportTop = cy - 70;
    const skillContainer = this.add.container(cx, skillViewportTop);
    const skill = this.add.text(0, 0, formatSkillInfo(scaled, false, 1, formIndex > 0 ? formIndex - 1 : undefined, definition, progress.classLevel, this), {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.textMuted,
      align: 'center',
      wordWrap: { width: 440 }
    }).setOrigin(0.5, 0);
    skillContainer.add(skill);
    const skillMaskShape = this.add.rectangle(cx - skillViewportWidth / 2, skillViewportTop, skillViewportWidth, skillViewportHeight, 0xffffff, 0)
      .setOrigin(0, 0)
      .setVisible(false);
    skillContainer.setMask(skillMaskShape.createGeometryMask());
    const maxSkillScroll = Math.max(0, skill.height - skillViewportHeight);
    const skillScrollHint = this.add.text(cx, skillViewportTop + skillViewportHeight + 4, maxSkillScroll > 0 ? 'Scroll for more skill info' : '', {
      fontFamily: 'Orbitron',
      fontSize: '10px',
      color: PALETTE.textMuted
    }).setOrigin(0.5);
    let skillScrollOffset = 0;
    this.modalWheelHandler = (pointer: Phaser.Input.Pointer, _gameObjects: Phaser.GameObjects.GameObject[], _dx: number, dy: number) => {
      const withinX = pointer.worldX >= cx - skillViewportWidth / 2 && pointer.worldX <= cx + skillViewportWidth / 2;
      const withinY = pointer.worldY >= skillViewportTop && pointer.worldY <= skillViewportTop + skillViewportHeight;
      if (!withinX || !withinY || maxSkillScroll <= 0) return;
      skillScrollOffset = Phaser.Math.Clamp(skillScrollOffset - dy * 0.35, -maxSkillScroll, 0);
      skillContainer.y = skillViewportTop + skillScrollOffset;
    };
    this.input.on('wheel', this.modalWheelHandler);
    const alternateLabel = getDiceAlternateFormLabel(definition, formIndex);
    const altBtn = this.add.text(cx, cy + 120, alternateLabel ?? '', {
      fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.accentSoft,
      backgroundColor: '#224b66', padding: { left: 8, right: 8, top: 4, bottom: 4 }
    }).setOrigin(0.5);
    if (alternateLabel) {
      altBtn.setInteractive({ useHandCursor: true });
      altBtn.on('pointerdown', () => this.openArenaDiceStatsModal(typeId, getNextDiceFormIndex(definition, formIndex), returnTo));
    } else {
      altBtn.setVisible(false);
    }
    const closeStats = () => {
      this.clearModeModal();
      returnTo?.();
    };
    const closeBtn = this.add.text(cx, cy + 146, 'CLOSE', {
      fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.textMuted,
      backgroundColor: '#173247', align: 'center', padding: { left: 8, right: 8, top: 4, bottom: 4 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', closeStats);

    this.modalContainer = this.add.container(0, 0, [
      overlay,
      panel,
      title,
      stats,
      rarityLabel,
      rarityStats,
      targetStats,
      skillContainer,
      skillMaskShape,
      skillScrollHint,
      altBtn,
      closeBtn
    ]).setDepth(250);
    overlay.on('pointerdown', closeStats);
    this.setModalEsc(closeStats);
  }

  // ── MATCH MODE MODAL ────────────────────────────────────────────────────────

  private clearModeModal() {
    this.clearModalEsc();
    if (this.modalWheelHandler) {
      this.input.off('wheel', this.modalWheelHandler);
      this.modalWheelHandler = null;
    }
    if (this.modalContainer) {
      this.modalContainer.destroy(true);
      this.modalContainer = null;
    }
    this.multiplayerLobbyCodeText = null;
  }

  private setModalEsc(handler: () => void) {
    this.clearModalEsc();
    this.modalEscHandler = handler;
    this.input.keyboard?.on('keydown-ESC', handler);
  }

  private clearModalEsc() {
    if (this.modalEscHandler) {
      this.input.keyboard?.off('keydown-ESC', this.modalEscHandler);
      this.modalEscHandler = null;
    }
  }

  private openModeSelectModal() {
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const elements: Phaser.GameObjects.GameObject[] = [];

    elements.push(
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.6).setInteractive(),
      this.add.rectangle(cx, cy, 740, 330, 0x102434, 0.98).setStrokeStyle(2, 0x335770),
      this.add.text(cx, cy - 136, 'CHOOSE YOUR MODE', {
        fontFamily: 'Orbitron', fontSize: '22px', color: PALETTE.accent
      }).setOrigin(0.5)
    );

    const modes: { key: 'matchmaking' | 'singleplayer' | 'multiplayer'; label: string; desc: string }[] = [
      { key: 'matchmaking',  label: 'MATCHMAKING',  desc: 'Queue for fixed 10-turn PvP.\nClassic with current loadouts.' },
      { key: 'singleplayer', label: 'SINGLEPLAYER', desc: 'Battle a bot opponent.\nFully configurable.' },
      { key: 'multiplayer',  label: 'MULTIPLAYER',  desc: 'Join or create friend sessions.\nShare a 6-digit lobby code.' }
    ];

    const cardW = 196;
    const cardH = 158;
    const spacing = 222;
    const startX = cx - spacing;

    modes.forEach((mode, i) => {
      const mx = startX + i * spacing;
      const my = cy - 4;
      const card = this.add.rectangle(mx, my, cardW, cardH, 0x19374d, 0.95)
        .setStrokeStyle(1, 0x335770).setInteractive({ useHandCursor: true });
      const labelText = this.add.text(mx, my - 40, mode.label, {
        fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.text
      }).setOrigin(0.5);
      const descText = this.add.text(mx, my + 14, mode.desc, {
        fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted,
        align: 'center', wordWrap: { width: 172 }
      }).setOrigin(0.5);

      card.on('pointerover', () => card.setFillStyle(0x233d52, 0.98));
      card.on('pointerout',  () => card.setFillStyle(0x19374d, 0.95));
      card.on('pointerdown', () => {
        if (mode.key === 'matchmaking')  this.openMatchmakingModal();
        else if (mode.key === 'singleplayer') this.openSingleplayerModal();
        else this.openMultiplayerModal();
      });
      elements.push(card, labelText, descText);
    });

    const backBtn = this.add.text(cx, cy + 134, '← BACK', {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft,
      backgroundColor: '#173247', padding: { left: 14, right: 14, top: 7, bottom: 7 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    backBtn.on('pointerdown', () => this.clearModeModal());
    elements.push(backBtn);

    this.modalContainer = this.add.container(0, 0, elements).setDepth(250);
    this.setModalEsc(() => this.clearModeModal());
  }

  private openMatchmakingModal() {
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const elements: Phaser.GameObjects.GameObject[] = [];

    elements.push(
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.6).setInteractive(),
      this.add.rectangle(cx, cy, 600, 300, 0x102434, 0.98).setStrokeStyle(2, 0x335770),
      this.add.text(cx, cy - 112, 'MATCHMAKING', {
        fontFamily: 'Orbitron', fontSize: '22px', color: PALETTE.accent
      }).setOrigin(0.5),
      this.add.text(cx, cy - 60, 'Pure PvP — fixed 10 turns, Classic, baseline loadouts.', {
        fontFamily: 'Orbitron', fontSize: '14px', color: PALETTE.text
      }).setOrigin(0.5),
      this.add.text(cx, cy - 22, 'Automatically finds a real opponent in the matchmaking queue.\nMatchmaking always uses Classic mode and fixed baseline stats.', {
        fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted,
        align: 'center', wordWrap: { width: 540 }
      }).setOrigin(0.5)
    );

    const backBtn = this.add.text(cx - 90, cy + 104, '← BACK', {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft,
      backgroundColor: '#173247', padding: { left: 12, right: 12, top: 7, bottom: 7 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    backBtn.on('pointerdown', () => {
      this.multiplayer.cancelMatchmaking();
      this.openModeSelectModal();
    });
    elements.push(backBtn);

    const queueBtn = this.add.text(cx + 90, cy + 104, 'ENTER QUEUE →', {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.text,
      backgroundColor: '#2d6f99', padding: { left: 12, right: 12, top: 7, bottom: 7 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    queueBtn.on('pointerdown', () => {
      void this.queueArenaMultiplayer({ mode: 'matchmaking' });
    });
    elements.push(queueBtn);

    this.modalContainer = this.add.container(0, 0, elements).setDepth(250);
    this.setModalEsc(() => {
      this.multiplayer.cancelMatchmaking();
      this.openModeSelectModal();
    });
  }

  private openSingleplayerModal() {
    this.activeChallenge = null;
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const elements: Phaser.GameObjects.GameObject[] = [];

    elements.push(
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.6).setInteractive(),
      this.add.rectangle(cx, cy, 700, 320, 0x102434, 0.98).setStrokeStyle(2, 0x335770),
      this.add.text(cx, cy - 128, 'SINGLEPLAYER', {
        fontFamily: 'Orbitron', fontSize: '22px', color: PALETTE.accent
      }).setOrigin(0.5),
      this.add.text(cx, cy - 98, 'Choose a solo battle surface.', {
        fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted
      }).setOrigin(0.5)
    );

    const createOption = (x: number, y: number, title: string, subtitle: string, color: number, onClick: () => void) => {
      const card = this.add.rectangle(x, y, 190, 114, color, 0.9)
        .setStrokeStyle(1, 0x8fd5ff)
        .setInteractive({ useHandCursor: true });
      const titleText = this.add.text(x, y - 34, title.toUpperCase(), {
        fontFamily: 'Orbitron', fontSize: '13px', color: '#ffffff'
      }).setOrigin(0.5);
      const descText = this.add.text(x, y - 10, subtitle, {
        fontFamily: 'Orbitron', fontSize: '10px', color: '#e6f4ff',
        align: 'center', wordWrap: { width: 160 }
      }).setOrigin(0.5, 0);
      card.on('pointerover', () => card.setAlpha(1));
      card.on('pointerout', () => card.setAlpha(0.9));
      card.on('pointerdown', onClick);
      elements.push(card, titleText, descText);
    };

    createOption(cx - 220, cy + 2, 'Versus Bot', 'Setup and play against a realtime computer opponent.', 0x2271b3, () => {
      this.openSingleplayerConfigModal();
    });
    createOption(cx, cy + 2, 'Bossfight', 'Fight all-powerful bosses that everyone fears the most in Diceville.', 0x6f5bb5, () => {
      this.activeChallenge = 'bossfight';
      this.activeDailyKey = '';
      this.openBossfightModal();
    });
    createOption(cx + 220, cy + 2, 'Challenges', 'Challenge yourself in dailies or handcrafted battles to earn big rewards.', 0x5d6770, () => this.openChallengesModal());

    const backBtn = this.add.text(cx, cy + 126, '← BACK', {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft,
      backgroundColor: '#173247', padding: { left: 12, right: 12, top: 7, bottom: 7 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    backBtn.on('pointerdown', () => this.openModeSelectModal());
    elements.push(backBtn);

    this.modalContainer = this.add.container(0, 0, elements).setDepth(250);
    this.setModalEsc(() => this.openModeSelectModal());
  }

  private openBossfightModal() {
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const elements: Phaser.GameObjects.GameObject[] = [];
    const progress = getBossfightProgress(this);
    const unlockedLevel = progress.unlockedLevels[this.bossfightMenuBoss];
    this.bossfightMenuLevel = Phaser.Math.Clamp(this.bossfightMenuLevels[this.bossfightMenuBoss], 1, unlockedLevel);
    this.bossfightMenuLevels[this.bossfightMenuBoss] = this.bossfightMenuLevel;
    const reward = getBossfightRewards(this.bossfightMenuLevel);
    const isMaxSelected = this.bossfightMenuLevel >= unlockedLevel;

    elements.push(
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.6).setInteractive(),
      this.add.rectangle(cx, cy, 720, 390, 0x102434, 0.98).setStrokeStyle(2, 0x6f5bb5),
      this.add.text(cx, cy - 158, 'BOSSFIGHT', { fontFamily: 'Orbitron', fontSize: '22px', color: PALETTE.accent }).setOrigin(0.5),
      this.add.text(cx, cy - 130, 'Choose a Mythic boss and highest unlocked level.', { fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.textMuted }).setOrigin(0.5)
    );

    const makeBossButton = (boss: BossfightBossType, x: number) => {
      const selected = this.bossfightMenuBoss === boss;
      const button = this.add.rectangle(x, cy - 76, 160, 82, selected ? 0x2d4e72 : 0x173247, 0.96)
        .setStrokeStyle(2, Phaser.Display.Color.HexStringToColor(BOSSFIGHT_BOSS_METADATA[boss].color).color)
        .setInteractive({ useHandCursor: true });
      const title = this.add.text(x, cy - 94, BOSSFIGHT_BOSS_METADATA[boss].label, { fontFamily: 'Orbitron', fontSize: '16px', color: BOSSFIGHT_BOSS_METADATA[boss].color }).setOrigin(0.5);
      const sub = this.add.text(x, cy - 66, `Unlocked Lv.${progress.unlockedLevels[boss]}`, { fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted }).setOrigin(0.5);
      button.on('pointerdown', () => {
        this.bossfightMenuBoss = boss;
        this.bossfightMenuLevel = Phaser.Math.Clamp(
          this.bossfightMenuLevels[boss],
          1,
          getBossfightHighestUnlockedLevel(this, boss)
        );
        this.bossfightMenuLevels[boss] = this.bossfightMenuLevel;
        saveBossfightMenuState(this.bossfightMenuBoss, this.bossfightMenuLevel, undefined, this.bossfightMenuLevels);
        this.openBossfightModal();
      });
      elements.push(button, title, sub);
    };
    const bossButtonGap = 180;
    const bossButtonStartX = cx - ((BOSSFIGHT_BOSSES.length - 1) * bossButtonGap) / 2;
    BOSSFIGHT_BOSSES.forEach((boss, index) => {
      makeBossButton(boss, bossButtonStartX + index * bossButtonGap);
    });

    const levelText = this.add.text(cx, cy + 18, `${this.bossfightMenuBoss} Lv.${this.bossfightMenuLevel}`, {
      fontFamily: 'Orbitron', fontSize: '28px', color: BOSSFIGHT_BOSS_METADATA[this.bossfightMenuBoss].color
    }).setOrigin(0.5);
    const leftEnabled = this.bossfightMenuLevel > 1;
    const rightEnabled = this.bossfightMenuLevel < unlockedLevel;
    const left = this.add.text(cx - 148, cy + 18, '◀', { fontFamily: 'Orbitron', fontSize: '28px', color: leftEnabled ? PALETTE.accentSoft : '#4d6170' }).setOrigin(0.5).setInteractive({ useHandCursor: leftEnabled });
    const right = this.add.text(cx + 148, cy + 18, '▶', { fontFamily: 'Orbitron', fontSize: '28px', color: rightEnabled ? PALETTE.accentSoft : '#4d6170' }).setOrigin(0.5).setInteractive({ useHandCursor: rightEnabled });
    if (leftEnabled) left.on('pointerdown', () => {
      this.bossfightMenuLevel -= 1;
      this.bossfightMenuLevels[this.bossfightMenuBoss] = this.bossfightMenuLevel;
      saveBossfightMenuState(this.bossfightMenuBoss, this.bossfightMenuLevel, undefined, this.bossfightMenuLevels);
      this.openBossfightModal();
    });
    if (rightEnabled) right.on('pointerdown', () => {
      this.bossfightMenuLevel += 1;
      this.bossfightMenuLevels[this.bossfightMenuBoss] = this.bossfightMenuLevel;
      saveBossfightMenuState(this.bossfightMenuBoss, this.bossfightMenuLevel, undefined, this.bossfightMenuLevels);
      this.openBossfightModal();
    });
    elements.push(levelText, left, right);

    elements.push(
      this.add.text(cx, cy + 64, `Reward: ${formatCompact(reward.tokens)} Dice Tokens + ${formatCompact(reward.chips)} Casino Chips`, { fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.text }).setOrigin(0.5),
      this.add.text(cx, cy + 88, isMaxSelected ? 'Defeat this level to unlock the next level.' : 'Replay unlocked levels for practice; rewards are first-clear only.', {
        fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted
      }).setOrigin(0.5)
    );

    const startBtn = this.add.rectangle(cx, cy + 134, 180, 44, 0x2ecc71, 0.92).setInteractive({ useHandCursor: true });
    const startText = this.add.text(cx, cy + 134, 'START BOSSFIGHT', { fontFamily: 'Orbitron', fontSize: '13px', color: '#071018' }).setOrigin(0.5);
    startBtn.on('pointerdown', () => this.startBossfight(this.bossfightMenuBoss, this.bossfightMenuLevel));
    const back = this.add.text(cx, cy + 178, '← BACK', { fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft, backgroundColor: '#173247', padding: { left: 12, right: 12, top: 7, bottom: 7 } }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    back.on('pointerdown', () => this.openSingleplayerModal());
    elements.push(startBtn, startText, back);

    this.modalContainer = this.add.container(0, 0, elements).setDepth(250);
    this.setModalEsc(() => this.openSingleplayerModal());
  }

  private startBossfight(boss: BossfightBossType, level: number) {
    this.activeChallenge = 'bossfight';
    this.activeDailyKey = '';
    this.bossfightCurrentBoss = boss;
    this.bossfightLevel = Phaser.Math.Clamp(Math.floor(level), 1, getBossfightHighestUnlockedLevel(this, boss));
    this.bossfightMenuBoss = boss;
    this.bossfightMenuLevel = this.bossfightLevel;
    this.bossfightMenuLevels[boss] = this.bossfightLevel;
    saveBossfightMenuState(this.bossfightMenuBoss, this.bossfightMenuLevel, undefined, this.bossfightMenuLevels);
    this.configRandomMode = false;
    this.configDifficulty = 'Nightmare';
    this.configUseLevelling = true;
    this.turnLimit = -1;
    this.enemyDisplayName = `${boss} Lv.${this.bossfightLevel}`;
    this.clearModeModal();
    this.startGame();
  }

  private openChallengesModal() {
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const dateKey = getDailyChallengeKey();
    this.activeDailyKey = dateKey;
    this.dailyHard = isHardDaily(dateKey);
    const makeBtn = (x: number, y: number, label: string, sub: string, onClick: () => void) => {
      const r = this.add.rectangle(x, y, 300, 150, 0x173247, 0.96).setStrokeStyle(2, 0x406987).setInteractive({ useHandCursor: true });
      const t = this.add.text(x, y - 28, label, { fontFamily: 'Orbitron', fontSize: '16px', color: PALETTE.accent }).setOrigin(0.5);
      const d = this.add.text(x, y - 2, sub, { fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted, align: 'center', wordWrap: { width: 268 } }).setOrigin(0.5, 0);
      r.on('pointerdown', onClick);
      return [r, t, d];
    };
    const makeCard = (x: number, id: ChallengeMode) => {
      const config = getChallengeUIConfig(id, this.dailyHard, this.activeDailyKey);
      const reward = `Reward: ${config.rewardLabel}`;
      const status = getChallengeStatusLabel(getChallengeStatus(this, id, this.activeDailyKey));
      return makeBtn(x, cy, config.title, `Status: ${status}\n${config.summary}\n${reward}`, () => this.startChallenge(id));
    };
    const daily = makeCard(cx - 320, 'daily');
    const dopamine = makeCard(cx, 'dopamine');
    const deuc = makeCard(cx + 320, 'deucifer');
    const back = this.add.text(cx, cy + 136, '← BACK', { fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft, backgroundColor: '#173247', padding: { left: 12, right: 12, top: 7, bottom: 7 } }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    back.on('pointerdown', () => this.openSingleplayerModal());
    this.modalContainer = this.add.container(0, 0, [
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.6).setInteractive(),
      this.add.rectangle(cx, cy, 1120, 390, 0x102434, 0.98).setStrokeStyle(2, 0x335770),
      this.add.text(cx, cy - 145, 'CHALLENGES', { fontFamily: 'Orbitron', fontSize: '22px', color: PALETTE.accent }).setOrigin(0.5),
      ...daily, ...dopamine, ...deuc, back
    ]).setDepth(250);
    this.setModalEsc(() => this.openSingleplayerModal());
  }

  private startChallenge(challenge: ChallengeMode) {
    const config = getChallengeStartConfig(challenge, this.dailyHard, this.activeDailyKey);
    this.activeChallenge = challenge;
    if (challenge !== 'daily') this.activeDailyKey = '';
    if (getChallengeStatus(this, challenge, this.activeDailyKey) !== 'completed') {
      setChallengeStatus(this, challenge, 'started', this.activeDailyKey);
    }
    this.configRandomMode = config.randomMode;
    this.configRandomizeLoadoutAndClassUps = config.randomizeLoadoutAndClassUps;
    this.configDifficulty = config.difficulty;
    this.configUseLevelling = true;
    this.turnLimit = config.turnLimit;
    this.clearModeModal();
    this.startGame();
  }

  private openLoginRewardModal() {
    const { reward, claimed, unlockedDay, nextClaimableDay, nextUnlockDay, alreadyClaimedToday, isComplete, isMalformed } = CalendarStore.getProgress(this);
    
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    
    const overlay = this.add.rectangle(cx, cy, width, height, 0x000000, 0.7).setInteractive().setDepth(250);
    const panel = this.add.rectangle(cx, cy, 580, 420, 0x102434, 0.98).setStrokeStyle(2, 0xf4b860).setDepth(251);
    const title = this.add.text(cx, cy - 170, '7-DAY LOGIN REWARDS', { fontFamily: 'Orbitron', fontSize: '20px', color: '#f4b860' }).setOrigin(0.5).setDepth(252);
    
    const rewards = LOGIN_REWARD_DAYS;
    
    const mediumBtnWidth = 140;
    const mediumBtnHeight = 70;
    const gapX = 20;
    const gapY = 15;
    const startX = cx - (mediumBtnWidth * 1.5 + gapX / 2);
    const startY = cy - 80;
    
    for (let i = 0; i < 6; i++) {
      const r = rewards[i];
      const row = Math.floor(i / 3);
      const col = i % 3;
      const x = startX + col * (mediumBtnWidth + gapX);
      const y = startY + row * (mediumBtnHeight + gapY);
      const isClaimed = claimed.has(r.day);
      const isUnlocked = r.day <= unlockedDay;
      const isClaimable = nextClaimableDay === r.day;
      
      const btn = this.add.rectangle(x, y, mediumBtnWidth, mediumBtnHeight, isClaimed ? 0x2c3e50 : r.color, 0.9)
        .setStrokeStyle(2, isClaimed ? 0x7f8c8d : 0xffffff)
        .setDepth(252);
      
      this.add.text(x, y - 18, `DAY ${r.day}`, { fontFamily: 'Orbitron', fontSize: '11px', color: (isClaimed || !isUnlocked) ? '#7f8c8d' : '#ffffff' }).setOrigin(0.5).setDepth(253);
      this.add.text(x, y + 8, r.label, { fontFamily: 'Orbitron', fontSize: '10px', color: (isClaimed || !isUnlocked) ? '#7f8c8d' : '#ffffff', align: 'center' }).setOrigin(0.5).setDepth(253);
      if (isClaimed) this.add.text(x + (mediumBtnWidth / 2) - 12, y - (mediumBtnHeight / 2) + 10, '✓', { fontFamily: 'Orbitron', fontSize: '16px', color: '#7dff9f' }).setOrigin(0.5).setDepth(254);
      
      if (!isClaimed && !isComplete && isClaimable) {
        const claimHitArea = this.add.rectangle(x, y, mediumBtnWidth, mediumBtnHeight, 0x000000, 0.001)
          .setDepth(254)
          .setInteractive({ useHandCursor: true });
        claimHitArea.on('pointerover', () => { if (!isClaimed) btn.setFillStyle(r.color, 1); });
        claimHitArea.on('pointerout', () => { if (!isClaimed) btn.setFillStyle(r.color, 0.9); });
        claimHitArea.on('pointerdown', () => this.claimDailyReward(r.day));
      }
    }
    
    const day7 = rewards[6];
    const day7Width = 300;
    const day7Height = 60;
    const day7X = cx;
    const day7Y = cy + 110;
    const isDay7Claimed = claimed.has(7);
    
    const day7Btn = this.add.rectangle(day7X, day7Y, day7Width, day7Height, isDay7Claimed ? 0x2c3e50 : day7.color, 0.9)
      .setStrokeStyle(2, isDay7Claimed ? 0x7f8c8d : 0xffffff)
      .setDepth(252);
    const day7Text = this.add.text(day7X, day7Y - 8, `DAY 7 - ${day7.label}`, { fontFamily: 'Orbitron', fontSize: '13px', color: isDay7Claimed ? '#7f8c8d' : '#000000' }).setOrigin(0.5).setDepth(253);
    
    if (isDay7Claimed) this.add.text(day7X + (day7Width / 2) - 14, day7Y - (day7Height / 2) + 12, '✓', { fontFamily: 'Orbitron', fontSize: '18px', color: '#7dff9f' }).setOrigin(0.5).setDepth(254);
    if (!isDay7Claimed && !isComplete && nextClaimableDay === 7) {
      const day7HitArea = this.add.rectangle(day7X, day7Y, day7Width, day7Height, 0x000000, 0.001)
        .setDepth(254)
        .setInteractive({ useHandCursor: true });
      day7HitArea.on('pointerover', () => { if (!isDay7Claimed) day7Btn.setFillStyle(day7.color, 1); });
      day7HitArea.on('pointerout', () => { if (!isDay7Claimed) day7Btn.setFillStyle(day7.color, 0.9); });
      day7HitArea.on('pointerdown', () => this.claimDailyReward(7));
    }
    
    const day7Legendary = reward.day7LegendaryTitle ? ` • Day 7: ${reward.day7LegendaryTitle}` : '';
    const statusDetail = nextClaimableDay
      ? `Next claim: Day ${nextClaimableDay}`
      : alreadyClaimedToday
        ? `Next unlock: Day ${nextUnlockDay} tomorrow`
        : `Next unlock: Day ${nextUnlockDay}`;
    const statusText = isComplete 
      ? `🎉 7-DAY CALENDAR COMPLETE!${day7Legendary}` 
      : `${isMalformed ? 'Fixed malformed claim order • ' : ''}Claimed: ${claimed.size}/${LOGIN_REWARD_TOTAL_DAYS} days • ${statusDetail}`;
    const status = this.add.text(cx, cy + 160, statusText, { fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.textMuted }).setOrigin(0.5).setDepth(253);
    
    const closeBtn = this.add.text(cx, cy + 195, 'CLOSE', { fontFamily: 'Orbitron', fontSize: '13px', color: '#ffffff', backgroundColor: '#173247', padding: { left: 12, right: 12, top: 7, bottom: 7 } })
      .setOrigin(0.5).setInteractive({ useHandCursor: true }).setDepth(254);
    closeBtn.on('pointerdown', () => {
      [overlay, panel, title, ...this.children.getAll()].forEach(node => {
        const depth = 'depth' in node && typeof node.depth === 'number' ? node.depth : -1;
        if (depth >= 250 && depth <= 254) node.destroy();
      });
      this.modalContainer = null;
    });
    
    this.modalContainer = this.add.container(0, 0, [overlay, panel, title, day7Btn, day7Text, status, closeBtn]).setDepth(250);
    this.setModalEsc(() => {
      [overlay, panel, title, ...this.children.getAll()].forEach(node => {
        const depth = 'depth' in node && typeof node.depth === 'number' ? node.depth : -1;
        if (depth >= 250 && depth <= 254) node.destroy();
      });
      this.modalContainer = null;
    });
  }
  
  private claimDailyReward(day: number) {
    const result = CalendarStore.claim(this, day);
    if (result.status === 'claimed') {
      AlertManager.toast(this, { type: 'success', message: `Claimed Day ${day}: ${result.message}` });
      this.openLoginRewardModal();
      return;
    }
    result.messages.forEach((message) => AlertManager.toast(this, { type: 'warning', message }));
  }

  private formatDungeonDate(timestamp: number): string {
    return `${getDungeonWindowDayLabel(timestamp)} ${new Date(timestamp).toISOString().slice(5, 10)}`;
  }

  private startDungeonWave(wave: number, options: { resuming?: boolean; ticketPurchase?: boolean; hard?: boolean } = {}) {
    const { launch, failure } = launchDungeonWave(this.dungeon, this, wave, options);
    applyDungeonLaunchState(this, launch);
    if (failure) {
      clearDungeonRun(this);
      rollbackDungeonLaunch(this.dungeon);
      restoreDungeonConfig(this, this.dungeon);
      AlertManager.toast(this, {
        type: 'warning',
        message: failure === 'save'
          ? 'Dungeon run could not be saved. No ticket was spent.'
          : 'Dungeon ticket could not be used. No ticket was spent.'
      });
      this.openDungeonsModal();
      return;
    }
    this.clearModeModal();
    this.startGame();
  }

  private openDungeonsModal() {
    this.clearModeModal();
    const savedRun = getDungeonRun(this);
    const event = getDungeonEventWindowForScene(this);
    const progress = getDungeonProgress(this);
    const hardUnlocked = isDungeonHardUnlocked(progress);
    const selectedHard = savedRun ? savedRun.hard === true : this.dungeonModalHard && hardUnlocked;
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const tickets = Math.max(0, progress.ticketsRemaining);
    const canStart = !savedRun && event.active && tickets > 0;
    const previewKey = savedRun?.eventKey ?? (event.eventKey || new Date(event.nextStartsAt).toISOString().slice(0, 10));
    const previewModifier = this.getRandomModeDisplayName(getDungeonModifier(previewKey));
    const elements: Phaser.GameObjects.GameObject[] = [];
    const subtitle = savedRun
      ? `${savedRun.hard ? 'HARD RUN' : 'RUN'} IN PROGRESS • WAVE ${savedRun.wave}/${getDungeonMaxWaves(savedRun.hard === true)} • RESUME FREE`
      : event.active
        ? `LIMITED EVENT • ${event.label} • ${tickets}/${DUNGEON_DAILY_TICKETS} TICKETS TODAY`
        : `LIMITED EVENT • NEXT WINDOW ${this.formatDungeonDate(event.nextStartsAt)}`;

    const overlay = this.add.rectangle(cx, cy, width, height, 0x000000, 0.68).setInteractive();
    const panel = this.add.rectangle(cx, cy, 900, 560, 0x102434, 0.99)
      .setStrokeStyle(2, 0x9b5f3a)
      .setInteractive();
    elements.push(
      overlay,
      panel,
      this.add.text(cx, cy - 246, 'DUNGEONS', { fontFamily: 'Orbitron', fontSize: '26px', color: '#f4b860' }).setOrigin(0.5),
      this.add.text(cx, cy - 214, subtitle, { fontFamily: 'Orbitron', fontSize: '12px', color: event.active || savedRun ? '#ffd7a3' : PALETTE.textMuted }).setOrigin(0.5),
      this.add.text(cx - 380, cy - 182, 'YOUR LOADOUT', { fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.accentSoft }).setOrigin(0, 0.5)
    );

    const loadout = getDiceDefinitions(this);
    loadout.forEach((definition, index) => {
      const x = cx - 380 + 33 + index * 76;
      elements.push(...this.buildLoadoutDiceCard(definition, x, cy - 116, () => this.openDungeonsModal()));
    });

    elements.push(
      this.add.text(cx - 380, cy - 48, [
        'BATTLE THE DUNGEON KEEPER',
        `Modifier: ${previewModifier} (applies to your dice only)`,
        '5 dice • Class levels enabled • Talents disabled',
        selectedHard
          ? 'HARD: 100 waves, +3 minion classes, 10th-wave debuffs.'
          : 'Survive as many of the 50 waves as you can. Rewards every 5th wave.',
        'Waves 1–9 follow the fixed class curve.',
        'Every 10th wave is a random boss at 50% wave level.',
        'Enemy dice and minions cap at C15. Bosses do not.',
        'One ticket starts a run. A defeat ends the run.'
      ].join('\n'), {
        fontFamily: 'Orbitron',
        fontSize: '11px',
        color: PALETTE.text,
        lineSpacing: 4,
        wordWrap: { width: 400 }
      }).setOrigin(0, 0),
      this.add.rectangle(cx + 245, cy - 96, 330, 176, 0x173247, 0.96).setStrokeStyle(1, 0x406987),
      this.add.text(cx + 96, cy - 172, [
        savedRun ? `RUN: ${savedRun.hard ? 'HARD ' : ''}WAVE ${savedRun.wave}/${getDungeonMaxWaves(savedRun.hard === true)}` : `EVENT: ${event.active ? 'LIVE' : 'CLOSED'}`,
        `TICKETS: ${tickets}/${DUNGEON_DAILY_TICKETS}`,
        `PERSONAL BEST: WAVE ${progress.bestWave}/50`,
        `HARD BEST: WAVE ${progress.bestHardWave}/100${hardUnlocked ? '' : ' (LOCKED)'}`,
        `MODE: ${selectedHard ? 'HARD' : 'NORMAL'}`,
        `MODIFIER: ${previewModifier.toUpperCase()}`,
        'OPPONENT: DUNGEON KEEPER',
        `NEXT EVENT: ${this.formatDungeonDate(event.nextStartsAt)}`,
        'RUN COST: 1 TICKET'
      ].join('\n'), {
        fontFamily: 'Orbitron',
        fontSize: '11px',
        color: PALETTE.text,
        lineSpacing: 5
      }).setOrigin(0, 0),
      this.add.rectangle(cx + 245, cy + 76, 330, 168, 0x173247, 0.96).setStrokeStyle(1, 0x406987),
      this.add.text(cx + 96, cy + 2, [
        'STAGE REWARD PREVIEW',
        ...getDungeonRewardWaves(selectedHard).map((wave) => `W${wave}: ${getDungeonRewardText(this, getDungeonStageReward(previewKey, wave, selectedHard), previewKey)}`)
      ].join('\n'), {
        fontFamily: 'Orbitron',
        fontSize: '9px',
        color: PALETTE.textMuted,
        lineSpacing: 2,
        wordWrap: { width: 300 }
      }).setOrigin(0, 0)
    );

    if (selectedHard) {
      const scheduleButton = this.add.rectangle(cx - 230, cy + 120, 300, 30, 0x173247, 0.95)
        .setStrokeStyle(1, 0xff8a3d)
        .setInteractive({ useHandCursor: true });
      const scheduleLabel = this.add.text(cx - 230, cy + 120, 'VIEW HARD DEBUFF SCHEDULE', {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: '#ffd7a3'
      }).setOrigin(0.5);
      scheduleButton.on('pointerover', () => scheduleButton.setFillStyle(0x23465f, 1));
      scheduleButton.on('pointerout', () => scheduleButton.setFillStyle(0x173247, 0.95));
      scheduleButton.on('pointerdown', () => this.openDungeonDebuffScheduleModal(previewKey));
      elements.push(scheduleButton, scheduleLabel);
    }

    const modeLabel = this.add.text(cx - 380, cy + 185, 'MODE', {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: PALETTE.accentSoft
    }).setOrigin(0, 0.5);
    const normalModeBtn = this.add.rectangle(cx - 280, cy + 185, 120, 34, selectedHard ? 0x173247 : 0x2ecc71, 0.95)
      .setStrokeStyle(1, selectedHard ? 0x406987 : 0xffffff);
    const normalModeLabel = this.add.text(cx - 280, cy + 185, 'NORMAL', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: selectedHard ? PALETTE.text : '#071018'
    }).setOrigin(0.5);
    const hardModeBtn = this.add.rectangle(cx - 140, cy + 185, 120, 34, selectedHard ? 0xff8a3d : 0x173247, 0.95)
      .setStrokeStyle(1, selectedHard ? 0xffffff : 0x406987);
    const hardModeLabel = this.add.text(cx - 140, cy + 185, 'HARD', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: selectedHard ? '#071018' : hardUnlocked ? PALETTE.text : PALETTE.textMuted
    }).setOrigin(0.5);
    const modeHint = this.add.text(cx - 380, cy + 208, savedRun
      ? 'Finish or quit the run before changing mode.'
      : hardUnlocked
        ? 'HARD: 100 waves, double payout, debuffs every 10th wave.'
        : 'Clear wave 50 in NORMAL to unlock HARD.', {
      fontFamily: 'Orbitron',
      fontSize: '9px',
      color: PALETTE.textMuted
    }).setOrigin(0, 0.5);
    if (!savedRun) {
      normalModeBtn.setInteractive({ useHandCursor: true });
      normalModeBtn.on('pointerdown', () => { this.dungeonModalHard = false; this.openDungeonsModal(); });
      if (hardUnlocked) {
        hardModeBtn.setInteractive({ useHandCursor: true });
        hardModeBtn.on('pointerdown', () => { this.dungeonModalHard = true; this.openDungeonsModal(); });
      }
    }
    elements.push(modeLabel, normalModeBtn, normalModeLabel, hardModeBtn, hardModeLabel, modeHint);

    const startEnabled = Boolean(savedRun) || canStart;
    const startButton = this.add.rectangle(cx + 245, cy + 230, 280, 46, startEnabled ? 0x2ecc71 : 0x3e4f5c, 0.95)
      .setStrokeStyle(2, startEnabled ? 0xffffff : 0x8ea1b2);
    const startLabel = this.add.text(cx + 245, cy + 230, savedRun
      ? `RESUME ${savedRun.hard ? 'HARD ' : ''}WAVE ${savedRun.wave}`
      : !event.active
        ? 'EVENT CLOSED'
        : tickets > 0
          ? selectedHard ? 'ENTER HARD DUNGEONS' : 'ENTER DUNGEONS'
          : 'NO TICKETS LEFT', {
      fontFamily: 'Orbitron',
      fontSize: '14px',
      color: startEnabled ? '#071018' : '#c8d2da'
    }).setOrigin(0.5);
    if (startEnabled) {
      startButton.setInteractive({ useHandCursor: true });
      startButton.on('pointerover', () => startButton.setAlpha(1));
      startButton.on('pointerout', () => startButton.setAlpha(0.95));
      startButton.on('pointerdown', () => {
        const activeRun = getDungeonRun(this);
        if (activeRun) {
          this.dungeon.hydrateRun({
            configSnapshot: activeRun.config,
            eventKey: activeRun.eventKey,
            sessionSeed: normalizeDungeonSessionSeed(activeRun.sessionSeed),
            wave: activeRun.wave,
            carryover: activeRun.carryover,
            loadoutSnapshot: activeRun.loadout ?? null,
            hard: activeRun.hard === true
          });
          this.dungeonModalHard = this.dungeon.state.hard;
          this.startDungeonWave(activeRun.wave, { resuming: true, hard: this.dungeon.state.hard });
          return;
        }
        const latestEvent = getDungeonEventWindowForScene(this);
        if (!latestEvent.active) {
          AlertManager.toast(this, { type: 'warning', message: 'The Dungeon event has closed.' });
          this.openDungeonsModal();
          return;
        }
        if (!this.dungeon.state.configSnapshot) {
          this.dungeon.setConfigSnapshot({
            randomMode: this.configRandomMode,
            randomizeLoadout: this.configRandomizeLoadoutAndClassUps,
            useLevelling: this.configUseLevelling
          });
        }
        this.dungeon.hydrateRun({ eventKey: latestEvent.eventKey, sessionSeed: createDungeonSessionSeed() });
        this.dungeonModalHard = selectedHard;
        this.startDungeonWave(1, { ticketPurchase: true, hard: selectedHard });
      });
    }

    const back = this.add.text(cx - 330, cy + 230, '← BACK', {
      fontFamily: 'Orbitron',
      fontSize: '13px',
      color: PALETTE.accentSoft,
      backgroundColor: '#173247',
      padding: { left: 12, right: 12, top: 7, bottom: 7 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    back.on('pointerdown', () => this.clearModeModal());
    elements.push(startButton, startLabel, back);

    overlay.on('pointerdown', () => this.clearModeModal());
    this.modalContainer = this.add.container(0, 0, elements).setDepth(250);
    this.setModalEsc(() => this.clearModeModal());
  }

  private openDungeonDebuffScheduleModal(eventKey: string) {
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const entries = getDungeonDebuffSchedule({
      eventKey,
      hard: true
    });
    const overlay = this.add.rectangle(cx, cy, width, height, 0x000000, 0.68).setInteractive();
    const panel = this.add.rectangle(cx, cy, 620, 460, 0x102434, 0.99)
      .setStrokeStyle(2, 0x9b5f3a)
      .setInteractive();
    const elements: Phaser.GameObjects.GameObject[] = [
      overlay,
      panel,
      this.add.text(cx, cy - 204, 'HARD DEBUFF SCHEDULE', {
        fontFamily: 'Orbitron', fontSize: '20px', color: '#ff8a3d'
      }).setOrigin(0.5),
      this.add.text(cx, cy - 174, 'A new debuff is rolled at every tenth wave and persists for the rest of the run.', {
        fontFamily: 'Orbitron', fontSize: '10px', color: PALETTE.text
      }).setOrigin(0.5),
      this.add.text(cx, cy - 156, 'Minion debuffs apply every wave; boss debuffs apply to the tenth-wave boss.', {
        fontFamily: 'Orbitron', fontSize: '10px', color: PALETTE.text
      }).setOrigin(0.5),
      this.add.text(cx, cy - 138, 'Same-type debuffs stack additively, up to 3.', {
        fontFamily: 'Orbitron', fontSize: '10px', color: PALETTE.textMuted
      }).setOrigin(0.5)
    ];
    entries.forEach((entry, index) => {
      const y = cy - 112 + index * 28;
      const suffix = entry.capped ? ' (MAX)' : entry.stacks > 1 ? ` (×${entry.stacks})` : '';
      elements.push(
        this.add.text(cx - 260, y, `WAVE ${entry.wave}`, {
          fontFamily: 'Orbitron', fontSize: '10px', color: '#f4b860'
        }).setOrigin(0, 0.5),
        this.add.text(cx - 185, y, `${describeDungeonDebuff(entry.debuff)}${suffix}`, {
          fontFamily: 'Orbitron',
          fontSize: '10px',
          color: entry.debuff.target === 'boss' ? '#d8a7ff' : PALETTE.text,
          wordWrap: { width: 430 }
        }).setOrigin(0, 0.5)
      );
    });
    const close = this.add.text(cx, cy + 202, 'CLOSE', {
      fontFamily: 'Orbitron', fontSize: '13px', color: '#ffffff',
      backgroundColor: '#173247', padding: { left: 12, right: 12, top: 7, bottom: 7 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    close.on('pointerdown', () => this.openDungeonsModal());
    elements.push(close);
    overlay.on('pointerdown', () => this.openDungeonsModal());
    this.modalContainer = this.add.container(0, 0, elements).setDepth(250);
    this.setModalEsc(() => this.openDungeonsModal());
  }

  private openSingleplayerConfigModal() {
    this.activeChallenge = null;
    this.turnLimit = this.configTurnCount;
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const elements: Phaser.GameObjects.GameObject[] = [];

    const randomizeClassLabel = this.add.text(cx - 265, cy + 112, 'Randomise Loadout / Class UP', {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.textMuted
    }).setOrigin(0, 0.5);

    elements.push(
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.6).setInteractive(),
      this.add.rectangle(cx, cy, 640, 480, 0x102434, 0.98).setStrokeStyle(2, 0x335770),
      this.add.text(cx, cy - 200, 'SINGLEPLAYER', {
        fontFamily: 'Orbitron', fontSize: '22px', color: PALETTE.accent
      }).setOrigin(0.5),
      this.add.text(cx - 265, cy - 120, 'Difficulty', {
        fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.textMuted
      }).setOrigin(0, 0.5),
      this.add.text(cx - 265, cy - 62, 'Use Levelling', {
        fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.textMuted
      }).setOrigin(0, 0.5),
      this.add.text(cx - 265, cy - 4, 'Turn Count', {
        fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.textMuted
      }).setOrigin(0, 0.5),
      this.add.text(cx - 265, cy + 54, 'Random Mode', {
        fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.textMuted
      }).setOrigin(0, 0.5),
      randomizeClassLabel
    );

    const rowContainer = this.add.container(0, 0);
    elements.push(rowContainer);

    const difficultyMeta: { label: string; value: BotDifficulty; reward: string }[] = [
      { label: 'BABY', value: 'Baby', reward: '+500T / +20C' },
      { label: 'EASY', value: 'Easy', reward: '+1000T / +40C' },
      { label: 'MEDIUM', value: 'Medium', reward: '+2000T / +60C' },
      { label: 'HARD', value: 'Hard', reward: '+5000T / +80C' },
      { label: 'NIGHTMARE', value: 'Nightmare', reward: '+10000T / +100C' }
    ];
    const rewardHint = this.add.text(cx + 72, cy - 156, '', {
      fontFamily: 'Orbitron', fontSize: '10px', color: '#f4cf8a', align: 'center', wordWrap: { width: 520 }
    }).setOrigin(0.5);
    elements.push(rewardHint);
    const refreshDifficultyHint = () => {
      const selected = difficultyMeta.find((item) => item.value === this.configDifficulty) ?? difficultyMeta[0];
      const claimed = this.singleplayer.hasClaimedBotFirstWin(this, selected.value);
      const firstWinStatus = claimed
        ? 'CLAIMED'
        : this.singleplayer.isFirstWinEligible()
          ? 'UNCLAIMED'
          : 'NOT AVAILABLE';
      rewardHint.setText(`Selected: ${selected.label}  •  First-win reward ${selected.reward} (${firstWinStatus})`);
    };

    this.makeSelectRow(
      difficultyMeta.map((item) => ({ label: item.label, value: item.value })),
      () => this.configDifficulty, (v) => {
        this.configDifficulty = v;
        refreshDifficultyHint();
      },
      cx + 72, cy - 120, rowContainer
    );
    refreshDifficultyHint();
    this.makeSelectRow(
      [{ label: 'ON', value: true }, { label: 'OFF', value: false }],
      () => this.configUseLevelling, (v) => { this.configUseLevelling = v; },
      cx - 12, cy - 62, rowContainer
    );
    this.makeSelectRow(
      [{ label: '3', value: 3 }, { label: '5', value: 5 }, { label: '7', value: 7 }, { label: '10', value: 10 }, { label: '∞', value: -1 }],
      () => this.configTurnCount, (v) => { this.configTurnCount = v; },
      cx + 84, cy - 4, rowContainer
    );
    this.makeSelectRow(
      [{ label: 'ON', value: true }, { label: 'OFF', value: false }],
      () => this.configRandomMode, (v) => { this.configRandomMode = v; refreshDifficultyHint(); },
      cx - 12, cy + 54, rowContainer
    );
    this.makeSelectRow(
      [{ label: 'ON', value: true }, { label: 'OFF', value: false }],
      () => this.configRandomizeLoadoutAndClassUps, (v) => { this.configRandomizeLoadoutAndClassUps = v; refreshDifficultyHint(); },
      cx + 96, cy + 112, rowContainer
    );

    const noteText = this.add.text(cx, cy + 160, 'Difficulty sets bot class range, loadout, and placement.\nRandomise Loadout/Class UP rerolls both sides; Random Mode adds a random game modifier.', {
      fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted, align: 'center', lineSpacing: 3, wordWrap: { width: 570 }
    }).setOrigin(0.5);
    elements.push(noteText);

    const backButton = this.add.rectangle(cx - 90, cy + 208, 150, 38, 0x173247, 0.95)
      .setStrokeStyle(1, 0x406987).setInteractive({ useHandCursor: true });
    const backLabel = this.add.text(cx - 90, cy + 208, '← BACK', {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft
    }).setOrigin(0.5);
    backButton.on('pointerover', () => backButton.setFillStyle(0x233d52, 0.95));
    backButton.on('pointerout', () => backButton.setFillStyle(0x173247, 0.95));
    backButton.on('pointerdown', () => this.openSingleplayerModal());
    elements.push(backButton, backLabel);

    const startButton = this.add.rectangle(cx + 90, cy + 208, 150, 38, 0x2ecc71, 0.95)
      .setStrokeStyle(1, 0xffffff).setInteractive({ useHandCursor: true });
    const startLabel = this.add.text(cx + 90, cy + 208, 'START →', {
      fontFamily: 'Orbitron', fontSize: '13px', color: '#000000'
    }).setOrigin(0.5);
    startButton.on('pointerover', () => startButton.setFillStyle(0x45d98a, 1));
    startButton.on('pointerout', () => startButton.setFillStyle(0x2ecc71, 0.95));
    startButton.on('pointerdown', () => {
      this.activeChallenge = null;
      this.activeDailyKey = '';
      this.turnLimit = this.configTurnCount;
      this.clearModeModal();
      this.startGame();
    });
    elements.push(startButton, startLabel);

    this.modalContainer = this.add.container(0, 0, elements).setDepth(250);
    this.setModalEsc(() => this.openSingleplayerModal());
  }

  private openMultiplayerModal() {
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const elements: Phaser.GameObjects.GameObject[] = [];

    elements.push(
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.6).setInteractive(),
      this.add.rectangle(cx, cy, 660, 320, 0x102434, 0.98).setStrokeStyle(2, 0x335770),
      this.add.text(cx, cy - 128, 'MULTIPLAYER SESSIONS', {
        fontFamily: 'Orbitron', fontSize: '22px', color: PALETTE.accent
      }).setOrigin(0.5),
      this.add.text(cx, cy - 92, 'Join a friend by code, or create a lobby with configurable rules.', {
        fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted
      }).setOrigin(0.5)
    );

    const makeSessionCard = (x: number, title: string, subtitle: string, color: number, onClick: () => void) => {
      const card = this.add.rectangle(x, cy + 12, 220, 122, color, 0.94)
        .setStrokeStyle(2, 0x8fd5ff)
        .setInteractive({ useHandCursor: true });
      const titleText = this.add.text(x, cy - 22, title, {
        fontFamily: 'Orbitron', fontSize: '17px', color: '#ffffff'
      }).setOrigin(0.5);
      const subText = this.add.text(x, cy + 10, subtitle, {
        fontFamily: 'Orbitron', fontSize: '10px', color: '#e6f4ff', align: 'center', wordWrap: { width: 190 }
      }).setOrigin(0.5, 0);
      card.on('pointerover', () => card.setAlpha(1));
      card.on('pointerout', () => card.setAlpha(0.94));
      card.on('pointerdown', onClick);
      elements.push(card, titleText, subText);
    };

    makeSessionCard(cx - 140, 'JOIN', 'Enter a 6-digit lobby code from a friend.', 0x2d6f99, () => this.openMultiplayerJoinModal());
    makeSessionCard(cx + 140, 'CREATE', 'Configure a friend lobby and share your generated code.', 0x2d9968, () => this.openMultiplayerCreateModal());

    const backButton = this.add.rectangle(cx, cy + 128, 150, 38, 0x173247, 0.95)
      .setStrokeStyle(1, 0x406987).setInteractive({ useHandCursor: true });
    const backLabel = this.add.text(cx, cy + 128, '← BACK', {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft
    }).setOrigin(0.5);
    backButton.on('pointerover', () => backButton.setFillStyle(0x233d52, 0.95));
    backButton.on('pointerout', () => backButton.setFillStyle(0x173247, 0.95));
    backButton.on('pointerdown', () => this.openModeSelectModal());
    elements.push(backButton, backLabel);

    this.modalContainer = this.add.container(0, 0, elements).setDepth(250);
    this.setModalEsc(() => this.openModeSelectModal());
  }

  private openMultiplayerJoinModal() {
    const throttle = this.multiplayer.canAttemptLobbyJoin();
    if (!throttle.allowed) {
      AlertManager.toast(this, {
        type: 'warning',
        message: `Too many invalid lobby codes. Try again in ${Math.ceil(throttle.remainingMs / 1000)}s.`
      });
      return;
    }
    const rawCode = window.prompt('Enter 6-digit lobby code', '');
    if (rawCode === null) return;
    const lobbyCode = normalizeLobbyCode(rawCode);
    if (!lobbyCode) {
      this.multiplayer.registerFailedLobbyJoin();
      AlertManager.toast(this, { type: 'warning', message: 'Enter a valid 6-character lobby code.' });
      return;
    }
    void this.queueArenaMultiplayer({ mode: 'multiplayer', lobbyAction: 'join', lobbyCode });
  }

  private openMultiplayerCreateModal() {
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const elements: Phaser.GameObjects.GameObject[] = [];

    elements.push(
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.6).setInteractive(),
      this.add.rectangle(cx, cy, 660, 430, 0x102434, 0.98).setStrokeStyle(2, 0x335770),
      this.add.text(cx, cy - 190, 'CREATE LOBBY', {
        fontFamily: 'Orbitron', fontSize: '22px', color: PALETTE.accent
      }).setOrigin(0.5),
      this.add.text(cx - 265, cy - 120, 'Turn Count', {
        fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.textMuted
      }).setOrigin(0, 0.5),
      this.add.text(cx - 265, cy - 60, 'Random Mode', {
        fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.textMuted
      }).setOrigin(0, 0.5),
      this.add.text(cx - 265, cy + 0, 'Randomise Loadout / Class UP', {
        fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.textMuted
      }).setOrigin(0, 0.5)
    );

    const rowContainer = this.add.container(0, 0);
    elements.push(rowContainer);
    this.makeSelectRow(
      [{ label: '3', value: 3 }, { label: '5', value: 5 }, { label: '7', value: 7 }, { label: '10', value: 10 }, { label: '∞', value: -1 }],
      () => this.configTurnCount, (v) => { this.configTurnCount = v; },
      cx + 84, cy - 120, rowContainer
    );
    this.makeSelectRow(
      [{ label: 'ON', value: true }, { label: 'OFF', value: false }],
      () => this.configRandomMode, (v) => { this.configRandomMode = v; },
      cx - 12, cy - 60, rowContainer
    );
    this.makeSelectRow(
      [{ label: 'ON', value: true }, { label: 'OFF', value: false }],
      () => this.configRandomizeLoadoutAndClassUps, (v) => { this.configRandomizeLoadoutAndClassUps = v; },
      cx + 96, cy + 0, rowContainer
    );

    const noteText = this.add.text(cx, cy + 58, 'Lobby configuration takes into account on both clients.\nRandomise Loadout/Class UP rerolls both sides; Random Mode adds a random game modifier.', {
      fontFamily: 'Orbitron', fontSize: '11px', color: PALETTE.textMuted, align: 'center', lineSpacing: 3
    }).setOrigin(0.5);
    elements.push(noteText);

    const backButton = this.add.rectangle(cx - 90, cy + 183, 150, 38, 0x173247, 0.95)
      .setStrokeStyle(1, 0x406987).setInteractive({ useHandCursor: true });
    const backLabel = this.add.text(cx - 90, cy + 183, '← BACK', {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft
    }).setOrigin(0.5);
    backButton.on('pointerover', () => backButton.setFillStyle(0x233d52, 0.95));
    backButton.on('pointerout', () => backButton.setFillStyle(0x173247, 0.95));
    backButton.on('pointerdown', () => this.openMultiplayerModal());
    elements.push(backButton, backLabel);

    const createButton = this.add.rectangle(cx + 90, cy + 183, 150, 38, 0x2ecc71, 0.95)
      .setStrokeStyle(1, 0xffffff).setInteractive({ useHandCursor: true });
    const createLabel = this.add.text(cx + 90, cy + 183, 'CREATE →', {
      fontFamily: 'Orbitron', fontSize: '13px', color: '#000000'
    }).setOrigin(0.5);
    createButton.on('pointerover', () => createButton.setFillStyle(0x45d98a, 1));
    createButton.on('pointerout', () => createButton.setFillStyle(0x2ecc71, 0.95));
    createButton.on('pointerdown', () => {
      if (!this.multiplayer.configured) {
        AlertManager.toast(this, { type: 'warning', message: this.multiplayer.status.message });
        return;
      }
      this.openMultiplayerLobbyWaitModal();
      void this.queueArenaMultiplayer({ mode: 'multiplayer', lobbyAction: 'create' });
    });
    elements.push(createButton, createLabel);

    this.modalContainer = this.add.container(0, 0, elements).setDepth(250);
    this.setModalEsc(() => this.openMultiplayerModal());
  }

  private openMultiplayerLobbyWaitModal(lobbyCode = '') {
    this.clearModeModal();
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const codeText = this.add.text(cx, cy - 50, lobbyCode || 'CREATING...', {
      fontFamily: 'Orbitron', fontSize: '44px', color: '#f4b860'
    }).setOrigin(0.5);
    this.multiplayerLobbyCodeText = codeText;
    const leaveBtn = this.add.text(cx, cy + 116, 'LEAVE LOBBY', {
      fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft,
      backgroundColor: '#173247', padding: { left: 16, right: 16, top: 7, bottom: 7 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    leaveBtn.on('pointerdown', () => {
      this.multiplayer.leaveSession();
      this.openMultiplayerModal();
    });
    this.modalContainer = this.add.container(0, 0, [
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.6).setInteractive(),
      this.add.rectangle(cx, cy, 620, 330, 0x102434, 0.98).setStrokeStyle(2, 0x335770),
      this.add.text(cx, cy - 120, 'LOBBY READY', { fontFamily: 'Orbitron', fontSize: '22px', color: PALETTE.accent }).setOrigin(0.5),
      codeText,
      this.add.text(cx, cy + 12, 'Share this server-generated code with your friend.\nWaiting for Rivalis to match the lobby...', {
        fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.textMuted, align: 'center'
      }).setOrigin(0.5),
      leaveBtn
    ]).setDepth(250);
    this.setModalEsc(() => {
      this.multiplayer.leaveSession();
      this.openMultiplayerModal();
    });
  }

  private updateMultiplayerLobbyCode(lobbyCode: string) {
    this.multiplayer.updateLobbyCode(lobbyCode);
    if (this.multiplayerLobbyCodeText?.active) {
      this.multiplayerLobbyCodeText.setText(lobbyCode);
    }
  }

  private async queueArenaMultiplayer(options: { mode: 'matchmaking' | 'multiplayer'; lobbyAction?: 'create' | 'join'; lobbyCode?: string }): Promise<void> {
    const profile = ProfileStore.get(this);
    this.playerDisplayName = profile.username || 'Player';
    this.enemyDisplayName = options.mode === 'matchmaking' ? 'Rivalis Opponent' : 'Friend';
    this.turnLimit = options.mode === 'matchmaking' ? 10 : this.configTurnCount;
    this.activeChallenge = null;
    this.activeDailyKey = '';
    const loadout = getDiceDefinitions(this).map((definition) => ({
      typeId: definition.typeId,
      classLevel: 1,
      talentIndex: null
    }));
    if (!this.multiplayer.configured) {
      AlertManager.toast(this, { type: 'warning', message: this.multiplayer.status.message });
      return;
    }
    const useLobbyRandomisers = options.mode === 'multiplayer';
    const request = {
      mode: options.mode,
      ...(options.mode === 'multiplayer'
        ? options.lobbyAction === 'join' && options.lobbyCode
          ? { lobbyAction: 'join' as const, lobbyCode: options.lobbyCode }
          : { lobbyAction: 'create' as const }
        : {}),
      ruleset: 'classic' as const,
      trophies: profile.trophies,
      rules: {
        useLevelling: useLobbyRandomisers && this.configRandomizeLoadoutAndClassUps,
        turnLimit: this.turnLimit,
        randomMode: useLobbyRandomisers && this.configRandomMode,
        randomizeLoadout: useLobbyRandomisers && this.configRandomizeLoadoutAndClassUps
      },
      loadout
    };
    try {
      const status = await this.multiplayer.queue(request, this.playerDisplayName, (next) => {
        AlertManager.toast(this, {
          type: next.state === 'failed' || next.state === 'disabled' ? 'warning' : 'success',
          message: next.message
        });
        if (next.state === 'lobby' && next.lobbyCode) {
          this.updateMultiplayerLobbyCode(next.lobbyCode);
        }
        if (next.state === 'failed' || next.state === 'disabled') {
          this.closeMultiplayerLobbyWaitOnFailure(options);
        }
      });
      if (status.state === 'failed' || status.state === 'disabled') {
        this.closeMultiplayerLobbyWaitOnFailure(options);
      }
    } catch (error) {
      this.closeMultiplayerLobbyWaitOnFailure(options);
      AlertManager.toast(this, {
        type: 'warning',
        message: error instanceof Error ? error.message : 'Unable to create the multiplayer lobby.'
      });
    }
  }

  private closeMultiplayerLobbyWaitOnFailure(options: { mode: 'matchmaking' | 'multiplayer'; lobbyAction?: 'create' | 'join' }) {
    if (options.mode !== 'multiplayer' || options.lobbyAction !== 'create') return;
    if (!this.multiplayerLobbyCodeText?.active) return;
    this.openMultiplayerCreateModal();
  }

  private makeSelectRow<T extends string | number | boolean>(
    options: { label: string; value: T }[],
    getter: () => T,
    setter: (v: T) => void,
    cx: number,
    cy: number,
    container: Phaser.GameObjects.Container
  ): Phaser.GameObjects.Container {
    const rowGroup = this.add.container(0, 0);
    container.add(rowGroup);
    if (options.length === 0) return rowGroup;
    const availableWidth = Math.max(280, this.scale.width - 120);
    const gap = options.length > 4 ? 6 : 8;
    const idealBtnW = options.length > 4 ? 82 : 72;
    const btnW = Math.max(56, Math.min(idealBtnW, Math.floor((availableWidth - (options.length - 1) * gap) / options.length)));
    const totalW = options.length * btnW + (options.length - 1) * gap;
    const startX = cx - totalW / 2 + btnW / 2;

    const buttons: { rect: Phaser.GameObjects.Rectangle; text: Phaser.GameObjects.Text; value: T }[] = [];

    const refresh = () => {
      const selected = getter();
      buttons.forEach(({ rect, text, value }) => {
        const active = value === selected;
        rect.setFillStyle(active ? 0xf4b860 : 0x173247, active ? 1 : 0.85);
        rect.setStrokeStyle(1, active ? 0xf4b860 : 0x3f627c);
        text.setColor(active ? '#0b1520' : '#99b2c3');
      });
    };

    options.forEach((opt, i) => {
      const x = startX + i * (btnW + gap);
      const rect = this.add.rectangle(x, cy, btnW, 28, 0x173247, 0.85)
        .setStrokeStyle(1, 0x3f627c).setInteractive({ useHandCursor: true });
      const text = this.add.text(x, cy, opt.label, {
        fontFamily: 'Orbitron', fontSize: btnW <= 60 ? '10px' : '12px', color: '#99b2c3'
      }).setOrigin(0.5);
      rect.on('pointerdown', () => { setter(opt.value); refresh(); });
      rect.on('pointerover', () => { if (getter() !== opt.value) rect.setFillStyle(0x233d52, 0.9); });
      rect.on('pointerout', () => refresh());
      buttons.push({ rect, text, value: opt.value });
      rowGroup.add([rect, text]);
    });

    refresh();
    return rowGroup;
  }

  // ── GAME START ───────────────────────────────────────────────────────────────

private getRandomModeDisplayName(modifier: RandomModeModifier): string {
    return isDiceCardGamemode(modifier) ? getDiceCardModeDisplayName() : modifier;
  }




  private handleMultiplayerMatch(setup: ArenaMultiplayerMatchSetup) {
    if (!this.sys.isActive() || this.gamePhase.stage !== 'lobby') return;
    this.clearModeModal();
    this.playerDisplayName = setup.playerName || this.playerDisplayName;
    this.enemyDisplayName = setup.opponentName || 'Opponent';
    this.turnLimit = setup.rules.turnLimit;
    this.activeChallenge = null;
    this.activeDailyKey = '';
    AlertManager.toast(this, { type: 'success', message: `Matched with ${this.enemyDisplayName}.` });
    this.startGame(setup);
  }

  private startGame(multiplayerMatch: ArenaMultiplayerMatchSetup | null = this.multiplayerMatch) {
    if (this.handingOffToBattle) return;
    const setup: BattleSetup = buildBattleSetup({
      multiplayerMatch,
      turnLimit: this.turnLimit,
      challenge: this.activeChallenge,
      dailyKey: this.activeDailyKey,
      dailyHard: this.dailyHard,
      enemyDisplayName: this.enemyDisplayName,
      playerDisplayName: this.playerDisplayName,
      bossfightBoss: this.bossfightCurrentBoss,
      bossfightLevel: this.bossfightLevel,
      dungeon: this.dungeon.clone(),
      config: {
        difficulty: this.configDifficulty,
        useLevelling: this.configUseLevelling,
        randomMode: this.configRandomMode,
        randomizeLoadoutAndClassUps: this.configRandomizeLoadoutAndClassUps,
        turnCount: this.configTurnCount
      },
      handoff: true
    });
    this.handingOffToBattle = true;
    this.scene.launch(SCENE_KEYS.Battle, setup);
    this.cameras.main.fadeOut(320, 8, 16, 24);
  }
}
