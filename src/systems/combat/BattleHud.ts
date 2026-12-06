import type Phaser from 'phaser';
import { formatCompact } from '../../utils/FormatManager';
import type { DiceSkillType } from '../../types/game';

export const DICE_PREVIEW_ROW_LIMIT = 20;
export const DICE_PREVIEW_ROW_HEIGHT = 16;

export function formatSiphonHealLine(dieName: string, health: number): string {
  const amount = Number.isFinite(health) ? Math.max(0, Math.floor(health)) : 0;
  return `${dieName} gains ${formatCompact(amount)} health!`;
}

export function formatCombatSkillTypeLabel(skillType: DiceSkillType): string {
  return skillType.replace(/([a-z])([A-Z])/g, '$1 $2');
}

export function formatCombatSkillLabel(sourceName: string, skillType: DiceSkillType): string {
  return `${sourceName} (${formatCombatSkillTypeLabel(skillType)})`;
}

export function formatActiveSkillActionLabel(ownerName: string, dieName: string, skillTitle: string | undefined, details: string): string {
  return `${ownerName} ${dieName} uses ${skillTitle?.trim() || 'active skill'}${details}!`;
}

export function formatCombatHealingActionLabel(
  skillType: DiceSkillType | undefined,
  targetName: string,
  selfTarget = false
): string {
  const targetLabel = selfTarget ? 'itself' : targetName;
  return skillType
    ? `${formatCombatSkillTypeLabel(skillType)} heals ${targetLabel}`
    : `Heals ${targetLabel}`;
}

export function formatCriticalSuffix(critical: boolean | undefined): string {
  return critical ? ' (CRITICAL)' : '';
}

export function formatCombatAmount(amount: number, critical: boolean | undefined, resource?: string): string {
  const label = resource?.trim();
  return label
    ? `${formatCompact(amount)} ${label}${formatCriticalSuffix(critical)}`
    : `${formatCompact(amount)}${formatCriticalSuffix(critical)}`;
}

export function formatShieldAbsorption(absorbed: number | undefined): string {
  return (absorbed ?? 0) > 0 ? ` (${formatCompact(absorbed!)} absorbed by shield)` : '';
}

export function formatDamageAmount(hit: { dealt: number; critical?: boolean }, critical = hit.critical): string {
  return formatCombatAmount(hit.dealt, critical);
}

export function formatDamageFeedback(hit: { dealt: number; absorbed?: number; critical?: boolean }, critical = hit.critical): string {
  return `${formatDamageAmount(hit, critical)} damage${formatShieldAbsorption(hit.absorbed)}`;
}

export function formatHealingActionDetail(
  skillType: DiceSkillType | undefined,
  targetName: string,
  selfTarget: boolean,
  amount: number,
  critical: boolean | undefined
): string {
  const action = formatCombatHealingActionLabel(skillType, targetName, selfTarget);
  return `${action} for ${formatCombatAmount(amount, critical, 'health')}!`;
}

export function formatBasicHealActionLabel(
  ownerName: string,
  dieName: string,
  targetLabel: string,
  amount: number,
  critical: boolean | undefined,
  projectileFeedback = '',
  details = ''
): string {
  return `${ownerName} ${dieName} heals ${targetLabel}${projectileFeedback} for ${formatCombatAmount(amount, critical, 'health')}${details}!`;
}

export function formatRicochetAggregationLabel(ownerName: string, dieName: string, action: 'attacks' | 'heals', amount: number, critical = false): string {
  const resource = action === 'heals' ? 'healing' : 'damage';
  return `${ownerName} ${dieName} ${action} for ${formatCombatAmount(amount, critical, `total ${resource}`)}`;
}

export function formatTurnWaveLabel(turn: number, turnLimit: number, wave?: number, maxWaves?: number): string {
  const safeTurn = Number.isFinite(turn) ? Math.max(1, Math.floor(turn)) : 1;
  const turnLimitLabel = Number.isFinite(turnLimit) && turnLimit >= 0 ? `/${Math.floor(turnLimit)}` : '';
  const waveLabel = wave !== undefined && Number.isFinite(wave) && maxWaves !== undefined && Number.isFinite(maxWaves)
    ? ` - WAVE ${Math.max(1, Math.floor(wave))}/${Math.max(1, Math.floor(maxWaves))}`
    : '';
  return `TURN ${safeTurn}${turnLimitLabel}${waveLabel}`;
}

export function formatDungeonDrawReady(count: number): string {
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return `${formatCompact(safeCount)} ${safeCount === 1 ? 'DRAW' : 'DRAWS'} READY`;
}

export function formatDungeonCardStatus(cards: number, kills: number, required: number, pendingDraws: number): string {
  const drawStatus = pendingDraws > 0 ? `  •  ${formatDungeonDrawReady(pendingDraws)}` : '';
  return `DUNGEON CARDS ${cards}  •  ${kills}/${required} KILLS${drawStatus}`;
}

export function formatReviveNote(remaining: number | undefined): string {
  if (remaining === undefined || !Number.isFinite(remaining)) return '';
  return `REVIVES ${Math.max(0, Math.floor(remaining))}`;
}

export function formatSkillSubheader(notes: {
  soul?: string;
  revive?: string;
  scope?: string;
  shield?: string;
}): string {
  return [notes.soul, notes.revive, notes.scope, notes.shield].filter(Boolean).join(' • ');
}

export function formatDiceInfoStats(input: {
  title: string;
  currentHealth: number;
  maxHealth: number;
  attack: number;
  range: number;
  footprint: number;
  targetingMode: string;
}): string {
  const footprint = input.footprint > 1 ? ` • ${input.footprint}x${input.footprint}` : '';
  return `${input.title} • HP ${formatCompact(input.currentHealth)}/${formatCompact(input.maxHealth)} • ATK ${formatCompact(input.attack)} • RNG ${input.range}${footprint} • TARGET ${input.targetingMode.toUpperCase()}`;
}

export type CombatLogCriticalKind = 'damage' | 'healing';

