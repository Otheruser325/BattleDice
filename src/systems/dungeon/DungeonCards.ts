import type { DiceDefinition, DiceSkillDefinition, DiceSkillModifier, DiceStatusEffect } from '../../types/game';
import { formatPercent } from '../../utils/FormatManager';
import { getClassMultiplier } from '../ClassProgression';
import { createDungeonSeededRng } from './DungeonRng';

export { resolveDungeonSoulCarryoverStats, resolveSoulBoostedStats } from '../combat/skills/Soul';

export const DUNGEON_CARD_RARITIES = ['Common', 'Rare', 'Epic', 'Legendary'] as const;
export type DungeonCardRarity = (typeof DUNGEON_CARD_RARITIES)[number];

export const DUNGEON_CARD_KINDS = [
  'Dice Health',
  'Dice Attack',
  'Dice Range',
  'Dice Regen',
  'Dice Mana Charge',
  'Dice Armor',
  'Dice Projectile Count',
  'Dice Attack Count',
  'Dice Body Shifter',
  'Die Revive',
  'Gunned Down',
  'Broken Beyond',
  'Card Swarm',
  'Mega Growth',
  'Acid Rain',
  'Ascendance',
  'Rampage',
  'Infinite Cycling',
  'Feel The Gale',
  "Time's Up",
  "Time's Down",
  'Triple Strike',
  'Hot Tub',
  'Holy Gifting',
  'Modified Electric',
  'Undead Fitting',
  'Soul Fest',
  "Reaper's Grace",
  'Mighty Wind',
  'Arctic Blizzard',
  'Flame Strike',
  'Sneaky Smug',
  'Fractural Stacking',
  'Moisturising Melody',
  'Awakened Dominion',
  'Gas Giant',
  'Entrapped Heat',
  'Holy Sword',
  'Dazzling Rain',
  'Multilock',
  'Lock Range',
  'Overcharged',
  'Liquid Split',
  'Linked Clusters',
  'Adversarial Consumption'
] as const;
export type DungeonCardKind = (typeof DUNGEON_CARD_KINDS)[number];

export const DUNGEON_CARD_MAX_STACKS = 3;
export const DUNGEON_CARD_BASE_KILLS = 4;
export const DUNGEON_CARD_DRAFT_SIZE = 3;
export const DUNGEON_CARD_UNIQUE_DRAW_INTERVAL = 10;
export const DUNGEON_CARD_COUNTER_CAP = 9_999;
export const DUNGEON_SCOPE_MARK_COUNT = 3;
export const DUNGEON_SCOPE_MARK_INFILTRATION_COPY = 'A scope mark follows the Sniper that infiltrates from it onto the opposing board.';
export const DUNGEON_SCOPE_GRID_TILES = 25;
export const DUNGEON_SCOPE_MARK_BOARD_ORIGINS = ['player', 'opponent', 'both'] as const;
export type DungeonScopeMarkBoardOrigin = NonNullable<DiceSkillModifier['scopeMarkBoardOrigin']>;
export type DungeonScopeMarkBoard = 'player' | 'enemy';
export const DUNGEON_CARD_SWARM_MANA = 9;
export const DUNGEON_CARD_SWARM_DAMAGE_RATE = 1.5;
export const DUNGEON_IGNITION_DURATION = 3;
export const DUNGEON_IGNITION_BOSS_MULTIPLIER = 0.25;
export const DUNGEON_FLAME_STRIKE_MANA = 6;
export const DUNGEON_SOLAR_IGNITION_RATE = 0.05;
export const DUNGEON_SOLAR_IGNITION_TURNS = 2;
export const DUNGEON_SOLAR_HEATWAVE_RADIUS = 2;
export const DUNGEON_HOLY_SWORD_PROPORTIONAL_AMOUNT = 0.08;
export const DUNGEON_HOLY_SWORD_BOSS_EFFECTIVENESS = 0.25;
export const DUNGEON_ACID_RAIN_STATUS: DiceStatusEffect = 'poison';
export const DUNGEON_DAZZLING_RAIN_STATUS: DiceStatusEffect = 'slow';

export const DUNGEON_SLUGFEST_SKILL: DiceSkillDefinition = {
  type: 'Active',
  title: 'Slugfest',
  description: 'Fires {rapidFireCount} shots onto random foes, causing {skillDamage} damage each.',
  manaNeeded: 8,
  modifiers: {
    skillDamage: 60,
    rapidFireCount: 8,
    skillTargeting: 'Random',
	skillSfx: 'dice_broken_skill'
  }
};

export const DUNGEON_FLAME_STRIKE_SKILL: DiceSkillDefinition = {
  type: 'Active',
  title: 'Flame Strike',
  description: 'Whips out a lash of flame, causing 300% of its basic attack to all foes caught by it.',
  manaNeeded: DUNGEON_FLAME_STRIKE_MANA,
  modifiers: {
    skillDamageRate: 3,
    hasSplash: true,
    splashDamageRate: 3,
    skillSfx: 'dice_fire_skill'
  }
};

export function getDungeonHolySwordSkill(chance: number): DiceSkillDefinition {
  const normalizedChance = Math.max(0, Math.min(1, Number.isFinite(chance) ? chance : 0));
  const chancePercent = Math.round(normalizedChance * 100);
  const proportionalPercent = Math.round(DUNGEON_HOLY_SWORD_PROPORTIONAL_AMOUNT * 100);
  return {
    type: 'Passive',
    title: 'Holy Sword',
    description: `${chancePercent}% chance to replace the basic attack with a holy sword, smiting the target for ${proportionalPercent}% of its current HP as damage.`,
    descriptionLocked: true,
    modifiers: {
      hasHolySword: true,
      holySwordChance: normalizedChance,
      holySwordProportionalAmount: DUNGEON_HOLY_SWORD_PROPORTIONAL_AMOUNT,
      holySwordProportionalType: 'current'
    }
  };
}

export function getDungeonScopeMarkBoardLabel(origin: DungeonScopeMarkBoardOrigin): string {
  if (origin === 'both') return 'both boards';
  return origin === 'opponent' ? "the opponent's board" : 'your board';
}

export function getDungeonMarkedInSkill(
  count = DUNGEON_SCOPE_MARK_COUNT,
  boardOrigin: DungeonScopeMarkBoardOrigin = 'player'
): DiceSkillDefinition {
  const marks = Math.max(0, Math.floor(Number.isFinite(count) ? count : DUNGEON_SCOPE_MARK_COUNT));
  return {
    type: 'Passive',
    title: 'Marked In',
    description: `Places ${marks} scope mark${marks === 1 ? '' : 's'} on ${getDungeonScopeMarkBoardLabel(boardOrigin)}, as long as a Sniper Dice is in your loadout. ${DUNGEON_SCOPE_MARK_INFILTRATION_COPY} A Sniper on a mark has a {scopeChance} chance to fire a {scopeDamageMult}× scope shot at the strongest foe. Scoped kills add +{scopeDamageIncreasePerStack} scope damage.`,
    descriptionLocked: true,
    modifiers: {
      hasScope: true,
      scopeMarkCount: marks,
      scopeMarkBoardOrigin: boardOrigin,
      scopeChance: 0.25,
      scopeDamageMult: 10,
      scopeDamageIncreasePerStack: 0.2
    }
  };
}

export const DUNGEON_MARKED_IN_SKILL = getDungeonMarkedInSkill(DUNGEON_SCOPE_MARK_COUNT, 'player');

export function resolveDungeonScopeMarkBoardOrigin(value: unknown): DungeonScopeMarkBoardOrigin {
  return typeof value === 'string' && (DUNGEON_SCOPE_MARK_BOARD_ORIGINS as readonly string[]).includes(value)
    ? value as DungeonScopeMarkBoardOrigin
    : 'player';
}

interface DungeonScopeMarkCard {
  skill: DiceSkillDefinition;
  grantSkillIndex: number;
}

const DUNGEON_SCOPE_MARK_CARDS: Partial<Record<DungeonCardKind, DungeonScopeMarkCard>> = {
  'Gunned Down': { skill: DUNGEON_MARKED_IN_SKILL, grantSkillIndex: 1 }
};

function getDungeonScopeMarkCard(kind: DungeonCardKind): DungeonScopeMarkCard | undefined {
  return DUNGEON_SCOPE_MARK_CARDS[kind];
}

function getDungeonScopeMarkMetadata(kind: DungeonCardKind): { count: number; boardOrigin: DungeonScopeMarkBoardOrigin } | undefined {
  const modifiers = getDungeonScopeMarkCard(kind)?.skill.modifiers;
  if (!modifiers) return undefined;
  return {
    count: Math.max(0, Math.floor(modifiers.scopeMarkCount ?? 0)),
    boardOrigin: resolveDungeonScopeMarkBoardOrigin(modifiers.scopeMarkBoardOrigin)
  };
}

export function getDungeonCardSwarmSkills(count: number): DiceSkillDefinition[] {
  const orbitCount = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
  const damagePercent = Math.round(DUNGEON_CARD_SWARM_DAMAGE_RATE * 100);
  return [
    {
      type: 'Passive',
      title: 'Poker Face',
      description: `Keeps ${orbitCount} cards orbiting this die. They strike for ${damagePercent}% of its random damage when Card Swarm is unleashed.`,
      descriptionLocked: true,
      modifiers: {
        hasCardOrbit: true,
        cardOrbitCount: orbitCount,
        cardOrbitDamageRate: DUNGEON_CARD_SWARM_DAMAGE_RATE
      }
    },
    {
      type: 'Active',
      title: 'Card Swarm',
      description: `Unleashes the orbiting cards, each causing ${damagePercent}% of this die's random damage.`,
      descriptionLocked: true,
      manaNeeded: DUNGEON_CARD_SWARM_MANA,
      modifiers: {
        unleashCardOrbit: true
      }
    }
  ];
}

export interface DungeonCard {
  key: string;
  title: string;
  rarity: DungeonCardRarity;
  kind: DungeonCardKind;
  typeId: string;
}

export interface DungeonCardState {
  cards: DungeonCard[];
  killsTowardNext: number;
  cardsPicked: number;
  pendingDraws: number;
  shufflesUsed: number;
  draftShuffles: number;
  scopeMarks: number[];
  draftOffer?: DungeonCard[];
}

export type DungeonCardStateView = Readonly<Omit<DungeonCardState, 'cards' | 'scopeMarks' | 'draftOffer'>> & {
  readonly cards: readonly DungeonCard[];
  readonly scopeMarks: readonly number[];
  readonly draftOffer?: readonly DungeonCard[];
};

export function cloneDungeonCardState(state: DungeonCardStateView): DungeonCardState {
  const { draftOffer, ...rest } = state;
  return {
    ...rest,
    cards: [...state.cards],
    scopeMarks: [...state.scopeMarks],
    ...(draftOffer ? { draftOffer: [...draftOffer] } : {})
  };
}

type NumericSkillModifierKey = {
  [K in keyof DiceSkillModifier]-?: NonNullable<DiceSkillModifier[K]> extends number ? K : never;
}[keyof DiceSkillModifier];

