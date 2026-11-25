import { formatCompact } from '../utils/FormatManager';
import type { DiceSkillType } from '../types/game';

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

export type CombatLogCriticalKind = 'damage' | 'healing';

// The resource token decides the critical colour, so a die whose name contains "Healing" cannot turn damage green.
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
