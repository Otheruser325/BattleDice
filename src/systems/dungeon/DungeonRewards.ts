import type Phaser from 'phaser';
import { getAllDiceDefinitions, getDiceProgress, getDiceTokens, getDiamonds, getRemainingUsefulCopies, grantDiceCopies, setDiamonds, setDiceTokens } from '../../data/dice';
import { formatCompact } from '../../utils/FormatManager';
import { CasinoProgressStore } from '../casino/CasinoProgressStore';
import {
  canGrantDungeonCopyAmount,
  normalizeDungeonCopyAmount,
  pickDungeonCopyTypeId,
  type DungeonRewardPart,
  type DungeonStageReward
} from './DungeonEvent';
import type { DiceDefinition } from '../../types/game';

export function getDungeonCopyDefinition(
  scene: Phaser.Scene,
  eventKey: string,
  wave: number,
  rarity?: DiceDefinition['rarity'],
  variant = 0
): DiceDefinition | undefined {
  const eligible = getAllDiceDefinitions(scene)
    .filter((definition) => rarity === undefined || definition.rarity === rarity);
  const typeId = pickDungeonCopyTypeId(eventKey, wave, eligible.map((definition) => definition.typeId), variant);
  return typeId ? eligible.find((definition) => definition.typeId === typeId) : undefined;
}

export function formatDungeonRewardAmount(amount: number): string {
  const finite = Number.isFinite(amount) ? amount : 0;
  const rounded = Number.isInteger(finite) ? finite : Math.round(finite * 1000) / 1000;
  return formatCompact(rounded);
}

export function getDungeonCopyFallbackDiamonds(amount: number): number {
  return Math.max(2, Math.ceil(amount));
}

export function canReceiveDungeonCopy(scene: Phaser.Scene, definition: DiceDefinition, amount: number): boolean {
  const progress = getDiceProgress(scene, definition.typeId);
  return canGrantDungeonCopyAmount(amount, getRemainingUsefulCopies(scene, definition.typeId), progress.unlocked);
}

export function formatDungeonCopyReward(
  scene: Phaser.Scene,
  part: DungeonRewardPart,
  copyDefinition: DiceDefinition | undefined,
  canGrant = copyDefinition ? canReceiveDungeonCopy(scene, copyDefinition, part.amount) : false
): string {
  const amount = normalizeDungeonCopyAmount(part.amount);
  if (!copyDefinition || !canGrant) {
    return `${formatDungeonRewardAmount(getDungeonCopyFallbackDiamonds(amount))} Diamonds (copy pool full)`;
  }
  const copyName = copyDefinition.title.replace(/\s+Dice$/i, '');
  const progress = getDiceProgress(scene, copyDefinition.typeId);
  if (!progress.unlocked) {
    const copies = Math.max(0, amount - 1);
    if (copies <= 0) return `Unlocks ${copyName}`;
    return `Unlocks ${copyName} + ${formatDungeonRewardAmount(copies)} ${part.rarity ?? ''} ${copies === 1 ? 'Copy' : 'Copies'}`
      .replace(/\s+/g, ' ')
      .trim();
  }
  return `${formatDungeonRewardAmount(amount)} ${part.rarity ?? ''} ${copyName} ${amount === 1 ? 'Copy' : 'Copies'}`
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatDungeonRewardPart(
  scene: Phaser.Scene,
  part: DungeonRewardPart,
  copyDefinition?: DiceDefinition,
  canGrant = copyDefinition ? canReceiveDungeonCopy(scene, copyDefinition, part.amount) : false
): string {
  if (part.kind === 'tokens') return `${formatDungeonRewardAmount(part.amount)} Tokens`;
  if (part.kind === 'chips') return `${formatDungeonRewardAmount(part.amount)} Casino Chips`;
  if (part.kind === 'diamonds') return `${formatDungeonRewardAmount(part.amount)} Diamonds`;
  return formatDungeonCopyReward(scene, part, copyDefinition, canGrant);
}

export function getDungeonRewardText(
  scene: Phaser.Scene,
  reward: DungeonStageReward,
  eventKey: string
): string {
  return resolveDungeonRewardParts(scene, reward, eventKey).map((entry) => entry.text).join(' + ');
}

interface ResolvedDungeonRewardPart {
  part: DungeonStageReward['parts'][number];
  text: string;
  copyDefinition?: DiceDefinition;
  canGrantCopy: boolean;
}

function resolveDungeonRewardParts(
  scene: Phaser.Scene,
  reward: DungeonStageReward,
  eventKey: string
): ResolvedDungeonRewardPart[] {
  return reward.parts.map((part, index) => {
    if (part.kind !== 'copies') {
      return { part, text: formatDungeonRewardPart(scene, part), canGrantCopy: false };
    }
    const copyDefinition = getDungeonCopyDefinition(scene, eventKey, reward.wave, part.rarity, index);
    const copyAmount = normalizeDungeonCopyAmount(part.amount);
    const canGrantCopy = Boolean(copyDefinition && canReceiveDungeonCopy(scene, copyDefinition, copyAmount));
    return {
      part,
      text: formatDungeonRewardPart(scene, part, copyDefinition, canGrantCopy),
      copyDefinition,
      canGrantCopy
    };
  });
}

export function grantDungeonReward(
  scene: Phaser.Scene,
  reward: DungeonStageReward,
  eventKey: string
): string {
  const resolved = resolveDungeonRewardParts(scene, reward, eventKey);
  const currency = { tokens: 0, chips: 0, diamonds: 0 };
  resolved.forEach(({ part, copyDefinition, canGrantCopy }) => {
    if (part.kind !== 'copies') {
      currency[part.kind] += part.amount;
      return;
    }
    const copyAmount = normalizeDungeonCopyAmount(part.amount);
    if (copyDefinition && canGrantCopy) grantDiceCopies(scene, copyDefinition.typeId, copyAmount);
    else currency.diamonds += getDungeonCopyFallbackDiamonds(copyAmount);
  });
  if (currency.tokens > 0) setDiceTokens(scene, getDiceTokens(scene) + currency.tokens);
  if (currency.chips > 0) CasinoProgressStore.mutate(scene, (progress) => ({ ...progress, chips: progress.chips + currency.chips }));
  if (currency.diamonds > 0) setDiamonds(scene, getDiamonds(scene) + currency.diamonds);
  return resolved.map((entry) => entry.text).join(' + ');
}