export type DungeonCardSkillEffect =
  | 'meteor-strike'
  | 'meteor-ignition'
  | 'radiant-rally'
  | 'chain-spark'
  | 'soul-harvest'
  | 'heavy-rain'
  | 'sealed-in'
  | 'overloaded-electrons'
  | 'bubble-self'
  | 'bubble-ally'
  | 'transform-duration'
  | 'rampage-splash'
  | 'temporal-acceleration'
  | 'temporal-dilation'
  | 'gale-tempo'
  | 'reaper-mana'
  | 'chill-lock'
  | 'backline-breach'
  | 'loose-defence'
  | 'awakening-melody'
  | 'lonely-dominion'
  | 'solar-ignition'
  | 'solar-heatwave'
  | 'solar-duration'
  | 'growth'
  | 'quick-charge'
  | 'zombie-pandemic';

export interface DungeonCardSkillOverlay {
  title: string;
  effect?: DungeonCardSkillEffect;
  skillIndex: number;
  form?: 'base' | 'transform';
  modifiers?: DiceSkillModifier;
  modifierDelta?: Partial<Record<NumericSkillModifierKey, number>>;
  manaNeededDelta?: number;
  manaNeededCap?: number;
}

export interface DungeonCardGrant {
  skill: DiceSkillDefinition;
  skillIndex: number;
}

export interface DungeonCardEffects {
  healthBonusRate: number;
  attackBonusRate: number;
  rangeBonus: number;
  regenRate: number;
  manaCharge: number;
  armorReduction: number;
  projectileCount: number;
  attackCount: number;
  bodySides: number;
  extraRevives: number;
  cardOrbitCount: number;
  cardOrbitDamageRate: number;
  acidRainTurns: number;
  acidRainStatus: DiceStatusEffect;
  dazzlingRainTurns: number;
  dazzlingRainStatus: DiceStatusEffect;
  transformDurationBonus: number;
  rampageSplashRate: number;
  grantedSkills: DungeonCardGrant[];
  skillOverlays: DungeonCardSkillOverlay[];
  ignitionRate: number;
  soulBonusMultiplier: number;
}

export interface DungeonCardPresentation {
  title: string;
  icon: string;
  rarity: DungeonCardRarity;
  color: string;
  description: string;
  cardCount: number;
  stackLabel: string;
  unique: boolean;
  tooltip: string;
}

export interface DungeonCardRollContext {
  typeIds: string[];
  activeSkillTypeIds: string[];
  bottomDeckKeys?: ReadonlySet<string>;
}

type DungeonCardUniqueScope = 'type' | 'kind' | 'rarity';

interface DungeonCardConfig {
  title: DungeonCardKind;
  icon: string;
  rarities: readonly DungeonCardRarity[];
  values: Partial<Record<DungeonCardRarity, number>>;
  unique?: DungeonCardUniqueScope;
  draftUnique?: 'kind';
  typeFilter?: readonly string[];
  excludeTypeIds?: readonly string[];
  grantSkillIndex?: number;
}

const CARD_CONFIGS: Record<DungeonCardKind, DungeonCardConfig> = {
  'Dice Health': {
    title: 'Dice Health',
    icon: '❤️',
    rarities: ['Common', 'Rare', 'Epic', 'Legendary'],
    values: { Common: 0.5, Rare: 0.75, Epic: 1, Legendary: 1.5 }
  },
  'Dice Attack': {
    title: 'Dice Attack',
    icon: '⚔️',
    rarities: ['Common', 'Rare', 'Epic', 'Legendary'],
    values: { Common: 0.25, Rare: 0.5, Epic: 0.75, Legendary: 1 }
  },
  'Dice Range': {
    title: 'Dice Range',
    icon: '🎯',
    rarities: ['Epic', 'Legendary'],
    values: { Epic: 1, Legendary: 2 }
  },
  'Dice Regen': {
    title: 'Dice Regen',
    icon: '🌱',
    rarities: ['Common', 'Rare', 'Epic', 'Legendary'],
    values: { Common: 0.1, Rare: 0.15, Epic: 0.2, Legendary: 0.3 }
  },
  'Dice Mana Charge': {
    title: 'Dice Mana Charge',
    icon: '🔋',
    rarities: ['Rare', 'Epic', 'Legendary'],
    values: { Rare: 1, Epic: 2, Legendary: 3 }
  },
  'Dice Armor': {
    title: 'Dice Armor',
    icon: '🛡️',
    rarities: ['Common', 'Rare', 'Epic', 'Legendary'],
    values: { Common: 0.2, Rare: 0.3, Epic: 0.4, Legendary: 0.5 }
  },
  'Dice Projectile Count': {
    title: 'Dice Projectile Count',
    icon: '🏹',
    rarities: ['Epic', 'Legendary'],
    values: { Epic: 1, Legendary: 2 }
  },
  'Dice Attack Count': {
    title: 'Dice Attack Count',
    icon: '⚡',
    rarities: ['Common', 'Rare', 'Epic', 'Legendary'],
    values: { Common: 1, Rare: 2, Epic: 3, Legendary: 4 }
  },
  'Dice Body Shifter': {
    title: 'Dice Body Shifter',
    icon: '🎲',
    rarities: ['Rare', 'Epic', 'Legendary'],
    values: { Rare: 9, Epic: 12, Legendary: 20 },
    unique: 'type'
  },
  'Die Revive': {
    title: 'Die Revive',
    icon: '✨',
    rarities: ['Epic', 'Legendary'],
    values: { Epic: 1, Legendary: 2 },
    excludeTypeIds: ['Skull']
  },
  'Gunned Down': {
    title: 'Gunned Down',
    icon: '🔭',
    rarities: ['Legendary'],
    values: { Legendary: getDungeonScopeMarkMetadata('Gunned Down')?.count ?? 0 },
    unique: 'kind',
    typeFilter: ['Sniper'],
    grantSkillIndex: getDungeonScopeMarkCard('Gunned Down')?.grantSkillIndex
  },
  'Broken Beyond': {
    title: 'Broken Beyond',
    icon: '💥',
    rarities: ['Epic'],
    values: { Epic: 1 },
    unique: 'kind',
    typeFilter: ['Broken'],
    grantSkillIndex: 1
  },
  'Card Swarm': {
    title: 'Card Swarm',
    icon: '🃏',
    rarities: ['Common', 'Rare', 'Legendary'],
    values: { Common: 3, Rare: 4, Legendary: 6 },
    unique: 'kind',
    draftUnique: 'kind',
    typeFilter: ['Gamble'],
    grantSkillIndex: 1
  },
  'Mega Growth': {
    title: 'Mega Growth',
    icon: '📈',
    rarities: ['Legendary'],
    values: { Legendary: 2 },
    unique: 'kind',
    typeFilter: ['Growth', 'BrokenGrowth']
  },
  'Acid Rain': {
    title: 'Acid Rain',
    icon: '🌧️',
    rarities: ['Epic'],
    values: { Epic: 2 },
    unique: 'kind',
    typeFilter: ['Drizzle']
  },
  'Ascendance': {
    title: 'Ascendance',
    icon: '✨',
    rarities: ['Epic'],
    values: { Epic: 1 },
    unique: 'kind',
    typeFilter: ['Transcendence']
  },
  'Rampage': {
    title: 'Rampage',
    icon: '💢',
    rarities: ['Legendary'],
    values: { Legendary: 1 },
    unique: 'kind',
    typeFilter: ['Berserk']
  },
  'Infinite Cycling': {
    title: 'Infinite Cycling',
    icon: '🔋',
    rarities: ['Rare', 'Legendary'],
    values: { Rare: 1, Legendary: 2 },
    unique: 'rarity',
    typeFilter: ['Battery']
  },
  'Feel The Gale': {
    title: 'Feel The Gale',
    icon: '🌪️',
    rarities: ['Rare', 'Legendary'],
    values: { Rare: 1, Legendary: 2 },
    unique: 'kind',
    typeFilter: ['Wind']
  },
  "Time's Up": {
    title: "Time's Up",
    icon: '⏫',
    rarities: ['Epic', 'Legendary'],
    values: { Epic: 2, Legendary: 3 },
    unique: 'kind',
    typeFilter: ['Time']
  },
  "Time's Down": {
    title: "Time's Down",
    icon: '⏬',
    rarities: ['Epic', 'Legendary'],
    values: { Epic: 2, Legendary: 3 },
    unique: 'kind',
    typeFilter: ['Time']
  },
  'Triple Strike': {
    title: 'Triple Strike',
    icon: '☄️',
    rarities: ['Epic'],
    values: { Epic: 3 },
    unique: 'kind',
    typeFilter: ['Meteor']
  },
  'Hot Tub': {
    title: 'Hot Tub',
    icon: '♨️',
    rarities: ['Rare'],
    values: { Rare: 0.05 },
    unique: 'kind',
    typeFilter: ['Meteor']
  },
  'Holy Gifting': {
    title: 'Holy Gifting',
    icon: '✨',
    rarities: ['Rare'],
    values: { Rare: 1 },
    unique: 'kind',
    typeFilter: ['Light']
  },
  'Modified Electric': {
    title: 'Modified Electric',
    icon: '⚡',
    rarities: ['Epic'],
    values: { Epic: 1 },
    unique: 'kind',
    typeFilter: ['Electric']
  },
  'Undead Fitting': {
    title: 'Undead Fitting',
    icon: '🧟',
    rarities: ['Common', 'Rare', 'Epic', 'Legendary'],
    values: { Common: 0.5, Rare: 0.6, Epic: 0.75, Legendary: 1 },
    unique: 'kind',
    typeFilter: ['Zombie']
  },
  'Soul Fest': {
    title: 'Soul Fest',
    icon: '🔷',
    rarities: ['Common', 'Epic'],
    values: { Common: 0.25, Epic: 0.5 },
    typeFilter: ['Soul']
  },
  "Reaper's Grace": {
    title: "Reaper's Grace",
    icon: '💀',
    rarities: ['Common', 'Rare'],
    values: { Common: 1, Rare: 2 },
    typeFilter: ['Death']
  },
  'Mighty Wind': {
    title: 'Mighty Wind',
    icon: '🌪️',
    rarities: ['Epic'],
    values: { Epic: 2 },
    unique: 'kind',
    typeFilter: ['Wind']
  },
  'Arctic Blizzard': {
    title: 'Arctic Blizzard',
    icon: '❄️',
    rarities: ['Legendary'],
    values: { Legendary: 1 },
    unique: 'kind',
    typeFilter: ['Ice']
  },
  'Flame Strike': {
    title: 'Flame Strike',
    icon: '🔥',
    rarities: ['Common'],
    values: { Common: 3 },
    unique: 'kind',
    typeFilter: ['Fire'],
    grantSkillIndex: 1
  },
  'Sneaky Smug': {
    title: 'Sneaky Smug',
    icon: '🤫',
    rarities: ['Rare'],
    values: { Rare: 2 },
    unique: 'kind',
    typeFilter: ['Assassin']
  },
  'Fractural Stacking': {
    title: 'Fractural Stacking',
    icon: '🜂',
    rarities: ['Common', 'Rare'],
    values: { Common: 1, Rare: 2 },
    typeFilter: ['Crack']
  },
  'Moisturising Melody': {
    title: 'Moisturising Melody',
    icon: '🎵',
    rarities: ['Epic'],
    values: { Epic: 1 },
    unique: 'kind',
    typeFilter: ['Reverse']
  },
  'Awakened Dominion': {
    title: 'Awakened Dominion',
    icon: '👑',
    rarities: ['Epic'],
    values: { Epic: 1 },
    unique: 'kind',
    typeFilter: ['Solitude']
  },
  'Gas Giant': {
    title: 'Gas Giant',
    icon: '🪐',
    rarities: ['Legendary'],
    values: { Legendary: DUNGEON_SOLAR_IGNITION_RATE },
    unique: 'kind',
    typeFilter: ['Solar']
  },
  'Entrapped Heat': {
    title: 'Entrapped Heat',
    icon: '☀️',
    rarities: ['Epic'],
    values: { Epic: 1 },
    unique: 'kind',
    typeFilter: ['Solar']
  },
  'Holy Sword': {
    title: 'Holy Sword',
    icon: '🗡️',
    rarities: ['Rare'],
    values: { Rare: 0.2 },
    unique: 'kind',
    typeFilter: ['Sword'],
    grantSkillIndex: 0
  },
  'Dazzling Rain': {
    title: 'Dazzling Rain',
    icon: '🌫️',
    rarities: ['Legendary'],
    values: { Legendary: 2 },
    unique: 'kind',
    typeFilter: ['Drizzle']
  },
  'Multilock': {
    title: 'Multilock',
    icon: '⛓️',
    rarities: ['Rare', 'Legendary'],
    values: { Rare: 1, Legendary: 2 },
    typeFilter: ['Lock']
  },
  'Lock Range': {
    title: 'Lock Range',
    icon: '🔗',
    rarities: ['Epic'],
    values: { Epic: 1 },
    typeFilter: ['Lock']
  },
  'Overcharged': {
    title: 'Overcharged',
    icon: '🔌',
    rarities: ['Epic'],
    values: { Epic: 1 },
    unique: 'kind',
    typeFilter: ['Discharge']
  },
  'Liquid Split': {
    title: 'Liquid Split',
    icon: '🫧',
    rarities: ['Common', 'Rare'],
    values: { Common: 1, Rare: 2 },
    typeFilter: ['Bubble']
  },
  'Linked Clusters': {
    title: 'Linked Clusters',
    icon: '🫧',
    rarities: ['Rare', 'Legendary'],
    values: { Rare: 1, Legendary: 2 },
    typeFilter: ['Bubble']
  },
  'Adversarial Consumption': {
    title: 'Adversarial Consumption',
    icon: '🔷',
    rarities: ['Legendary'],
    values: { Legendary: 1 },
    unique: 'kind',
    typeFilter: ['Soul']
  }
};

