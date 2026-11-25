import { canOfferDiceCards, getDiceCardRarityRoll, rollDiceCards, type DiceCard, type DiceCardRarity } from '../DiceCards';
import type { DiceDefinition, DiceInstanceState } from '../../types/game';

export const DICECARD_GAMEMODE = 'DiceCard';
export const DICECARD_MODE_DISPLAY_NAME = 'Dice Card';

export function isDiceCardGamemode(modifier: string | null | undefined): boolean {
  return modifier === DICECARD_GAMEMODE;
}

export function getDiceCardModeDisplayName(): string {
  return DICECARD_MODE_DISPLAY_NAME;
}

export interface DiceCardDraftInput {
  turn: number;
  picksUsed: number;
  activeChallenge: string | null;
  dice: DiceInstanceState[];
  definitions: Map<string, DiceDefinition>;
  activeKeys: Set<string>;
  drawRng: () => number;
}

export interface DiceCardDraft {
  rarity: DiceCardRarity;
  playerOffer: DiceCard[];
}

export function createDiceCardDraft(input: DiceCardDraftInput): DiceCardDraft | null {
  const endless = input.activeChallenge === 'dungeon';
  if (!canOfferDiceCards(input.turn, input.picksUsed, endless)) return null;

  const rarity = getDiceCardRarityRoll(input.drawRng);
  const playerOffer = rollDiceCards(
    3,
    rarity,
    'player',
    input.dice,
    input.definitions,
    input.activeKeys,
    input.drawRng
  );
  if (playerOffer.length === 0) return null;
  return { rarity, playerOffer };
}

export interface DiceCardEnemyPickInput {
  rarity: DiceCardRarity;
  activeChallenge: string | null;
  dice: DiceInstanceState[];
  definitions: Map<string, DiceDefinition>;
  activeKeys: Set<string>;
  drawRng: () => number;
  randomInt: (min: number, max: number) => number;
}

export function createDiceCardEnemyPick(input: DiceCardEnemyPickInput): DiceCard | undefined {
  if (input.activeChallenge === 'dungeon') return undefined;
  const enemyOffer = rollDiceCards(
    3,
    input.rarity,
    'enemy',
    input.dice,
    input.definitions,
    input.activeKeys,
    input.drawRng
  );
  if (enemyOffer.length === 0) return undefined;
  const roll = Math.floor(input.randomInt(0, enemyOffer.length - 1));
  const index = Math.min(enemyOffer.length - 1, Math.max(0, Number.isFinite(roll) ? roll : 0));
  return enemyOffer[index];
}
