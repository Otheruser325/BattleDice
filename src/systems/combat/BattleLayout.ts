import type Phaser from 'phaser';
import type { MatchBattleState } from './BattleState.ts';
import type { DiceDefinition, DiceInstanceState, DiceStatusEffect } from '../../types/game';

export const BATTLE_GRID_SIZE = 5;
export const BATTLE_TILE_SIZE = 64;
export const BATTLE_TILE_GAP = 8;
export const BATTLE_BOARD_WIDTH = BATTLE_GRID_SIZE * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) - BATTLE_TILE_GAP;

export interface BattlefieldLayout {
  playerX: number;
  gridY: number;
  boardScale: number;
}

export interface BattleRenderAdapter {
  getState(): MatchBattleState;
  getDefinition(die: DiceInstanceState): DiceDefinition | undefined;
  getTransformedVisual(die: DiceInstanceState): { accent?: string; symbol?: string } | undefined;
  getBoardSide(die: DiceInstanceState): 'player' | 'enemy';
  getFootprint(definition: DiceDefinition | undefined): number;
  getFootprintForDie(die: DiceInstanceState): number;
  getTotalShieldHp(instanceId: string): number;
  getBubbleStacks?(instanceId: string): number;
  hasActiveLock(die: DiceInstanceState): boolean;
  getPips(die: DiceInstanceState, isPlayer: boolean): number;
  getPipCount(typeId: string): number;
  getAttackCapacity(instanceId: string): number | undefined;
  setAttackCapacity(instanceId: string, capacity: number): void;
  getStatusEffects(die: DiceInstanceState): DiceStatusEffect[];
  getStatusStackCount(die: DiceInstanceState, effect: DiceStatusEffect): number;
  getReverseIndicator(die: DiceInstanceState, definition: DiceDefinition): { text: string; color: string } | null;
  isTransformed(die: DiceInstanceState): boolean;
  getActiveManaSlots(die: DiceInstanceState): Array<{ key: string; manaNeeded: number }>;
  getActiveMana(instanceId: string, key: string): number;
  onDiePointerDown(die: DiceInstanceState, target: Phaser.GameObjects.Rectangle, isPlayer: boolean): void;
  getPools(): Array<{ ownerId: 'player' | 'enemy'; row: number; col: number; turns: number; accent: number }>;
  areDungeonCardsEnabled(): boolean;
  getDungeonCardOrbitCount(die: DiceInstanceState): number;
  getDungeonScopeMarks(): readonly number[];
  getGridLocks(ownerId: 'player' | 'enemy'): ReadonlyMap<string, number>;
  isRangeHighlightedTile(die: DiceInstanceState, targetOwner: 'player' | 'enemy', row: number, col: number): boolean;
  normalizeCombatLogText(message: string): string;
  getCombatLogFooterLabel(): string;
  prepareCombatLogHistory(): void;
  getCombatLogOverlayScene?(): Phaser.Scene;
  canOpenExitPrompt(): boolean;
  getExitPromptContent(): { title: string; hint: string; compact?: boolean };
  isHudBlocked(): boolean;
}

export interface BattleActionHandlers {
  rollAll(): void;
  startCombat(): void;
  confirmExit(): void;
}