// Derived from the card configs so a grant's slot has one source of truth alongside its typeFilter.
export const DUNGEON_CARD_GRANT_INDICES = Object.fromEntries(
  Object.entries(CARD_CONFIGS)
    .filter(([, config]) => config.grantSkillIndex !== undefined)
    .map(([kind, config]) => [kind, config.grantSkillIndex])
) as Readonly<Record<'Gunned Down' | 'Broken Beyond' | 'Card Swarm' | 'Flame Strike' | 'Holy Sword', number>>;

const DUNGEON_CARD_RARITY_COLORS: Record<DungeonCardRarity, string> = {
  Common: '#d6d9de',
  Rare: '#7ddcff',
  Epic: '#d98cff',
  Legendary: '#ffd84d'
};

const DUNGEON_CARD_UI: Record<DungeonCardKind, (value: number, typeName: string) => string> = {
  'Dice Health': (value, typeName) => `Gives ${typeName} +${Math.round(value * 100)}% bonus max HP.`,
  'Dice Attack': (value, typeName) => `Gives ${typeName} +${Math.round(value * 100)}% bonus damage.`,
  'Dice Range': (value, typeName) => `Gives ${typeName} +${value} bonus basic attack range.`,
  'Dice Regen': (value, typeName) => `Your ${typeName} rejuvenates ${Math.round(value * 100)}% of its max HP at the end of combat.`,
  'Dice Mana Charge': (value, typeName) => `Your ${typeName} gains +${value} mana charge at the start of combat.`,
  'Dice Armor': (value, typeName) => `Gives ${typeName} ${Math.round(value * 100)}% damage reduction.`,
  'Dice Projectile Count': (value, typeName) => `Adds +${value} projectile${value === 1 ? '' : 's'} to each basic attack from your ${typeName}.`,
  'Dice Attack Count': (value, typeName) => `Increases the attacks your ${typeName} can make each combat by ${value}.`,
  'Dice Body Shifter': (value, typeName) => `Converts your ${typeName}'s dice body into a D${value}, rolling pips from 1 to ${value}.`,
  'Die Revive': (value, typeName) => `Gives ${typeName} ${value === 1 ? 'one immediate revive' : `${value} immediate revives`} when defeated.`,
  'Gunned Down': (value) => {
    const scopeCard = getDungeonScopeMarkCard('Gunned Down');
    const modifiers = scopeCard?.skill.modifiers ?? {};
    const chance = formatPercent(modifiers.scopeChance ?? 1);
    const multiplier = modifiers.scopeDamageMult ?? 10;
    const killBonus = formatPercent(modifiers.scopeDamageIncreasePerStack ?? 0);
    const board = getDungeonScopeMarkBoardLabel(getDungeonScopeMarkMetadata('Gunned Down')?.boardOrigin ?? 'player');
    return `Adds ${value} scope marks on ${board}. ${DUNGEON_SCOPE_MARK_INFILTRATION_COPY} Sniper Dice on this mark has a ${chance} chance of firing a powerful sniper shot that does ${multiplier}x of Sniper's basic attack damage. Foes defeated by this shot gives all friendly Sniper Dice +${killBonus} damage to their scope shot.`;
  },
  'Broken Beyond': (value, typeName) => `Gives ${typeName} the Active skill Slugfest that lets it fire 8 quick successive shots at random foes for 60 damage each. Mana needed: 8.`,
  'Card Swarm': (value, typeName) => `Gains ${value} orbiting cards that encircle ${typeName}, causing 150% of the random damage it deals.`,
  'Mega Growth': (value, typeName) => `${typeName} upgrades in attack counts by ${value} instead of the usual 1!`,
  'Acid Rain': (value, typeName) => `${typeName}'s Heavy Rain also poisons all caught enemy dice in the storm for ${value} turns equal to its basic attack damage.`,
  'Ascendance': (value) => `Transcendence Dice keeps The Transcendence for ${value} additional turn${value === 1 ? '' : 's'} after transforming.`,
  'Rampage': (value, typeName) => `While Blood Frenzy is active; ${typeName} additionally deals splash damage equal to its basic attack!`,
  'Infinite Cycling': (value) => `Battery Dice's Quick Charge grants +${value} additional mana to all allies.`,
  'Feel The Gale': (value) => `Wind Dice's Gale Tempo lasts ${value} additional turn${value === 1 ? '' : 's'}.`,
  "Time's Up": (value) => `Temporal Acceleration grants ${value} attack counts to matching allies instead of 1.`,
  "Time's Down": (value) => `Temporal Dilation removes ${value} attack counts from matching foes instead of 1.`,
  'Triple Strike': () => 'Meteor Strike strikes up to 3 times at random enemy tiles!',
  'Hot Tub': (value) => `Lava pools spawned by Meteor Strike also apply Ignition to foes sitting on them, causing ${Math.round(value * 100)}% of maximum HP damage for ${DUNGEON_IGNITION_DURATION} turns.`,
  'Holy Gifting': (value, typeName) => `${typeName} also buffs a random other ally with +${value} attack count.`,
  'Modified Electric': () => 'Chain Spark has no cap on the number of targets it can chain onto; lookup range reduced to 1 tile.',
  'Undead Fitting': (value) => `Raised Zombies spawn with ${Math.round(value * 100)}% of their current HP.`,
  'Soul Fest': (value, typeName) => `${typeName}'s Soul Harvest soul bonus is ${Math.round(value * 100)}% more effective.`,
  "Reaper's Grace": (value) => `Reaper's Touch takes ${value} less mana to charge up. Only applies in Death's alternate form.`,
  'Mighty Wind': () => 'Gale Tempo now shoots three times as many attacks instead of twice as many.',
  'Arctic Blizzard': () => 'Chill Lock coats all affected foes with arctic breeze, as if they were out of place!',
  'Flame Strike': (value) => `Grants "Flame Strike" active skill that lets the die whip out a lash of flame, causing ${Math.round(value * 100)}% of its basic attack to all foes caught by it.`,
  'Sneaky Smug': () => 'Striking a foe whilst infiltrating also stuns them for 2 turns!',
  'Fractural Stacking': (value) => `Can apply ${value} additional status stack(s) on the same foe at maximum.`,
  'Moisturising Melody': (_value, typeName) => `${typeName}'s tunes bring up the hype in town, and continues to keep going in party anthem!`,
  'Awakened Dominion': (_value, typeName) => `${typeName} no longer loses its effect while next to allies.`,
  'Gas Giant': (_value, typeName) => `${typeName} causes severe pain and suffering to foes in its Solar Form, inflicting strong ignition every attack!`,
  'Entrapped Heat': (_value, typeName) => `${typeName} retains the Solar Form for an additional turn.`,
  'Holy Sword': (value, typeName) => `Gives ${typeName} a ${Math.round(value * 100)}% chance for its basic attack to become a Holy Sword strike, dealing ${Math.round(DUNGEON_HOLY_SWORD_PROPORTIONAL_AMOUNT * 100)}% of the target's current HP as damage. Only ${Math.round(DUNGEON_HOLY_SWORD_BOSS_EFFECTIVENESS * 100)}% effective against bosses.`,
  'Dazzling Rain': (value, typeName) => `Foes caught by the dry ice in ${typeName}'s frosty drizzle are slowed for ${value} turns!`,
  'Multilock': (value) => `Can lock ${value} additional ${value === 1 ? 'foe' : 'foes'} behind chains.`,
  'Lock Range': (value) => `Longer chains extend the reach of locks by ${value} tile${value === 1 ? '' : 's'}.`,
  'Overcharged': (_value, typeName) => `${typeName} becomes immune to negative status effects, consuming each one for a permanent damage boost.`,
  'Liquid Split': (value, typeName) => `${typeName} can cast ${value} additional bubble${value === 1 ? '' : 's'} on allies.`,
  'Linked Clusters': (value, typeName) => `${value} additional bubble${value === 1 ? '' : 's'} can be stacked on allies simultaneously.`,
  'Adversarial Consumption': (_value, typeName) => `${typeName} feasts on enemy souls, capturing them as they get taken out!`
};

function createZeroEffects(): DungeonCardEffects {
  return {
    healthBonusRate: 0,
    attackBonusRate: 0,
    rangeBonus: 0,
    regenRate: 0,
    manaCharge: 0,
    armorReduction: 0,
    projectileCount: 0,
    attackCount: 0,
    bodySides: 0,
    extraRevives: 0,
    cardOrbitCount: 0,
    cardOrbitDamageRate: 0,
    acidRainTurns: 0,
    acidRainStatus: DUNGEON_ACID_RAIN_STATUS,
    dazzlingRainTurns: 0,
    dazzlingRainStatus: DUNGEON_DAZZLING_RAIN_STATUS,
    transformDurationBonus: 0,
    rampageSplashRate: 0,
    grantedSkills: [],
    skillOverlays: [],
    ignitionRate: 0,
    soulBonusMultiplier: 1
  };
}

export function createDungeonCardState(): DungeonCardState {
  return {
    cards: [],
    killsTowardNext: 0,
    cardsPicked: 0,
    pendingDraws: 0,
    shufflesUsed: 0,
    draftShuffles: 0,
    scopeMarks: []
  };
}

export function getDungeonCardRarityRoll(rng: () => number): DungeonCardRarity {
  const roll = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
  if (roll < 0.55) return 'Common';
  if (roll < 0.85) return 'Rare';
  if (roll < 0.975) return 'Epic';
  return 'Legendary';
}