export function getCombatLogCriticalKind(entry: string, markerStart: number): CombatLogCriticalKind {
  const safeStart = Math.max(0, Math.min(entry.length, Math.floor(Number(markerStart) || 0)));
  const prefix = entry.slice(0, safeStart);
  const resource = /(damage|health|healing)\s*\(?\s*$/i.exec(prefix);
  if (resource) return resource[1]!.toLowerCase() === 'damage' ? 'damage' : 'healing';
  const contextStart = Math.max(prefix.lastIndexOf(';'), prefix.lastIndexOf('!')) + 1;
  const context = prefix.slice(contextStart);
  return /\bheals?\b|\bhealth\b/i.test(context) ? 'healing' : 'damage';
}

export interface DicePreviewScrollMetrics {
  maxRows: number;
  rowHeight: number;
  viewportHeight: number;
  contentHeight: number;
  maxScroll: number;
  scrollOffset: number;
}

export function formatReverseIndicatorText(reverseLimit: number | undefined, uses = 0): string {
  const safeUses = Number.isFinite(uses) ? Math.max(0, Math.floor(uses)) : 0;
  if (reverseLimit === undefined || !Number.isFinite(reverseLimit) || reverseLimit < 0) return '↔ ∞';
  const limit = Math.max(0, Math.floor(reverseLimit));
  return `↔ ${Math.max(0, limit - safeUses)}/${limit}`;
}

export function resolveReverseIndicatorColor(
  reverseLimit: number | undefined,
  uses = 0,
  cooldownUntilTurn?: number,
  currentTurn = 0
): string {
  if (reverseLimit === undefined || !Number.isFinite(reverseLimit) || reverseLimit < 0) return '#9dffb0';
  const safeUses = Number.isFinite(uses) ? Math.max(0, Math.floor(uses)) : 0;
  return (safeUses >= reverseLimit || (cooldownUntilTurn !== undefined && currentTurn < cooldownUntilTurn))
    ? '#ff6b6b'
    : '#9dffb0';
}

export function getDicePreviewScrollMetrics(
  diceCount: number,
  scrollOffset = 0,
  rowLimit = DICE_PREVIEW_ROW_LIMIT,
  rowHeight = DICE_PREVIEW_ROW_HEIGHT
): DicePreviewScrollMetrics {
  const count = Number.isFinite(diceCount) ? Math.max(0, Math.floor(diceCount)) : 0;
  const rows = Number.isFinite(rowLimit) ? Math.max(1, Math.floor(rowLimit)) : DICE_PREVIEW_ROW_LIMIT;
  const height = Number.isFinite(rowHeight) ? Math.max(1, Math.floor(rowHeight)) : DICE_PREVIEW_ROW_HEIGHT;
  const viewportHeight = Math.min(count, rows) * height;
  const contentHeight = count * height;
  const maxScroll = Math.max(0, contentHeight - viewportHeight);
  const offset = Number.isFinite(scrollOffset) ? Math.max(0, Math.min(maxScroll, scrollOffset)) : 0;
  return {
    maxRows: rows,
    rowHeight: height,
    viewportHeight,
    contentHeight,
    maxScroll,
    scrollOffset: offset
  };
}

export interface BattleHudExitPrompt {
  title: string;
  hint: string;
  compact?: boolean;
}

export interface BattleHudRollAction {
  visible?: boolean;
  helperVisible?: boolean;
  enabled?: boolean;
  label?: string;
}

export interface BattleHudStartAction {
  visible?: boolean;
  enabled?: boolean;
  label?: string;
}

export interface BattleHudHost {
  normalizeText(message: string): string;
  getFooterLabel(): string;
  prepareHistoryOpen(): void;
  getHistoryOverlayScene?(): Phaser.Scene;
  onRollAll?(): void;
  onStartCombat?(): void;
  canOpenExitPrompt?(): boolean;
  getExitPromptContent?(): BattleHudExitPrompt;
  onConfirmExit?(): void;
  isChromeBlocked?(): boolean;
  colors: BattleHudPalette;
}

export interface BattleHudPalette {
  text: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
}

export interface BattleHudHistoryLayout {
  centerX: number;
  viewportWidth: number;
  viewportHeight: number;
  panelTop: number;
  panelHeight: number;
  contentTop: number;
  closeY: number;
}

export const HISTORY_HAND_RESERVE = 170;
const HISTORY_INITIAL_RENDER_WINDOW = 40;
const HISTORY_PREPEND_CHUNK = 40;

/**
 * The history panel stays above the hand strip so placement dice remain visible
 * while the log is open. The old full-height centered panel covered every hand die.
 */
export function getBattleHudHistoryLayout(width: number, height: number): BattleHudHistoryLayout {
  const viewportWidth = Math.min(900, Math.max(320, width - 100));
  const panelTop = 24;
  const availableHeight = height - panelTop - HISTORY_HAND_RESERVE - 140;
  const viewportHeight = Math.max(200, Math.min(430, availableHeight));
  const panelHeight = viewportHeight + 140;
  return {
    centerX: width / 2,
    viewportWidth,
    viewportHeight,
    panelTop,
    panelHeight,
    contentTop: panelTop + 76,
    closeY: panelTop + panelHeight - 28
  };
}

interface BattleHudHistoryEntryView {
  text: string;
  container: Phaser.GameObjects.Container;
  height: number;
}

interface BattleHudHistoryView {
  content: Phaser.GameObjects.Container;
  footer: Phaser.GameObjects.Text;
  closeButton: Phaser.GameObjects.Text;
  jumpButton: Phaser.GameObjects.Text;
  mask: Phaser.GameObjects.Rectangle;
  contentTop: number;
  viewportHeight: number;
  viewportWidth: number;
  maxScroll: number;
  scrollOffset: number;
  pendingBelowFold: number;
  wasNearBottom: boolean;
  rootContainer: Phaser.GameObjects.Container;
  entries: BattleHudHistoryEntryView[];
  contentHeight: number;
  placeholder: boolean;
  startIndex: number;
  overlayScene: Phaser.Scene;
  overlay: Phaser.GameObjects.Rectangle;
  lineHeight: number;
  maxWidth: number;
}

interface BattleHudHistoryRenderResult {
  height: number;
  entries: BattleHudHistoryEntryView[];
  lineHeight: number;
  maxWidth: number;
}

export class BattleHud {
  private root: Phaser.GameObjects.Container | null = null;
  private panel: Phaser.GameObjects.Rectangle | null = null;
  private text: Phaser.GameObjects.Text | null = null;
  private historyButton: Phaser.GameObjects.Text | null = null;
  private backButton: Phaser.GameObjects.Text | null = null;
  private rollButton: Phaser.GameObjects.Rectangle | null = null;
  private rollLabel: Phaser.GameObjects.Text | null = null;
  private rollHelper: Phaser.GameObjects.Text | null = null;
  private startButton: Phaser.GameObjects.Rectangle | null = null;
  private startLabel: Phaser.GameObjects.Text | null = null;
  private exitPromptOpen = false;
  private exitPromptElements: Phaser.GameObjects.GameObject[] = [];
  private pendingRollAction: BattleHudRollAction = {};
  private pendingStartAction: BattleHudStartAction = {};
  private history: string[] = [];
  // Entry labels are monotonic event IDs, not positions in the retained
  // buffer. A capped log can evict a line per append; stable IDs avoid
  // re-rendering every label, and the footer shows the retained #range.
  private historyStartIndex = 1;
  private historyOverlayScene: Phaser.Scene | null = null;
  private historyModal: BattleHudHistoryView | null = null;
  private historyModalCache: BattleHudHistoryView | null = null;
  private readonly syncChromeVisibility = () => {
    if (!this.root) return;
    const visible = !(this.host.isChromeBlocked?.() ?? false);
    if (!visible) {
      if (this.historyModal) this.closeHistory();
      if (this.exitPromptOpen) this.closeExitPrompt();
    }
    if (this.root.visible !== visible) this.root.setVisible(visible);
  };
  private readonly historyKeyHandler = () => this.toggleHistory();
  private readonly escapeKeyHandler = () => {
    if (this.historyModal) {
      this.closeHistory();
      return;
    }
    if (this.exitPromptOpen) {
      this.closeExitPrompt();
      return;
    }
    if (this.host.isChromeBlocked?.()) return;
    this.toggleExitPrompt();
  };
  private readonly historyWheelHandler = (
    pointer: Phaser.Input.Pointer,
    _gameObjects: Phaser.GameObjects.GameObject[],
    _dx: number,
    dy: number
  ) => {
    const view = this.historyModal;
    if (!view) return;
    const centerX = this.scene.scale.width / 2;
    const withinX = pointer.worldX >= centerX - view.viewportWidth / 2 && pointer.worldX <= centerX + view.viewportWidth / 2;
    const withinY = pointer.worldY >= view.contentTop && pointer.worldY <= view.contentTop + view.viewportHeight;
    if (!withinX || !withinY || view.maxScroll <= 0) return;
    view.scrollOffset = Math.max(-view.maxScroll, Math.min(0, view.scrollOffset - dy * 0.45));
    view.content.y = view.contentTop + view.scrollOffset;
    if (view.scrollOffset >= -12 && view.startIndex > this.historyStartIndex) {
      this.prependHistoryEntries(view);
      return;
    }
    const nearBottom = view.scrollOffset <= -view.maxScroll + 12;
    view.wasNearBottom = nearBottom;
    if (nearBottom && view.pendingBelowFold > 0) {
      view.pendingBelowFold = 0;
      view.jumpButton.setVisible(false);
    }
  };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly host: BattleHudHost
  ) {}

  get isHistoryOpen(): boolean {
    return this.historyModal !== null;
  }

  get isExitPromptOpen(): boolean {
    return this.exitPromptOpen;
  }

  get entries(): readonly string[] {
    return this.history;
  }

  private get colors(): BattleHudPalette {
    return this.host.colors;
  }

  mount() {
    const pendingRollAction = this.pendingRollAction;
    const pendingStartAction = this.pendingStartAction;
    const pendingHistory = [...this.history];
    this.destroy();
    const { width, height } = this.scene.scale;
    this.root = this.scene.add.container(0, 0).setDepth(50);
    this.panel = this.scene.add.rectangle(width / 2, height - 200, Math.min(980, width - 120), 46, 0x0d2231, 0.88)
      .setStrokeStyle(1, 0x3a6688);
    this.text = this.scene.add.text(width / 2, height - 200, 'Place your dice, then start combat!', {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: this.colors.textMuted
    }).setOrigin(0.5).setAlign('center').setFixedSize(Math.min(940, width - 160), 24);
    this.historyButton = this.scene.add.text(width - 24, 20, 'LOG HISTORY [L]', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: this.colors.accentSoft,
      backgroundColor: '#173247',
      padding: { left: 10, right: 10, top: 6, bottom: 6 }
    }).setOrigin(1, 0).setInteractive({ useHandCursor: true });
    this.historyButton.on('pointerdown', () => this.toggleHistory());
    this.backButton = this.scene.add.text(24, 20, '← BACK / QUIT', {
      fontFamily: 'Orbitron',
      fontSize: '14px',
      color: this.colors.accentSoft,
      backgroundColor: '#173247',
      padding: { left: 10, right: 10, top: 6, bottom: 6 }
    }).setInteractive({ useHandCursor: true });
    this.backButton.on('pointerdown', () => this.toggleExitPrompt());
    this.rollHelper = this.scene.add.text(width / 2, height - 212, 'CLICK ROLL ALL, THEN DRAG DICE TO YOUR GRID', {
      fontFamily: 'Orbitron',
      fontSize: '14px',
      color: this.colors.accent
    }).setOrigin(0.5).setVisible(false);
    this.rollButton = this.scene.add.rectangle(width / 2, height - 148, 100, 28, 0xf4b860, 0.9)
      .setInteractive({ useHandCursor: true })
      .setVisible(false);
    this.rollLabel = this.scene.add.text(width / 2, height - 148, 'ROLL ALL!', {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: '#000000'
    }).setOrigin(0.5).setVisible(false);
    this.startButton = this.scene.add.rectangle(width / 2, height - 46, 140, 40, 0xe74c3c, 0.9)
      .setInteractive({ useHandCursor: true })
      .setVisible(false);
    this.startLabel = this.scene.add.text(width / 2, height - 46, 'START COMBAT', {
      fontFamily: 'Orbitron',
      fontSize: '14px',
      color: '#ffffff'
    }).setOrigin(0.5).setVisible(false);
    this.rollButton.on('pointerover', () => this.rollButton?.setFillStyle(0xffd700, 1));
    this.rollButton.on('pointerout', () => this.rollButton?.setFillStyle(0xf4b860, 0.9));
    this.rollButton.on('pointerdown', () => this.host.onRollAll?.());
    this.startButton.on('pointerover', () => {
      if (this.startButton?.input?.enabled) this.startButton.setFillStyle(0xc0392b, 1);
    });
    this.startButton.on('pointerout', () => {
      if (this.startButton?.input?.enabled) this.startButton.setFillStyle(0xe74c3c, 0.9);
    });
    this.startButton.on('pointerdown', () => this.host.onStartCombat?.());
    this.root.add([
      this.rollHelper,
      this.panel,
      this.text,
      this.historyButton,
      this.backButton,
      this.rollButton,
      this.rollLabel,
      this.startButton,
      this.startLabel
    ]);
    this.history = pendingHistory;
    this.historyStartIndex = 1;
    if (this.history.length > 0) this.text?.setText(this.history[this.history.length - 1]!);
    this.scene.input.keyboard?.on('keydown-L', this.historyKeyHandler);
    this.scene.input.keyboard?.on('keydown-ESC', this.escapeKeyHandler);
    this.scene.events.on('update', this.syncChromeVisibility);
    this.syncChromeVisibility();
    this.applyRollAction(pendingRollAction);
    this.applyStartAction(pendingStartAction);
  }

  setRollAction(state: BattleHudRollAction) {
    if (!this.rollButton) {
      this.pendingRollAction = { ...this.pendingRollAction, ...state };
      return;
    }
    this.applyRollAction(state);
  }

  setStartAction(state: BattleHudStartAction) {
    if (!this.startButton) {
      this.pendingStartAction = { ...this.pendingStartAction, ...state };
      return;
    }
    this.applyStartAction(state);
  }

  private applyRollAction(state: BattleHudRollAction) {
    if (state.visible !== undefined) {
      this.rollButton?.setVisible(state.visible);
      this.rollLabel?.setVisible(state.visible);
    }
    if (state.helperVisible !== undefined) this.rollHelper?.setVisible(state.helperVisible);
    if (state.label !== undefined) this.rollLabel?.setText(state.label);
    if (state.enabled !== undefined) {
      if (state.enabled) {
        this.rollButton?.setInteractive({ useHandCursor: true });
        this.rollButton?.setFillStyle(0xf4b860, 0.9);
      } else {
        this.rollButton?.disableInteractive();
        this.rollButton?.setFillStyle(0x7f8c8d, 0.5);
      }
    }
  }

  private applyStartAction(state: BattleHudStartAction) {
    if (state.visible !== undefined) {
      this.startButton?.setVisible(state.visible);
      this.startLabel?.setVisible(state.visible);
    }
    if (state.label !== undefined) this.startLabel?.setText(state.label);
    if (state.enabled !== undefined) {
      if (state.enabled) {
        this.startButton?.setInteractive({ useHandCursor: true });
        this.startButton?.setFillStyle(0xe74c3c, 0.9);
      } else {
        this.startButton?.disableInteractive();
        this.startButton?.setFillStyle(0x7f8c8d, 0.5);
      }
    }
  }

  log(message: string) {
    const normalized = this.normalizeMessage(message);
    if (!normalized) return;
    const appended = this.history[this.history.length - 1] !== normalized;
    if (appended) {
      this.history.push(normalized);
      if (this.history.length > 200) {
        this.history.shift();
        this.historyStartIndex += 1;
      }
    }
    this.text?.setText(normalized);
    this.refreshHistoryModal(appended);
  }

  replaceHistoryEntry(previous: string, next: string): boolean {
    const previousText = this.normalizeMessage(previous);
    const nextText = this.normalizeMessage(next);
    const index = this.history.lastIndexOf(previousText);
    if (index < 0) return false;
    this.history[index] = nextText;
    if (index === this.history.length - 1) this.text?.setText(nextText);
    if (this.historyModal) {
      this.refreshHistoryModalEntry(index);
      this.refreshHistoryModal(false);
    } else {
      this.refreshCachedHistoryEntry(index, previousText, nextText);
    }
    return true;
  }

  restoreHistory(lines: readonly string[]) {
    this.history = lines
      .map((line) => this.normalizeMessage(line))
      .filter(Boolean)
      .slice(-200);
    this.historyStartIndex = 1;
    this.discardHistoryModalCache();
    this.text?.setText(this.history[this.history.length - 1] ?? '');
    this.rebuildHistoryModal();
  }

  destroy() {
    this.closeHistory();
    this.discardHistoryModalCache();
    this.closeExitPrompt();
    this.scene.input?.keyboard?.off('keydown-L', this.historyKeyHandler);
    this.scene.input?.keyboard?.off('keydown-ESC', this.escapeKeyHandler);
    this.scene.events?.off('update', this.syncChromeVisibility);
    this.root?.destroy(true);
    this.root = null;
    this.panel = null;
    this.text = null;
    this.historyButton = null;
    this.backButton = null;
    this.rollButton = null;
    this.rollLabel = null;
    this.rollHelper = null;
    this.startButton = null;
    this.startLabel = null;
    this.history = [];
    this.historyStartIndex = 1;
    this.pendingRollAction = {};
    this.pendingStartAction = {};
  }

  private normalizeMessage(message: string): string {
    const collapsed = message.replace(/\s+/g, ' ').trim();
    return collapsed ? this.host.normalizeText(collapsed).trim() : '';
  }

  private toggleHistory() {
    if (this.historyModal) {
      this.closeHistory();
      return;
    }
    if (this.host.isChromeBlocked?.()) return;
    this.openHistory();
  }

  private openHistory() {
    if (this.historyModal) return;
    this.host.prepareHistoryOpen();
    const overlayScene = this.host.getHistoryOverlayScene?.() ?? this.scene;
    const cached = this.historyModalCache;
    this.historyModalCache = null;
    if (cached && cached.rootContainer.active && cached.overlayScene === overlayScene) {
      this.historyOverlayScene = overlayScene;
      this.historyModal = cached;
      cached.overlay.setInteractive();
      cached.closeButton.setInteractive({ useHandCursor: true });
      cached.jumpButton.setInteractive({ useHandCursor: true });
      cached.rootContainer.setVisible(true);
      const synced = this.syncHistoryModalEntries(cached);
      this.updateHistoryModalMetrics(cached, synced.appended);
      overlayScene.input.on('wheel', this.historyWheelHandler);
      return;
    }
    if (cached) cached.rootContainer.destroy(true);
    this.historyOverlayScene = overlayScene;
    const { width, height } = overlayScene.scale;
    const layout = getBattleHudHistoryLayout(width, height);
    const { centerX, viewportWidth, viewportHeight, panelTop, panelHeight, contentTop, closeY } = layout;
    const panelCenterY = panelTop + panelHeight / 2;
    const overlay = overlayScene.add.rectangle(centerX, height / 2, width, height, 0x000000, 0.68).setInteractive();
    const panel = overlayScene.add.rectangle(centerX, panelCenterY, viewportWidth + 36, panelHeight, 0x102434, 1)
      .setStrokeStyle(2, 0x406987);
    const title = overlayScene.add.text(centerX, panelTop + 26, 'COMBAT LOG HISTORY', {
      fontFamily: 'Orbitron', fontSize: '18px', color: this.colors.accent
    }).setOrigin(0.5);
    const footerLeft = overlayScene.add.text(
      centerX - (viewportWidth + 36) / 2 + 18,
      panelTop + 52,
      this.getHistoryFooterText(),
      { fontFamily: 'Orbitron', fontSize: '10px', color: this.colors.textMuted, align: 'left' }
    ).setOrigin(0, 0.5);
    const hint = overlayScene.add.text(centerX + (viewportWidth + 36) / 2 - 18, panelTop + 52,
      'Scroll to review \u2022 Press L or ESC to close',
      { fontFamily: 'Orbitron', fontSize: '10px', color: this.colors.textMuted, align: 'right' }
    ).setOrigin(1, 0.5);
    const content = overlayScene.add.container(centerX - viewportWidth / 2, contentTop);
    const windowStart = Math.max(0, this.history.length - HISTORY_INITIAL_RENDER_WINDOW);
    const rendered = this.renderHistoryLines(content, viewportWidth, windowStart);
    const mask = overlayScene.add.rectangle(centerX - viewportWidth / 2, contentTop, viewportWidth, viewportHeight, 0xffffff, 0)
      .setOrigin(0, 0)
      .setVisible(false);
    content.setMask(mask.createGeometryMask());
    const closeButton = overlayScene.add.text(centerX, closeY, 'CLOSE', {
      fontFamily: 'Orbitron', fontSize: '12px', color: this.colors.textMuted,
      backgroundColor: '#173247', padding: { left: 10, right: 10, top: 5, bottom: 5 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    const jumpButton = overlayScene.add.text(centerX + viewportWidth / 2 - 18, closeY, '', {
      fontFamily: 'Orbitron', fontSize: '10px', color: '#ffffff',
      backgroundColor: '#2d6f99', padding: { left: 8, right: 8, top: 5, bottom: 5 }
    }).setOrigin(1, 0.5).setInteractive({ useHandCursor: true }).setVisible(false);
    const elements: Phaser.GameObjects.GameObject[] = [overlay, panel, title, footerLeft, hint, content, mask, closeButton, jumpButton];
    const rootContainer = overlayScene.add.container(0, 0, elements).setDepth(3000);
    this.historyModal = {
      content,
      footer: footerLeft,
      closeButton,
      jumpButton,
      mask,
      contentTop,
      viewportHeight,
      viewportWidth,
      maxScroll: Math.max(0, rendered.height - viewportHeight + 12),
      scrollOffset: 0,
      pendingBelowFold: 0,
      wasNearBottom: true,
      rootContainer,
      entries: rendered.entries,
      contentHeight: rendered.height,
      placeholder: this.history.length === 0,
      startIndex: this.historyStartIndex + windowStart,
      overlayScene,
      overlay,
      lineHeight: rendered.lineHeight,
      maxWidth: rendered.maxWidth
    };
    this.historyModal.scrollOffset = -this.historyModal.maxScroll;
    content.y = contentTop + this.historyModal.scrollOffset;
    overlay.on('pointerdown', () => this.closeHistory());
    closeButton.on('pointerdown', () => this.closeHistory());
    jumpButton.on('pointerdown', () => {
      const view = this.historyModal;
      if (!view) return;
      view.scrollOffset = -view.maxScroll;
      content.y = contentTop + view.scrollOffset;
      view.wasNearBottom = true;
      view.pendingBelowFold = 0;
      jumpButton.setVisible(false);
    });
    overlayScene.input.on('wheel', this.historyWheelHandler);
  }

  private toggleExitPrompt() {
    if (this.exitPromptOpen) {
      this.closeExitPrompt();
      return;
    }
    if (this.host.canOpenExitPrompt && !this.host.canOpenExitPrompt()) return;
    const overlayLayer = this.scene;
    const { width, height } = overlayLayer.scale;
    const content = this.host.getExitPromptContent?.() ?? {
      title: 'Quit Arena Match?',
      hint: 'Press ESC again or Cancel to continue.',
      compact: true
    };
    const panelHeight = content.compact ? 180 : 210;
    const titleY = content.compact ? -28 : -40;
    const hintY = content.compact ? 2 : -2;
    const buttonY = content.compact ? 48 : 60;
    const overlay = overlayLayer.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.55).setInteractive();
    const panel = overlayLayer.add.rectangle(width / 2, height / 2, 380, panelHeight, 0x102434, 0.98).setStrokeStyle(2, 0x406987);
    const label = overlayLayer.add.text(width / 2, height / 2 + titleY, content.title, {
      fontFamily: 'Orbitron',
      fontSize: '20px',
      color: this.colors.text
    }).setOrigin(0.5);
    const hint = overlayLayer.add.text(width / 2, height / 2 + hintY, content.hint, {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: this.colors.textMuted,
      align: 'center',
      wordWrap: { width: 330 }
    }).setOrigin(0.5);
    const cancel = overlayLayer.add.text(width / 2 - 70, height / 2 + buttonY, 'CANCEL', {
      fontFamily: 'Orbitron',
      fontSize: '13px',
      color: this.colors.text,
      backgroundColor: '#173247',
      padding: { left: 10, right: 10, top: 6, bottom: 6 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    const quit = overlayLayer.add.text(width / 2 + 70, height / 2 + buttonY, 'QUIT', {
      fontFamily: 'Orbitron',
      fontSize: '13px',
      color: '#ffffff',
      backgroundColor: '#9b2d2d',
      padding: { left: 12, right: 12, top: 6, bottom: 6 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    overlay.on('pointerdown', () => this.closeExitPrompt());
    cancel.on('pointerdown', () => this.closeExitPrompt());
    quit.on('pointerdown', () => {
      this.closeExitPrompt();
      this.host.onConfirmExit?.();
    });
    this.exitPromptElements = [overlay, panel, label, hint, cancel, quit];
    this.exitPromptElements.forEach((node) => (node as Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Depth).setDepth(400));
    this.exitPromptOpen = true;
  }

  private closeExitPrompt() {
    this.exitPromptOpen = false;
    this.exitPromptElements.forEach((node) => node.destroy());
    this.exitPromptElements = [];
  }

  private closeHistory() {
    const view = this.historyModal;
    if (!view) return;
    const overlayScene = this.historyOverlayScene;
    this.historyOverlayScene = null;
    this.historyModal = null;
    overlayScene?.input?.off('wheel', this.historyWheelHandler);
    if (!view.rootContainer.active) return;
    // Keep the rendered entries for the next open. Full layout is the expensive
    // part of toggling this modal at a 200-entry log; appends since closing are
    // synced incrementally on reopen.
    view.overlay.disableInteractive();
    view.closeButton.disableInteractive();
    view.jumpButton.disableInteractive();
    view.rootContainer.setVisible(false);
    this.discardHistoryModalCache();
    this.historyModalCache = view;
  }

  private discardHistoryModalCache(): void {
    const cached = this.historyModalCache;
    this.historyModalCache = null;
    if (cached?.rootContainer.active) cached.rootContainer.destroy(true);
  }

  private refreshHistoryModal(appendOccurred: boolean) {
    const view = this.historyModal;
    if (!view || !view.rootContainer.active) return;
    const appended = appendOccurred ? this.syncHistoryModalEntries(view).appended : 0;
    this.updateHistoryModalMetrics(view, appended);
  }

  private getHistoryFooterText(): string {
    const entryCount = this.history.length;
    const range = entryCount === 0
      ? ''
      : ` \u2022 #${String(this.historyStartIndex).padStart(3, '0')}\u2013#${String(this.historyStartIndex + entryCount - 1).padStart(3, '0')}`;
    return `${entryCount} entr${entryCount === 1 ? 'y' : 'ies'}${range} \u2022 ${this.host.getFooterLabel()}`;
  }

  private updateHistoryModalMetrics(view: BattleHudHistoryView, appendedCount: number) {
    view.footer.setText(this.getHistoryFooterText());
    view.maxScroll = Math.max(0, view.contentHeight - view.viewportHeight + 12);
    if (view.maxScroll === 0) {
      view.scrollOffset = 0;
      view.content.y = view.contentTop;
      view.wasNearBottom = true;
      view.pendingBelowFold = 0;
      view.jumpButton.setVisible(false);
      return;
    }
    if (appendedCount > 0) {
      if (view.wasNearBottom) {
        view.scrollOffset = -view.maxScroll;
        view.content.y = view.contentTop + view.scrollOffset;
        view.pendingBelowFold = 0;
        view.jumpButton.setVisible(false);
      } else {
        view.pendingBelowFold += appendedCount;
        view.jumpButton.setText(view.pendingBelowFold === 1 ? '\u2191 1 NEW' : `\u2191 ${view.pendingBelowFold} NEW`);
        view.jumpButton.setVisible(true);
      }
      return;
    }
    // A replaced or restored line can change the content height without a new
    // entry. Re-pin to the bottom when the reader was already there, otherwise
    // keep the current scroll position inside the new bounds.
    view.scrollOffset = Math.max(-view.maxScroll, Math.min(0, view.scrollOffset));
    if (view.wasNearBottom) view.scrollOffset = -view.maxScroll;
    view.content.y = view.contentTop + view.scrollOffset;
  }

  /**
   * Aligns the rendered entries with the current history buffer using the
   * monotonic event numbers rather than comparing every line. Entries before
   * historyStartIndex are evicted; new entries are appended. Replacements while
   * the modal is closed update the cached entry directly, so a cached reopen
   * only pays for entries that actually changed.
   */
  private syncHistoryModalEntries(view: BattleHudHistoryView): { appended: number; dropped: number } {
    if (view.placeholder) {
      if (this.history.length === 0) return { appended: 0, dropped: 0 };
      this.rebuildHistoryModal();
      return { appended: 0, dropped: 0 };
    }
    let dropped = 0;
    let removedHeight = 0;
    while (view.startIndex < this.historyStartIndex && view.entries.length > 0) {
      const entry = view.entries.shift();
      if (!entry) break;
      removedHeight += entry.height;
      entry.container.destroy(true);
      view.startIndex += 1;
      dropped += 1;
    }
    if (view.startIndex < this.historyStartIndex) {
      this.rebuildHistoryModal();
      return { appended: 0, dropped };
    }
    const headIndex = view.startIndex - this.historyStartIndex;
    if (headIndex > this.history.length
      || view.entries.length > this.history.length - headIndex
      || (view.entries.length > 0 && view.entries[0]!.text !== this.history[headIndex])) {
      // A restore, an unresolved replacement, or a fully evicted window changed
      // the retained text; rebuilding is safer than showing a mismatched line.
      this.rebuildHistoryModal();
      return { appended: 0, dropped };
    }
    if (removedHeight > 0) {
      view.entries.forEach((entry) => {
        entry.container.y -= removedHeight;
      });
      view.contentHeight = Math.max(0, view.contentHeight - removedHeight);
      if (!view.wasNearBottom) {
        // Keep the text the reader is looking at fixed when entries above it
        // are evicted at the 200-entry cap.
        view.scrollOffset = Math.min(0, view.scrollOffset + removedHeight);
        view.content.y = view.contentTop + view.scrollOffset;
      }
    }
    const start = headIndex + view.entries.length;
    let appended = 0;
    if (start < this.history.length) {
      const style = { fontFamily: 'Orbitron', fontSize: '11px' };
      const textScene = view.overlayScene;
      const measurer = textScene.add.text(0, 0, '', style).setVisible(false);
      const measure = (value: string) => {
        measurer.setText(value);
        return measurer.width;
      };
      for (let index = start; index < this.history.length; index += 1) {
        const entry = this.history[index]!;
        const entryView = this.buildHistoryEntryView(
          textScene,
          entry,
          this.historyStartIndex + index,
          view.contentHeight,
          view.maxWidth,
          view.lineHeight,
          style,
          measure
        );
        view.content.add(entryView.container);
        view.entries.push(entryView);
        view.contentHeight += entryView.height;
        appended += 1;
      }
      measurer.destroy();
    }
    return { appended, dropped };
  }

  /**
   * Opens with a bounded window of the newest entries so a full log does not
   * block the first toggle. Reaching the top prepends another chunk of older
   * entries and keeps the previously visible text in place.
   */
  private prependHistoryEntries(view: BattleHudHistoryView): boolean {
    if (view.placeholder) return false;
    const headIndex = view.startIndex - this.historyStartIndex;
    if (headIndex <= 0) return false;
    const newStart = Math.max(0, headIndex - HISTORY_PREPEND_CHUNK);
    const count = headIndex - newStart;
    if (count <= 0) return false;
    const style = { fontFamily: 'Orbitron', fontSize: '11px' };
    const textScene = view.overlayScene;
    const measurer = textScene.add.text(0, 0, '', style).setVisible(false);
    const measure = (value: string) => {
      measurer.setText(value);
      return measurer.width;
    };
    const added: BattleHudHistoryEntryView[] = [];
    let addedHeight = 0;
    for (let offset = 0; offset < count; offset += 1) {
      const historyIndex = newStart + offset;
      const entry = this.history[historyIndex];
      if (entry === undefined) break;
      const entryView = this.buildHistoryEntryView(
        textScene,
        entry,
        this.historyStartIndex + historyIndex,
        addedHeight,
        view.maxWidth,
        view.lineHeight,
        style,
        measure
      );
      added.push(entryView);
      addedHeight += entryView.height;
    }
    measurer.destroy();
    if (added.length === 0) return false;
    view.entries.forEach((entry) => {
      entry.container.y += addedHeight;
    });
    added.forEach((entry) => view.content.add(entry.container));
    view.entries.unshift(...added);
    view.contentHeight += addedHeight;
    view.startIndex = this.historyStartIndex + newStart;
    view.wasNearBottom = false;
    view.scrollOffset = Math.min(0, view.scrollOffset - addedHeight);
    view.content.y = view.contentTop + view.scrollOffset;
    this.updateHistoryModalMetrics(view, 0);
    return true;
  }

  private refreshHistoryModalEntry(index: number) {
    const view = this.historyModal;
    if (!view || !view.rootContainer.active || view.placeholder) return;
    const entry = this.history[index];
    if (entry === undefined) return;
    const viewIndex = index - (view.startIndex - this.historyStartIndex);
    if (viewIndex < 0 || viewIndex >= view.entries.length) return;
    this.refreshHistoryEntryView(view, viewIndex, entry);
  }

  /**
   * Updates a rendered entry while the modal is cached but closed. The cached
   * view can start at an older event number than current history, so map the
   * history index through the event numbers before rebuilding that one line.
   */
  private refreshCachedHistoryEntry(historyIndex: number, previousText: string, nextText: string) {
    const view = this.historyModalCache;
    if (!view || !view.rootContainer.active || view.placeholder) return;
    const cachedIndex = historyIndex + this.historyStartIndex - view.startIndex;
    if (cachedIndex < 0 || cachedIndex >= view.entries.length) return;
    if (view.entries[cachedIndex]?.text !== previousText) {
      // The cache no longer matches this history entry; force a clean rebuild
      // instead of showing a stale line under the wrong event number.
      this.discardHistoryModalCache();
      return;
    }
    this.refreshHistoryEntryView(view, cachedIndex, nextText);
  }

  private refreshHistoryEntryView(view: BattleHudHistoryView, index: number, entry: string) {
    const existing = view.entries[index];
    if (!existing) return;
    const style = { fontFamily: 'Orbitron', fontSize: '11px' };
    const textScene = view.overlayScene;
    const measurer = textScene.add.text(0, 0, '', style).setVisible(false);
    const rebuilt = this.buildHistoryEntryView(
      textScene,
      entry,
      view.startIndex + index,
      existing.container.y,
      view.maxWidth,
      view.lineHeight,
      style,
      (value) => {
        measurer.setText(value);
        return measurer.width;
      }
    );
    measurer.destroy();
    const delta = rebuilt.height - existing.height;
    const changedAboveViewport = existing.container.y + existing.height <= -view.scrollOffset;
    existing.container.destroy(true);
    view.entries[index] = rebuilt;
    view.content.add(rebuilt.container);
    if (delta === 0) return;
    for (let next = index + 1; next < view.entries.length; next += 1) {
      view.entries[next]!.container.y += delta;
    }
    view.contentHeight = Math.max(0, view.contentHeight + delta);
    if (changedAboveViewport && !view.wasNearBottom) {
      // A grown/shrunk line above the viewport shifts every visible line; move
      // the scroll by the same delta so the reader keeps their place.
      view.scrollOffset = Math.min(0, view.scrollOffset - delta);
      view.content.y = view.contentTop + view.scrollOffset;
    }
  }

  private rebuildHistoryModal() {
    const view = this.historyModal;
    if (!view || !view.rootContainer.active) return;
    const windowStart = Math.max(0, this.history.length - HISTORY_INITIAL_RENDER_WINDOW);
    const rendered = this.renderHistoryLines(view.content, view.viewportWidth, windowStart);
    view.entries = rendered.entries;
    view.contentHeight = rendered.height;
    view.lineHeight = rendered.lineHeight;
    view.maxWidth = rendered.maxWidth;
    view.placeholder = this.history.length === 0;
    view.startIndex = this.historyStartIndex + windowStart;
    view.pendingBelowFold = 0;
    view.jumpButton.setVisible(false);
    this.updateHistoryModalMetrics(view, 0);
  }

  private getCombatLogSegments(entry: string): Array<{ text: string; color: string }> {
    const spans: Array<{ start: number; end: number; color: string }> = [];
    const criticalPattern = /\bCRITICAL\b/g;
    let match: RegExpExecArray | null;
    while ((match = criticalPattern.exec(entry))) {
      const markerStart = match.index;
      const prefix = entry.slice(0, markerStart);
      const amountMatch = /([+\-]?\d[\d,.]*)(?:\s+[A-Za-z]+){0,2}\s*(?:\(\s*)?$/.exec(prefix);
      const color = getCombatLogCriticalKind(entry, markerStart) === 'healing' ? '#7dff9f' : '#ff6b6b';
      const markerEnd = markerStart + match[0].length;
      spans.push({
        start: amountMatch ? markerStart - amountMatch[0].length : markerStart,
        end: entry[markerEnd] === ')' ? markerEnd + 1 : markerEnd,
        color
      });
    }
    if (spans.length === 0) return [{ text: entry, color: this.colors.text }];
    const segments: Array<{ text: string; color: string }> = [];
    let cursor = 0;
    spans.forEach((span) => {
      if (span.start > cursor) segments.push({ text: entry.slice(cursor, span.start), color: this.colors.text });
      const start = Math.max(cursor, span.start);
      if (span.end > start) segments.push({ text: entry.slice(start, span.end), color: span.color });
      cursor = Math.max(cursor, span.end);
    });
    if (cursor < entry.length) segments.push({ text: entry.slice(cursor), color: this.colors.text });
    return segments;
  }

  private renderHistoryLines(
    container: Phaser.GameObjects.Container,
    viewportWidth: number,
    startIndex = 0
  ): BattleHudHistoryRenderResult {
    container.removeAll(true);
    const placeholder = this.history.length === 0;
    const entries = placeholder
      ? ['(no combat events yet \u2014 start a match to see entries appear here)']
      : this.history;
    const style = { fontFamily: 'Orbitron', fontSize: '11px' };
    const textScene = this.historyOverlayScene ?? this.scene;
    const measurer = textScene.add.text(0, 0, '', style).setVisible(false);
    const measure = (value: string) => {
      measurer.setText(value);
      return measurer.width;
    };
    const lineHeight = Math.ceil(measurer.setText('Ag').height) + 4;
    const maxWidth = Math.max(60, viewportWidth - 24);
    let y = 0;
    const views: BattleHudHistoryEntryView[] = [];

    for (let index = startIndex; index < entries.length; index += 1) {
      const entry = entries[index]!;
      const view = this.buildHistoryEntryView(
        textScene,
        entry,
        placeholder ? index + 1 : this.historyStartIndex + index,
        y,
        maxWidth,
        lineHeight,
        style,
        measure
      );
      container.add(view.container);
      views.push(view);
      y += view.height;
    }

    measurer.destroy();
    return { height: y, entries: views, lineHeight, maxWidth };
  }

  private buildHistoryEntryView(
    textScene: Phaser.Scene,
    entry: string,
    displayIndex: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
    style: { fontFamily: string; fontSize: string },
    measure: (value: string) => number
  ): BattleHudHistoryEntryView {
    const display = `[${displayIndex.toString().padStart(3, '0')}] ${entry}`;
    const tokens: Array<{ text: string; color: string; spaceBefore: boolean }> = [];
    let pendingSpace = false;
    this.getCombatLogSegments(display).forEach((segment) => {
      segment.text.split(/(\s+)/).filter(Boolean).forEach((chunk) => {
        if (/^\s+$/.test(chunk)) {
          pendingSpace = true;
          return;
        }
        tokens.push({ text: chunk, color: segment.color, spaceBefore: pendingSpace });
        pendingSpace = false;
      });
    });

    const lines: Array<Array<{ text: string; color: string; width: number }>> = [];
    let currentLine: Array<{ text: string; color: string; width: number }> = [];
    let currentWidth = 0;
    const finishLine = () => {
      if (currentLine.length === 0) return;
      lines.push(currentLine);
      currentLine = [];
      currentWidth = 0;
    };
    tokens.forEach((token) => {
      const leadingSpace = currentLine.length > 0 && token.spaceBefore ? ' ' : '';
      let text = leadingSpace + token.text;
      let width = measure(text);
      if (currentLine.length > 0 && currentWidth + width > maxWidth) {
        finishLine();
        text = token.text;
        width = measure(text);
      }
      const previous = currentLine[currentLine.length - 1];
      if (previous && previous.color === token.color) {
        previous.text += text;
        previous.width += width;
      } else {
        currentLine.push({ text, color: token.color, width });
      }
      currentWidth += width;
    });
    finishLine();

    const entryContainer = textScene.add.container(0, 0);
    entryContainer.y = y;
    lines.forEach((runs, lineIndex) => {
      let x = 0;
      runs.forEach((run) => {
        const line = textScene.add.text(x, lineIndex * lineHeight, run.text, { ...style, color: run.color }).setOrigin(0, 0);
        entryContainer.add(line);
        x += run.width;
      });
    });
    return {
      text: entry,
      container: entryContainer,
      height: Math.max(1, lines.length) * lineHeight + 4
    };
  }
}