export function isDungeonCardUniqueDraw(state: DungeonCardStateView): boolean {
  const picks = Number.isFinite(state.cardsPicked) ? Math.max(0, Math.floor(state.cardsPicked)) : 0;
  return (picks + 1) % DUNGEON_CARD_UNIQUE_DRAW_INTERVAL === 0;
}

export function getDungeonCardUniqueDrawRarityRoll(rng: () => number): DungeonCardRarity {
  const roll = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
  if (roll < 0.2) return 'Common';
  if (roll < 0.6) return 'Rare';
  if (roll < 0.9) return 'Epic';
  return 'Legendary';
}

export function getDungeonCardNonUniqueDrawRarityRoll(rng: () => number): DungeonCardRarity {
  const roll = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
  if (roll < 0.6) return 'Rare';
  if (roll < 0.9) return 'Epic';
  return 'Legendary';
}

export function getDungeonCardKillsRequired(state: DungeonCardStateView): number {
  return DUNGEON_CARD_BASE_KILLS + Math.floor(Math.max(0, state.cardsPicked) / DUNGEON_CARD_BASE_KILLS);
}

export function getDungeonCardShuffleCost(state: DungeonCardStateView): number | null {
  const draftShuffles = Number.isFinite(state.draftShuffles) ? Math.max(0, Math.floor(state.draftShuffles)) : 0;
  if (draftShuffles === 0) return 10;
  if (draftShuffles === 1) return 20;
  return null;
}

export function canShuffleDungeonCards(state: DungeonCardStateView): boolean {
  const draftShuffles = Number.isFinite(state.draftShuffles) ? Math.max(0, Math.floor(state.draftShuffles)) : 0;
  return draftShuffles < 2;
}

export function getDungeonCardKey(kind: DungeonCardKind, rarity: DungeonCardRarity, typeId: string): string {
  return `${kind}:${rarity}:${typeId}`;
}

export function createDungeonCard(kind: DungeonCardKind, rarity: DungeonCardRarity, typeId: string): DungeonCard {
  return {
    key: getDungeonCardKey(kind, rarity, typeId),
    title: CARD_CONFIGS[kind].title,
    rarity,
    kind,
    typeId
  };
}

export function getDungeonCardIcon(kind: DungeonCardKind): string {
  return CARD_CONFIGS[kind].icon;
}

export function getDungeonCardRarityColor(rarity: DungeonCardRarity): string {
  return DUNGEON_CARD_RARITY_COLORS[rarity];
}

export function getDungeonCardRarities(kind: DungeonCardKind): readonly DungeonCardRarity[] {
  return CARD_CONFIGS[kind].rarities;
}

export function getDungeonCardValue(kind: DungeonCardKind, rarity: DungeonCardRarity): number {
  return CARD_CONFIGS[kind].values[rarity] ?? 0;
}

export function getDungeonCardMaxStacks(card: DungeonCard): number {
  return CARD_CONFIGS[card.kind].unique ? 1 : DUNGEON_CARD_MAX_STACKS;
}

function getCardStackKey(card: DungeonCard): string {
  return `${card.kind}:${card.rarity}:${card.typeId}`;
}

export function getDungeonCardStackCount(state: DungeonCardStateView, card: DungeonCard): number {
  const stackKey = getCardStackKey(card);
  return state.cards.filter((owned) => getCardStackKey(owned) === stackKey).length;
}

export function dungeonCardsConflict(a: DungeonCard, b: DungeonCard): boolean {
  if (a.kind !== b.kind) return false;
  const config = CARD_CONFIGS[a.kind];
  if (config.unique === 'kind') return true;
  if (config.unique === 'type') return a.typeId === b.typeId;
  if (config.unique === 'rarity') return a.rarity === b.rarity && a.typeId === b.typeId;
  return false;
}

export function canAddDungeonCard(state: DungeonCardStateView, card: DungeonCard): boolean {
  if (!card.typeId || !DUNGEON_CARD_KINDS.includes(card.kind)) return false;
  const config = CARD_CONFIGS[card.kind];
  if (!config.rarities.includes(card.rarity)) return false;
  if (config.typeFilter && !config.typeFilter.includes(card.typeId)) return false;
  if (config.excludeTypeIds?.includes(card.typeId)) return false;
  if (getDungeonCardStackCount(state, card) >= getDungeonCardMaxStacks(card)) return false;
  if (config.unique === 'type') {
    return !state.cards.some((owned) => owned.kind === card.kind && owned.typeId === card.typeId);
  }
  if (config.unique === 'kind') {
    return !state.cards.some((owned) => owned.kind === card.kind);
  }
  if (config.unique === 'rarity') {
    return !state.cards.some((owned) => owned.kind === card.kind && owned.rarity === card.rarity && owned.typeId === card.typeId);
  }
  return true;
}

export function registerDungeonCardKills(state: DungeonCardStateView, kills: number): DungeonCardState {
  const count = Number.isFinite(kills) ? Math.max(0, Math.floor(kills)) : 0;
  if (count === 0) return cloneDungeonCardState(state);
  let killsTowardNext = Math.max(0, Math.floor(state.killsTowardNext)) + count;
  let pendingDraws = Math.max(0, Math.floor(state.pendingDraws));
  const required = getDungeonCardKillsRequired(state);
  while (killsTowardNext >= required) {
    killsTowardNext -= required;
    pendingDraws += 1;
  }
  return {
    ...cloneDungeonCardState(state),
    killsTowardNext,
    pendingDraws
  };
}

export function claimDungeonCardKill(creditedInstanceIds: Set<string>, instanceId: string): boolean {
  if (creditedInstanceIds.has(instanceId)) return false;
  creditedInstanceIds.add(instanceId);
  return true;
}

export function registerDungeonCardDefeat(state: DungeonCardStateView, isBoss: boolean): DungeonCardState {
  const next = registerDungeonCardKills(state, 1);
  if (!isBoss) return next;
  return {
    ...next,
    pendingDraws: Math.max(0, Math.floor(next.pendingDraws)) + 1
  };
}

/**
 * A granted skill targets a skill index on the card's die. Picking the same card twice rewrites the
 * same index, and a renamed skill still applies because nothing looks it up by title or key.
 */
function addGrantedSkill(current: DungeonCardEffects, skill: DiceSkillDefinition, skillIndex: number): void {
  const grant: DungeonCardGrant = { skill, skillIndex };
  const existing = current.grantedSkills.findIndex((candidate) => candidate.skillIndex === skillIndex);
  if (existing >= 0) current.grantedSkills[existing] = grant;
  else current.grantedSkills.push(grant);
}

export function pickDungeonCard(state: DungeonCardStateView, card: DungeonCard): DungeonCardState {
  if (!canAddDungeonCard(state, card)) return cloneDungeonCardState(state);
  return {
    ...cloneDungeonCardState(state),
    cards: [...state.cards, card],
    cardsPicked: Math.max(0, Math.floor(state.cardsPicked)) + 1,
    pendingDraws: Math.max(0, Math.floor(state.pendingDraws) - 1)
  };
}

export function resolveImmediateDungeonCardRevive(input: {
  extraRevives: number;
  previousRevives: number;
}): number | null {
  const allowed = Math.max(0, Math.floor(input.extraRevives));
  const used = Math.max(0, Math.floor(input.previousRevives));
  return used < allowed ? used + 1 : null;
}

export function getDungeonCardEffects(state: DungeonCardStateView, typeId: string): DungeonCardEffects {
  const effects = createZeroEffects();
  if (!typeId) return effects;
  let fractureMaxStacks = 1;
  let reaperManaDiscount = 0;
  const resolved = state.cards.reduce<DungeonCardEffects>((current, card) => {
    if (card.typeId !== typeId) return current;
    const value = getDungeonCardValue(card.kind, card.rarity);
    const scopeCard = getDungeonScopeMarkCard(card.kind);
    if (scopeCard) {
      addGrantedSkill(current, scopeCard.skill, scopeCard.grantSkillIndex);
      return current;
    }
    if (value <= 0) return current;
    if (card.kind === 'Dice Health') current.healthBonusRate += value;
    else if (card.kind === 'Dice Attack') current.attackBonusRate += value;
    else if (card.kind === 'Dice Range') current.rangeBonus += value;
    else if (card.kind === 'Dice Regen') current.regenRate += value;
    else if (card.kind === 'Dice Mana Charge') current.manaCharge += value;
    else if (card.kind === 'Dice Armor') current.armorReduction = Number((1 - (1 - current.armorReduction) * (1 - Math.max(0, Math.min(0.95, value)))).toFixed(6));
    else if (card.kind === 'Dice Projectile Count') current.projectileCount += value;
    else if (card.kind === 'Dice Attack Count') current.attackCount += value;
    else if (card.kind === 'Dice Body Shifter') current.bodySides = value;
    else if (card.kind === 'Die Revive' && !CARD_CONFIGS['Die Revive'].excludeTypeIds?.includes(card.typeId)) current.extraRevives += Math.max(0, Math.floor(value));
    else if (card.kind === 'Broken Beyond') {
      addGrantedSkill(current, DUNGEON_SLUGFEST_SKILL, DUNGEON_CARD_GRANT_INDICES['Broken Beyond']);
    } else if (card.kind === 'Card Swarm') {
      current.cardOrbitCount = Math.max(current.cardOrbitCount, Math.max(0, Math.floor(value)));
      current.cardOrbitDamageRate = DUNGEON_CARD_SWARM_DAMAGE_RATE;
      getDungeonCardSwarmSkills(value).forEach((skill, slot) =>
        addGrantedSkill(current, skill, DUNGEON_CARD_GRANT_INDICES['Card Swarm'] + slot)
      );
    } else if (card.kind === 'Mega Growth') {
      const modifiers = { growthDelta: Math.max(1, Math.floor(value)) };
      current.skillOverlays.push({
        effect: 'growth',
        title: card.typeId === 'BrokenGrowth' ? 'Corrupted Growth' : 'Exponential Growth',
        skillIndex: 0,
        modifiers
      });
    } else if (card.kind === 'Acid Rain') {
      current.skillOverlays.push({ effect: 'heavy-rain', title: 'Heavy Rain', skillIndex: 0 });
      current.acidRainTurns = Math.max(current.acidRainTurns, Math.max(0, Math.floor(value)));
      current.acidRainStatus = DUNGEON_ACID_RAIN_STATUS;
    } else if (card.kind === 'Ascendance') {
      current.skillOverlays.push({ effect: 'transform-duration', title: 'Transcendence', skillIndex: 0 });
      current.transformDurationBonus = Math.max(current.transformDurationBonus, Math.max(0, Math.floor(value)));
    } else if (card.kind === 'Rampage') {
      current.skillOverlays.push({ effect: 'rampage-splash', title: 'Blood Frenzy', skillIndex: 0 });
      current.rampageSplashRate = Math.max(current.rampageSplashRate, Math.max(0, value));
    } else if (card.kind === 'Infinite Cycling') current.skillOverlays.push({ effect: 'quick-charge', title: 'Quick Charge', skillIndex: 0, modifierDelta: { allyManaGain: Math.max(0, Math.floor(value)) } });
    else if (card.kind === 'Feel The Gale') current.skillOverlays.push({ effect: 'gale-tempo', title: 'Gale Tempo', skillIndex: 0, modifierDelta: { skillDuration: Math.max(0, Math.floor(value)) } });
    else if (card.kind === "Time's Up") current.skillOverlays.push({ effect: 'temporal-acceleration', title: 'Temporal Acceleration', skillIndex: 0, modifiers: { pipMatchAllyAttackDelta: Math.max(1, Math.floor(value)) } });
    else if (card.kind === "Time's Down") current.skillOverlays.push({ effect: 'temporal-dilation', title: 'Temporal Dilation', skillIndex: 1, modifiers: { pipMatchFoeAttackDelta: -Math.max(1, Math.floor(value)) } });
    else if (card.kind === 'Triple Strike') {
      const modifiers = { meteorCount: Math.max(1, Math.floor(value)), meteorRandomOrientation: true };
      current.skillOverlays.push({ effect: 'meteor-strike', title: 'Triple Strike', skillIndex: 0, modifiers, manaNeededCap: 7 });
    } else if (card.kind === 'Hot Tub') {
      current.skillOverlays.push({ effect: 'meteor-ignition', title: 'Meteor Strike', skillIndex: 0 });
      current.ignitionRate = Math.max(current.ignitionRate, Math.max(0, value));
    } else if (card.kind === 'Holy Gifting') {
      current.skillOverlays.push({ effect: 'radiant-rally', title: 'Radiant Rally', skillIndex: 0, modifiers: { grantAttacksToAlly: Math.max(0, Math.floor(value)) } });
    } else if (card.kind === 'Modified Electric') {
      current.skillOverlays.push({ effect: 'chain-spark', title: 'Chain Spark', skillIndex: 0, modifiers: { chainTargets: -1, chainRange: 1 } });
    } else if (card.kind === 'Undead Fitting') current.skillOverlays.push({ effect: 'zombie-pandemic', title: 'Zombie Pandemic', skillIndex: 0, modifiers: { plaguedDieHealth: Math.max(0, Math.min(1, value)) } });
    else if (card.kind === 'Soul Fest') {
      current.skillOverlays.push({ effect: 'soul-harvest', title: 'Soul Harvest', skillIndex: 0 });
      current.soulBonusMultiplier += Math.max(0, value);
    }
    else if (card.kind === "Reaper's Grace") reaperManaDiscount += Math.max(0, Math.floor(value));
    else if (card.kind === 'Mighty Wind') {
      const modifiers = { projectileCountIncrease: Math.max(1, Math.floor(value)) };
      current.skillOverlays.push({ effect: 'gale-tempo', title: 'Gale Tempo', skillIndex: 0, modifiers, manaNeededCap: 10 });
    } else if (card.kind === 'Arctic Blizzard') {
      current.skillOverlays.push({ effect: 'chill-lock', title: 'Chill Lock', skillIndex: 0, modifiers: { hitsAllFoes: true } });
    } else if (card.kind === 'Flame Strike') {
      addGrantedSkill(current, DUNGEON_FLAME_STRIKE_SKILL, DUNGEON_CARD_GRANT_INDICES['Flame Strike']);
    } else if (card.kind === 'Sneaky Smug') {
      current.skillOverlays.push({ effect: 'backline-breach', title: 'Backline Breach', skillIndex: 0, modifiers: { infiltrationFirstHitStatus: 'stun', stunDuration: Math.max(1, Math.floor(value)) } });
    } else if (card.kind === 'Fractural Stacking') {
      fractureMaxStacks += Math.max(0, Math.floor(value));
    } else if (card.kind === 'Moisturising Melody') {
      current.skillOverlays.push({ effect: 'awakening-melody', title: 'Awakening Melody', skillIndex: 0, modifiers: { reverseLimit: -1, reverseCooldown: 0 } });
    } else if (card.kind === 'Awakened Dominion') {
      current.skillOverlays.push({ effect: 'lonely-dominion', title: 'Lonely Dominion', skillIndex: 0, modifiers: { checkForAdjacentAllies: false } });
    } else if (card.kind === 'Gas Giant') {
      current.skillOverlays.push({
        effect: 'solar-ignition',
        title: "Scorchin' Hot",
        skillIndex: 0,
        form: 'transform',
        modifiers: {
          hasSplash: true,
          splashDamageRate: 1.5,
          statusEffect: 'ignition',
          ignitionRate: DUNGEON_SOLAR_IGNITION_RATE,
          ignitionDuration: DUNGEON_SOLAR_IGNITION_TURNS
        }
      });
      current.skillOverlays.push({ effect: 'solar-heatwave', title: 'Heatwave', skillIndex: 1, form: 'transform', modifiers: { heatwaveRadius: DUNGEON_SOLAR_HEATWAVE_RADIUS } });
    } else if (card.kind === 'Entrapped Heat') {
      current.skillOverlays.push({ effect: 'solar-duration', title: 'Blazing Sun', skillIndex: 0 });
      current.transformDurationBonus = Math.max(current.transformDurationBonus, Math.max(0, Math.floor(value)));
    } else if (card.kind === 'Holy Sword') {
      addGrantedSkill(current, getDungeonHolySwordSkill(value), DUNGEON_CARD_GRANT_INDICES['Holy Sword']);
    } else if (card.kind === 'Dazzling Rain') {
      current.skillOverlays.push({ effect: 'heavy-rain', title: 'Heavy Rain', skillIndex: 0 });
      current.dazzlingRainTurns = Math.max(current.dazzlingRainTurns, Math.max(0, Math.floor(value)));
      current.dazzlingRainStatus = DUNGEON_DAZZLING_RAIN_STATUS;
    } else if (card.kind === 'Multilock') {
      current.skillOverlays.push({ effect: 'sealed-in', title: 'Sealed In', skillIndex: 0, modifierDelta: { numLocks: Math.max(0, Math.floor(value)) } });
    } else if (card.kind === 'Lock Range') {
      current.skillOverlays.push({ effect: 'sealed-in', title: 'Sealed In', skillIndex: 0, modifierDelta: { lockRange: Math.max(0, Math.floor(value)) } });
    } else if (card.kind === 'Overcharged') {
      current.skillOverlays.push({
        effect: 'overloaded-electrons',
        title: 'Overloaded Electrons',
        skillIndex: 0,
        modifiers: {
          immuneToNegativeStatusEffects: true,
          consumeStatusForPermanentBoost: true
        }
      });
    } else if (card.kind === 'Liquid Split') {
      current.skillOverlays.push({ effect: 'bubble-self', title: 'Self-Bubbling', skillIndex: 0, modifierDelta: { bubbleCount: Math.max(0, Math.floor(value)) } });
      current.skillOverlays.push({ effect: 'bubble-ally', title: 'Bubble Shield', skillIndex: 1, modifierDelta: { bubbleCount: Math.max(0, Math.floor(value)) } });
    } else if (card.kind === 'Linked Clusters') {
      current.skillOverlays.push({ effect: 'bubble-self', title: 'Self-Bubbling', skillIndex: 0, modifierDelta: { maxBubbleStacks: Math.max(0, Math.floor(value)) } });
      current.skillOverlays.push({ effect: 'bubble-ally', title: 'Bubble Shield', skillIndex: 1, modifierDelta: { maxBubbleStacks: Math.max(0, Math.floor(value)) } });
    } else if (card.kind === 'Adversarial Consumption') {
      current.skillOverlays.push({ effect: 'soul-harvest', title: 'Soul Harvest', skillIndex: 0, modifiers: { conjureType: 'both' } });
    }
    return current;
  }, effects);
  if (fractureMaxStacks > 1) {
    resolved.skillOverlays.push({ effect: 'loose-defence', title: 'Loose Defence', skillIndex: 0, modifiers: { maxStacks: fractureMaxStacks } });
  }
  if (reaperManaDiscount > 0) {
    resolved.skillOverlays.push({
      effect: 'reaper-mana',
      title: "Reaper's Touch",
      skillIndex: 0,
      form: 'transform',
      manaNeededCap: Math.max(1, 12 - reaperManaDiscount)
    });
  }
  return resolved;
}

export function combineDungeonScopeMarkBoardOrigins(origins: Iterable<unknown>): DungeonScopeMarkBoardOrigin {
  const normalized = new Set<DungeonScopeMarkBoardOrigin>();
  for (const origin of origins) normalized.add(resolveDungeonScopeMarkBoardOrigin(origin));
  if (normalized.size === 0) return 'player';
  if (normalized.size > 1 || normalized.has('both')) return 'both';
  return normalized.has('opponent') ? 'opponent' : 'player';
}

export function cardHasDungeonScopeMarks(kind: DungeonCardKind): boolean {
  return getDungeonScopeMarkCard(kind) !== undefined;
}

export function getDungeonScopeMarkCount(state: DungeonCardStateView): number {
  return state.cards.reduce((total, card) => total + (getDungeonScopeMarkMetadata(card.kind)?.count ?? 0), 0);
}

export function getDungeonScopeMarkBoardOrigin(state: DungeonCardStateView): DungeonScopeMarkBoardOrigin {
  return combineDungeonScopeMarkBoardOrigins(state.cards
    .map((card) => getDungeonScopeMarkMetadata(card.kind)?.boardOrigin)
    .filter((origin) => origin !== undefined));
}

export function isDungeonScopeMarkHit(
  marks: readonly number[],
  board: DungeonScopeMarkBoard,
  tileIndex: number
): boolean {
  return marks.includes(getDungeonScopeMarkIndex(board, tileIndex));
}

export function getDungeonScopeMarkBoard(tileIndex: number): DungeonScopeMarkBoard {
  return tileIndex >= DUNGEON_SCOPE_GRID_TILES ? 'enemy' : 'player';
}

export function getDungeonScopeMarkTile(tileIndex: number): number {
  return tileIndex % DUNGEON_SCOPE_GRID_TILES;
}

export function getDungeonScopeMarkIndex(board: DungeonScopeMarkBoard, tileIndex: number): number {
  return (board === 'enemy' ? DUNGEON_SCOPE_GRID_TILES : 0) + tileIndex;
}

function getDungeonScopeMarkBoards(origin: DungeonScopeMarkBoardOrigin): DungeonScopeMarkBoard[] {
  if (origin === 'both') return ['player', 'enemy'];
  return [origin === 'opponent' ? 'enemy' : 'player'];
}

function isDungeonScopeMarkAllowed(tileIndex: number, origin: DungeonScopeMarkBoardOrigin): boolean {
  if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex >= DUNGEON_SCOPE_GRID_TILES * 2) return false;
  if (origin === 'both') return true;
  const board = getDungeonScopeMarkBoard(tileIndex);
  return origin === 'opponent' ? board === 'enemy' : board === 'player';
}

export function drawDungeonScopeMarks(
  count: number,
  boardOrigin: DungeonScopeMarkBoardOrigin = 'player',
  rng: () => number = Math.random
): number[] {
  const pool = getDungeonScopeMarkBoards(boardOrigin)
    .flatMap((board) => Array.from({ length: DUNGEON_SCOPE_GRID_TILES }, (_, tile) => getDungeonScopeMarkIndex(board, tile)));
  const target = Math.min(pool.length, Math.max(0, Math.floor(count)));
  for (let index = pool.length - 1; index > 0; index--) {
    const roll = Math.max(0, Math.min(0.999999, Number(rng()) || 0));
    const swapIndex = Math.floor(roll * (index + 1));
    [pool[index], pool[swapIndex]] = [pool[swapIndex]!, pool[index]!];
  }
  return pool.slice(0, target);
}

export function resolveDungeonScopeMarkTiles(
  marks: readonly number[],
  count: number,
  boardOrigin: DungeonScopeMarkBoardOrigin,
  rng: () => number = Math.random
): readonly number[] {
  const capacity = getDungeonScopeMarkBoards(boardOrigin).length * DUNGEON_SCOPE_GRID_TILES;
  const target = Math.min(capacity, Math.max(0, Math.floor(count)));
  if (target === 0) return [];
  if (marks.length === target && new Set(marks).size === target && marks.every((mark) => isDungeonScopeMarkAllowed(mark, boardOrigin))) return marks;
  return drawDungeonScopeMarks(target, boardOrigin, rng);
}

export function ensureDungeonScopeMarks(state: DungeonCardState, rng: () => number = Math.random): DungeonCardState {
  const target = getDungeonScopeMarkCount(state);
  if (target === 0) return state.scopeMarks.length > 0 ? { ...state, scopeMarks: [] } : state;
  const marks = resolveDungeonScopeMarkTiles(state.scopeMarks, target, getDungeonScopeMarkBoardOrigin(state), rng);
  return marks === state.scopeMarks ? state : { ...state, scopeMarks: [...marks] };
}

/** Card-side scope RNG keeps wave preparation independent from the wave state module. */
export function getDungeonScopeMarkRng(eventKey: string, wave: number, state: DungeonCardStateView): () => number {
  return createDungeonSeededRng(`dungeon-scope-marks:${eventKey}:${wave}:${state.cardsPicked}:${state.shufflesUsed}:v2`);
}

const DUNGEON_METEOR_STRIKE_DESCRIPTION = 'Throws a striking meteor at a random foe on the opposing board, causing {meteorDamage} damage in a plus pattern. Drops lava pools on the hit tile and adjacent tiles in a plus pattern for {meteorPoolDuration} turns. Foes standing in lava take {poolDefinitions[meteorPoolType].damage} damage at the start of combat.';
const DUNGEON_TRIPLE_STRIKE_DESCRIPTION = 'Throws {meteorCount} striking meteors at random tiles on the opposing board, causing {meteorDamage} damage in a plus pattern. Drops lava pools on the hit tile and adjacent tiles in a plus pattern for {meteorPoolDuration} turns. Foes standing in lava take {poolDefinitions[meteorPoolType].damage} damage at the start of combat.';

function replaceCardDescriptionSuffix(description: string, suffixPattern: RegExp, suffix: string): string {
  return `${description.replace(suffixPattern, '').trimEnd()}${suffix}`;
}

interface DungeonSkillDescriptionContext {
  skill: DiceSkillDefinition;
  effects: DungeonCardEffects;
  overlays: DungeonCardEffects['skillOverlays'];
  hasEffect: (effect: DungeonCardSkillEffect) => boolean;
}

type DungeonSkillDescriber = (context: DungeonSkillDescriptionContext) => string | undefined;

function describeMeteorStrike({ effects, hasEffect }: DungeonSkillDescriptionContext): string {
  const triple = hasEffect('meteor-strike');
  const hotTub = hasEffect('meteor-ignition') || effects.ignitionRate > 0;
  const description = triple ? DUNGEON_TRIPLE_STRIKE_DESCRIPTION : DUNGEON_METEOR_STRIKE_DESCRIPTION;
  return hotTub
    ? `${description} Lava pools also apply Ignition: ${Math.round(effects.ignitionRate * 100)}% of maximum HP as damage at the end of each turn for ${DUNGEON_IGNITION_DURATION} turns (75% less effective against bosses).`
    : description;
}

const DUNGEON_SKILL_DESCRIBERS = [
  ['meteor-strike', describeMeteorStrike],
  ['meteor-ignition', describeMeteorStrike],
  ['radiant-rally', () => 'Adds +{allyExtraAttacks} attack count to other friendly dice adjacent to it. Also grants a random other ally +{grantAttacksToAlly} attack count (resets on combat end).'],
  ['chain-spark', () => "Attacks chain on many possible nearby foes on the target's board for {chainDamage} bonus damage."],
  ['soul-harvest', ({ skill, effects, overlays }) => {
    const consumesFoes = overlays.some((overlay) => overlay.modifiers?.conjureType === 'both');
    if (effects.soulBonusMultiplier <= 1 && !consumesFoes) return undefined;
    const baseSoulBoost = skill.modifiers?.soulBoostPercent;
    if (typeof baseSoulBoost !== 'number' || !Number.isFinite(baseSoulBoost)) return undefined;
    const soulBoost = formatPercent(baseSoulBoost * effects.soulBonusMultiplier);
    return consumesFoes
      ? `Conjures defeated souls, ally or foe. {diceDefinitions[Soul].title} gains +${soulBoost} damage and health for each soul conjured.`
      : `Conjures defeated ally souls. {diceDefinitions[Soul].title} gains +${soulBoost} damage and health for each soul conjured.`;
  }],
  ['heavy-rain', ({ skill, effects }) => {
    const acidTurns = effects.acidRainTurns;
    const dazzlingTurns = effects.dazzlingRainTurns;
    if (acidTurns <= 0 && dazzlingTurns <= 0) return undefined;
    const base = skill.description.replace(/ (Every enemy hit|Foes caught).*$/s, '').trimEnd();
    const additions: string[] = [];
    if (acidTurns > 0) {
      additions.push(`Every enemy hit is also poisoned for ${acidTurns} turns, taking this die's basic attack damage each turn.`);
    }
    if (dazzlingTurns > 0) {
      additions.push(`Foes caught in the frosty drizzle are slowed for ${dazzlingTurns} turns!`);
    }
    return `${base} ${additions.join(' ')}`;
  }],
  ['sealed-in', ({ overlays }) => {
    const additionalLocks = overlays.reduce((total, overlay) => total + (overlay.modifierDelta?.numLocks ?? 0), 0);
    if (additionalLocks <= 0) return undefined;
    return 'Locks up to {numLocks} foes in chains within a {lockRange}-tile radius, preventing them from attacking until combat ends.';
  }],
  ['overloaded-electrons', () => 'Becomes immune to negative status effects. Each effect it would suffer is consumed for a permanent +{bonusDamagePerStatus} damage.'],
  ['bubble-self', ({ skill, overlays }) => {
    const carded = overlays.some((overlay) => overlay.effect === 'bubble-self' && overlay.modifierDelta !== undefined);
    if (!carded) return undefined;
    const maxStacks = Math.max(0, Math.floor(skill.modifiers?.maxBubbleStacks ?? 1));
    const count = Math.min(maxStacks, Math.max(0, Math.floor(skill.modifiers?.bubbleCount ?? 1)));
    if (count <= 0 || maxStacks <= 0) return undefined;
    const bubbles = count === 1 ? 'a protective bubble' : `${count} protective bubbles`;
    return `{diceDefinitions[Bubble].title} always starts with ${bubbles} in the match${maxStacks > 1 ? `, stacking up to ${maxStacks} at once` : ''}.`;
  }],
  ['bubble-ally', ({ skill, overlays }) => {
    const carded = overlays.some((overlay) => overlay.effect === 'bubble-ally' && overlay.modifierDelta !== undefined);
    if (!carded) return undefined;
    const count = Math.max(0, Math.floor(skill.modifiers?.bubbleCount ?? 1));
    const maxStacks = Math.max(0, Math.floor(skill.modifiers?.maxBubbleStacks ?? 1));
    if (count <= 0 || maxStacks <= 0) return undefined;
    const bubbles = count === 1 ? 'a protective bubble' : `${count} protective bubbles`;
    const targets = maxStacks > 1 || count === 1 ? 'a random ally' : 'random allies';
    return `{diceDefinitions[Bubble].title} casts ${bubbles} on ${targets}${maxStacks > 1 ? `, stacking up to ${maxStacks} bubbles at once` : ''}. While bubbled, allies gain +{bubbleCriticalChanceIncrease} critical chance.`;
  }],
  ['transform-duration', ({ skill, effects }) => {
    if (effects.transformDurationBonus <= 0) return undefined;
    return replaceCardDescriptionSuffix(
      skill.description,
      / The Transcendence lasts \d+ additional turns?\.$/,
      ` The Transcendence lasts ${effects.transformDurationBonus} additional turn${effects.transformDurationBonus === 1 ? '' : 's'}.`
    );
  }],
  ['rampage-splash', ({ skill, effects }) => {
    if (effects.rampageSplashRate <= 0) return undefined;
    return replaceCardDescriptionSuffix(
      skill.description,
      / While active, its basic attacks also deal splash damage equal to \d+% of the attack\.$/,
      ` While active, its basic attacks also deal splash damage equal to ${formatPercent(effects.rampageSplashRate)} of the attack.`
    );
  }],
  ['temporal-acceleration', ({ overlays }) => {
    const delta = overlays.find((overlay) => overlay.effect === 'temporal-acceleration')?.modifiers?.pipMatchAllyAttackDelta;
    if (typeof delta !== 'number' || delta <= 0) return undefined;
    return `Ally dice matching this die's rolled pip count gain +${delta} attack count${delta === 1 ? '' : 's'} until the next turn.`;
  }],
  ['temporal-dilation', ({ overlays }) => {
    const delta = overlays.find((overlay) => overlay.effect === 'temporal-dilation')?.modifiers?.pipMatchFoeAttackDelta;
    if (typeof delta !== 'number' || delta >= 0) return undefined;
    return `Enemy dice matching this die's rolled pip count lose ${Math.abs(delta)} attack count${delta === -1 ? '' : 's'} until the next turn.`;
  }],
  ['gale-tempo', ({ skill, overlays }) => {
    const mightyWind = overlays.some((overlay) => (overlay.modifiers?.projectileCountIncrease ?? 0) >= 2);
    const extended = overlays.some((overlay) => (overlay.modifierDelta?.skillDuration ?? 0) > 0);
    if (!mightyWind && !extended) return undefined;
    const duration = typeof skill.modifiers?.skillDuration === 'number' && Number.isFinite(skill.modifiers.skillDuration)
      ? Math.max(1, Math.floor(skill.modifiers.skillDuration))
      : 2;
    const attackCount = mightyWind ? 'three times' : 'twice';
    return `Shoots ${attackCount} as many attacks for ${duration} turns without spending an attack, then cannot gain mana again until the effect ends.`;
  }],
  ['reaper-mana', ({ overlays }) => {
    if (overlays.find((overlay) => overlay.effect === 'reaper-mana')?.manaNeededCap === undefined) return undefined;
    return `Instantly kills a target. Bosses instead take {bossDamageRate}x Death Dice's attack as damage.`;
  }],
  ['chill-lock', () => 'Deals {skillDamage} damage to every foe and immediately reduces their current attack count by 1 for {statusDuration} turns.'],
  ['backline-breach', ({ skill, overlays }) => {
    const overlay = overlays.find((candidate) => candidate.effect === 'backline-breach');
    const stunTurns = overlay?.modifiers?.stunDuration ?? 0;
    if (overlay?.modifiers?.infiltrationFirstHitStatus !== 'stun' || stunTurns <= 0) return undefined;
    return replaceCardDescriptionSuffix(
      skill.description,
      / Striking a foe whilst infiltrating also stuns them for \d+ turns?!$/,
      ` Striking a foe whilst infiltrating also stuns them for ${stunTurns} turn${stunTurns === 1 ? '' : 's'}!`
    );
  }],
  ['loose-defence', ({ skill, overlays }) => {
    const maxStacks = overlays.find((overlay) => overlay.effect === 'loose-defence')?.modifiers?.maxStacks;
    const additionalStacks = typeof maxStacks === 'number' ? maxStacks - 1 : 0;
    if (additionalStacks <= 0) return undefined;
    return replaceCardDescriptionSuffix(
      skill.description,
      / Can apply \d+ additional status stack\(s\) on the same foe at maximum\.$/,
      ` Can apply ${additionalStacks} additional status stack(s) on the same foe at maximum.`
    );
  }],
  ['awakening-melody', () => 'Can swap pip counts with any different placed die before combat, with unlimited usage.'],
  ['lonely-dominion', () => "Basic attacks deal bonus damage equal to {targetMaxHpBonusRate} of the target's max HP, even while adjacent to allies."],
  ['solar-ignition', () => `In Solar Form, basic attacks always deal splash damage equal to 150% of its basic attack and apply Ignition: ${Math.round(DUNGEON_SOLAR_IGNITION_RATE * 100)}% of maximum HP as damage at the end of each turn for ${DUNGEON_SOLAR_IGNITION_TURNS} turns.`],
  ['solar-heatwave', () => 'In Solar Form, basic attacks trigger a heatwave around Solar Dice, dealing 150% of basic damage to foes within 2 tiles (5x5).'],
  ['solar-duration', ({ skill, effects }) => {
    if (effects.transformDurationBonus <= 0) return undefined;
    return replaceCardDescriptionSuffix(
      skill.description,
      / The Solar Form lasts \d+ additional turns?\.$/,
      ` The Solar Form lasts ${effects.transformDurationBonus} additional turn${effects.transformDurationBonus === 1 ? '' : 's'}.`
    );
  }]
] as const satisfies ReadonlyArray<readonly [DungeonCardSkillEffect, DungeonSkillDescriber]>;

type UndescribedDungeonCardEffect = 'growth' | 'quick-charge' | 'zombie-pandemic';
type DescribedDungeonCardEffect = Exclude<DungeonCardSkillEffect, UndescribedDungeonCardEffect>;
type DescribedByDungeonTable = (typeof DUNGEON_SKILL_DESCRIBERS)[number][0];
type Assert<T extends true> = T;
type _DungeonDescriptionsAreExhaustive = Assert<Exclude<DescribedDungeonCardEffect, DescribedByDungeonTable> extends never ? true : false>;

function getDungeonCardSkillDescription(
  skill: DiceSkillDefinition,
  effects: DungeonCardEffects,
  transformed: boolean,
  skillIndex: number
): string | undefined {
  const overlays = effects.skillOverlays.filter((overlay) =>
    overlay.skillIndex === skillIndex
    && (overlay.form ?? 'base') === (transformed ? 'transform' : 'base')
  );
  const hasEffect = (effect: DungeonCardSkillEffect): boolean =>
    overlays.some((overlay) => overlay.effect === effect);
  const context: DungeonSkillDescriptionContext = { skill, effects, overlays, hasEffect };
  for (const [effect, describe] of DUNGEON_SKILL_DESCRIBERS) {
    if (hasEffect(effect)) return describe(context);
  }
  return undefined;
}

function applyDungeonCardSkillDescriptions(
  skills: DiceSkillDefinition[],
  effects: DungeonCardEffects,
  transformed: boolean
): DiceSkillDefinition[] {
  return skills.map((skill, skillIndex) => {
    const description = getDungeonCardSkillDescription(skill, effects, transformed, skillIndex);
    return description !== undefined && description !== skill.description ? { ...skill, description } : skill;
  });
}

function scaleGrantedSkillForClass(skill: DiceSkillDefinition, classLevel: number): DiceSkillDefinition {
  const skillDamage = skill.modifiers?.skillDamage;
  if (typeof skillDamage !== 'number' || !Number.isFinite(skillDamage) || skillDamage <= 0) return skill;
  const scaledDamage = Math.max(1, Math.round(skillDamage * getClassMultiplier(classLevel)));
  if (scaledDamage === skillDamage) return skill;
  return { ...skill, modifiers: { ...skill.modifiers, skillDamage: scaledDamage } };
}

function isTransformedDiceDefinition(definition: DiceDefinition): boolean {
  return definition.transformIndex !== undefined;
}

// Card attack is deliberately kept out of the definition: it is one outgoing-damage multiplier resolved at
// damage time, so persisted per-instance definitions (revives, souls, carryover) cannot apply it twice.
export function applyDungeonCardStats(definition: DiceDefinition, effects: DungeonCardEffects, classLevel = 1): DiceDefinition {
  const hasDescriptionEffect = effects.ignitionRate > 0
    || effects.soulBonusMultiplier > 1
    || effects.acidRainTurns > 0
    || effects.dazzlingRainTurns > 0
    || effects.transformDurationBonus > 0
    || effects.rampageSplashRate > 0;
  if (effects.healthBonusRate <= 0 && effects.rangeBonus <= 0 && effects.grantedSkills.length === 0 && effects.skillOverlays.length === 0 && !hasDescriptionEffect) return definition;
  const transformed = isTransformedDiceDefinition(definition);
  let skills = effects.skillOverlays.length > 0
    ? definition.skills.map((skill, skillIndex) => {
      const overlays = effects.skillOverlays.filter((overlay) =>
        overlay.skillIndex === skillIndex
        && (overlay.form ?? 'base') === (transformed ? 'transform' : 'base')
      );
      if (overlays.length === 0) return skill;
      return overlays.reduce((current, overlay) => {
        const relativeMana = overlay.manaNeededDelta !== undefined
          ? Math.max(1, Math.floor((current.manaNeeded ?? 1) + overlay.manaNeededDelta))
          : current.manaNeeded;
        const manaNeeded = overlay.manaNeededCap !== undefined
          ? Math.min(relativeMana ?? 1, overlay.manaNeededCap)
          : relativeMana;
        let modifiers = current.modifiers;
        if (overlay.modifiers) modifiers = { ...(modifiers ?? {}), ...overlay.modifiers };
        if (overlay.modifierDelta) {
          const next = { ...(modifiers ?? {}) } as Record<string, unknown>;
          for (const [key, delta] of Object.entries(overlay.modifierDelta)) {
            if (typeof delta !== 'number' || !Number.isFinite(delta)) continue;
            const currentValue = next[key];
            next[key] = (typeof currentValue === 'number' ? currentValue : 0) + delta;
          }
          modifiers = next as DiceSkillModifier;
        }
        return {
          ...current,
          ...(manaNeeded !== undefined ? { manaNeeded } : {}),
          ...(modifiers !== current.modifiers ? { modifiers } : {})
        };
      }, skill);
    })
    : definition.skills;
  if (effects.grantedSkills.length > 0) {
    const merged = [...skills];
    effects.grantedSkills.forEach(({ skill, skillIndex }) => {
      const scaled = scaleGrantedSkillForClass(skill, classLevel);
      if (skillIndex > merged.length) merged.push(scaled);
      else merged[skillIndex] = scaled;
    });
    skills = merged;
  }
  skills = applyDungeonCardSkillDescriptions(skills, effects, transformed);
  return {
    ...definition,
    health: Math.max(1, Math.round(definition.health * (1 + effects.healthBonusRate))),
    range: Math.max(0, definition.range + effects.rangeBonus),
    skills
  };
}

export function removeDungeonCardHealth(definition: DiceDefinition, effects: DungeonCardEffects): DiceDefinition {
  const rate = Math.max(0, effects.healthBonusRate);
  if (rate <= 0) return definition;
  return { ...definition, health: Math.max(1, Math.floor(definition.health / (1 + rate))) };
}

export function resolveDungeonCardHealthAdjustment(input: {
  maxHealth: number;
  currentHealth: number;
  isDestroyed: boolean;
  uncardedHealth: number;
  previousRate: number;
  nextRate: number;
}): { maxHealth: number; currentHealth: number } {
  const previousRate = Math.max(0, Number.isFinite(input.previousRate) ? input.previousRate : 0);
  const nextRate = Math.max(previousRate, Number.isFinite(input.nextRate) ? input.nextRate : previousRate);
  const storedMaxHealth = Number.isFinite(input.maxHealth) ? Math.max(1, input.maxHealth) : 1;
  const currentMaxHealth = Math.max(
    1,
    storedMaxHealth,
    Math.max(1, Math.round((Number.isFinite(input.uncardedHealth) ? input.uncardedHealth : 1) * (1 + previousRate)))
  );
  const storedCurrentHealth = Number.isFinite(input.currentHealth) ? Math.max(0, input.currentHealth) : currentMaxHealth;
  const normalizedCurrentHealth = input.isDestroyed
    ? 0
    : Math.min(currentMaxHealth, storedCurrentHealth + Math.max(0, currentMaxHealth - storedMaxHealth));
  const baseMaxHealth = previousRate > 0 ? currentMaxHealth / (1 + previousRate) : currentMaxHealth;
  const nextMaxHealth = Math.max(currentMaxHealth, Math.max(1, Math.round(baseMaxHealth * (1 + nextRate))));
  const gainedMaxHealth = Math.max(0, nextMaxHealth - currentMaxHealth);
  return {
    maxHealth: nextMaxHealth,
    currentHealth: input.isDestroyed ? 0 : Math.min(nextMaxHealth, normalizedCurrentHealth + gainedMaxHealth)
  };
}

export function getDungeonCardDamageMultiplier(effects: DungeonCardEffects | undefined): number {
  return 1 + Math.max(0, effects?.attackBonusRate ?? 0);
}

export function resolveHolySwordDamage(input: {
  currentHealth: number;
  maxHealth: number;
  amount: number;
  type?: 'current' | 'max';
  isBoss: boolean;
}): number {
  const reference = input.type === 'max' ? input.maxHealth : input.currentHealth;
  const health = Number.isFinite(reference) ? Math.max(0, reference) : 0;
  const rate = Number.isFinite(input.amount) ? Math.max(0, input.amount) : 0;
  if (health <= 0 || rate <= 0) return 0;
  const effectiveness = input.isBoss ? DUNGEON_HOLY_SWORD_BOSS_EFFECTIVENESS : 1;
  return Math.max(1, Math.floor(health * rate * effectiveness));
}

// statusAbsorption consumes a status instead of applying it; additive boosts scale with the base attack
// while multiplicative ones compound on the bonus already earned.
export function resolveStatusAbsorptionDamageBonus(input: {
  currentBonus: number;
  baseAttack: number;
  bonusPerStatus: number;
  type?: 'additive' | 'multiplicative';
}): number {
  const current = Math.max(0, Number.isFinite(input.currentBonus) ? input.currentBonus : 0);
  const attack = Math.max(0, Number.isFinite(input.baseAttack) ? input.baseAttack : 0);
  const rate = Math.max(0, Number.isFinite(input.bonusPerStatus) ? input.bonusPerStatus : 0);
  if (attack <= 0 || rate <= 0) return current;
  const gained = input.type === 'multiplicative'
    ? Math.floor((attack + current) * rate)
    : Math.floor(attack * rate);
  return current + Math.max(0, gained);
}

export function resolveIgnitionDamage(maxHealth: number, rate: number, isBoss: boolean): number {
  const max = Number.isFinite(maxHealth) ? Math.max(1, maxHealth) : 1;
  const resolvedRate = Number.isFinite(rate) ? Math.max(0, rate) : 0;
  return Math.max(1, Math.floor(max * resolvedRate * (isBoss ? DUNGEON_IGNITION_BOSS_MULTIPLIER : 1)));
}

// Carryover saves store card-scaled health but uncarded attack. Older saves can have both values at an
// already-scaled or collapsed level, so restore normalizes against the current form's base definition.
export function resolveDungeonCarryoverHealth(input: {
  savedMaxHealth: number;
  savedCurrentHealth: number;
  isDestroyed: boolean;
  expectedUncardedHealth: number;
  healthBonusRate: number;
}): { maxHealth: number; currentHealth: number } {
  const rate = Math.max(0, Number.isFinite(input.healthBonusRate) ? input.healthBonusRate : 0);
  const expectedBase = Math.max(1, Number.isFinite(input.expectedUncardedHealth) ? input.expectedUncardedHealth : 1);
  const expectedMax = Math.max(1, Math.round(expectedBase * (1 + rate)));
  const hasSavedMax = Number.isFinite(input.savedMaxHealth) && input.savedMaxHealth > 0;
  const savedMax = hasSavedMax ? Math.max(1, input.savedMaxHealth) : expectedMax;
  const maxHealth = Math.max(savedMax, expectedMax);
  if (input.isDestroyed) return { maxHealth, currentHealth: 0 };
  if (!hasSavedMax) return { maxHealth, currentHealth: maxHealth };
  const savedCurrent = Number.isFinite(input.savedCurrentHealth) ? Math.max(0, input.savedCurrentHealth) : savedMax;
  const ratio = Math.min(1, savedCurrent / savedMax);
  return {
    maxHealth,
    currentHealth: savedMax < expectedMax
      ? Math.max(0, Math.round(maxHealth * ratio))
      : Math.min(maxHealth, savedCurrent)
  };
}

export function resolveDungeonCarryoverAttack(input: {
  savedAttack: number | undefined;
  expectedUncardedAttack: number;
  attackBonusRate: number;
}): number | undefined {
  if (typeof input.savedAttack !== 'number' || !Number.isFinite(input.savedAttack) || input.savedAttack <= 0) return undefined;
  const savedAttack = Math.max(1, Math.floor(input.savedAttack));
  const rate = Math.max(0, Number.isFinite(input.attackBonusRate) ? input.attackBonusRate : 0);
  const expected = Math.max(1, Number.isFinite(input.expectedUncardedAttack) ? Math.round(input.expectedUncardedAttack) : 1);
  if (rate <= 0 || expected <= 0) return savedAttack;
  const expectedCarded = Math.max(1, Math.round(expected * (1 + rate)));
  const tolerance = Math.max(2, Math.round(expected * 0.02));
  if (savedAttack > expected + tolerance && Math.abs(savedAttack - expectedCarded) <= tolerance) {
    return Math.max(1, Math.round(savedAttack / (1 + rate)));
  }
  return savedAttack;
}

export function getDungeonCardDescription(card: DungeonCard, typeName: string): string {
  const scopeCount = getDungeonScopeMarkMetadata(card.kind)?.count;
  return DUNGEON_CARD_UI[card.kind](scopeCount ?? getDungeonCardValue(card.kind, card.rarity), typeName);
}

export function getDungeonCardPresentation(card: DungeonCard, typeName: string, count = 0): DungeonCardPresentation {
  const unique = CARD_CONFIGS[card.kind].unique === 'kind' || CARD_CONFIGS[card.kind].unique === 'type';
  const owned = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const description = getDungeonCardDescription(card, typeName);
  const cardCountLabel = `${owned} CARD${owned === 1 ? '' : 'S'}`;
  return {
    title: card.title,
    icon: getDungeonCardIcon(card.kind),
    rarity: card.rarity,
    color: getDungeonCardRarityColor(card.rarity),
    description,
    cardCount: owned,
    stackLabel: unique ? `UNIQUE • ${cardCountLabel}` : cardCountLabel,
    unique,
    tooltip: `${card.title} (${card.rarity})${unique ? ' • UNIQUE' : ''} • ${cardCountLabel}\n${typeName}\n${description}`
  };
}

export function rollDungeonCardChoices(
  state: DungeonCardStateView,
  context: DungeonCardRollContext,
  count = DUNGEON_CARD_DRAFT_SIZE,
  rng: () => number = Math.random
): DungeonCard[] {
  const typeIds = [...new Set(context.typeIds.filter((typeId) => typeof typeId === 'string' && typeId.length > 0))];
  const activeSkillTypeIds = new Set(context.activeSkillTypeIds);
  if (typeIds.length === 0) return [];
  const allCards = DUNGEON_CARD_KINDS.flatMap((kind) =>
    CARD_CONFIGS[kind].rarities.flatMap((rarity) =>
      typeIds
        .filter((typeId) => kind !== 'Dice Mana Charge' || activeSkillTypeIds.has(typeId))
        .map((typeId) => createDungeonCard(kind, rarity, typeId))
    )
  );
  let available = allCards.filter((card) => canAddDungeonCard(state, card));
  if (available.length === 0) return [];
  const bottomDeckKeys = context.bottomDeckKeys;
  if (bottomDeckKeys && bottomDeckKeys.size > 0) {
    const notBottomDecked = available.filter((card) => !bottomDeckKeys.has(card.key));
    if (notBottomDecked.length > 0) available = notBottomDecked;
  }
  const uniqueDraw = isDungeonCardUniqueDraw(state);

  const picked: DungeonCard[] = [];
  const usedKeys = new Set<string>();
  const targetCount = Math.max(0, Math.floor(count));
  while (picked.length < targetCount) {
    let pool = available.filter((card) =>
      !usedKeys.has(getCardStackKey(card))
      && !picked.some((owned) => dungeonCardsConflict(owned, card))
    );
    if (pool.length === 0) break;
    const rarity = uniqueDraw ? getDungeonCardUniqueDrawRarityRoll(rng) : getDungeonCardRarityRoll(rng);
    if (uniqueDraw) {
      const uniqueAtRarity = pool.filter((card) => getDungeonCardMaxStacks(card) === 1 && card.rarity === rarity);
      if (uniqueAtRarity.length > 0) {
        pool = uniqueAtRarity;
      } else {
        const nonUniquePool = pool.filter((card) => getDungeonCardMaxStacks(card) !== 1);
        if (nonUniquePool.length > 0) {
          const nonUniqueRarities: readonly DungeonCardRarity[] = ['Rare', 'Epic', 'Legendary'];
          const rolledRarity = getDungeonCardNonUniqueDrawRarityRoll(rng);
          const fallbackRarity = [rolledRarity, ...nonUniqueRarities.filter((candidate) => candidate !== rolledRarity)]
            .map((candidate) => nonUniquePool.filter((card) => card.rarity === candidate))
            .find((cardsAtRarity) => cardsAtRarity.length > 0);
          pool = fallbackRarity ?? nonUniquePool;
        } else {
          const uniqueFallback = pool.filter((card) => getDungeonCardMaxStacks(card) === 1);
          if (uniqueFallback.length > 0) pool = uniqueFallback;
        }
      }
    } else {
      const rarityPool = pool.filter((card) => card.rarity === rarity);
      if (rarityPool.length > 0) pool = rarityPool;
    }
    const index = Math.min(pool.length - 1, Math.floor(Math.max(0, Math.min(0.999999, Number(rng()) || 0)) * pool.length));
    const card = pool[index]!;
    usedKeys.add(getCardStackKey(card));
    picked.push(card);
    if (CARD_CONFIGS[card.kind].draftUnique === 'kind') {
      available = available.filter((candidate) => candidate.kind !== card.kind);
    }
  }
  return picked;
}

function normalizeScopeMarks(value: unknown, count: number, boardOrigin: DungeonScopeMarkBoardOrigin): number[] {
  if (count <= 0 || !Array.isArray(value)) return [];
  const marks = value
    .map((entry) => Number(entry))
    .filter((entry) => isDungeonScopeMarkAllowed(entry, boardOrigin));
  return [...new Set(marks)].slice(0, Math.max(0, Math.floor(count)));
}

function normalizeDungeonCardOffer(value: unknown, state: DungeonCardState): DungeonCard[] {
  if (!Array.isArray(value)) return [];
  const offer: DungeonCard[] = [];
  const keys = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as Partial<DungeonCard>;
    if (typeof candidate.kind !== 'string' || !DUNGEON_CARD_KINDS.includes(candidate.kind as DungeonCardKind)) continue;
    if (typeof candidate.rarity !== 'string' || !DUNGEON_CARD_RARITIES.includes(candidate.rarity as DungeonCardRarity)) continue;
    if (typeof candidate.typeId !== 'string' || candidate.typeId.length === 0) continue;
    const card = createDungeonCard(candidate.kind as DungeonCardKind, candidate.rarity as DungeonCardRarity, candidate.typeId);
    if (keys.has(card.key) || !canAddDungeonCard(state, card) || offer.some((offered) => dungeonCardsConflict(offered, card))) continue;
    keys.add(card.key);
    offer.push(card);
    if (offer.length >= DUNGEON_CARD_DRAFT_SIZE) break;
  }
  return offer;
}

export function normalizeDungeonCardState(value: unknown): DungeonCardState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return createDungeonCardState();
  const raw = value as Partial<DungeonCardState>;
  let state = createDungeonCardState();
  if (Array.isArray(raw.cards)) {
    for (const entry of raw.cards) {
      if (!entry || typeof entry !== 'object') continue;
      const candidate = entry as Partial<DungeonCard>;
      if (typeof candidate.kind !== 'string' || !DUNGEON_CARD_KINDS.includes(candidate.kind as DungeonCardKind)) continue;
      if (typeof candidate.rarity !== 'string' || !DUNGEON_CARD_RARITIES.includes(candidate.rarity as DungeonCardRarity)) continue;
      if (typeof candidate.typeId !== 'string' || candidate.typeId.length === 0) continue;
      const card = createDungeonCard(candidate.kind as DungeonCardKind, candidate.rarity as DungeonCardRarity, candidate.typeId);
      if (!canAddDungeonCard(state, card)) continue;
      state = { ...state, cards: [...state.cards, card] };
    }
  }
  const picked = Number(raw.cardsPicked);
  state.cardsPicked = Number.isFinite(picked)
    ? Math.min(DUNGEON_CARD_COUNTER_CAP, Math.max(state.cards.length, Math.floor(picked)))
    : state.cards.length;
  const required = getDungeonCardKillsRequired(state);
  const kills = Number(raw.killsTowardNext);
  state.killsTowardNext = Number.isFinite(kills) ? Math.max(0, Math.min(required - 1, Math.floor(kills))) : 0;
  const pending = Number(raw.pendingDraws);
  state.pendingDraws = Number.isFinite(pending) ? Math.max(0, Math.min(99, Math.floor(pending))) : 0;
  const shuffles = Number(raw.shufflesUsed);
  state.shufflesUsed = Number.isFinite(shuffles)
    ? Math.max(0, Math.min(DUNGEON_CARD_COUNTER_CAP, Math.floor(shuffles)))
    : 0;
  const draftShuffles = Number(raw.draftShuffles);
  state.draftShuffles = Number.isFinite(draftShuffles) ? Math.max(0, Math.min(2, Math.floor(draftShuffles))) : 0;
  state.scopeMarks = normalizeScopeMarks(raw.scopeMarks, getDungeonScopeMarkCount(state), getDungeonScopeMarkBoardOrigin(state));
  const draftOffer = normalizeDungeonCardOffer(raw.draftOffer, state);
  if (draftOffer.length > 0) state.draftOffer = draftOffer;
  else state.draftShuffles = 0;
  return state;
}
