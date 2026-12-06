import Phaser from 'phaser';
import { getAllDiceDefinitions, getDiceDefinitions, getDiceProgress, getDiceTokens, getDiamonds, getExclusiveDiceDefinitions, getOwnedTalentIndices, setDiceTokens, setDiamonds } from '../data/dice';
import {
  BattleChainController,
  BattleStatusController,
  createMatchBattleState,
  getBeamGridPosition,
  getAvailableHandDice,
  placeDieOnBoard,
  getBoardDice,
  getLivingDiceCount,
  getTerminalBattleOwner,
  resolveSkillHookFlags,
  sanitizeServerBattleState,
  type BeamPattern,
  type MatchBattleState
} from '../systems/combat/BattleState.ts';
import { DebugManager } from '../utils/DebugManager';
import { AlertManager } from '../utils/AlertManager';
import { PALETTE, getLayout } from '../ui/theme';
import type { DiceTypeId, DiceInstanceState, DiceDefinition, DiceTargetingMode, DicePoolInstance, DiceSkillType } from '../types/game';
import { getRuntimeSkillMeta, getRuntimeSkillMetaForTrigger, getValidSkillDefinitions, getSkillLockClass, resolveRapidFireIncrease, type DiceSkillRuntimeMeta } from '../systems/DiceSkills';
import { traceSkillTrigger } from '../systems/combat/skills/SkillModule';
import { traceGrowthSkill } from '../systems/combat/skills/Growth';
import { clampDamageReduction, resolveHealingFeedback, decayShieldPools, applySkillDamageModifiers, getCombatStartManaEffect, getCombatStartTauntEffect, getBasicAttackProjectileCount, collectCombatStartAuras, computeCombatStartBonus, computeCombatStartFoeBonus, resolveCombatEndHealAmount, resolveCombatEndRegen, resolveMaxHpBasicAttackBonus, applySkillAdjacencyConditions, isSkillBlockedByAdjacency, type SkillAdjacencyContext } from '../systems/combat/CombatSkills.ts';
import { executeHolySwordBasicAttack as executeHolySwordStrike } from '../systems/combat/skills/HolySword.ts';
import { isSplashSkill, traceSplashSkill } from '../systems/combat/skills/Splash';
import { isHeatwaveSkill, traceHeatwaveSkill } from '../systems/combat/skills/Heatwave';
import { isChainSkill, traceChainSkill } from '../systems/combat/skills/Chain';
import { planSkillLocks, traceLockSkill, type LockCandidate } from '../systems/combat/skills/Lock';
import { isPierceSkill, tracePierceSkill } from '../systems/combat/skills/Pierce';
import { traceHammerSkill } from '../systems/combat/skills/Hammer';
import { isBeamSkill, selectBeamVictims, traceBeamSkill } from '../systems/combat/skills/Beam';
import { isMeteorSkill, traceMeteorSkill } from '../systems/combat/skills/Meteor';
import { resolveReviveApplication, reviveDiceInState, traceReviveSkill } from '../systems/combat/skills/Revive';
import { applySummonOutcome, pickRandomSummonTypeId, spawnSummonedDie } from '../systems/combat/skills/Summon';
import { spawnPlagueDie } from '../systems/combat/skills/Plague';
import type { SpawnHostBase } from '../systems/combat/skills/SpawnHost';
import { isNuclearSkill, planNuclearStrike, traceNuclearSkill } from '../systems/combat/skills/Nuclear';
import { planRicochet, planRicochetHeal, traceRicochetSkill } from '../systems/combat/skills/Ricochet';
import { executeScopeShot, fireScopeShotSequence, isScopeSkill, planScopeShot, ScopeState, type ScopeShotOutcome } from '../systems/combat/skills/Scope';
import { sortTargetCandidates } from '../../server/src/shared/combatContracts';
import { executeCardSwarmSequence, selectCardSwarmTarget, traceCardSwarmSkill } from '../systems/combat/skills/CardOrbit';
import { findConfiguredRevengeSkill, traceRevengeSkill } from '../systems/combat/skills/Revenge';
import { traceSoulSkill } from '../systems/combat/skills/Soul';
import { BubbleSkillModule, BubbleState, isActiveBubbleEligible, isBubbleSkill, traceBubbleConsumption, traceBubbleGrant } from '../systems/combat/skills/Bubble';
import { applyClassProgression, applyStatModifiers, applyTransformStats, getClassScaledSkillDescription, resolvePoolDamage, resolveStatMultiplier, resolveStatValue, type SkillDescriptionContext } from '../systems/ClassProgression';
import { getPoolDefinition, getPoolDefinitions } from '../data/pools';
import { getCoveredEnemyColumns, getFootprintAdjustedRange, isWithinGridRadius } from '../systems/combat/CombatRange.ts';
import { clampActiveMana, clampActiveManaToSlots, resolveActiveManaAggregate, splitActiveManaDrain, splitActiveManaGain } from '../systems/ActiveMana';
import { CLASSIC_GAMEMODE } from '../systems/gamemodes/Classic';
import { CombanityReplacementTracker, getCombanityCombo, isCombanityGamemode, isCombanitySummonDie, selectCombanityDice } from '../systems/gamemodes/Combanity';
import { createDiceCardDraft, createDiceCardEnemyPick, getDiceCardModeDisplayName, isDiceCardGamemode } from '../systems/gamemodes/DiceCard';
import { duplicateDualityDice, isDualityGamemode } from '../systems/gamemodes/Duality';
import { getNecromancyLog, isNecromancyInstance, resolveNecromancyTurn } from '../systems/gamemodes/Necromancy';
import { SCENE_KEYS } from './sceneKeys';
import { DungeonWaveState } from '../systems/dungeon/DungeonWaveState';
import { applyDungeonLaunchState, launchDungeonWave, persistDungeonWaveRun, restoreDungeonConfig, settleDungeonCardSpendRefund } from '../systems/dungeon/DungeonLaunch';
import { grantDungeonReward } from '../systems/dungeon/DungeonRewards';
import { BATTLE_BOARD_WIDTH, BATTLE_GRID_SIZE, BATTLE_TILE_GAP, BATTLE_TILE_SIZE, type BattleActionHandlers, type BattlefieldLayout, type BattleRenderAdapter } from '../systems/combat/BattleLayout.ts';
import { CasinoProgressStore } from '../systems/casino/CasinoProgressStore';
import { AUDIO_KEYS, AudioManager } from '../utils/AudioManager';
import { AnimationManager } from '../utils/AnimationManager';
import { getDiceCardInfo, getDiceCardRuntimeContribution, normalizeDiceCardCarryover, resolveDiceCardMaxHealth, type DiceCard } from '../systems/DiceCards';
import { DUNGEON_IGNITION_DURATION, applyDungeonCardStats, canShuffleDungeonCards, cloneDungeonCardState, cardHasDungeonScopeMarks, claimDungeonCardKill, createDungeonCardState, ensureDungeonScopeMarks, getDungeonScopeMarkBoard, getDungeonScopeMarkIndex, getDungeonScopeMarkTile, isDungeonScopeMarkHit, getDungeonCardDamageMultiplier, getDungeonCardEffects, getDungeonCardKey, getDungeonCardKillsRequired, getDungeonCardPresentation, getDungeonCardShuffleCost, getDungeonCardStackCount, getDungeonScopeMarkRng, isDungeonCardUniqueDraw, normalizeDungeonCardState, pickDungeonCard, registerDungeonCardDefeat, removeDungeonCardHealth, resolveDungeonCardHealthAdjustment, resolveDungeonCarryoverAttack, resolveDungeonCarryoverHealth, resolveIgnitionDamage, resolveStatusAbsorptionDamageBonus, resolveDungeonSoulCarryoverStats, resolveImmediateDungeonCardRevive, rollDungeonCardChoices, type DungeonCard, type DungeonCardEffects, type DungeonCardState, type DungeonCardStateView } from '../systems/dungeon/DungeonCards';
import { ProfileStore } from '../systems/ProfileStore';
import { TransformState, getTransformedDisplayDefinition } from '../systems/combat/TransformState';
import { AchievementStore } from '../systems/AchievementStore';
import { claimBossfightReward, completeBossfightLevel, getBossMusicKey, type BossfightBossType } from '../systems/BossStore';
import { type ArenaCombatBeat, type ArenaCombatBeatEntity, type ArenaCombatPresentation, type ArenaMultiplayerCombatEvent, type ArenaMultiplayerMatchSetup } from '../systems/multiplayer/ArenaMultiplayerClient';
import { advancePresentationLog, applySnapshotToDice, canReplayPresentation, getPresentationReplayBeats, getPresentationReplayScale, getUnloggedPresentationLines } from '../systems/multiplayer/MultiplayerCombatReplay';
import { multiplayerSession } from '../systems/multiplayer/MultiplayerSession';
import { applyTrophyMatchDelta, formatTrophyCount, formatTrophyMatchDelta, getTrophyMatchDelta } from '../systems/multiplayer/TrophyRoad';
import { SingleplayerStore, type BotDifficulty } from '../systems/singleplayer/SingleplayerStore';
import { applyDiceTalent, areTalentsSuppressedForChallenge } from '../systems/DiceTalents';
import { getEquippedTalentIndex } from '../data/dice';
import { isSkillListComingSoon } from '../systems/combat/skills/SkillOverlay';
import { formatCompact, formatPercent } from '../utils/FormatManager';
import { secureChance, securePick, secureRandom, secureRandomBetween } from '../utils/RandomManager';
import { DUNGEON_DAILY_TICKETS, getDungeonMaxWaves, canUseDungeonCards, getDungeonDifficulty, getDungeonEliteDieSides, getDungeonEliteSkillMultiplier, getDungeonEnemyCriticalChance, getDungeonMusicEffects, getDungeonNextWaveTurn, getDungeonStageReward, getDungeonSpeedMultiplier, createDungeonSeededRng, ensureDungeonSessionSeed, resolveDungeonEncounterSeed, pickDungeonEnemyTypeIds, rollDungeonSeededInt, resolveDungeonCarryoverInstanceIds, type DungeonBossMinionType, type DungeonBossRole, type DungeonBossType, type DungeonCarryover, type DungeonCarryoverDie, type DungeonCarryoverEnemyDie, type DungeonCarryoverPool, type DungeonCarryoverStatuses, type DungeonCarryoverView, type DungeonConfigSnapshot, type DungeonLoadoutEntry, type DungeonModifier } from '../systems/dungeon/DungeonEvent';
import { DUNGEON_DEBUFF_BERSERK_CRITICAL_CHANCE, DUNGEON_DEBUFF_BERSERK_DIE_SIDES, DUNGEON_DEBUFF_BERSERK_SKILL_MULTIPLIER, DUNGEON_DEBUFF_FIRST_WAVE, applyDungeonDebuffsToEnemyDefinitions, buildDungeonDebuffSnapshot, describeDungeonDebuff, resolveDungeonDebuffs, summarizeDungeonDebuffs, type DungeonDebuff } from '../systems/dungeon/DungeonDebuffs';
import { NEGATIVE_STATUS_EFFECTS, POSITIVE_STATUS_EFFECTS, STATUS_EFFECT_VISUALS, StatusEffectStore, isNegativeStatusImmune, isStatusBlockedByImmunity, type ScopedStatusEffectApplication, type StatusEffectApplication, type StatusEffectTick } from '../systems/combat/StatusEffects';
import { getDungeonIntroForWave } from '../systems/dungeon/DungeonIntros';
import { getDungeonQuitRewardWave, getDungeonResultTransition } from '../systems/dungeon/DungeonRunFlow';
import { getHardDailyEnemyClassLevel } from '../systems/DailyChallenges';
import { CHALLENGE_RANDOM_MODIFIERS, canChallengeBeMarkedFailed, getChallengeClaimKey, getChallengeEnemyConfig, getChallengeRandomModifier, getChallengeReward, getChallengeStatus, getDailyLoadoutMode, getDailySeededIndex, getDailySeededRange, getDailyTopProfileDice, getDailyUsesRandomClassUps, hasChallengeRewardClaimed, markChallengeRewardClaimed, setChallengeStatus, type ChallengeKey, type ChallengeMode } from '../systems/ChallengeStore';
import { beginDungeonCardSpend, clearDungeonCardSpend, clearDungeonRun, createDungeonSessionSeed, discardDungeonRunCache, getDungeonDevState, getDungeonProgress, markDungeonCardSpendDebited, recordDungeonBestWave } from '../systems/dungeon/DungeonStore';
import { COMBAT_TIME_LIMIT_MS, getCombatTimeSpeedMultiplier, scaleAnimationDuration } from '../systems/combat/CombatPacing.ts';
import { formatTurnWaveLabel, formatHealingActionDetail, formatCombatAmount, formatDamageAmount, formatDamageFeedback, formatShieldAbsorption, getDicePreviewScrollMetrics, formatReverseIndicatorText, resolveReverseIndicatorColor, formatDungeonCardStatus, formatDiceInfoStats, formatReviveNote, formatSkillSubheader } from '../systems/combat/BattleHud.ts';
import { type DiceStatusEffect } from '../types/game';
import { BattleCombatController, applyDamage, endTurn, executeAttack, resolveActiveAreaPlan as resolveActiveAreaPlanForState, selectActiveSkillHitTargets, resolveActiveSkillHitDamage, resolveAreaSkillDamage, resolveNuclearStrikeHits, resolveTimedAttackBuff, resolveTimedProjectileBuff, BattleTimedBuffState, DefeatLedger, type TimedBuffCarryover, registerLockTarget, resolveCombatPhase, resolveMeteorImpactTiles, resolveHeatwavePlan as resolveHeatwavePlanForState, resolveSplashPlan as resolveSplashPlanForState, selectBeamTargetLine, selectJudgmentHammerPlan, selectMeteorImpactVictims as selectMeteorImpactVictimsForState, selectPierceTargets, spendAttack, type CombatFlowContext, type CombatFlowPhase } from '../systems/combat/BattleState.ts';
import { gateMetaByRangeThreshold, getStatusEffectDuration, getStatusEffectDurationFromModifiers, resolvePipScaledDamage, isRangeThresholdSatisfied } from '../systems/DiceSkills';
import { absorbShieldPools, combineDamageReduction, canSkillStrikeFirst, chooseInfiltratorPlacement, executeCombatEndSkillEffects, executeCombatStartSkillEffects, executeActiveSkillEffects, executeOnDamagedSkillEffects, executeOnDeathSkillEffects, executeOnKillSkillEffects, executeOnTransformedSkillEffects, executePassiveSkillEffects, executeRevengeSkillEffects, getExecutionRhythmBoost, getInfiltratorSkillEffect, resolveMaxHealthGainCurrentHealth, resolveShieldGainAmount, type ActiveEffectResult, type BubbleApplication } from '../systems/combat/CombatSkills.ts';
import { formatManaChargeDetails } from '../systems/ActiveMana';
import { SoulState, resolveSoulBoostedStats, resolveSoulCaptures, type SoulCapture } from '../systems/combat/skills/Soul';
import { isNecromancyGamemode } from '../systems/gamemodes/Necromancy';
import { BattleHud, formatActiveSkillActionLabel, formatBasicHealActionLabel, formatRicochetAggregationLabel, formatSiphonHealLine } from '../systems/combat/BattleHud.ts';
import { BattleHandoff } from '../systems/combat/BattleHandoff';


type MatchResultStage = 'victory' | 'defeat' | 'draw';
type RandomModeModifier = DungeonModifier;
interface GamePhase {
  stage: 'lobby' | 'placement' | 'combat' | 'resolved' | MatchResultStage;
}

interface DiceStatusPreviewView {
  content: Phaser.GameObjects.Container;
  mask: Phaser.GameObjects.Graphics;
  left: number;
  top: number;
  width: number;
  viewportTop: number;
  viewportHeight: number;
  rowHeight: number;
  maxScroll: number;
  scrollOffset: number;
}

const GRID_SIZE = BATTLE_GRID_SIZE;
const BOARD_WIDTH = BATTLE_BOARD_WIDTH;
const BOARD_HEIGHT = BOARD_WIDTH;
const MATCH_TOKEN_REWARDS: Record<MatchResultStage, number> = { victory: 500, defeat: 50, draw: 200 };

function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return Math.abs(count) === 1 ? singular : plural;
}

function countNoun(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatCompact(count)} ${countLabel(count, singular, plural)}`;
}

const SWEATY_MATCH_MS = 10 * 60 * 1000;
const DUNGEON_OPEN_MODAL_KEY = 'arena:dungeonOpenModal';
const DICE_RARITY_RANK: Record<string, number> = { Common: 0, Uncommon: 1, Rare: 2, Epic: 3, Legendary: 4, Mythic: 5 };

import type { BattleSetup } from '../systems/combat/BattleSetup.ts';

export type AreaSkillMode = 'combat-start' | 'passive' | 'active';

type BubbleSkillCandidate = { die: DiceInstanceState & { gridPosition: { row: number; col: number } }; distance: number };

export interface SkillExecutionSummary {
  hits: number;
  totalDamage: number;
}

interface MeteorStrike {
  damage: number;
  meteorCount: number;
  meteorRandomOrientation: boolean;
  poolType?: string;
  poolPattern?: Array<[number, number]>;
  poolDuration?: number;
}

interface TranscendenceBeamLine {
  target: DiceInstanceState;
  pattern: BeamPattern;
}

export class BattleScene extends Phaser.Scene {
static readonly KEY = SCENE_KEYS.Battle;

private readonly debug = DebugManager.attachScene(BattleScene.KEY);

private gameState!: MatchBattleState;

private definitions!: Map<DiceTypeId, DiceDefinition>;

private battleSetup: BattleSetup | null = null;
private gamePhase: GamePhase = { stage: 'lobby' };



private gameUiContainer!: Phaser.GameObjects.Container;

private turnText!: Phaser.GameObjects.Text;

private playerStatusPanel!: Phaser.GameObjects.Container;

private enemyStatusPanel!: Phaser.GameObjects.Container;

private dicePreviewViews: Partial<Record<'player' | 'enemy', DiceStatusPreviewView>> = {};

private dicePreviewWheelHandler: ((pointer: Phaser.Input.Pointer, gameObjects: Phaser.GameObjects.GameObject[], dx: number, dy: number) => void) | null = null;

private displayNameReplacements: Array<{ pattern: RegExp; replacement: string }> = [];

private combatActionDetails: string[] = [];

private handContainer!: Phaser.GameObjects.Container;

private handDice: Map<string, Phaser.GameObjects.Container> = new Map();

private placedDiceCount = 0;

private gridDropZones: Phaser.GameObjects.Rectangle[] = [];

private dicePips: Map<string, number> = new Map();

private enemyDicePips: Map<string, number> = new Map();

private enemyClassLevels: Map<string, number> = new Map();

private manaByInstance: Map<string, number> = new Map();

private manaFilledTurnBySlot: Map<string, number> = new Map();

private playerManaChargedAccrued = 0;

private activeManaByInstance: Map<string, Map<string, number>> = new Map();

private shieldHpByInstance: Map<string, number> = new Map();

private shieldDamageTextByInstance: Map<string, number> = new Map();

private shieldDurationTurnsByInstance: Map<string, number> = new Map();

private permanentShieldHpByInstance: Map<string, number> = new Map();

private readonly battleStatuses = new BattleStatusController({
    getState: () => this.gameState,
    getDuration: (rawDuration) => this.getSkillDurationTurns(rawDuration),
    getDamageMultiplier: (source) => this.getDiceCardSkillDamageMultiplier(source),
    animate: (animation, source, target) => this.animateSkillEffect(animation, source, target),
    onApplied: (source, target, effect, duration) => this.writeStatusApplicationFeedback(source, target, effect, duration),
    onAttackDelta: (target, delta) => {
      this.recordAttackCountEffect(target.instanceId, delta);
      if (delta === 0) return;
      this.gameState = {
        ...this.gameState,
        dice: this.gameState.dice.map((die) => {
          if (die.instanceId !== target.instanceId || die.isDestroyed || die.attacksRemaining <= 0) return die;
          const attacksRemaining = Math.max(0, die.attacksRemaining + delta);
          return { ...die, attacksRemaining, hasFinishedAttacking: attacksRemaining === 0 };
        })
      };
    },
    onAttackCountLoss: (die, amount) => this.writeAttackCountFeedback(die, -amount),
    consumeBubbleShield: (target, effect) => this.consumeBubbleShield(target, effect),
    isStatusImmune: (target, effect) => this.isImmuneToPositiveStatus(target, effect),
    absorbStatusEffect: (target, effect) => this.consumeStatusAbsorption(target, effect),
    resolveIgnitionDamage: (target, rate, isBoss) => resolveIgnitionDamage(target.maxHealth, rate, isBoss),
    isBoss: (target) => this.isBossDie(target),
    runTick: (tick) => this.runStatusTick(tick)
  });

private readonly battleChain = new BattleChainController({
    getState: () => this.gameState,
    getDefinition: (die) => this.getDefinitionForInstance(die),
    getBoardSide: (die) => this.getBoardSideForDie(die),
    getFootprint: (die) => this.getFootprintForDie(die),
    getHitInstanceIds: () => this.hitDuringAttackAction,
    selectTarget: (candidates, mode) => this.selectTargetCandidate(candidates, mode)
  });

private get statusEffects(): StatusEffectStore {
    return this.battleStatuses.effects;
  }

private attackCapacityByInstance: Map<string, number> = new Map();

private attackMultiplierTurnsByInstance: Map<string, { multiplier: number; turns: number }> = new Map();

private combatAttackCountDeltaByInstance: Map<string, number> = new Map();

private combatAttackCountPositiveDeltaByInstance: Map<string, number> = new Map();

private combatAttackCountNegativeDeltaByInstance: Map<string, number> = new Map();

private grantedAttackCountByInstance: Map<string, number> = new Map();

private attackCountEffectSeenByInstance: Map<string, { positive: boolean; negative: boolean }> = new Map();

private attackCountFeedbackByInstance: Map<string, {
    gain?: { amount: number; text: string };
    loss?: { amount: number; text: string };
  }> = new Map();

private manaPausedTurnsByInstance: Map<string, number> = new Map();

private combanityAttackMultiplierByInstance: Map<string, { multiplier: number; turns: number }> = new Map();

private combanityBonusByOwner: Record<'player' | 'enemy', { multiplier: number; reduction: number; label: string }> = {
    player: { multiplier: 1, reduction: 0, label: 'Classic' },
    enemy: { multiplier: 1, reduction: 0, label: 'Classic' }
  };

private combanityReplacementTrackers: Map<'player' | 'enemy', CombanityReplacementTracker> = new Map();

private damageReductionByInstance: Map<string, number> = new Map();

private criticalDamageTextByInstance: Set<string> = new Set();

private readonly transforms = new TransformState({
    getDefinitionForInstance: (die) => this.getDefinitionForInstance(die),
    getBaseDefinitionForInstance: (die) => this.getBaseDefinitionForInstance(die),
    getCombatBaseDefinition: (die) => this.getCombatBaseDefinition(die),
    getClassLevel: (instanceId) => this.instanceClassLevels.get(instanceId) ?? 1,
    applyDungeonCardDefinitionForOwner: (definition, ownerId, classLevel) => this.applyDungeonCardDefinitionForOwner(definition, ownerId, classLevel),
    getDiceCardMaxHealthForDefinition: (definition, ownerId) => this.getDiceCardMaxHealthForDefinition(definition, ownerId),
    getTransformDurationBonus: (die) => this.getDungeonCardEffectsForDie(die)?.transformDurationBonus ?? 0,
    getDie: (instanceId) => this.gameState.dice.find((die) => die.instanceId === instanceId),
    updateDie: (instanceId, update) => {
      this.gameState = {
        ...this.gameState,
        dice: this.gameState.dice.map((die) => die.instanceId === instanceId ? update(die) : die)
      };
      return this.gameState.dice.find((die) => die.instanceId === instanceId);
    },
    setDefinitionOverride: (instanceId, definition) => this.instanceDefinitionOverrides.set(instanceId, definition),
    resetActiveMana: (instanceId) => this.resetActiveMana(instanceId),
    writeCombatLog: (message) => this.battleHud?.log(message),
    applyOnTransformedSkillEffects: (die) => { void this.applyOnTransformedSkillEffects(die); },
    animateTransformEffect: (die) => this.animateTransformEffect(die),
    getCombatDieName: (die) => this.getCombatDieName(die)
  });

private diceRolled = false;

private currentHandOrder: string[] = [];

private poolsByTile: Map<string, DicePoolInstance> = new Map();

private reviveCountByInstance: Map<string, number> = new Map();

private basicAttackDamageBonusByInstance: Map<string, number> = new Map();

private instanceDefinitionOverrides: Map<string, DiceDefinition> = new Map();

private nuclearUsedByInstance: Set<string> = new Set();

private passiveOnceFiredKeys: Set<string> = new Set();

private instanceClassLevels: Map<string, number> = new Map();

private instanceTalentIndices: Map<string, number | null> = new Map();

private enemyLoadoutRevealed = false;

private sessionStartedAtMs = 0;

private matchStartedAtMs = 0;

private infiltratedBoardSideByInstance: Map<string, 'player' | 'enemy'> = new Map();

// Current-wave state: added when a player Sniper infiltrates from a scope mark, kept through the turn
// checkpoint and resume, dropped on defeat, and cleared when the wave or battle resets.
private scopeState = new ScopeState();

private chainedByInstance: Map<string, string> = new Map();

private hitDuringAttackAction: Set<string> = new Set();

private persistentLockSourceIds: Set<string> = new Set();

private lockTurnsByInstance: Map<string, number> = new Map();

private lockUnlockEffectByInstance: Map<string, { effect: StatusEffectApplication['effect']; duration: number; delta?: number }> = new Map();

private gridLockTurnsByOwner: Record<'player' | 'enemy', Map<string, number>> = { player: new Map(), enemy: new Map() };

private pendingHandDisorientation: Array<{ sourceInstanceId: string; turns: number }> = [];

private retainedLockPositions: Map<string, { row: number; col: number }> = new Map();

private retainedLockedDice: Set<string> = new Set();

private battleDieLastPointerDownAt: Map<string, number> = new Map();

private growthDeltaByInstance: Map<string, number> = new Map();

private dungeonCardKillCreditedByInstance: Set<string> = new Set();

private modalContainer: Phaser.GameObjects.Container | null = null;

private modalEscHandler: (() => void) | null = null;

private dieInfoPopup: Phaser.GameObjects.Container | null = null;

private dieInfoPopupTimer: Phaser.Time.TimerEvent | null = null;

private dieInfoPopupInstanceId: string | null = null;

private readonly singleplayer = new SingleplayerStore();

activeChallenge: ChallengeKey = null;

private dailyHard = false;

turnLimit: number = -1;

private activeRandomModifier: RandomModeModifier | null = null;

activeDailyKey = '';

private combatTimeRemainingMs = COMBAT_TIME_LIMIT_MS;

private combatCountdownTriggered = false;

private combatTimerText: Phaser.GameObjects.Text | null = null;

private berserkTriggeredInstances: Set<string> = new Set();

private activeDiceCardKeys: Set<string> = new Set();

private activeDiceCards: DiceCard[] = [];

private multiplayerDiceCardKey: string | null = null;

private multiplayerDiceCardOfferSignature = '';

private multiplayerDiceCardDraftOpen = false;

private diceTypeUpgradeBonus: Map<string, number> = new Map();

private spotlightByInstance: Map<string, { mult: number; reduction: number }> = new Map();

private diceCardInfoContainer?: Phaser.GameObjects.Container;

private manaPotionGainByOwner: Record<'player' | 'enemy', number> = { player: 0, enemy: 0 };

private fountainHealRateByOwner: Record<'player' | 'enemy', number> = { player: 0, enemy: 0 };

private giantHunterRateByOwner: Record<'player' | 'enemy', number> = { player: 0, enemy: 0 };

private activeDiceCardKeysByOwner: Record<'player' | 'enemy', Set<string>> = { player: new Set(), enemy: new Set() };

private oddInvestmentByOwner: Record<'player' | 'enemy', { damage: number; reduction: number }> = { player: { damage: 0, reduction: 0 }, enemy: { damage: 0, reduction: 0 } };

private evenInvestmentByOwner: Record<'player' | 'enemy', { damage: number; reduction: number }> = { player: { damage: 0, reduction: 0 }, enemy: { damage: 0, reduction: 0 } };

private fireSupportByOwner: Record<'player' | 'enemy', number> = { player: 0, enemy: 0 };

private vanguardReductionByOwner: Record<'player' | 'enemy', number> = { player: 0, enemy: 0 };

private centrelineDamageByOwner: Record<'player' | 'enemy', number> = { player: 0, enemy: 0 };

private straightFaceRateByOwner: Record<'player' | 'enemy', number> = { player: 0, enemy: 0 };

private royalObedienceRateByOwner: Record<'player' | 'enemy', number> = { player: 0, enemy: 0 };

private crowdAttackByOwner: Record<'player' | 'enemy', { damage: number; reduction: number }> = { player: { damage: 0, reduction: 0 }, enemy: { damage: 0, reduction: 0 } };

private assassinBoostAttacksByInstance: Map<string, number> = new Map();

private infiltrationFirstHitAppliedByInstance: Set<string> = new Set();

private specialSkillAttackDepth = 0;

private diceCardPicksUsed = 0;

private readonly multiplayer = multiplayerSession;

private playerDisplayName = 'Player';

enemyDisplayName = 'Opponent';

private deuciferBossPending = false;

private deuciferBossSummoned = false;

private summonedByInstance: Map<string, string> = new Map();

private readonly combatStartTurnsByInstance = new Map<string, number>();

private readonly combatStartActivatedByInstance = new Set<string>();

  private readonly bubbles = new BubbleState();

  private bubbleSkillsModule: BubbleSkillModule<BubbleSkillCandidate> | undefined;

  private get bubbleSkills(): BubbleSkillModule<BubbleSkillCandidate> {
    this.bubbleSkillsModule ??= new BubbleSkillModule<BubbleSkillCandidate>({
      state: this.bubbles,
      selectionFor: (source, mode) => ({
        candidates: this.getAllySkillCandidates(source, undefined, false),
        select: (eligible) => this.selectTargetCandidate(eligible, mode ?? 'Random'),
        getStacks: (instanceId) => this.getBubbleStacks(instanceId)
      }),
      onGrant: (source, { target, grant }, bubble) => {
        traceBubbleGrant({ source: source.instanceId, target: target.instanceId, stacks: grant.stacks, gained: grant.gained, oncePerMatch: bubble.oncePerMatch });
        this.setBubbleState(target.instanceId, grant.stacks, grant.critChance, grant.critDamage);
        this.battleHud?.log(`🫧 ${this.getCombatDieName(target)} gains ${grant.gained} bubble${grant.gained === 1 ? '' : 's'} (${grant.stacks}/${grant.maxStacks}), blocking the next negative status.`);
      },
      onApplied: (source, meta) => {
        this.renderDice();
        this.renderEnemyDice();
        if (source && meta) this.playPhaseSkillSfxForDie(source, meta);
      },
      contextFor: (die) => {
        const definition = this.getConditionedDefinitionForInstance(die);
        if (!definition) return { blocked: true };
        const meta = getRuntimeSkillMetaForTrigger(definition, 'Passive');
        const onceGate = this.getPassiveOnceGate(die.instanceId, definition);
        return { meta, blocked: onceGate.block, onceKey: onceGate.key };
      },
      markOnce: (onceKey) => this.passiveOnceFiredKeys.add(onceKey)
    });
    return this.bubbleSkillsModule;
  }

private bossfightLevel = 1;

private bossfightCurrentBoss: BossfightBossType = 'Magician';




private bossfightBossDefeatedThisTurn = false;

private bossfightPendingReward: { boss: BossfightBossType; level: number } | null = null;

readonly dungeon = new DungeonWaveState();

private dungeonDebuffsFromSnapshot = false;

private dungeonDebuffAttackCountByInstance: Map<string, number> = new Map();

private dungeonDebuffProjectileCountByInstance: Map<string, number> = new Map();

private dungeonDebuffRapidFireByInstance: Map<string, number> = new Map();

private dungeonDebuffManaByInstance: Map<string, number> = new Map();

private dungeonDebuffRegenByInstance: Map<string, number> = new Map();

private dungeonDebuffBerserkInstances: Set<string> = new Set();

private dungeonResultContainer: Phaser.GameObjects.Container | null = null;

private dungeonVictoryPending = false;

private healingWaitByInstance: Set<string> = new Set();

private healingRetryReadyByInstance: Set<string> = new Set();
  private pendingDungeonCardDraft = false;

private avoidChanceIgnoredTargetByInstance: Map<string, string> = new Map();

private reverseUsesByInstance: Map<string, number> = new Map();

private reverseLastUsedTurnByInstance: Map<string, number> = new Map();

private reverseCooldownUntilTurnByInstance: Map<string, number> = new Map();

private multiplayerReverseSubmitting = false;

private multiplayerPresentationReplaying = false;

private multiplayerCountdownEvent: Phaser.Time.TimerEvent | null = null;

private multiplayerTimerText: Phaser.GameObjects.Text | null = null;

private activePostCombatDragProxy: Phaser.GameObjects.Container | null = null;

private diceCardPickerOpen = false;

private multiplayerDiceCardPickerCancel: (() => void) | null = null;

private multiplayerDiceCardDraftGeneration = 0;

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

private get randomModeActive(): boolean {
    return this.isMultiplayerMatch ? Boolean(this.multiplayerMatch?.rules.randomMode) : this.configRandomMode;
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

private get isMultiplayerMatch(): boolean {
    return this.multiplayer.isActive;
  }

private get multiplayerReady(): boolean {
    return this.multiplayer.ready;
  }

private set multiplayerReady(value: boolean) {
    this.multiplayer.setReady(value);
  }

private get multiplayerSubmitting(): boolean {
    return this.multiplayer.submitting;
  }

private set multiplayerSubmitting(value: boolean) {
    this.multiplayer.setSubmitting(value);
  }

private get multiplayerDeadlineAt(): number {
    return this.multiplayer.deadlineAt;
  }

private set multiplayerDeadlineAt(value: number) {
    this.multiplayer.setDeadline(value);
  }

constructor() {
    super(BattleScene.KEY);
  }

private get battleHud() {
    return this.combatHud ?? null;
  }

private createBattleActionHandlers(): BattleActionHandlers {
    return {
      rollAll: () => this.rollAllDice(),
      startCombat: () => { void this.startCombat(); },
      confirmExit: () => this.confirmExit()
    };
  }

private createBattleRenderAdapter(): BattleRenderAdapter {
    return {
      getState: () => this.gameState,
      getDefinition: (die) => this.getDefinitionForInstance(die),
      getTransformedVisual: (die) => this.transforms.getTransformedVisual(die),
      getBoardSide: (die) => this.getBoardSideForDie(die),
      getFootprint: (definition) => this.getFootprintForDefinition(definition),
      getFootprintForDie: (die) => this.getFootprintForDie(die),
      getTotalShieldHp: (instanceId) => this.getTotalShieldHp(instanceId),
      getBubbleStacks: (instanceId) => this.getBubbleStacks(instanceId),
      hasActiveLock: (die) => Boolean(this.getActiveLockSource(die)),
      getPips: (die, isPlayer) => this.gameState.combatPhase === 'attacking'
        ? Math.max(0, die.attacksRemaining)
        : isPlayer
          ? (this.dicePips.get(die.instanceId) ?? this.getPipCount(die.typeId))
          : (this.enemyDicePips.get(die.instanceId) ?? this.getPipCount(die.typeId)),
      getPipCount: (typeId) => this.getPipCount(typeId as DiceTypeId),
      getAttackCapacity: (instanceId) => this.attackCapacityByInstance.get(instanceId),
      setAttackCapacity: (instanceId, capacity) => this.attackCapacityByInstance.set(instanceId, capacity),
      getStatusEffects: (die) => this.getStatusEffects(die),
      getStatusStackCount: (die, effect) => this.getStatusStackCount(die, effect),
      getReverseIndicator: (die, definition) => {
        const meta = getRuntimeSkillMetaForTrigger(definition, 'Passive');
        if (!meta.canReversePips) return null;
        return { text: this.getReverseIndicatorText(die, meta), color: this.getReverseIndicatorColor(die, meta) };
      },
      isTransformed: (die) => this.transforms.hasIndex(die.instanceId),
      getActiveManaSlots: (die) => this.getActiveManaSlots(die),
      getActiveMana: (instanceId, key) => this.getActiveMana(instanceId, key),
      onDiePointerDown: (die, target, isPlayer) => this.handleBattleDiePointerDown(die, target, isPlayer),
      getPools: () => [...this.poolsByTile.entries()].flatMap(([key, pool]) => {
        const [ownerId, coordinates] = key.split(':');
        if (ownerId !== 'player' && ownerId !== 'enemy') return [];
        const [rowText, colText] = (coordinates ?? '').split(',');
        const row = Number(rowText);
        const col = Number(colText);
        if (!Number.isFinite(row) || !Number.isFinite(col)) return [];
        return [{ ownerId, row, col, turns: pool.turns, accent: Number.isFinite(pool.accent) ? pool.accent : 0xff4500 }];
      }),
      areDungeonCardsEnabled: () => this.areDungeonCardsEnabled(),
      getDungeonCardOrbitCount: (die) => this.getDungeonCardEffectsForDie(die)?.cardOrbitCount ?? 0,
      getDungeonScopeMarks: () => [...this.dungeon.state.cardState.scopeMarks],
      getGridLocks: (ownerId) => this.gridLockTurnsByOwner[ownerId],
      isRangeHighlightedTile: (die, targetOwner, row, col) => {
        const definition = this.getDefinitionForInstance(die);
        if (!definition) return false;
        const proxyTarget: DiceInstanceState = {
          ...die,
          instanceId: `${die.instanceId}:range-proxy:${targetOwner}:${row}:${col}`,
          ownerId: targetOwner,
          gridPosition: { row, col }
        };
        return this.getAttackDistance(die, proxyTarget, undefined, 1) <= this.getEffectiveAttackRange(die, definition);
      },
      normalizeCombatLogText: (message) => this.normalizeCombatLogText(message),
      getCombatLogFooterLabel: () => {
        const turn = this.gameState?.turn ?? 1;
        return this.turnLimit === -1 ? `Turn ${turn}` : `Turn ${turn}/${this.turnLimit}`;
      },
      prepareCombatLogHistory: () => this.prepareCombatLogHistory(),
      getCombatLogOverlayScene: () => this,
      canOpenExitPrompt: () => this.canOpenExitPrompt(),
      getExitPromptContent: () => this.getExitPromptContent(),
      isHudBlocked: () => this.isHudBlocked()
    };
  }

private prepareCombatLogHistory() {
    this.clearModeModal();
  }

  private formatDamageFeedback(
    hit: { dealt: number; absorbed?: number; critical?: boolean },
    critical?: boolean
  ): string {
    return formatDamageFeedback(hit, critical);
  }

  private formatShieldAbsorption(absorbed: number | undefined): string {
    return formatShieldAbsorption(absorbed);
  }

  private getTransformIndex(instanceId: string): number {
    return this.transforms.getIndex(instanceId) ?? 0;
  }

  private getTurnBannerText(): string {
    return this.turnText.text;
  }

  private enterCombatBoard(): void {
    this.handContainer.setVisible(false);
    this.gamePhase = { stage: 'combat' };
    this.gridDropZones.forEach((zone) => {
      zone.setVisible(false);
      zone.setFillStyle(0x00ff00, 0);
      zone.setStrokeStyle(0, 0x00ff00, 0);
    });
  }

  private hasTransform(instanceId: string): boolean {
    return this.transforms.hasIndex(instanceId);
  }

  private isTimedTransform(instanceId: string): boolean {
    return this.transforms.isTimed(instanceId);
  }

  private queueHandDisorientation(sourceInstanceId: string, turns: number): void {
    this.pendingHandDisorientation.push({ sourceInstanceId, turns });
  }

  private setManaPausedTurns(instanceId: string, turns: number): void {
    this.manaPausedTurnsByInstance.set(instanceId, turns);
  }

  private transformToAlternateForm(die: DiceInstanceState): void {
    this.transforms.transformToAlternateForm(die);
  }

  private transformFromSoulCap(die: DiceInstanceState): DiceInstanceState {
    return this.transforms.transformFromSoulCap(die);
  }

private handleBattleDiePointerDown(die: DiceInstanceState, target: Phaser.GameObjects.Rectangle, isPlayer: boolean) {
    const definition = this.getDefinitionForInstance(die);
    if (!definition) return;
    const now = this.time.now;
    const previous = this.battleDieLastPointerDownAt.get(die.instanceId) ?? -Infinity;
    const definitionMeta = getRuntimeSkillMetaForTrigger(definition, 'Passive');
    if (isPlayer && definitionMeta.canBeDraggedPostCombat && now - previous <= 350) {
      if (definitionMeta.canReversePips) this.beginPlacedReverseDrag(die, target);
      else if (definitionMeta.canBeRepositioned) this.beginPlacedRepositionDrag(die, target);
      this.battleDieLastPointerDownAt.delete(die.instanceId);
      return;
    }
    this.battleDieLastPointerDownAt.set(die.instanceId, now);
    this.showRangeHighlights(die);
    this.battleHud?.log(this.getRangeCoverageText(die));
    this.showDieInfoPopup(die);
  }

private resetRuntimeState() {
    this.gamePhase = { stage: 'lobby' };
    this.releaseDicePreviewWheelHandler();
    this.destroyDicePreviewViews();
    this.handContainer?.destroy(true);
    this.handDice.clear();
    this.placedDiceCount = 0;
    this.gridDropZones = [];
    this.dicePips.clear();
    this.enemyDicePips.clear();
    this.enemyClassLevels.clear();
    this.manaByInstance.clear();
    this.manaFilledTurnBySlot.clear();
    this.activeManaByInstance.clear();
    this.shieldHpByInstance.clear();
    this.shieldDamageTextByInstance.clear();
    this.shieldDurationTurnsByInstance.clear();
    this.permanentShieldHpByInstance.clear();
    this.battleStatuses.clear();
    this.clearTimedBuffs();
    this.attackMultiplierTurnsByInstance.clear();
    this.combatAttackCountDeltaByInstance.clear();
    this.combatAttackCountPositiveDeltaByInstance.clear();
    this.combatAttackCountNegativeDeltaByInstance.clear();
    this.grantedAttackCountByInstance.clear();
    this.attackCountEffectSeenByInstance.clear();
    this.attackCountFeedbackByInstance.clear();
    this.nuclearUsedByInstance.clear();
    this.passiveOnceFiredKeys.clear();
    this.manaPausedTurnsByInstance.clear();
    this.combanityAttackMultiplierByInstance.clear();
    this.combanityBonusByOwner = {
      player: { multiplier: 1, reduction: 0, label: 'Classic' },
      enemy: { multiplier: 1, reduction: 0, label: 'Classic' }
    };
    this.combanityReplacementTrackers.clear();
    this.damageReductionByInstance.clear();
    this.diceRolled = false;
    this.currentHandOrder = [];
    this.activeRandomModifier = null;
    this.transforms.reset();
    this.poolsByTile.clear();
    this.deuciferBossPending = false;
    this.deuciferBossSummoned = false;
    this.summonedByInstance.clear();
    this.combatStartTurnsByInstance.clear();
    this.combatStartActivatedByInstance.clear();
    this.bubbles.reset();
    this.bossfightLevel = 1;
    this.bossfightCurrentBoss = 'Magician';
    this.bossfightBossDefeatedThisTurn = false;
    this.bossfightPendingReward = null;
    this.dungeonDebuffsFromSnapshot = false;
    this.dungeonDebuffAttackCountByInstance.clear();
    this.dungeonDebuffProjectileCountByInstance.clear();
    this.dungeonDebuffRapidFireByInstance.clear();
    this.dungeonDebuffManaByInstance.clear();
    this.dungeonDebuffRegenByInstance.clear();
    this.dungeonDebuffBerserkInstances.clear();
    this.dungeonVictoryPending = false;
    this.dungeonResultContainer?.destroy(true);
    this.dungeonResultContainer = null;
    this.resetBattlefield();
    this.battleDieLastPointerDownAt.clear();
    this.healingWaitByInstance.clear();
    this.healingRetryReadyByInstance.clear();
    this.pendingDungeonCardDraft = false;
    this.avoidChanceIgnoredTargetByInstance.clear();
    this.reverseUsesByInstance.clear();
    this.reverseLastUsedTurnByInstance.clear();
    this.reverseCooldownUntilTurnByInstance.clear();
    this.multiplayer.resetSession();
    this.multiplayerCountdownEvent?.remove(false);
    this.multiplayerCountdownEvent = null;
    this.multiplayerTimerText?.destroy();
    this.multiplayerTimerText = null;
    this.combatTimerText?.destroy();
    this.combatTimerText = null;
    this.activePostCombatDragProxy?.destroy();
    this.activePostCombatDragProxy = null;
    this.cancelMultiplayerDiceCardPicker();
    this.diceCardPickerOpen = false;
    this.clearSouls();
    this.reviveCountByInstance.clear();
    this.basicAttackDamageBonusByInstance.clear();
    this.scopeState.clearStacks();
    this.growthDeltaByInstance.clear();
    this.clearDefeatLedger();
    this.dungeonCardKillCreditedByInstance.clear();
    this.instanceDefinitionOverrides.clear();
    this.instanceClassLevels.clear();
    this.instanceTalentIndices.clear();
    this.clearModeModal();
    this.turnLimit = -1;
    this.activeChallenge = null;
    this.enemyLoadoutRevealed = false;
    this.clearRangeHighlights();
    this.battleDieLastPointerDownAt.clear();
    this.berserkTriggeredInstances.clear();
    this.activeDiceCardKeys.clear();
    this.activeDiceCards = [];
    this.activeDiceCardKeysByOwner.player.clear();
    this.activeDiceCardKeysByOwner.enemy.clear();
    this.multiplayerDiceCardKey = null;
    this.multiplayerDiceCardOfferSignature = '';
    this.multiplayerDiceCardDraftOpen = false;
    this.resetDiceCardRuntimeEffects();
    this.assassinBoostAttacksByInstance.clear();
    this.infiltrationFirstHitAppliedByInstance.clear();
    this.specialSkillAttackDepth = 0;
    this.infiltratedBoardSideByInstance.clear();
    this.scopeState.replaceMarks([]);
    this.chainedByInstance.clear();
    this.hitDuringAttackAction.clear();
    this.persistentLockSourceIds.clear();
    this.lockTurnsByInstance.clear();
    this.lockUnlockEffectByInstance.clear();
    this.gridLockTurnsByOwner.player.clear();
    this.gridLockTurnsByOwner.enemy.clear();
    this.pendingHandDisorientation = [];
    this.retainedLockPositions.clear();
    this.retainedLockedDice.clear();
    this.diceCardPicksUsed = 0;
    this.enemyDisplayName = 'Opponent';
  }

init(data?: BattleSetup) {
    this.battleSetup = data ?? null;
  }

create() {
    this.cameras.main.fadeIn(160, 8, 16, 24);
    this.handoff.reset();
    try {
      this.beginHandoffIfNeeded();
      this.multiplayer.setHandlers({
        onMatch: (match) => this.handleMultiplayerMatch(match),
        onCombat: (event) => this.handleMultiplayerCombat(event)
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
      this.refreshDisplayNameReplacements();

      this.setupCombatHost();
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
        this.releaseDicePreviewWheelHandler();
        this.destroyDicePreviewViews();
        this.multiplayer.disconnect();
        this.combatTimerText?.destroy();
        this.combatTimerText = null;
        this.multiplayerTimerText?.destroy();
        this.multiplayerTimerText = null;
      });

      const setup = this.battleSetup;
      this.battleSetup = null;
      if (!setup) {
        this.scene.start(SCENE_KEYS.Arena);
        return;
      }
      this.applyBattleSetup(setup);
      this.startGame(setup.multiplayerMatch);
    } catch (error) {
      this.debug.log('Battle create failed', { error: error instanceof Error ? error.message : String(error) });
      this.returnToArenaAfterHandoffFailure();
    }
  }

private returnToArenaAfterHandoffFailure() {
    this.handoff.abort();
    if (!this.scene.isActive(SCENE_KEYS.Menu)) this.scene.wake(SCENE_KEYS.Menu);
    this.scene.start(SCENE_KEYS.Arena);
    this.scene.bringToTop(SCENE_KEYS.Menu);
  }

private applyBattleSetup(setup: BattleSetup) {
    this.configDifficulty = setup.config.difficulty;
    this.configUseLevelling = setup.config.useLevelling;
    this.configRandomMode = setup.config.randomMode;
    this.configRandomizeLoadoutAndClassUps = setup.config.randomizeLoadoutAndClassUps;
    this.configTurnCount = setup.config.turnCount;
    this.turnLimit = setup.turnLimit;
    this.activeChallenge = setup.challenge;
    this.activeDailyKey = setup.dailyKey;
    this.dailyHard = setup.dailyHard;
    this.enemyDisplayName = setup.enemyDisplayName;
    this.playerDisplayName = setup.playerDisplayName;
    this.bossfightCurrentBoss = setup.bossfightBoss;
    this.bossfightLevel = setup.bossfightLevel;
    this.dungeon.copyFrom(setup.dungeon);
    this.dungeon.clearTransientState();
  }

private markChallengeFailed(challenge: ChallengeMode) {
    if (getChallengeStatus(this, challenge, this.activeDailyKey) === 'completed') return;
    if (canChallengeBeMarkedFailed(this, challenge, this.activeDailyKey)) {
      setChallengeStatus(this, challenge, 'failed', this.activeDailyKey);
    }
  }

private persistDungeonRunProgress(
    cardState: DungeonCardStateView = this.dungeon.state.cardState,
    completedTurn = Math.max(1, this.gameState.turn - 1),
    resumeTurn?: number
  ): boolean {
    return persistDungeonWaveRun(this.dungeon, this, this.dungeon.state.wave, this.buildDungeonCarryover(cardState, { turn: completedTurn, resumeTurn }));
  }

persistDungeonCardState(cardState: DungeonCardStateView = this.dungeon.state.cardState): boolean {
    const currentTurn = Math.max(1, Math.floor(this.gameState.turn));
    return this.persistDungeonRunProgress(cardState, Math.max(1, currentTurn - 1), currentTurn);
  }

private persistDungeonTurnSnapshot(completedTurn: number): boolean {
    return this.persistDungeonRunProgress(undefined, completedTurn);
  }

private grantDungeonRewardForWave(wave: number | null): string {
    if (wave === null) return '';
    const reward = getDungeonStageReward(this.dungeon.state.eventKey, wave, this.dungeon.state.hard);
    return reward.parts.length > 0 ? grantDungeonReward(this, reward, this.dungeon.state.eventKey) : '';
  }

private getDungeonMusicKey(): string {
    if (this.dungeon.state.boss) return getBossMusicKey(this.dungeon.state.boss, AUDIO_KEYS);
    if (this.dungeon.state.bossMinionType) return getBossMusicKey(this.dungeon.state.bossMinionType, AUDIO_KEYS);
    return AUDIO_KEYS.arenaMusic;
  }

private async playDungeonIntroIfNeeded() {
    if (this.activeChallenge !== 'dungeon') return;
    const intro = getDungeonIntroForWave(this.dungeon.state.wave, this.dungeon.state.hard);
    if (!intro) return;
    AudioManager.setMusicMuted(this, true);
    try {
      AudioManager.playSfx(this, intro.sfxKey, { volume: 0.7 });
      await AnimationManager.animateDungeonIntro(this, intro);
    } finally {
      AudioManager.setMusicMuted(this, false);
    }
  }

private captureDungeonCarryover() {
    this.dungeon.setCarryover(this.buildDungeonCarryover(undefined, { includeEnemyBoard: false, includeCarriedScopeMarks: false }));
  }

private buildDungeonCarryover(
    cardState: DungeonCardStateView = this.dungeon.state.cardState,
    options: { includeEnemyBoard?: boolean; includeCarriedScopeMarks?: boolean; turn?: number; resumeTurn?: number } = {}
  ): DungeonCarryover | null {
    const includeCarriedScopeMarks = options.includeCarriedScopeMarks !== false;
    const dice = this.gameState.dice
      .filter((die) => die.ownerId === 'player')
      .map((die) => {
        const transformIndex = this.transforms.getIndex(die.instanceId);
        const permanentTransform = this.transforms.isPermanent(die.instanceId);
        const wasTransformed = transformIndex !== undefined;
        const baseDefinition = wasTransformed ? this.getCombatBaseDefinition(die) : undefined;
        const definition = permanentTransform
          ? this.getDefinitionForInstance(die)
          : wasTransformed && baseDefinition
            ? this.applyDungeonCardDefinitionForOwner(baseDefinition, die.ownerId, this.instanceClassLevels.get(die.instanceId) ?? 1)
            : this.getDefinitionForInstance(die);
        const effectiveMaxHealth = permanentTransform
          ? die.maxHealth
          : wasTransformed && definition
            ? this.getDiceCardMaxHealthForDefinition(definition, die.ownerId)
            : die.maxHealth;
        const destroyed = die.isDestroyed || die.currentHealth <= 0;
        const effectiveCurrentHealth = destroyed
          ? 0
          : wasTransformed && die.maxHealth > 0
            ? Math.min(effectiveMaxHealth, Math.max(1, Math.round((die.currentHealth / die.maxHealth) * effectiveMaxHealth)))
            : die.currentHealth;
        const soulMeta = definition ? getRuntimeSkillMeta(definition) : undefined;
        const soulCount = soulMeta ? this.getConjuredSoulCount(die, soulMeta) : 0;
        const scopeStacks = this.scopeState.getStacks(die.instanceId);
        const reviveCount = this.reviveCountByInstance.get(die.instanceId)
          ?? this.gameState.reviveCounts?.[die.instanceId]
          ?? 0;
        return {
          instanceId: die.instanceId,
          currentHealth: effectiveCurrentHealth,
          maxHealth: effectiveMaxHealth,
          isDestroyed: destroyed,
          mana: this.manaByInstance.get(die.instanceId) ?? 0,
          activeMana: [...(this.activeManaByInstance.get(die.instanceId) ?? new Map<string, number>()).entries()],
          statuses: this.captureDungeonStatuses(die.instanceId),
          attackCountEffectSeen: this.captureDungeonAttackCountEffectSeen(die.instanceId),
          ...this.captureDungeonTimedBuffs(die.instanceId),
          manaPausedTurns: this.manaPausedTurnsByInstance.get(die.instanceId),
          typeId: die.typeId,
          classLevel: this.instanceClassLevels.get(die.instanceId) ?? 1,
          talentIndex: this.getInstanceTalentIndex(die),
          growthDelta: this.growthDeltaByInstance.get(die.instanceId) ?? 0,
          basicAttackDamage: this.basicAttackDamageBonusByInstance.get(die.instanceId) ?? 0,
          reviveCount,
          soulCount,
          scopeStacks,
          ...(includeCarriedScopeMarks && this.scopeState.isMarked(die.instanceId) && !destroyed
            ? { carriedScopeMark: true }
            : {}),
          bubbleStacks: this.getBubbleStacks(die.instanceId),
          bubbleCriticalChance: this.getBubbleCriticalChance(die),
          bubbleCriticalDamage: this.getBubbleCriticalDamage(die),
          attack: definition?.attack,
          transformIndex: permanentTransform ? transformIndex : undefined,
          summonedByInstanceId: this.summonedByInstance.get(die.instanceId)
        };
      });
    const enemyDice = options.includeEnemyBoard === false ? [] : this.captureDungeonEnemyDice();
    const pools = this.captureDungeonPools();
    const hardDebuffs = buildDungeonDebuffSnapshot(this.dungeon.state, this.dungeon.state.wave);
    return dice.length > 0
      ? {
        turn: Math.max(1, Math.floor(options.turn ?? this.gameState.turn)),
        ...(options.resumeTurn !== undefined ? { resumeTurn: Math.max(1, Math.floor(options.resumeTurn)) } : {}),
        dice,
        ...(enemyDice.length > 0 ? { enemyDice } : {}),
        ...(pools.length > 0 ? { pools } : {}),
        ...(hardDebuffs ? { hardDebuffs } : {}),
        diceCards: [...this.activeDiceCards],
        diceCardPicksUsed: this.diceCardPicksUsed,
        dungeonCards: normalizeDungeonCardState(cardState)
      }
      : null;
  }

private captureDungeonEnemyDice(): DungeonCarryoverEnemyDie[] {
    return this.gameState.dice
      .filter((die) => die.ownerId === 'enemy')
      .map((die) => {
        const destroyed = die.isDestroyed || die.currentHealth <= 0;
        const definition = this.getDefinitionForInstance(die);
        const timedBuffs = this.captureDungeonTimedBuffs(die.instanceId);
        const reviveCount = this.reviveCountByInstance.get(die.instanceId)
          ?? this.gameState.reviveCounts?.[die.instanceId]
          ?? 0;
        const transformIndex = this.transforms.isPermanent(die.instanceId)
          ? this.transforms.getIndex(die.instanceId)
          : undefined;
        const soulMeta = definition ? getRuntimeSkillMeta(definition) : undefined;
        const soulCount = soulMeta ? this.getConjuredSoulCount(die, soulMeta) : 0;
        return {
          instanceId: die.instanceId,
          typeId: die.typeId,
          classLevel: this.instanceClassLevels.get(die.instanceId) ?? 1,
          currentHealth: destroyed ? 0 : die.currentHealth,
          maxHealth: die.maxHealth,
          isDestroyed: destroyed,
          zone: destroyed ? 'eliminated' as const : die.zone,
          gridPosition: !destroyed && die.gridPosition ? { ...die.gridPosition } : undefined,
          attack: definition?.attack,
          statuses: this.captureDungeonStatuses(die.instanceId),
          mana: this.manaByInstance.get(die.instanceId) ?? 0,
          activeMana: [...(this.activeManaByInstance.get(die.instanceId) ?? new Map<string, number>()).entries()],
          attackCountEffectSeen: this.captureDungeonAttackCountEffectSeen(die.instanceId),
          ...timedBuffs,
          manaPausedTurns: this.manaPausedTurnsByInstance.get(die.instanceId),
          reviveCount,
          ...(transformIndex !== undefined ? { transformIndex } : {}),
          soulCount,
          ...(this.dungeonCardKillCreditedByInstance.has(die.instanceId) ? { dungeonKillCredited: true } : {})
        };
      });
  }

private captureDungeonTimedBuffs(instanceId: string): ReturnType<BattleScene['getTimedBuffCarryover']> {
    return this.getTimedBuffCarryover(instanceId);
  }

private restoreDungeonTimedBuffs(instanceId: string, saved: DungeonCarryoverDie): void {
    this.restoreTimedBuffCarryover(instanceId, saved);
  }

private captureDungeonAttackCountEffectSeen(
    instanceId: string
  ): DungeonCarryoverDie['attackCountEffectSeen'] {
    const seen = this.attackCountEffectSeenByInstance.get(instanceId);
    if (!seen || (!seen.positive && !seen.negative)) return undefined;
    return {
      ...(seen.positive ? { positive: true } : {}),
      ...(seen.negative ? { negative: true } : {})
    };
  }

private captureDungeonStatuses(instanceId: string): DungeonCarryoverStatuses {
    const statuses = this.statusEffects.capture(instanceId);
    const shieldHp = this.shieldHpByInstance.get(instanceId) ?? 0;
    const shieldTurns = this.shieldDurationTurnsByInstance.get(instanceId);
    const permanentShieldHp = this.permanentShieldHpByInstance.get(instanceId) ?? 0;
    return {
      ...statuses,
      shield: shieldHp > 0 && shieldTurns !== undefined && shieldTurns > 0 ? { hp: shieldHp, turns: shieldTurns } : undefined,
      permanentShield: permanentShieldHp > 0 ? permanentShieldHp : undefined
    };
  }

private captureDungeonPools(): DungeonCarryoverPool[] {
    return [...this.poolsByTile.entries()].flatMap(([key, pool]) => {
      const [board, coordinates] = key.split(':');
      if ((board !== 'player' && board !== 'enemy') || !coordinates) return [];
      const [rowText, colText] = coordinates.split(',');
      const row = Number(rowText);
      const col = Number(colText);
      if (!Number.isInteger(row) || !Number.isInteger(col)) return [];
      if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return [];
      const damage = resolveStatValue(pool.damage, 0);
      if (damage <= 0 || pool.turns <= 0) return [];
      return [{
        board,
        row,
        col,
        typeId: pool.typeId,
        damage,
        turns: Math.max(1, Math.floor(pool.turns)),
        sourceOwnerId: pool.sourceOwnerId,
        sourceTypeId: pool.sourceTypeId,
        ...(pool.sourceInstanceId ? { sourceInstanceId: pool.sourceInstanceId } : {})
      }];
    });
  }

private restoreDungeonPools(pools: DungeonCarryoverPool[] | undefined) {
    if (!pools?.length) return;
    for (const saved of pools) {
      const definition = getPoolDefinition(this, saved.typeId);
      if (!definition) continue;
      // Keep the damage resolved when the pool spawned (class/boss scaling already applied);
      // recomputing resolvePoolDamage here would scale an already-scaled value on resume.
      this.poolsByTile.set(`${saved.board}:${saved.row},${saved.col}`, {
        typeId: definition.typeId,
        title: definition.title,
        damage: saved.damage,
        turns: saved.turns,
        sourceOwnerId: saved.sourceOwnerId,
        sourceTypeId: saved.sourceTypeId,
        ...(saved.sourceInstanceId ? { sourceInstanceId: saved.sourceInstanceId } : {}),
        statusEffect: definition.statusEffect,
        statusDuration: definition.statusDuration,
        maxStacks: definition.maxStacks,
        lingerSfx: definition.lingerSfx,
        affects: definition.affects ?? 'foes',
        accent: Phaser.Display.Color.HexStringToColor(definition.accent ?? '#ff4500').color
      });
    }
  }

private applyDungeonCarryover() {
    if (this.activeChallenge !== 'dungeon' || !this.dungeon.state.carryover) return;
    const carryover = this.dungeon.state.carryover;
    this.dungeon.setEnemyCarryover(carryover.enemyDice ?? null);
    const restoredCardState = normalizeDungeonCardState(carryover.dungeonCards);
    this.dungeon.setCardState(ensureDungeonScopeMarks(restoredCardState, getDungeonScopeMarkRng(this.dungeon.state.eventKey, this.dungeon.state.wave, restoredCardState)));
    this.dungeon.setCarryover(null);
    const allowedSavedIds = resolveDungeonCarryoverInstanceIds(
      carryover,
      this.gameState.dice
        .filter((die) => die.ownerId === 'player')
        .map((die) => ({ instanceId: die.instanceId, typeId: die.typeId })),
      this.dungeon.state.modifier
    );
    const savedById = new Map(
      carryover.dice
        .filter((entry) => allowedSavedIds.has(entry.instanceId))
        .map((entry) => [entry.instanceId, entry] as const)
    );
    const restoredPermanentTransforms = new Set<string>();
    const resolveCarryoverBase = (saved: DungeonCarryoverDie): DiceDefinition | undefined => {
      if (!saved.typeId) return undefined;
      const cached = this.definitions.get(saved.typeId as DiceTypeId)
        ?? (this.cache.json.get(`dice:${saved.typeId}`) as DiceDefinition | undefined);
      if (!cached) return undefined;
      if (!this.definitions.has(cached.typeId)) this.definitions.set(cached.typeId, cached);
      return cached;
    };
    const restoreDungeonRuntimeState = (instanceId: string, saved: DungeonCarryoverDie) => {
      this.transforms.clearInstance(instanceId);
      if (saved.transformIndex !== undefined && restoredPermanentTransforms.has(instanceId)) {
        this.transforms.setIndex(instanceId, saved.transformIndex);
      }
      if (saved.summonedByInstanceId && allowedSavedIds.has(saved.summonedByInstanceId)) {
        this.summonedByInstance.set(instanceId, saved.summonedByInstanceId);
      } else {
        this.summonedByInstance.delete(instanceId);
      }
      const reviveCount = Number.isFinite(Number(saved.reviveCount))
        ? Math.max(0, Math.floor(Number(saved.reviveCount)))
        : 0;
      if (reviveCount > 0) {
        this.reviveCountByInstance.set(instanceId, reviveCount);
        this.gameState = {
          ...this.gameState,
          reviveCounts: { ...(this.gameState.reviveCounts ?? {}), [instanceId]: reviveCount }
        };
      } else {
        this.reviveCountByInstance.delete(instanceId);
      }
      const soulCount = Number.isFinite(Number(saved.soulCount))
        ? Math.max(0, Math.floor(Number(saved.soulCount)))
        : 0;
      if (soulCount > 0) {
        this.restoreConjuredSouls(instanceId, soulCount);
      }
      const scopeStacks = Number.isFinite(Number(saved.scopeStacks))
        ? Math.max(0, Math.floor(Number(saved.scopeStacks)))
        : 0;
      this.scopeState.setStacks(instanceId, scopeStacks);
      const attackCountEffectSeen = saved.attackCountEffectSeen;
      if (attackCountEffectSeen?.positive || attackCountEffectSeen?.negative) {
        this.attackCountEffectSeenByInstance.set(instanceId, {
          positive: attackCountEffectSeen.positive === true,
          negative: attackCountEffectSeen.negative === true
        });
      } else {
        this.attackCountEffectSeenByInstance.delete(instanceId);
      }
    };
    const restoreDungeonTimedBuffs = (instanceId: string, saved: DungeonCarryoverDie) => {
      if (saved.isDestroyed) return;
      this.restoreDungeonTimedBuffs(instanceId, saved);
      if (saved.manaPausedTurns !== undefined && saved.manaPausedTurns > 0) {
        this.manaPausedTurnsByInstance.set(instanceId, Math.max(1, Math.floor(saved.manaPausedTurns)));
      }
    };
    const getRestoredCardEffects = (typeId: string): DungeonCardEffects | undefined =>
      getDungeonCardEffects(this.dungeon.state.cardState, typeId);
    const buildExpectedCarryoverDefinition = (
      base: DiceDefinition,
      classLevel: number,
      saved: DungeonCarryoverDie
    ): DiceDefinition => {
      let definition = this.applyClassProgress(applyDiceTalent(base, null, classLevel), classLevel);
      if (saved.transformIndex !== undefined && definition.transformStats?.[saved.transformIndex]) {
        definition = applyTransformStats(definition, saved.transformIndex);
        restoredPermanentTransforms.add(saved.instanceId);
      }
      return definition;
    };
    const normalizeCarryoverStats = (saved: DungeonCarryoverDie, expectedDefinition: DiceDefinition, base: DiceDefinition, classLevel: number) => {
      const cardEffects = getRestoredCardEffects(expectedDefinition.typeId);
      const healthBonusRate = cardEffects?.healthBonusRate ?? 0;
      const soulMeta = getRuntimeSkillMeta(expectedDefinition);
      const savedSouls = Math.max(0, Math.floor(Number(saved.soulCount) || 0));
      if (savedSouls > 0 && soulMeta.soulBoostPercent !== undefined && saved.transformIndex === undefined) {
        // Soul-boosted attack is not a card-scaled attack: trusting the legacy attack heuristic
        // divides the stacks away on resume. Rebuild the stat line from the saved soul count instead.
        const soulStats = resolveDungeonSoulCarryoverStats({
          baseAttack: base.attack,
          baseHealth: base.health,
          classLevel,
          soulBoostPercent: soulMeta.soulBoostPercent,
          soulBonusMultiplier: cardEffects?.soulBonusMultiplier ?? 1,
          souls: savedSouls,
          healthBonusRate,
          savedMaxHealth: Number(saved.maxHealth),
          savedCurrentHealth: Number(saved.currentHealth),
          isDestroyed: saved.isDestroyed
        });
        return {
          definition: { ...expectedDefinition, attack: soulStats.attack, health: soulStats.health },
          maxHealth: soulStats.maxHealth,
          currentHealth: soulStats.currentHealth
        };
      }
      const health = resolveDungeonCarryoverHealth({
        savedMaxHealth: Number(saved.maxHealth),
        savedCurrentHealth: Number(saved.currentHealth),
        isDestroyed: saved.isDestroyed,
        expectedUncardedHealth: expectedDefinition.health,
        healthBonusRate
      });
      const attack = resolveDungeonCarryoverAttack({
        savedAttack: Number.isFinite(Number(saved.attack)) ? Number(saved.attack) : undefined,
        expectedUncardedAttack: expectedDefinition.attack,
        attackBonusRate: cardEffects?.attackBonusRate ?? 0
      });
      return {
        definition: {
          ...expectedDefinition,
          ...(attack !== undefined ? { attack } : {}),
          health: Math.max(1, Math.floor(health.maxHealth / (1 + healthBonusRate)))
        },
        maxHealth: health.maxHealth,
        currentHealth: health.currentHealth
      };
    };
    const restoredStatsById = new Map<string, {
      definition: DiceDefinition;
      classLevel: number;
      maxHealth: number;
      currentHealth: number;
    }>();
    carryover.dice.forEach((saved) => {
      if (!allowedSavedIds.has(saved.instanceId)) return;
      const initialDie = this.gameState.dice.find((die) => die.ownerId === 'player' && die.instanceId === saved.instanceId);
      const base = resolveCarryoverBase(saved) ?? (initialDie ? this.getBaseDefinitionForInstance(initialDie) : undefined);
      if (!base) return;
      const savedClassLevel = Math.max(1, Math.floor(saved.classLevel ?? 1));
      const initialClassLevel = initialDie ? this.instanceClassLevels.get(initialDie.instanceId) ?? 1 : 1;
      const classLevel = Math.max(savedClassLevel, initialClassLevel);
      const expectedDefinition = buildExpectedCarryoverDefinition(base, classLevel, saved);
      const stats = normalizeCarryoverStats(saved, expectedDefinition, base, classLevel);
      restoredStatsById.set(saved.instanceId, { ...stats, classLevel });
    });

    carryover.dice
      .filter((saved) => allowedSavedIds.has(saved.instanceId))
      .filter((saved) => !this.gameState.dice.some((die) => die.ownerId === 'player' && die.instanceId === saved.instanceId))
      .forEach((saved) => {
        const base = resolveCarryoverBase(saved);
        const restored = restoredStatsById.get(saved.instanceId);
        if (!base || !restored) return;
        const destroyed = saved.isDestroyed || restored.currentHealth <= 0;
        this.gameState = {
          ...this.gameState,
          dice: [...this.gameState.dice, {
            instanceId: saved.instanceId,
            typeId: base.typeId,
            ownerId: 'player',
            zone: destroyed ? 'eliminated' as const : 'hand' as const,
            maxHealth: restored.maxHealth,
            currentHealth: destroyed ? 0 : restored.currentHealth,
            isDestroyed: destroyed,
            hasFinishedAttacking: true,
            attacksRemaining: 0,
            gridPosition: undefined,
            ...(destroyed ? {} : {
              bubbleStacks: Math.max(0, Math.floor(saved.bubbleStacks ?? 0)) || undefined,
              bubbleCriticalChance: saved.bubbleCriticalChance,
              bubbleCriticalDamage: saved.bubbleCriticalDamage
            })
          }]
        };
        this.instanceDefinitionOverrides.set(saved.instanceId, restored.definition);
        this.instanceClassLevels.set(saved.instanceId, restored.classLevel);
        this.instanceTalentIndices.set(saved.instanceId, null);
        restoreDungeonRuntimeState(saved.instanceId, saved);
        restoreDungeonTimedBuffs(saved.instanceId, saved);
      });

    carryover.dice.forEach((saved) => {
      if (!allowedSavedIds.has(saved.instanceId)) return;
      const die = this.gameState.dice.find((candidate) => candidate.ownerId === 'player' && candidate.instanceId === saved.instanceId);
      if (!die) return;
      this.instanceTalentIndices.set(die.instanceId, null);
      const restored = restoredStatsById.get(saved.instanceId);
      if (!restored) return;
      this.instanceDefinitionOverrides.set(die.instanceId, restored.definition);
      this.instanceClassLevels.set(die.instanceId, restored.classLevel);
      this.gameState = {
        ...this.gameState,
        dice: this.gameState.dice.map((candidate) => candidate.instanceId === die.instanceId
          ? {
            ...candidate,
            maxHealth: restored.maxHealth,
            currentHealth: restored.currentHealth
          }
          : candidate)
      };
      restoreDungeonRuntimeState(saved.instanceId, saved);
      restoreDungeonTimedBuffs(saved.instanceId, saved);
    });

    normalizeDiceCardCarryover(carryover.diceCards).forEach((card) => this.applyDiceCard(card, 'player', false));
    this.diceCardPicksUsed = Math.max(0, Math.floor(carryover.diceCardPicksUsed ?? 0));

    this.gameState = {
      ...this.gameState,
      turn: carryover.resumeTurn ?? getDungeonNextWaveTurn(carryover.turn),
      dice: this.gameState.dice.map((die) => {
        if (die.ownerId !== 'player') return die;
        const saved = savedById.get(die.instanceId);
        const restored = restoredStatsById.get(die.instanceId);
        if (!saved || !restored) return die;
        if (saved.isDestroyed || restored.currentHealth <= 0) {
          return {
            ...die,
            maxHealth: restored.maxHealth,
            currentHealth: 0,
            isDestroyed: true,
            zone: 'eliminated' as const,
            gridPosition: undefined,
            attacksRemaining: 0,
            hasFinishedAttacking: true
          };
        }
        return {
          ...die,
          maxHealth: restored.maxHealth,
          currentHealth: restored.currentHealth,
          isDestroyed: false,
          zone: 'hand' as const,
          gridPosition: undefined,
          attacksRemaining: 0,
          hasFinishedAttacking: true,
          bubbleStacks: Math.max(0, Math.floor(saved.bubbleStacks ?? 0)) || undefined,
          bubbleCriticalChance: saved.bubbleCriticalChance,
          bubbleCriticalDamage: saved.bubbleCriticalDamage
        };
      })
    };

    carryover.dice.forEach((saved) => {
      const die = this.gameState.dice.find((candidate) =>
        candidate.instanceId === saved.instanceId && candidate.ownerId === 'player'
      );
      if (!die) return;
      if (!die.isDestroyed) {
        const slots = this.getActiveManaSlots(die);
        const restored = new Map<string, number>();
        saved.activeMana.forEach(([key, value]) => {
          const slot = slots.find((candidate) => candidate.key === key);
          if (slot) restored.set(key, Phaser.Math.Clamp(value, 0, slot.manaNeeded));
        });
        if (restored.size > 0) this.activeManaByInstance.set(die.instanceId, restored);
        const cap = slots.reduce((max, slot) => Math.max(max, slot.manaNeeded), 0);
        const restoredMana = restored.size > 0 ? Math.max(...restored.values()) : 0;
        const mana = cap > 0 ? Math.min(cap, Math.max(saved.mana, restoredMana)) : saved.mana;
        if (mana > 0) this.manaByInstance.set(die.instanceId, mana);
        this.applyDungeonStatuses(die.instanceId, saved.statuses);
      }
      const growthDelta = saved.growthDelta ?? 0;
      if (growthDelta !== 0) this.growthDeltaByInstance.set(die.instanceId, growthDelta);
      const basicAttackDamage = saved.basicAttackDamage ?? 0;
      if (basicAttackDamage > 0) this.basicAttackDamageBonusByInstance.set(die.instanceId, basicAttackDamage);
    });
    this.scopeState.replaceMarks(this.restoreDungeonCarriedScopeMarks(carryover, allowedSavedIds));
    this.restoreDungeonPools(carryover.pools);
    this.syncBubbleStateFromDice();
  }

private restoreDungeonCarriedScopeMarks(
    carryover: DungeonCarryoverView,
    allowedSavedIds: ReadonlySet<string>
  ): Set<string> {
    const carriedScopeMarkInstanceIds = new Set<string>();
    carryover.dice.forEach((saved) => {
      if (saved.carriedScopeMark !== true || !allowedSavedIds.has(saved.instanceId)) return;
      const die = this.gameState.dice.find((candidate) =>
        candidate.instanceId === saved.instanceId && candidate.ownerId === 'player' && !candidate.isDestroyed
      );
      if (!die || (saved.typeId && saved.typeId !== die.typeId)) return;
      const definition = this.getDefinitionForInstance(die);
      if (!definition || !isScopeSkill(getRuntimeSkillMeta(definition))) return;
      carriedScopeMarkInstanceIds.add(saved.instanceId);
    });
    return carriedScopeMarkInstanceIds;
  }

private applyDungeonEnemyCarryover() {
    const savedEnemies = this.dungeon.state.enemyCarryover;
    this.dungeon.setEnemyCarryover(null);
    if (this.activeChallenge !== 'dungeon' || !savedEnemies?.length) return;
    const repairMinionDebuffs = this.dungeon.state.hard
      && this.dungeon.state.debuffs.length > 0
      && !this.dungeonDebuffsFromSnapshot
      && this.dungeon.state.wave >= DUNGEON_DEBUFF_FIRST_WAVE
      && this.dungeon.state.wave % 10 !== 0;
    const repairTotals = repairMinionDebuffs
      ? summarizeDungeonDebuffs(this.dungeon.state.debuffs, 'minion')
      : null;
    const repairMaxHealth = (savedHealth: number): number => {
      const base = Math.max(1, Math.floor(savedHealth));
      return repairTotals ? Math.max(1, Math.round(base * (1 + repairTotals.healthRate))) : base;
    };
    const repairAttack = (savedAttack: number): number =>
      repairTotals ? Math.round(savedAttack * (1 + repairTotals.damageRate)) : savedAttack;
    const savedById = new Map(savedEnemies.map((saved) => [saved.instanceId, saved] as const));
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => {
        if (die.ownerId !== 'enemy') return die;
        const saved = savedById.get(die.instanceId);
        if (!saved || saved.typeId !== die.typeId) return die;
        const destroyed = saved.isDestroyed || saved.currentHealth <= 0;
        const maxHealth = repairMaxHealth(saved.maxHealth);
        const currentHealth = destroyed
          ? 0
          : repairTotals
            ? Math.max(1, Math.min(maxHealth, Math.round(
              saved.currentHealth * (maxHealth / Math.max(1, Math.floor(saved.maxHealth)))
            )))
            : Math.max(1, Math.min(maxHealth, Math.floor(saved.currentHealth)));
        const gridPosition = destroyed || !saved.gridPosition ? undefined : { ...saved.gridPosition };
        return {
          ...die,
          maxHealth,
          currentHealth,
          isDestroyed: destroyed,
          zone: destroyed ? 'eliminated' as const : gridPosition ? 'board' as const : 'hand' as const,
          gridPosition,
          attacksRemaining: 0,
          hasFinishedAttacking: true
        };
      })
    };
    savedEnemies.forEach((saved) => {
      const die = this.gameState.dice.find((candidate) =>
        candidate.ownerId === 'enemy' && candidate.instanceId === saved.instanceId
      );
      if (!die || die.typeId !== saved.typeId) return;
      const savedClassLevel = Math.max(
        1,
        Math.floor(saved.classLevel ?? this.instanceClassLevels.get(die.instanceId) ?? 1)
      );
      this.instanceClassLevels.set(die.instanceId, savedClassLevel);
      this.enemyClassLevels.set(`${die.typeId}:${die.instanceId}`, savedClassLevel);
      let definition = this.instanceDefinitionOverrides.get(die.instanceId);
      if (definition && saved.transformIndex !== undefined && definition.transformStats?.[saved.transformIndex]) {
        definition = applyTransformStats(definition, saved.transformIndex);
        this.transforms.setIndex(die.instanceId, saved.transformIndex);
      }
      if (definition) {
        const repairedAttack = saved.attack !== undefined ? repairAttack(saved.attack) : undefined;
        this.instanceDefinitionOverrides.set(die.instanceId, {
          ...definition,
          health: repairMaxHealth(saved.maxHealth),
          ...(repairedAttack !== undefined ? { attack: repairedAttack } : {})
        });
      }
      const soulCount = Math.max(0, Math.floor(saved.soulCount ?? 0));
      if (soulCount > 0) {
        this.restoreConjuredSouls(die.instanceId, soulCount);
      }
      if (saved.dungeonKillCredited === true) this.dungeonCardKillCreditedByInstance.add(die.instanceId);
      else this.dungeonCardKillCreditedByInstance.delete(die.instanceId);
      if (saved.attackCountEffectSeen?.positive || saved.attackCountEffectSeen?.negative) {
        this.attackCountEffectSeenByInstance.set(die.instanceId, {
          positive: saved.attackCountEffectSeen.positive === true,
          negative: saved.attackCountEffectSeen.negative === true
        });
      } else {
        this.attackCountEffectSeenByInstance.delete(die.instanceId);
      }
      if (saved.statuses) this.applyDungeonStatuses(die.instanceId, saved.statuses);
      if (saved.mana !== undefined && saved.mana > 0) this.manaByInstance.set(die.instanceId, saved.mana);
      if (saved.activeMana?.length) {
        const slots = this.getActiveManaSlots(die);
        const restored = new Map<string, number>();
        saved.activeMana.forEach(([key, value]) => {
          const slot = slots.find((candidate) => candidate.key === key);
          if (slot) restored.set(key, Phaser.Math.Clamp(value, 0, slot.manaNeeded));
        });
        if (restored.size > 0) this.activeManaByInstance.set(die.instanceId, restored);
      }
      if (!saved.isDestroyed) {
        this.restoreTimedBuffs(
          die.instanceId,
          saved.attackCountBuff ? { ...saved.attackCountBuff } : undefined,
          saved.projectileCountBuff ? { ...saved.projectileCountBuff } : undefined
        );
        if (saved.manaPausedTurns !== undefined && saved.manaPausedTurns > 0) this.manaPausedTurnsByInstance.set(die.instanceId, saved.manaPausedTurns);
      }
      if (saved.reviveCount !== undefined && saved.reviveCount > 0) {
        this.reviveCountByInstance.set(die.instanceId, saved.reviveCount);
        this.gameState = {
          ...this.gameState,
          reviveCounts: { ...(this.gameState.reviveCounts ?? {}), [die.instanceId]: saved.reviveCount }
        };
      }
    });
  }

private applyDungeonStatuses(instanceId: string, statuses: DungeonCarryoverStatuses) {
    this.statusEffects.restore(instanceId, statuses);
    if (statuses.shield && statuses.shield.hp > 0 && statuses.shield.turns > 0) {
      this.shieldHpByInstance.set(instanceId, statuses.shield.hp);
      this.shieldDurationTurnsByInstance.set(instanceId, statuses.shield.turns);
    } else {
      this.shieldHpByInstance.delete(instanceId);
      this.shieldDurationTurnsByInstance.delete(instanceId);
    }
    if (statuses.permanentShield !== undefined && statuses.permanentShield > 0) {
      this.permanentShieldHpByInstance.set(instanceId, statuses.permanentShield);
    } else {
      this.permanentShieldHpByInstance.delete(instanceId);
    }
  }

private getDungeonMajorBossIndex(): number | null {
    return this.dungeon.state.bossRole === 'major' && this.dungeon.state.boss !== null ? 0 : null;
  }

private applyDungeonDebuffRuntime() {
    if (this.activeChallenge !== 'dungeon' || this.dungeon.state.debuffs.length === 0) return;
    const bossTotals = summarizeDungeonDebuffs(this.dungeon.state.debuffs, 'boss');
    const minionTotals = summarizeDungeonDebuffs(this.dungeon.state.debuffs, 'minion');
    const bossIndex = this.getDungeonMajorBossIndex();
    this.gameState.dice
      .filter((die) => die.ownerId === 'enemy')
      .forEach((die, index) => {
        const totals = index === bossIndex ? bossTotals : minionTotals;
        if (totals.attackCount > 0) this.dungeonDebuffAttackCountByInstance.set(die.instanceId, totals.attackCount);
        if (totals.projectileCount > 0) this.dungeonDebuffProjectileCountByInstance.set(die.instanceId, totals.projectileCount);
        if (totals.rapidFireCount > 0) this.dungeonDebuffRapidFireByInstance.set(die.instanceId, totals.rapidFireCount);
        if (totals.manaCharge > 0) this.dungeonDebuffManaByInstance.set(die.instanceId, totals.manaCharge);
        if (totals.regenRate > 0) this.dungeonDebuffRegenByInstance.set(die.instanceId, totals.regenRate);
        if (totals.berserk) this.dungeonDebuffBerserkInstances.add(die.instanceId);
      });
  }

private startGame(multiplayerSetup: ArenaMultiplayerMatchSetup | null = this.multiplayerMatch) {
    const selectedTurnLimit = this.turnLimit;
    const selectedChallenge = this.activeChallenge;
    const selectedDailyKey = this.activeDailyKey;
    const selectedDailyHard = this.dailyHard;
    const selectedEnemyDisplayName = this.enemyDisplayName;
    const selectedPlayerDisplayName = this.playerDisplayName;
    const selectedBossfightBoss = this.bossfightCurrentBoss;
    const selectedBossfightLevel = this.bossfightLevel;
    this.resetRuntimeState();
    if (selectedChallenge !== 'dungeon') this.dungeon.reset();
    this.gameUiContainer?.destroy(true);
    this.resetBattlefield();
    if (multiplayerSetup) this.multiplayer.beginMatch(multiplayerSetup);

    this.turnLimit = selectedChallenge === 'dungeon' ? -1 : selectedTurnLimit === -1 ? this.configTurnCount : selectedTurnLimit;
    this.activeChallenge = selectedChallenge;
    this.activeDailyKey = selectedDailyKey;
    this.dailyHard = selectedDailyHard;
    this.enemyDisplayName = selectedEnemyDisplayName;
    this.playerDisplayName = selectedPlayerDisplayName;
    this.bossfightCurrentBoss = selectedBossfightBoss;
    this.bossfightLevel = selectedBossfightLevel;
    this.gamePhase = { stage: 'placement' };
    this.matchStartedAtMs = Date.now();
    this.startBattleSafely();
  }

private clearModeModal() {
    this.modalContainer?.destroy(true);
    this.modalContainer = null;
    this.modalEscHandler = null;
  }

  private startBattleSafely() {
    void this.beginBattle().then(() => {
      if (this.handoff.isActive) this.handoff.complete();
      this.handoff.dismiss(() => {
        if (!this.sys.isActive()) return;
        const shouldDraft = this.pendingDungeonCardDraft;
        this.pendingDungeonCardDraft = false;
        if (shouldDraft) void this.maybeRunDiceCardDraft(true);
      });
    }).catch((error: unknown) => {
      this.debug.log('Battle initialization failed', { error: error instanceof Error ? error.message : String(error) });
      this.gameUiContainer?.destroy(true);
      this.resetBattlefield();
      this.returnToArenaAfterHandoffFailure();
    });
  }

private readonly handoff = new BattleHandoff({
    now: () => Date.now(),
    raiseScene: () => this.scene.bringToTop(),
    createOverlay: () => this.createHandoffOverlay(),
    schedule: (ms, callback) => { this.time.delayedCall(ms, callback); },
    fadeOverlay: (overlay, duration, onComplete) => {
      this.tweens.add({ targets: overlay, alpha: 0, duration, ease: 'Cubic.easeOut', onComplete });
    },
    sleepMenu: () => this.scene.sleep(SCENE_KEYS.Menu),
    stopArena: () => this.scene.stop(SCENE_KEYS.Arena)
  });

private beginHandoffIfNeeded() {
    if (this.battleSetup?.handoff !== true) return;
    this.handoff.begin();
  }

private createHandoffOverlay(): Phaser.GameObjects.Container {
    const { width, height } = this.scale;
    const overlay = this.add.container(0, 0).setDepth(1000);
    const backdrop = this.add.rectangle(0, 0, width, height, 0x050d14, 0.96).setOrigin(0).setInteractive();
    const label = this.add.text(width / 2, height / 2, 'BATTLE DICE\nCaching arena...', {
      fontFamily: 'Orbitron',
      fontSize: '24px',
      color: PALETTE.text,
      align: 'center'
    }).setOrigin(0.5);
    overlay.add([backdrop, label]);
    return overlay;
  }

private async beginBattle(): Promise<void> {
    await this.ensureGameUi();
    if (this.multiplayerMatch) this.initializeMultiplayerBattle(this.multiplayerMatch);
    else await this.initializeBattle();
  }

private async ensureGameUi(): Promise<void> {
    for (let attempt = 0; attempt < 180; attempt++) {
      if (this.createGameUI()) return;
      await new Promise<void>((resolve) => this.time.delayedCall(16, resolve));
    }
    throw new Error('Arena battle UI did not become ready.');
  }

private createGameUI(): boolean {
    const battle = this;
    if (!battle?.sys.isActive()) return false;
    this.gameUiContainer?.destroy(true);
    const { width, height } = this.scale;

    this.gameUiContainer = this.add.container(0, 0);
    this.turnText = this.add.text(width / 2, 60, 'TURN 1', {
      fontFamily: 'Orbitron',
      fontSize: '28px',
      color: PALETTE.accent
    }).setOrigin(0.5).setVisible(false);
    this.updateTurnLabel();
    this.destroyDicePreviewViews();
    this.releaseDicePreviewWheelHandler();
    this.dicePreviewWheelHandler = (pointer, _gameObjects, _dx, dy) => this.handleDicePreviewWheel(pointer, dy);
    this.input.on('wheel', this.dicePreviewWheelHandler);

    const arenaY = height / 2 - 50;
    const boardWidth = BATTLE_BOARD_WIDTH;
    const gap = 36;
    const boardScale = Math.min(1, (width - 64) / (boardWidth * 2 + gap));
    const scaledBoardWidth = boardWidth * boardScale;
    const playerX = width / 2 - gap / 2 - scaledBoardWidth;
    const gridY = arenaY - scaledBoardWidth / 2;

    battle.createBattlefield({ playerX, gridY, boardScale });
    this.playerStatusPanel = this.add.container(Math.max(80, playerX * 0.5), gridY + 8);
    this.enemyStatusPanel = this.add.container(width - 220, gridY + 8);

    this.gameUiContainer.add([this.turnText, this.playerStatusPanel, this.enemyStatusPanel]);
    return true;
  }

private updateTurnLabel() {
    if (!this.turnText) return;
    this.turnText.setText(formatTurnWaveLabel(
      this.gameState?.turn ?? 1,
      this.turnLimit,
      this.activeChallenge === 'dungeon' ? this.dungeon.state.wave : undefined,
      this.activeChallenge === 'dungeon' ? getDungeonMaxWaves(this.dungeon.state.hard) : undefined
    ));
  }

private rollEnemyClassLevel(): number {
    const [minClass, maxClass] = this.singleplayer.getClassRange();
    return Phaser.Math.Between(minClass, maxClass);
  }

private async initializeBattle() {
    const allDefinitions = getAllDiceDefinitions(this).map((definition) => ({
      ...definition,
      skills: getValidSkillDefinitions(definition)
    }));
    const shouldRandomizeLoadoutAndClassUps = this.singleplayer.shouldRandomizeLoadoutAndClassUps();
    const dailyLoadoutMode = this.activeChallenge === 'daily' ? getDailyLoadoutMode(this.activeDailyKey) : null;
    const dailyRandomClassUps = this.activeChallenge === 'daily' && getDailyUsesRandomClassUps(this.activeDailyKey);
    const dailyMirrorLoadout = dailyLoadoutMode === 'mirror' ? this.pickDailySeededLoadout(allDefinitions, 'mirror') : null;
    const dungeonLoadoutEntries = this.activeChallenge === 'dungeon' && this.dungeon.state.loadoutSnapshot?.length
      ? this.dungeon.state.loadoutSnapshot.flatMap((entry) => {
        const definition = this.definitions.get(entry.typeId as DiceTypeId)
          ?? allDefinitions.find((candidate) => candidate.typeId === entry.typeId);
        return definition ? [{ entry, definition }] : [];
      })
      : null;
    const activeDungeonLoadout = dungeonLoadoutEntries?.length ? dungeonLoadoutEntries : null;
    const playerLoadoutDefinitions = dailyMirrorLoadout
      ?? (dailyLoadoutMode === 'random-vs-random'
        ? this.pickDailySeededLoadout(allDefinitions, 'player')
        : shouldRandomizeLoadoutAndClassUps && this.activeChallenge !== 'daily'
        ? this.pickRandomLoadout(allDefinitions, false)
        : activeDungeonLoadout
        ? activeDungeonLoadout.map(({ definition }) => ({
          ...definition,
          skills: getValidSkillDefinitions(definition)
        }))
        : getDiceDefinitions(this).map((definition) => ({
          ...definition,
          skills: getValidSkillDefinitions(definition)
        })));

    const effectiveLevel = (raw: number) => this.configUseLevelling ? raw : 1;

    const playerClassLevelsByInstanceId = new Map<string, number>();
    const enemyClassLevelsByInstanceId = new Map<string, number>();
    const hardDaily = this.activeChallenge === 'daily' && this.dailyHard;
    const playerMaxClass = hardDaily ? 10 : 15;
    const playerClassLevelsBySlot: number[] = [];
    const playerTalentBySlot: Array<number | null> = [];
    const enemyClassLevelsBySlot: number[] = [];
    const playerDefs = playerLoadoutDefinitions
      .map((definition, index) => {
        const snapshotEntry = activeDungeonLoadout?.[index]?.entry;
        const classLevel = snapshotEntry
          ? snapshotEntry.classLevel
          : this.activeChallenge === 'daily' && this.configUseLevelling
          ? (dailyRandomClassUps
            ? getDailySeededRange(this.activeDailyKey, `daily-player-class-${index}-${definition.typeId}`, 1, playerMaxClass)
            : effectiveLevel(getDiceProgress(this, definition.typeId).classLevel))
          : shouldRandomizeLoadoutAndClassUps && this.configUseLevelling
          ? Phaser.Math.Between(1, 15)
          : effectiveLevel(getDiceProgress(this, definition.typeId).classLevel);
        const talentIndex = areTalentsSuppressedForChallenge(this.activeChallenge)
          ? null
          : snapshotEntry
          ? snapshotEntry.talentIndex
          : this.resolveLoadoutTalentIndex(definition, classLevel);
        playerClassLevelsBySlot[index] = classLevel;
        playerTalentBySlot[index] = talentIndex;
        return this.applyClassProgress(
          applyDiceTalent(definition, talentIndex, classLevel),
          classLevel
        );
      });

    const playerClassBySlot = [...playerClassLevelsBySlot];
    const hardDailyEnemyDice = hardDaily
      ? getDailyTopProfileDice(this, allDefinitions, 5)
        .flatMap((entry) => {
          const definition = allDefinitions.find((candidate) => candidate.typeId === entry.typeId);
          return definition ? [{ definition, classLevel: entry.classLevel }] : [];
        })
      : [];
    const challengeEnemyConfig = this.activeChallenge === 'deucifer' || this.activeChallenge === 'dopamine'
      ? getChallengeEnemyConfig(this.activeChallenge)
      : undefined;
    const enemyRawDefs = this.activeChallenge === 'bossfight'
      ? [this.bossfightCurrentBoss]
        .map((typeId) => this.definitions.get(typeId))
        .filter((d): d is DiceDefinition => Boolean(d))
      : challengeEnemyConfig
      ? challengeEnemyConfig.typeIds
        .map((typeId) => this.definitions.get(typeId) ?? allDefinitions.find((d) => d.typeId === typeId))
        .filter((d): d is DiceDefinition => Boolean(d))
      : this.activeChallenge === 'dungeon'
      ? this.pickDungeonEnemyDefs(allDefinitions)
      : hardDailyEnemyDice.length > 0
      ? hardDailyEnemyDice.map((entry) => entry.definition)
      : dailyMirrorLoadout
      ? dailyMirrorLoadout
      : dailyLoadoutMode
      ? this.pickDailySeededLoadout(allDefinitions, 'enemy')
      : this.pickRandomLoadout(allDefinitions, true);
    let enemyDefs = enemyRawDefs.map((definition, index) => {
      const classLevel = this.activeChallenge === 'bossfight'
        ? this.bossfightLevel
        : challengeEnemyConfig
        ? challengeEnemyConfig.classLevel
        : this.activeChallenge === 'dungeon'
        ? (this.dungeon.state.enemyClasses[index] ?? 1)
        : this.activeChallenge === 'daily' && this.configUseLevelling
        ? (hardDaily && hardDailyEnemyDice.length > 0
          ? getHardDailyEnemyClassLevel(hardDailyEnemyDice[index]?.classLevel ?? 1)
          : dailyMirrorLoadout
          ? (playerClassBySlot[index % Math.max(1, playerClassBySlot.length)] ?? 1)
          : dailyRandomClassUps
          ? getDailySeededRange(this.activeDailyKey, `daily-enemy-class-${index}-${definition.typeId}`, 1, 15)
          : effectiveLevel(getDiceProgress(this, definition.typeId).classLevel))
        : shouldRandomizeLoadoutAndClassUps && this.configUseLevelling
        ? Phaser.Math.Between(1, 15)
        : effectiveLevel(this.rollEnemyClassLevel());
      this.enemyClassLevels.set(`${definition.typeId}:${index}`, classLevel);
      enemyClassLevelsBySlot[index] = classLevel;
      const dungeonBossSlot = this.activeChallenge === 'dungeon' && this.dungeon.state.boss !== null && index === 0;
      const dungeonMiniBossSlot = this.activeChallenge === 'dungeon'
        && this.dungeon.state.bossRole === 'mini'
        && this.dungeon.state.bossMinionType !== null
        && index === 0;
      let scaled = this.applyClassProgress(definition, classLevel, { uncapped: dungeonMiniBossSlot });
      if (dungeonBossSlot) scaled = { ...scaled, footprint: this.dungeon.state.bossRole === 'major' ? 3 : 2 };
      if (dungeonMiniBossSlot) scaled = { ...scaled, footprint: 2 };
      return scaled;
    });

    const debuffResolution = resolveDungeonDebuffs({
      eventKey: this.dungeon.state.eventKey,
      wave: this.dungeon.state.wave,
      hard: this.activeChallenge === 'dungeon' && this.dungeon.state.hard,
      snapshot: this.activeChallenge === 'dungeon' ? this.dungeon.state.carryover?.hardDebuffs ?? null : null,
      majorBossIndex: this.getDungeonMajorBossIndex(),
      bossType: this.dungeon.state.boss
    });
    this.dungeonDebuffsFromSnapshot = debuffResolution.fromSnapshot;
    this.dungeon.setDebuffs(
      debuffResolution.debuffs,
      this.activeChallenge === 'dungeon' && this.dungeon.state.hard ? this.dungeon.state.wave : 0
    );
    enemyDefs = applyDungeonDebuffsToEnemyDefinitions(
      enemyDefs,
      this.dungeon.state.debuffs,
      this.getDungeonMajorBossIndex()
    );

    this.gameState = createMatchBattleState(playerDefs, enemyDefs);
    this.gameState.dice.forEach((die, index) => {
      const slotIndex = die.ownerId === 'player' ? index : index - playerDefs.length;
      const classLevel = die.ownerId === 'player'
        ? (playerClassLevelsBySlot[slotIndex] ?? 1)
        : (enemyClassLevelsBySlot[slotIndex] ?? 1);
      (die.ownerId === 'player' ? playerClassLevelsByInstanceId : enemyClassLevelsByInstanceId).set(die.instanceId, classLevel);
    });
    if (this.configRandomMode) {
      this.activeRandomModifier = this.activeChallenge === 'dungeon'
        ? this.dungeon.state.modifier
        : getChallengeRandomModifier(this.activeChallenge, this.activeDailyKey)
        ?? (CHALLENGE_RANDOM_MODIFIERS[Phaser.Math.Between(0, CHALLENGE_RANDOM_MODIFIERS.length - 1)] ?? CLASSIC_GAMEMODE);
      if (isDualityGamemode(this.activeRandomModifier)) {
        this.gameState = {
          ...this.gameState,
          dice: duplicateDualityDice(this.gameState.dice, { playerOnly: this.activeChallenge === 'dungeon' })
        };
      }
    }

    this.instanceDefinitionOverrides.clear();
    this.gameState.dice.forEach((die) => {
      const sourceId = die.instanceId.split(':')[0];
      const sourceParts = sourceId.split('-');
      const sourceIndex = Number(sourceParts[sourceParts.length - 1]) - 1;
      const scaledDef = die.ownerId === 'player'
        ? playerDefs[sourceIndex]
        : enemyDefs[sourceIndex];
      const classLevel = die.ownerId === 'player'
        ? (playerClassLevelsBySlot[sourceIndex] ?? 1)
        : (enemyClassLevelsBySlot[sourceIndex] ?? 1);
      if (scaledDef) {
        this.instanceDefinitionOverrides.set(die.instanceId, scaledDef);
        this.instanceClassLevels.set(die.instanceId, classLevel);
        if (die.ownerId === 'player') {
          const talentIndex = playerTalentBySlot[sourceIndex];
          this.instanceTalentIndices.set(die.instanceId, areTalentsSuppressedForChallenge(this.activeChallenge) ? null : talentIndex ?? null);
        }
      }
    });

    this.applyDungeonDebuffRuntime();
    this.applyDungeonCarryover();
    this.generateEnemyPositions();
    if (this.activeChallenge === 'dungeon') this.applyDungeonEnemyCarryover();
    this.initializeCombanityReplacementTrackers();

    if (this.activeChallenge === 'dungeon') {
      if (this.handoff.isActive) this.pendingDungeonCardDraft = true;
      else await this.maybeRunDiceCardDraft(false);
    }

    if (this.activeChallenge === 'deucifer') {
      this.enemyDisplayName = 'Deucifer';
      AudioManager.playMusic(this, getBossMusicKey('Deucifer', AUDIO_KEYS));
    } else if (this.activeChallenge === 'bossfight') {
      this.enemyDisplayName = `${this.bossfightCurrentBoss} Lv.${this.bossfightLevel}`;
      AudioManager.playMusic(this, getBossMusicKey(this.bossfightCurrentBoss, AUDIO_KEYS));
    } else if (this.activeChallenge === 'dungeon') {
      AudioManager.playMusic(this, this.getDungeonMusicKey());
    } else {
      AudioManager.playMusic(this, AUDIO_KEYS.arenaMusic);
    }
    this.turnText.setVisible(false);
    this.updateTurnLabel();

    this.createHandArea();
    this.setupGridDropZones();
    this.updateCombatButtonState();
    this.renderDice();
    this.renderDiceCardInfoPanel();
    this.renderPools();

    this.debug.log('Battle initialized', { turn: this.gameState.turn, playerCount: playerDefs.length, enemyCount: enemyDefs.length });
    if (this.configRandomMode) {
      const modifierName = this.getRandomModeDisplayName(this.activeRandomModifier ?? CLASSIC_GAMEMODE);
      this.battleHud?.log(this.activeChallenge === 'dungeon'
        ? `Dungeon Modifier: ${modifierName} — active for your dice only.`
        : `Random Mode: ${modifierName} selected.`);
    }
    if (this.activeChallenge === 'dungeon') {
      const bossSuffix = this.dungeon.state.bossRole === 'mini' && this.dungeon.state.bossMinionType
        ? ` Mini-boss: ${this.dungeon.state.bossMinionType} Lv.${this.dungeon.state.enemyClasses[0] ?? 1}.`
        : this.dungeon.state.boss
        ? ` Boss: ${this.dungeon.state.boss} Lv.${this.dungeon.state.enemyClasses[0] ?? 1}.`
        : '';
      this.battleHud?.log(`Dungeon Keeper — Wave ${this.dungeon.state.wave}/${getDungeonMaxWaves(this.dungeon.state.hard)}.${bossSuffix}`);
      const difficulty = getDungeonDifficulty(this.dungeon.state.wave, this.dungeon.state.hard);
      if (difficulty === 'death-wave') {
        this.battleHud?.log('Death Wave — enemy critical chance is 25%; mini-bosses and bosses roll D12.');
      } else if (difficulty === 'boss-berserk') {
        this.battleHud?.log('Boss Berserk — all enemy dice have 50% critical chance, elite dice roll D20, and elite skills are 50% stronger.');
      }
      if (this.dungeon.state.debuffs.length > 0) {
        this.battleHud?.log(`HARD debuffs — ${this.dungeon.state.debuffs.map((debuff) => describeDungeonDebuff(debuff, this.dungeon.state.boss ?? undefined)).join('; ')}.`);
      }
    }
    await this.playDungeonIntroIfNeeded();
    this.syncMusicEffects();
    this.time.delayedCall(1000, () => {
      if (!this.sys.isActive()) return;
      this.turnText.setVisible(true);
      this.playTurnBanner(this.turnText.text);
      AudioManager.playSfx(this, AUDIO_KEYS.uiRound);
    });
  }

private handleMultiplayerMatch(setup: ArenaMultiplayerMatchSetup) {
    if (!this.sys.isActive()) return;
    if (this.isMultiplayerMatch && this.multiplayerMatch?.matchId === setup.matchId) {
      this.multiplayer.updateMatch(setup);
      this.activeRandomModifier = setup.rules.randomMode ? setup.rules.randomModifier ?? CLASSIC_GAMEMODE : null;
      this.dicePips = new Map(Object.entries(setup.pips ?? {}));
      this.enemyDicePips = new Map(Object.entries(setup.pips ?? {}));
      this.applyServerAuthoritativeState(setup.state, setup.classLevels, setup.talentIndices);
      this.applyMultiplayerDiceCardState(setup.diceCards, setup.diceCardOffer, setup.turn, setup.diceCardPicksUsed, setup.selfReady === true);
      this.refreshMultiplayerCombanityBonuses();
      this.restoreMultiplayerCombatRecord(setup.record);
      this.updateMultiplayerTimerUi();
      if (setup.phase === 'complete') this.finishMultiplayerMatch(setup.result ?? 'draw');
      return;
    }
    if (this.gamePhase.stage !== 'lobby') {
      AlertManager.toast(this, { type: 'warning', message: 'A multiplayer match was found, but another battle is already running.' });
      return;
    }
    this.clearModeModal();
    this.playerDisplayName = setup.playerName || this.playerDisplayName;
    this.enemyDisplayName = setup.opponentName || 'Opponent';
    this.turnLimit = setup.rules.turnLimit;
    this.activeChallenge = null;
    this.activeDailyKey = '';
    this.activeRandomModifier = setup.rules.randomMode ? setup.rules.randomModifier ?? CLASSIC_GAMEMODE : null;
    AlertManager.toast(this, { type: 'success', message: `Matched with ${this.enemyDisplayName}.` });
    this.startGame(setup);
  }

private initializeMultiplayerBattle(setup: ArenaMultiplayerMatchSetup) {
    this.activeRandomModifier = setup.rules.randomMode ? setup.rules.randomModifier ?? CLASSIC_GAMEMODE : null;
    this.gameState = {
      turn: setup.state.turn,
      combatPhase: setup.state.combatPhase,
      reviveCounts: { ...(setup.state.reviveCounts ?? {}) },
      dice: setup.state.dice.map((die) => ({
        ...die,
        gridPosition: die.gridPosition ? { ...die.gridPosition } : undefined
      }))
    };
    this.syncBubbleStateFromDice();
    this.multiplayerDeadlineAt = setup.deadlineAt;
    this.multiplayerReady = setup.selfReady === true;
    this.multiplayerSubmitting = false;
    this.multiplayerReverseSubmitting = false;
    this.multiplayerPresentationReplaying = false;
    this.enemyLoadoutRevealed = false;
    this.instanceDefinitionOverrides.clear();
    this.instanceClassLevels.clear();
    this.instanceTalentIndices.clear();
    this.enemyClassLevels.clear();
    this.transforms.reset();

    this.gameState.dice.forEach((die) => {
      const base = this.definitions.get(die.typeId);
      if (!base) return;
      const classLevel = setup.rules.useLevelling
        ? Math.max(1, Math.floor(setup.classLevels[die.instanceId] ?? 1))
        : 1;
      const talentIndex = setup.talentIndices[die.instanceId] ?? null;
      let scaled = this.applyClassProgress(applyDiceTalent(base, talentIndex, classLevel), classLevel);
      if (die.transformIndex !== undefined) {
        scaled = applyTransformStats(scaled, die.transformIndex);
        this.transforms.setIndex(die.instanceId, die.transformIndex);
      }
      this.instanceDefinitionOverrides.set(die.instanceId, scaled);
      this.instanceClassLevels.set(die.instanceId, classLevel);
      this.instanceTalentIndices.set(die.instanceId, talentIndex);
      if (die.ownerId === 'enemy') this.enemyClassLevels.set(`${die.typeId}:${die.instanceId}`, classLevel);
    });

    this.dicePips = new Map(Object.entries(setup.pips ?? {}));
    this.enemyDicePips = new Map(Object.entries(setup.pips ?? {}));
    this.currentHandOrder = getAvailableHandDice(this.gameState, 'player').map((die) => die.instanceId);
    this.setEnemyFogVisible(true);
    this.turnText.setVisible(false);
    this.updateTurnLabel();
    this.time.delayedCall(1000, () => {
      if (!this.sys.isActive()) return;
      this.turnText.setVisible(true);
      this.playTurnBanner(this.turnText.text);
      AudioManager.playSfx(this, AUDIO_KEYS.uiRound);
    });

    AudioManager.playMusic(this, AUDIO_KEYS.arenaMusic);
    this.createHandArea();
    this.setupGridDropZones();
    this.updateCombatButtonState();
    this.applyMultiplayerDiceCardState(setup.diceCards, setup.diceCardOffer, setup.turn, setup.diceCardPicksUsed, setup.selfReady === true);
    this.initializeCombanityReplacementTrackers();
    this.refreshMultiplayerCombanityBonuses();
    this.renderDiceCardInfoPanel();
    this.renderDice();
    this.renderEnemyDice();
    this.startMultiplayerCountdown();
    this.updateMultiplayerTimerUi();
    this.battleHud?.log(`Server PvP match started against ${this.enemyDisplayName}. Both players must place dice and ready up.`);
    if (setup.rules.randomizeLoadout) {
      this.battleHud?.log('Loadouts and class levels were randomised by the server for this match.');
    }
    if (setup.rules.randomMode) {
      this.battleHud?.log(`Random Mode: ${this.getRandomModeDisplayName(setup.rules.randomModifier ?? CLASSIC_GAMEMODE)}.`);
    }
    this.restoreMultiplayerCombatRecord(setup.record);
    this.debug.log('Multiplayer battle initialized', { matchId: setup.matchId, turn: setup.state.turn, selfOwner: setup.selfOwner });
    if (setup.phase === 'complete') this.finishMultiplayerMatch(setup.result ?? 'draw');
  }

private updateMultiplayerTimerUi() {
    if (!this.sys.isActive()) return;
    if (!this.isMultiplayerMatch) {
      this.multiplayerTimerText?.setVisible(false);
      return;
    }
    if (!this.multiplayerTimerText) {
      this.multiplayerTimerText = this.add.text(this.scale.width / 2, 92, '', {
        fontFamily: 'Orbitron',
        fontSize: '18px',
        color: '#ffcf7a'
      }).setOrigin(0.5).setDepth(220);
      this.gameUiContainer?.add(this.multiplayerTimerText);
    }
    if (this.gamePhase.stage !== 'placement' && this.gamePhase.stage !== 'combat') {
      this.multiplayerTimerText.setVisible(false);
      return;
    }
    const secs = Math.max(0, Math.ceil((this.multiplayerDeadlineAt - Date.now()) / 1000));
    const prefix = this.gamePhase.stage === 'combat'
      ? 'RESOLVING'
      : this.multiplayerReady || this.multiplayerSubmitting
      ? 'WAITING FOR OPPONENT'
      : 'PLACEMENT';
    this.multiplayerTimerText.setText(`${prefix} ${secs}s`);
    this.multiplayerTimerText.setVisible(true);
  }

private startMultiplayerCountdown() {
    this.multiplayerCountdownEvent?.remove(false);
    this.multiplayerCountdownEvent = this.time.addEvent({
      delay: 250,
      loop: true,
      callback: () => this.updateMultiplayerTimerUi()
    });
  }

private async readyForMultiplayerCombat() {
    if (!this.multiplayerMatch || !this.isMultiplayerMatch || this.multiplayerReady || this.multiplayerSubmitting) return;
    const requiredDice = Math.min(25, this.currentHandOrder.length);
    const boardPlaced = this.getHandPlacedDiceCount();
    // When the remaining hand dice no longer fit, submit the dice that are on
    // the board. The server accepts this exhausted partial board and leaves the
    // unplaceable dice in hand, keeping crowded or multi-tile loadouts playable.
    if (!this.diceRolled || (boardPlaced < requiredDice && this.hasPlaceableHandDice())) {
      this.battleHud?.log(`Place all ${requiredDice} rolled dice before queuing combat.`);
      this.updateCombatButtonState();
      return;
    }
    const boardDice = getBoardDice(this.gameState, 'player').filter((die) => Boolean(die.gridPosition));

    this.multiplayerSubmitting = true;
    this.battleHud?.setStartAction({ enabled: false });
    this.battleHud?.log('Board locked. Sending START COMBAT to the server...');
    this.updateMultiplayerTimerUi();

    try {
      const resolution = await this.multiplayer.submitTurn({
        turn: this.gameState.turn,
        ...(this.multiplayerDiceCardKey ? { diceCardKey: this.multiplayerDiceCardKey } : {}),
        dice: boardDice.map((die) => ({
          ownerId: 'player' as const,
          instanceId: die.instanceId,
          typeId: die.typeId,
          gridPosition: { ...die.gridPosition! }
        }))
      });
      if (!this.sys.isActive()) return;
      if (!resolution.accepted) {
        if (resolution.turn !== undefined && resolution.turn < this.gameState.turn) {
          this.multiplayerSubmitting = false;
          return;
        }
        if (this.gamePhase.stage !== 'placement' || this.multiplayerReady) {
          this.multiplayerSubmitting = false;
          return;
        }
        this.multiplayerSubmitting = false;
        this.handContainer.setVisible(true);
        this.battleHud?.log(`Server rejected the board${resolution.message ? `: ${resolution.message}` : '.'}`);
        AlertManager.toast(this, { type: 'warning', message: resolution.message ?? 'Multiplayer server did not accept the board.' });
        this.updateCombatButtonState();
        this.updateMultiplayerTimerUi();
        return;
      }
      if (resolution.status === 'waiting' || resolution.status === 'accepted') {
        this.multiplayerReady = resolution.selfReady === true;
        this.multiplayerSubmitting = false;
        this.multiplayerDeadlineAt = resolution.deadlineAt ?? this.multiplayerDeadlineAt;
        this.handContainer.setVisible(false);
        this.battleHud?.log('Combat queued. Waiting for your opponent to ready up or for the placement timer to expire.');
        this.updateCombatButtonState();
        this.updateMultiplayerTimerUi();
      }
    } catch (error) {
      this.multiplayerSubmitting = false;
      this.handContainer.setVisible(true);
      this.battleHud?.log('Unable to reach the multiplayer server.');
      this.debug.warn('Multiplayer ready-up failed.', error);
      this.updateCombatButtonState();
      this.updateMultiplayerTimerUi();
    }
  }

private handleMultiplayerCombat(event: ArenaMultiplayerCombatEvent) {
    if (!this.isMultiplayerMatch || !this.multiplayerMatch) return;
    if (event.matchId && event.matchId !== this.multiplayerMatch.matchId) return;
    if (event.status === 'rejected' || event.status === 'failed') {
      if (this.multiplayerSubmitting || this.multiplayerReverseSubmitting) return;
      if (event.turn !== undefined && event.turn < this.gameState.turn) {
        this.multiplayerSubmitting = false;
        return;
      }
      if (this.gamePhase.stage !== 'placement' || this.multiplayerReady) {
        this.multiplayerSubmitting = false;
        return;
      }
      this.multiplayerReady = false;
      this.multiplayerSubmitting = false;
      this.handContainer.setVisible(true);
      this.battleHud?.log(`Server rejected the board${event.message ? `: ${event.message}` : '.'}`);
      this.updateCombatButtonState();
      this.updateMultiplayerTimerUi();
      return;
    }
    if (event.status === 'waiting' || event.status === 'accepted') {
      this.multiplayerReady = event.selfReady === true;
      if (event.selfReady === true) {
        this.multiplayerSubmitting = false;
        // A locked board may differ from the local one (for example, the
        // server keeps unplaceable hand dice). Apply its authoritative copy so
        // the waiting view matches it.
        if (event.state !== undefined) this.applyServerAuthoritativeState(event.state, event.classLevels, event.talentIndices);
      }
      if (event.deadlineAt) this.multiplayerDeadlineAt = event.deadlineAt;
      this.updateMultiplayerTimerUi();
      return;
    }
    if (event.status !== 'resolved') return;

    this.cancelMultiplayerDiceCardPicker();

    if (canReplayPresentation(event) && event.presentation) {
      void this.replayMultiplayerPresentation(event, event.presentation);
      return;
    }
    this.applyResolvedMultiplayerCombat(event);
  }

private applyResolvedMultiplayerCombat(event: ArenaMultiplayerCombatEvent, loggedEventCount = 0) {
    this.multiplayerReady = true;
    this.multiplayerSubmitting = false;
    if (event.deadlineAt) this.multiplayerDeadlineAt = event.deadlineAt;
    if (event.state !== undefined) this.applyServerAuthoritativeState(event.state, event.classLevels, event.talentIndices);
    if (event.pips) {
      this.dicePips = new Map(Object.entries(event.pips));
      this.enemyDicePips = new Map(Object.entries(event.pips));
    }
    getUnloggedPresentationLines(event.events ?? [], loggedEventCount).forEach((line) => this.battleHud?.log(line));
    if (event.autoPlaced) this.battleHud?.log('The 30-second placement timer expired; remaining dice were auto-placed by the server.');

    if (event.result || event.phase === 'complete') {
      this.finishMultiplayerMatch(event.result ?? 'draw', event.message);
      return;
    }
    if (event.phase === 'placement') this.beginMultiplayerPlacement(event);
  }

private async replayMultiplayerPresentation(
    event: ArenaMultiplayerCombatEvent,
    presentation: ArenaCombatPresentation
  ): Promise<void> {
    if (this.multiplayerPresentationReplaying) return;
    this.multiplayerPresentationReplaying = true;
    const logLines = event.events ?? [];
    let loggedEventCount = 0;
    try {
      this.multiplayerReady = true;
      this.multiplayerSubmitting = false;
      if (event.deadlineAt) this.multiplayerDeadlineAt = event.deadlineAt;
      this.applyServerAuthoritativeState(presentation.startState, event.classLevels, event.talentIndices);
      if (event.pips) {
        this.dicePips = new Map(Object.entries(event.pips));
        this.enemyDicePips = new Map(Object.entries(event.pips));
      }
      this.enemyLoadoutRevealed = true;
      this.setEnemyFogVisible(false);
      this.handContainer.setVisible(false);
      this.updateCombatButtonState();

      const beats = getPresentationReplayBeats(presentation);
      const scale = getPresentationReplayScale(beats);
      for (const beat of beats) {
        if (!this.sys.isActive()) return;
        const logged = advancePresentationLog(logLines, loggedEventCount, beat.sequence);
        logged.lines.forEach((line) => this.battleHud?.log(line));
        loggedEventCount = logged.nextIndex;
        if (logLines.length === 0) this.battleHud?.log(beat.text);
        this.playMultiplayerCombatBeat(beat, presentation.turn);
        await this.delay(Math.max(40, Math.floor((beat.durationMs || 250) * scale)));
        this.applyMultiplayerBeatSnapshot(beat);
      }
      const tail = advancePresentationLog(logLines, loggedEventCount, logLines.length);
      tail.lines.forEach((line) => this.battleHud?.log(line));
      loggedEventCount = tail.nextIndex;
    } catch (error) {
      this.debug.warn('Multiplayer presentation replay failed; applying the authoritative result.', error);
    } finally {
      this.multiplayerPresentationReplaying = false;
    }
    if (!this.sys.isActive()) return;
    this.applyResolvedMultiplayerCombat(event, loggedEventCount);
  }

private applyMultiplayerBeatSnapshot(beat: ArenaCombatBeat) {
    const snapshot = beat.after;
    if (!snapshot) return;
    const die = this.gameState.dice.find((candidate) => candidate.instanceId === snapshot.instanceId);
    if (!die) return;
    this.gameState = {
      ...this.gameState,
      dice: applySnapshotToDice(
        this.gameState.dice,
        snapshot,
        beat.target?.gridPosition,
        beat.motion === 'defeat'
      )
    };
    if (snapshot.shield > 0) {
      this.shieldHpByInstance.set(snapshot.instanceId, snapshot.shield);
      this.shieldDurationTurnsByInstance.set(snapshot.instanceId, snapshot.shieldTurns ?? 1);
    } else {
      this.shieldHpByInstance.delete(snapshot.instanceId);
      this.shieldDurationTurnsByInstance.delete(snapshot.instanceId);
      this.permanentShieldHpByInstance.delete(snapshot.instanceId);
    }
    if (die.ownerId === 'player') this.renderDice();
    else this.renderEnemyDice();
  }

private playMultiplayerCombatBeat(beat: ArenaCombatBeat, turn: number) {
    if (!beat || typeof beat.text !== 'string') return;
    const actor = beat.actor ? this.multiplayerBeatDie(beat.actor) : undefined;
    const target = beat.target ? this.multiplayerBeatDie(beat.target) : undefined;
    switch (beat.motion) {
      case 'strike':
      case 'projectile':
        if (actor && target) {
          this.animateAttack(actor, target);
          AudioManager.playSfx(this, AUDIO_KEYS.diceAttack01, { volume: 0.7 });
        }
        break;
      case 'impact':
        if (target) this.showDamageText(target, beat.amount ?? 0, beat.critical ? '#ff3333' : '#ffdf7a', undefined, beat.absorbed ?? 0);
        break;
      case 'heal':
        if (target) this.showHealText(target, beat.amount ?? 0, beat.critical === true);
        break;
      case 'shield':
        if (target && (beat.amount ?? 0) > 0) {
          this.showDamageText(target, 0, '#7ddcff', `+${formatCompact(beat.amount ?? 0)} SHIELD`);
        }
        break;
      case 'status':
        if (actor && target) this.animateSkillEffect('physical', actor, target);
        break;
      case 'defeat':
        if (target) {
          this.showDamageText(target, 0, '#ff5a5a', 'DEFEATED');
          AudioManager.playSfx(this, AUDIO_KEYS.diceDie, { volume: 0.75 });
        }
        break;
      case 'revive':
        if (target) {
          this.animateSkullRevive(target);
          this.showHealText(target, beat.after?.hp ?? beat.amount ?? 0);
        }
        break;
      case 'summon': {
        if (!target) break;
        const center = this.getTileCenter(target);
        if (center) {
          const accent = /^#[0-9a-fA-F]{6}$/.test(beat.accent) ? beat.accent : '#ffcf7a';
          const color = Phaser.Display.Color.HexStringToColor(accent).color;
          AnimationManager.animateTransform(this, center.x, center.y, color, undefined, this.getCombatPacingMultiplier());
        }
        break;
      }
      case 'none':
        if (beat.kind === 'round') {
          this.playTurnBanner(`TURN ${turn}`);
          AudioManager.playSfx(this, AUDIO_KEYS.uiRound, { volume: 0.7 });
        }
        break;
    }
  }

private multiplayerBeatDie(entity: ArenaCombatBeatEntity): DiceInstanceState {
    const existing = this.gameState.dice.find((die) => die.instanceId === entity.instanceId);
    const ownerId: DiceInstanceState['ownerId'] = entity.side === 'self' ? 'player' : 'enemy';
    return {
      instanceId: entity.instanceId,
      typeId: entity.typeId as DiceInstanceState['typeId'],
      ownerId,
      zone: 'board',
      maxHealth: existing?.maxHealth ?? Math.max(1, 1),
      currentHealth: existing?.currentHealth ?? Math.max(1, 1),
      isDestroyed: false,
      hasFinishedAttacking: true,
      attacksRemaining: 0,
      gridPosition: entity.gridPosition ?? existing?.gridPosition
    };
  }

private beginMultiplayerPlacement(event: ArenaMultiplayerCombatEvent) {
    if (!this.multiplayerMatch) return;
    this.applyMultiplayerDiceCardState(event.diceCards, event.diceCardOffer, event.turn, event.diceCardPicksUsed, event.selfReady === true);
    this.gamePhase = { stage: 'placement' };
    this.multiplayerReady = false;
    this.multiplayerSubmitting = false;
    this.multiplayerDeadlineAt = event.deadlineAt ?? Date.now() + 30_000;
    this.enemyLoadoutRevealed = false;
    this.setEnemyFogVisible(true);
    this.cancelPostCombatDrag();
    this.clearRangeHighlights();
    this.attackCountFeedbackByInstance.clear();
    this.battleHud?.setStartAction({ enabled: false });
    this.battleHud?.setRollAction({ visible: false, helperVisible: false, enabled: false });
    this.updateTurnLabel();
    this.turnText.setVisible(true);
    this.playTurnBanner(this.turnText.text);
    this.battleHud?.log(`Turn ${this.gameState.turn} placement phase. Both players have 30 seconds to ready up.`);
    this.updateMultiplayerTimerUi();

    const returningDice = this.returnDiceToHand();
    this.dicePips = new Map(Object.entries(event.pips ?? {}));
    this.enemyDicePips = new Map(Object.entries(event.pips ?? {}));
    this.refreshMultiplayerCombanityBonuses();
    this.diceRolled = false;
    void returningDice.then(() => {
      if (!this.sys.isActive() || !this.isMultiplayerMatch) return;
      this.dicePips = new Map(Object.entries(event.pips ?? {}));
      this.enemyDicePips = new Map(Object.entries(event.pips ?? {}));
      this.diceRolled = false;
      this.updateMultiplayerTimerUi();
      this.updateCombatButtonState();
    });
  }

private restoreMultiplayerCombatRecord(record?: string[]) {
    if (!Array.isArray(record) || record.length === 0) return;
    const normalized = record
      .map((line) => this.normalizeCombatLogText(line.replace(/\s+/g, ' ').trim()))
      .filter(Boolean)
      .slice(-200);
    if (normalized.length === 0) return;
    this.battleHud?.restoreHistory(normalized);
  }

private finishMultiplayerMatch(result: 'victory' | 'defeat' | 'draw', message?: string) {
    this.multiplayerReady = true;
    this.enemyLoadoutRevealed = true;
    this.setEnemyFogVisible(false);
    this.renderEnemyDice();
    const fallback = result === 'victory'
      ? 'Your opponent was defeated.'
      : result === 'defeat'
      ? 'All your dice were defeated.'
      : 'The match ended in a draw.';
    this.endGame(result, message && message !== 'The match is complete.' ? message : fallback);
  }

private getRandomModeDisplayName(modifier: RandomModeModifier): string {
    return isDiceCardGamemode(modifier) ? getDiceCardModeDisplayName() : modifier;
  }

private getDefinitionForInstance(die: DiceInstanceState): DiceDefinition | undefined {
    const definition = this.instanceDefinitionOverrides.get(die.instanceId) ?? this.definitions.get(die.typeId);
    return definition ? this.applyDungeonCardDefinitionForOwner(definition, die.ownerId, this.instanceClassLevels.get(die.instanceId) ?? 1) : undefined;
  }

private getSkillAdjacencyContext(die: DiceInstanceState): SkillAdjacencyContext {
    return { hasAdjacentAlly: this.hasAdjacentAlly(die), hasAdjacentFoe: this.hasAdjacentFoe(die) };
  }

private getConditionedDefinitionForInstance(die: DiceInstanceState, definition = this.getDefinitionForInstance(die)): DiceDefinition | undefined {
    if (!definition) return undefined;
    const hasAdjacencyCondition = getValidSkillDefinitions(definition).some((skill) =>
      skill.modifiers?.checkForAdjacentAllies === true || skill.modifiers?.checkForAdjacentFoes === true
    );
    if (!hasAdjacencyCondition) return definition;
    return applySkillAdjacencyConditions(definition, this.getSkillAdjacencyContext(die));
  }

private isSkillSlotBlockedByAdjacency(
    die: DiceInstanceState,
    definition: DiceDefinition,
    trigger: DiceSkillType,
    skillIndex?: number
  ): boolean {
    const skills = getValidSkillDefinitions(definition);
    const skill = skillIndex === undefined
      ? skills.find((candidate) => candidate.type === trigger)
      : skills[skillIndex]?.type === trigger ? skills[skillIndex] : undefined;
    if (!skill) return false;
    const modifiers = skill.modifiers;
    if (modifiers?.checkForAdjacentAllies !== true && modifiers?.checkForAdjacentFoes !== true) return false;
    return isSkillBlockedByAdjacency(modifiers, this.getSkillAdjacencyContext(die));
  }

private applyDungeonCardDefinitionForOwner(definition: DiceDefinition, ownerId: DiceInstanceState['ownerId'], classLevel = 1): DiceDefinition {
    if (ownerId !== 'player' || !this.areDungeonCardsEnabled()) return definition;
    return applyDungeonCardStats(definition, getDungeonCardEffects(this.dungeon.state.cardState, definition.typeId), classLevel);
  }

private getDiceCardMaxHealthForDefinition(definition: DiceDefinition, ownerId: DiceInstanceState['ownerId']): number {
    const baseHealth = Math.max(1, Math.floor(definition.health));
    if (ownerId !== 'player') return baseHealth;
    return resolveDiceCardMaxHealth(
      baseHealth,
      this.activeDiceCards,
      definition.typeId,
      (DICE_RARITY_RANK[definition.rarity] ?? 0) < DICE_RARITY_RANK.Legendary
    );
  }

private getDungeonCardAttackMultiplier(die: DiceInstanceState): number {
    return getDungeonCardDamageMultiplier(this.getDungeonCardEffectsForDie(die));
  }

private stripDungeonCardHealth(definition: DiceDefinition): DiceDefinition {
    if (!this.areDungeonCardsEnabled()) return definition;
    return removeDungeonCardHealth(definition, getDungeonCardEffects(this.dungeon.state.cardState, definition.typeId));
  }

private getBaseDefinitionForInstance(die: DiceInstanceState): DiceDefinition | undefined {
    return this.definitions.get(die.typeId) ?? this.getDefinitionForInstance(die);
  }

private getInstanceTalentIndex(die: DiceInstanceState): number | null {
    if (areTalentsSuppressedForChallenge(this.activeChallenge)) return null;
    const stored = this.instanceTalentIndices.get(die.instanceId);
    if (stored !== undefined) return stored;
    if (!this.isMultiplayerMatch && this.singleplayer.shouldRandomizeLoadoutAndClassUps()) return null;
    if (die.ownerId !== 'player') return null;
    const base = this.getBaseDefinitionForInstance(die);
    return base ? getEquippedTalentIndex(this, base, this.instanceClassLevels.get(die.instanceId) ?? 1) : null;
  }

private getCombatBaseDefinition(die: DiceInstanceState): DiceDefinition | undefined {
    const base = this.getBaseDefinitionForInstance(die);
    if (!base) return undefined;
    const classLevel = this.instanceClassLevels.get(die.instanceId) ?? 1;
    const withTalent = applyDiceTalent(base, this.getInstanceTalentIndex(die), classLevel);
    return this.applyClassProgress(withTalent, classLevel);
  }

private getCombatDieName(die: DiceInstanceState): string {
    const title = this.getBaseDefinitionForInstance(die)?.title;
    if (title) return title.replace(/\s+Dice$/i, '');
    return this.formatCombatTypeName(die.typeId);
  }

private getCombatDieOwnerLabel(die: DiceInstanceState, capitalize = true): string {
    const label = die.ownerId === 'player' ? 'your' : 'enemy';
    return capitalize ? `${label.charAt(0).toUpperCase()}${label.slice(1)}` : label;
  }

private getQualifiedCombatDieName(die: DiceInstanceState, capitalize = true): string {
    return `${this.getCombatDieOwnerLabel(die, capitalize)} ${this.getCombatDieName(die)}`;
  }

private formatCombatTypeName(typeId: string): string {
    return typeId
      .replace(/[_-]+/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

private refreshDisplayNameReplacements() {
    const replacements: Array<{ pattern: RegExp; replacement: string }> = [];
    this.definitions?.forEach((definition, typeId) => {
      const displayName = definition.title.replace(/\s+Dice$/i, '');
      const escapedTypeId = typeId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!escapedTypeId) return;
      try {
        replacements.push({ pattern: new RegExp(`\\b${escapedTypeId}\\b`, 'g'), replacement: displayName });
      } catch {
      }
    });
    this.displayNameReplacements = replacements;
  }

private normalizeCombatLogText(message: string): string {
    let normalized = message;
    for (const { pattern, replacement } of this.displayNameReplacements) {
      normalized = normalized.replace(pattern, replacement);
    }
    return normalized;
  }

private addCombatActionDetail(message: string) {
    const normalized = this.normalizeCombatLogText(message.replace(/\s+/g, ' ').trim());
    if (!normalized) return;
    this.combatActionDetails.push(normalized);
  }

private getFootprintForDefinition(definition: DiceDefinition | undefined): number {
    return Math.max(1, Math.min(GRID_SIZE, Math.floor(definition?.footprint ?? 1)));
  }

private getFootprintForDie(die: DiceInstanceState): number {
    return this.getFootprintForDefinition(this.getDefinitionForInstance(die));
  }

private forEachFootprintCell(row: number, col: number, footprint: number, callback: (row: number, col: number) => void) {
    for (let rowOffset = 0; rowOffset < footprint; rowOffset++) {
      for (let colOffset = 0; colOffset < footprint; colOffset++) {
        callback(row + rowOffset, col + colOffset);
      }
    }
  }

private canPlaceFootprint(row: number, col: number, footprint: number, usedCells: Set<string>): boolean {
    if (row < 0 || col < 0 || row + footprint > GRID_SIZE || col + footprint > GRID_SIZE) return false;
    let available = true;
    this.forEachFootprintCell(row, col, footprint, (cellRow, cellCol) => {
      if (usedCells.has(`${cellRow},${cellCol}`)) available = false;
    });
    return available;
  }

private markFootprint(row: number, col: number, footprint: number, usedCells: Set<string>) {
    this.forEachFootprintCell(row, col, footprint, (cellRow, cellCol) => usedCells.add(`${cellRow},${cellCol}`));
  }

private getFootprintCells(
    die: DiceInstanceState,
    position: { row: number; col: number } | undefined = die.gridPosition,
    footprint = this.getFootprintForDie(die)
  ): Array<{ row: number; col: number }> {
    if (!position) return [];
    const cells: Array<{ row: number; col: number }> = [];
    this.forEachFootprintCell(position.row, position.col, footprint, (row, col) => cells.push({ row, col }));
    return cells;
  }

private getFootprintCellKeys(die: DiceInstanceState): string[] {
    const boardSide = this.getBoardSideForDie(die);
    return this.getFootprintCells(die).map((cell) => `${boardSide}:${cell.row},${cell.col}`);
  }

private getFootprintColumnDistance(
    first: DiceInstanceState,
    second: DiceInstanceState,
    firstFootprint = this.getFootprintForDie(first),
    secondFootprint = this.getFootprintForDie(second)
  ): number {
    let best = Number.POSITIVE_INFINITY;
    this.getFootprintCells(first, first.gridPosition, firstFootprint).forEach((firstCell) => {
      this.getFootprintCells(second, second.gridPosition, secondFootprint).forEach((secondCell) => {
        best = Math.min(best, Math.abs(firstCell.col - secondCell.col));
      });
    });
    return best;
  }

private getFootprintManhattanDistance(first: DiceInstanceState, second: DiceInstanceState): number {
    let best = Number.POSITIVE_INFINITY;
    this.getFootprintCells(first).forEach((firstCell) => {
      this.getFootprintCells(second).forEach((secondCell) => {
        best = Math.min(best, Math.abs(firstCell.row - secondCell.row) + Math.abs(firstCell.col - secondCell.col));
      });
    });
    return best;
  }

private getFootprintChebyshevDistance(
    first: DiceInstanceState,
    second: DiceInstanceState,
    firstFootprint = this.getFootprintForDie(first),
    secondFootprint = this.getFootprintForDie(second)
  ): number {
    let best = Number.POSITIVE_INFINITY;
    this.getFootprintCells(first, first.gridPosition, firstFootprint).forEach((firstCell) => {
      this.getFootprintCells(second, second.gridPosition, secondFootprint).forEach((secondCell) => {
        best = Math.min(best, Math.max(Math.abs(firstCell.row - secondCell.row), Math.abs(firstCell.col - secondCell.col)));
      });
    });
    return best;
  }

private getClosestFootprintOffsets(first: DiceInstanceState, second: DiceInstanceState): { rowOffset: number; colOffset: number; distance: number } {
    let best = { rowOffset: 0, colOffset: 0, distance: Number.POSITIVE_INFINITY };
    this.getFootprintCells(first).forEach((firstCell) => {
      this.getFootprintCells(second).forEach((secondCell) => {
        const rowOffset = secondCell.row - firstCell.row;
        const colOffset = secondCell.col - firstCell.col;
        const distance = Math.max(Math.abs(rowOffset), Math.abs(colOffset));
        const betterTieBreak = distance === best.distance
          && Math.abs(rowOffset) + Math.abs(colOffset) < Math.abs(best.rowOffset) + Math.abs(best.colOffset);
        if (distance < best.distance || betterTieBreak) {
          best = { rowOffset, colOffset, distance };
        }
      });
    });
    return best;
  }

private getFootprintTargetsWithin(
    source: DiceInstanceState,
    candidates: DiceInstanceState[],
    radius: number,
    includeSource = false
  ): DiceInstanceState[] {
    const boardSide = this.getBoardSideForDie(source);
    const seen = new Set<string>();
    return candidates.filter((candidate) => {
      if ((!includeSource && candidate.instanceId === source.instanceId) || seen.has(candidate.instanceId)) return false;
      if (candidate.zone !== 'board' || candidate.isDestroyed || !candidate.gridPosition) return false;
      if (this.getBoardSideForDie(candidate) !== boardSide) return false;
      if (this.getFootprintChebyshevDistance(source, candidate) > radius) return false;
      seen.add(candidate.instanceId);
      return true;
    });
  }

private collectOccupiedCells(ownerId: 'player' | 'enemy', excludedInstanceId?: string): Set<string> {
    return this.collectOccupiedCellsOnBoardSide(ownerId, excludedInstanceId);
  }

private collectOccupiedCellsOnBoardSide(boardSide: 'player' | 'enemy', excludedInstanceId?: string): Set<string> {
    const usedCells = new Set<string>();
    this.gameState.dice.forEach((die) => {
      if (this.getBoardSideForDie(die) !== boardSide || die.instanceId === excludedInstanceId || die.zone !== 'board' || die.isDestroyed || !die.gridPosition) return;
      this.markFootprint(die.gridPosition.row, die.gridPosition.col, this.getFootprintForDie(die), usedCells);
    });
    this.gridLockTurnsByOwner[boardSide].forEach((turns, key) => {
      if (turns > 0) usedCells.add(key);
    });
    return usedCells;
  }

private findRandomFootprintPosition(footprint: number, usedCells: Set<string>, pickColumn: () => number, columnBounds?: { min: number; max: number }, rng?: () => number): { row: number; col: number } | undefined {
    const minCol = Math.max(0, Math.min(GRID_SIZE - footprint, columnBounds?.min ?? 0));
    const maxCol = Math.max(minCol, Math.min(GRID_SIZE - footprint, columnBounds?.max ?? GRID_SIZE - footprint));
    for (let attempts = 0; attempts < 80; attempts++) {
      const row = this.rollSeededInt(0, GRID_SIZE - footprint, rng);
      const col = Math.max(minCol, Math.min(maxCol, pickColumn()));
      if (this.canPlaceFootprint(row, col, footprint, usedCells)) return { row, col };
    }
    for (let row = 0; row <= GRID_SIZE - footprint; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        if (this.canPlaceFootprint(row, col, footprint, usedCells)) return { row, col };
      }
    }
    return undefined;
  }

private findRandomBossPosition(die: DiceInstanceState, footprint: number, usedCells: Set<string>, rng?: () => number): { row: number; col: number } | undefined {
    const definition = this.getDefinitionForInstance(die);
    const range = definition ? Math.max(1, this.getEffectiveAttackRange(die, definition)) : 4;
    const preferredColumns = Array.from({ length: GRID_SIZE - footprint + 1 }, (_, col) => {
      const candidate: DiceInstanceState = { ...die, gridPosition: { row: 0, col } };
      const covered = getCoveredEnemyColumns(
        candidate,
        range,
        (target) => target === candidate ? footprint : 1
      ).length;
      return { col, covered };
    }).sort((left, right) => right.covered - left.covered || (die.ownerId === 'enemy' ? right.col - left.col : left.col - right.col));
    for (const { col } of preferredColumns) {
      const position = this.findRandomFootprintPosition(footprint, usedCells, () => col, { min: col, max: col }, rng);
      if (position) return position;
    }
    return undefined;
  }

private isBossDie(die: DiceInstanceState): boolean {
    if (this.activeChallenge === 'dungeon'
      && this.dungeon.state.bossRole === 'mini'
      && this.dungeon.state.bossMinionType
      && die.ownerId === 'enemy'
      && die.typeId === this.dungeon.state.bossMinionType) {
      return true;
    }
    const definition = this.getDefinitionForInstance(die) ?? this.definitions.get(die.typeId);
    return definition?.isBoss === true;
  }

private getDefinitionsForCombat(...dice: DiceInstanceState[]): Map<string, DiceDefinition> {
    const modified = new Map(this.definitions);
    dice.forEach((die) => {
      const override = this.getDefinitionForInstance(die);
      if (override) modified.set(die.typeId, override);
    });
    return modified;
  }

private applyClassProgress(definition: DiceDefinition, classLevel: number, options: { uncapped?: boolean } = {}): DiceDefinition {
    return applyClassProgression(definition, classLevel, options);
  }

private createHandArea() {
    this.handContainer = this.add.container(0, 0);
    this.handContainer.setVisible(true);
    this.layoutHandDice();
    this.battleHud?.setRollAction({ visible: true, enabled: this.currentHandOrder.length > 0, label: 'ROLL ALL!', helperVisible: true });
  }

private layoutHandDice() {
    const { width, height } = this.scale;
    this.handDice.forEach((container) => container.destroy());
    this.handDice.clear();
    this.currentHandOrder = getAvailableHandDice(this.gameState, 'player').map((die) => die.instanceId);
    const handY = height - 110;
    const startX = (width - (this.currentHandOrder.length * 100)) / 2 + 50;

    this.currentHandOrder.forEach((instanceId, index) => {
      const handDie = this.gameState.dice.find((d) => d.instanceId === instanceId);
      if (!handDie) return;
      const definition = this.getDefinitionForInstance(handDie);
      if (!definition) return;

      const x = startX + index * 100;
      const dieContainer = this.createDraggableDie(instanceId, handDie.typeId, definition, x, handY, true);
      this.handDice.set(instanceId, dieContainer);
      this.handContainer?.add(dieContainer);
      this.applyHandDieTransformVisual(dieContainer, handDie);
    });
  }

private rollAllDice() {
    if (this.diceRolled) return;
    AudioManager.playSfx(this, AUDIO_KEYS.chestOpen);

    let rollResults: string[] = [];
    this.currentHandOrder.forEach((instanceId) => {
      const handDie = this.gameState.dice.find((d) => d.instanceId === instanceId);
      if (!handDie) return;
      const rolledPips = this.isMultiplayerMatch
        ? (this.dicePips.get(instanceId) ?? 1)
        : secureRandomBetween(1, this.getPipSidesForDie(handDie));
      if (!this.isMultiplayerMatch) this.dicePips.set(instanceId, rolledPips);
      rollResults.push(`${handDie.typeId}:${rolledPips}`);
      const transformed = this.isMultiplayerMatch ? undefined : this.transforms.tryAdvancePipTriggeredTransform(handDie, rolledPips);
      const visualDie = transformed ?? (this.gameState.dice.find((candidate) => candidate.instanceId === instanceId) ?? handDie);
      const container = this.handDice.get(instanceId);
      if (container) {
        const pipText = container.list.find((obj) => obj.name === 'pipText') as Phaser.GameObjects.Text;
        if (pipText) {
          pipText.setText(`${rolledPips}♦`);
          pipText.setColor(PALETTE.accent);
        }
        const visual = this.transforms.getTransformedVisual(visualDie);
        const handDefinition = this.getDefinitionForInstance(visualDie);
        const bg = container.list.find((obj) => obj.name === 'dieBg') as Phaser.GameObjects.Rectangle;
        const label = container.list.find((obj) => obj.name === 'dieLabel') as Phaser.GameObjects.Text;
        const accent = visual?.accent ?? handDefinition?.accent ?? '#ffffff';
        const tint = Phaser.Display.Color.HexStringToColor(accent).color;
        if (bg) {
          bg.setFillStyle(tint, visual ? 0.55 : 0.28);
          bg.setStrokeStyle(2, tint);
        }
        if (label) {
          label.setText(visual?.symbol ?? handDie.typeId.slice(0, 3).toUpperCase());
          label.setColor(accent);
        }
      }
    });

    this.diceRolled = true;
    this.battleHud?.setRollAction({ enabled: false, label: 'ROLLED' });
    this.updateCombatButtonState();
    this.autoPlaceDisorientedDice('player');
    this.battleHud?.log(`Rolled: ${rollResults.join(', ')}`);
    this.debug.log('All dice rolled', { results: rollResults });
  }

private canDragDiePostCombat(instanceId: string): boolean {
    if (this.gameState.turn <= 1 || this.gamePhase.stage !== 'placement') return false;
    const die = this.gameState.dice.find((candidate) => candidate.instanceId === instanceId && candidate.ownerId === 'player');
    if (!die) return false;
    const definition = this.getDefinitionForInstance(die);
    return Boolean(definition && getRuntimeSkillMetaForTrigger(definition, 'Passive').canBeDraggedPostCombat);
  }

private canDoubleClickDragPlacedDie(die: DiceInstanceState): boolean {
    if (this.gameState.turn <= 1 || this.gamePhase.stage !== 'placement' || !this.diceRolled) return false;
    if (die.ownerId !== 'player' || die.zone !== 'board' || die.isDestroyed || !die.gridPosition) return false;
    const definition = this.getDefinitionForInstance(die);
    return Boolean(definition && getRuntimeSkillMetaForTrigger(definition, 'Passive').canBeDraggedPostCombat);
  }

private canDragReverseDie(instanceId: string): boolean {
    if (this.gamePhase.stage !== 'placement' || !this.diceRolled) return false;
    if (this.isMultiplayerMatch && (this.multiplayerReady || this.multiplayerSubmitting || this.multiplayerReverseSubmitting)) return false;
    const die = this.gameState.dice.find((candidate) => candidate.instanceId === instanceId && candidate.ownerId === 'player' && (candidate.zone === 'hand' || candidate.zone === 'board') && !candidate.isDestroyed);
    if (!die) return false;
    const definition = this.getDefinitionForInstance(die);
    return Boolean(definition && getRuntimeSkillMetaForTrigger(definition, 'Passive').canReversePips);
  }

private getPlacedDieAtPoint(x: number, y: number, excludedInstanceId: string): DiceInstanceState | undefined {
    const renderedTargetId = this.getPlayerDieInstanceAtPoint(x, y, excludedInstanceId);
    return renderedTargetId
      ? this.gameState.dice.find((die) => die.instanceId === renderedTargetId && die.ownerId === 'player' && die.zone === 'board' && !die.isDestroyed)
      : undefined;
  }

private getPipsForDie(die: DiceInstanceState): number {
    return die.ownerId === 'player'
      ? (this.dicePips.get(die.instanceId) ?? 1)
      : (this.enemyDicePips.get(die.instanceId) ?? 1);
  }

private updateHandPipText(die: DiceInstanceState) {
    const container = this.handDice.get(die.instanceId);
    const pipText = container?.list.find((object) => object.name === 'pipText') as Phaser.GameObjects.Text | undefined;
    pipText?.setText(`${this.getPipsForDie(die)}♦`);
  }

private setPipsForDie(die: DiceInstanceState, pips: number) {
    if (die.ownerId === 'player') this.dicePips.set(die.instanceId, pips);
    else this.enemyDicePips.set(die.instanceId, pips);
  }

private tryReversePipsDrop(container: Phaser.GameObjects.Container, reverseDie: DiceInstanceState, dropX: number, dropY: number): boolean {
    if (!this.canDragReverseDie(reverseDie.instanceId)) return false;
    const target = this.getReverseTargetAtPoint(dropX, dropY, reverseDie.instanceId);
    if (!target) return false;

    if (this.isMultiplayerMatch) {
      const reversePips = this.getPipsForDie(reverseDie);
      const targetPips = this.getPipsForDie(target);
      if (reversePips === targetPips) {
        this.battleHud?.log(`${this.getCombatDieName(reverseDie)} and ${this.getCombatDieName(target)} already have the same pip count.`);
        this.returnDieToHand(container, reverseDie.instanceId);
        return true;
      }
      this.returnDieToHand(container, reverseDie.instanceId);
      void this.submitMultiplayerReverseSwap(reverseDie, target);
      return true;
    }

    const definition = this.getDefinitionForInstance(reverseDie);
    if (!definition) return false;
    const meta = getRuntimeSkillMetaForTrigger(definition, 'Passive');
    const currentTurn = this.gameState.turn;
    const unlimited = meta.reverseLimit === -1;
    const reverseLimit = unlimited ? undefined : meta.reverseLimit;
    const uses = this.reverseUsesByInstance.get(reverseDie.instanceId) ?? 0;
    if (!unlimited) {
      const cooldownUntilTurn = this.reverseCooldownUntilTurnByInstance.get(reverseDie.instanceId);
      if (cooldownUntilTurn !== undefined && currentTurn < cooldownUntilTurn) {
        this.battleHud?.log(`${this.getCombatDieName(reverseDie)} is recovering and cannot reverse pips this turn.`);
        this.returnDieToHand(container, reverseDie.instanceId);
        return true;
      }
      if (cooldownUntilTurn !== undefined) {
        this.reverseCooldownUntilTurnByInstance.delete(reverseDie.instanceId);
        this.reverseUsesByInstance.delete(reverseDie.instanceId);
      }
      const lastUsedTurn = this.reverseLastUsedTurnByInstance.get(reverseDie.instanceId);
      if (lastUsedTurn === currentTurn) {
        this.battleHud?.log(`${this.getCombatDieName(reverseDie)} can only reverse pips once per turn.`);
        this.returnDieToHand(container, reverseDie.instanceId);
        return true;
      }
      if (reverseLimit !== undefined && uses >= reverseLimit) {
        this.battleHud?.log(`${this.getCombatDieName(reverseDie)} has exhausted its reverse exchanges.`);
        this.returnDieToHand(container, reverseDie.instanceId);
        return true;
      }
    }

    const reversePips = this.getPipsForDie(reverseDie);
    const targetPips = this.getPipsForDie(target);
    if (reversePips === targetPips) {
      this.battleHud?.log(`${this.getCombatDieName(reverseDie)} and ${this.getCombatDieName(target)} already have the same pip count.`);
      this.returnDieToHand(container, reverseDie.instanceId);
      return true;
    }
    this.setPipsForDie(reverseDie, targetPips);
    this.setPipsForDie(target, reversePips);
    const reverseDefinition = this.getDefinitionForInstance(reverseDie);
    const reverseMeta = reverseDefinition ? getRuntimeSkillMeta(reverseDefinition) : undefined;
    if (reverseMeta?.skillSfxKey) AudioManager.playSfx(this, reverseMeta.skillSfxKey);
	    this.transforms.reconcilePipTriggeredTransform(reverseDie, targetPips);
    this.transforms.reconcilePipTriggeredTransform(target, reversePips);
    this.registerReverseUse(reverseDie.instanceId, reverseLimit, meta.reverseCooldown, currentTurn);

    const pipText = container.list.find((object) => object.name === 'pipText') as Phaser.GameObjects.Text | undefined;
    pipText?.setText(`${targetPips}♦`);
    this.updateHandPipText(target);
	this.refreshHandDieVisuals();
    this.renderDice();
    const liveReverseDie = this.gameState.dice.find((die) => die.instanceId === reverseDie.instanceId) ?? reverseDie;
    this.updateReverseIndicator(container, liveReverseDie);
    this.returnDieToHand(container, reverseDie.instanceId);
    this.battleHud?.log(`↔️ ${this.getCombatDieName(reverseDie)} reverses pips with ${this.getCombatDieName(target)} (${reversePips} ↔ ${targetPips}).`);
    return true;
  }

private async submitMultiplayerReverseSwap(reverseDie: DiceInstanceState, target: DiceInstanceState) {
    if (this.multiplayerReverseSubmitting) return;
    this.multiplayerReverseSubmitting = true;
    const reversePips = this.getPipsForDie(reverseDie);
    const targetPips = this.getPipsForDie(target);
    try {
      const resolution = await this.multiplayer.submitReverseSwap({
        turn: this.gameState.turn,
        instanceId: reverseDie.instanceId,
        targetInstanceId: target.instanceId
      });
      if (!this.sys.isActive() || !this.isMultiplayerMatch) return;
      if (!resolution.accepted) {
        this.battleHud?.log(`Server rejected the pip swap${resolution.message ? `: ${resolution.message}` : '.'}`);
        return;
      }
      this.dicePips.set(reverseDie.instanceId, resolution.pips?.[reverseDie.instanceId] ?? targetPips);
      this.dicePips.set(target.instanceId, resolution.pips?.[target.instanceId] ?? reversePips);
      const definition = this.getDefinitionForInstance(reverseDie);
      if (definition) {
        const meta = getRuntimeSkillMetaForTrigger(definition, 'Passive');
        this.registerReverseUse(reverseDie.instanceId, meta.reverseLimit, meta.reverseCooldown, this.gameState.turn);
        const container = this.handDice.get(reverseDie.instanceId);
        if (container) {
          const liveReverseDie = this.gameState.dice.find((die) => die.instanceId === reverseDie.instanceId) ?? reverseDie;
          this.updateReverseIndicator(container, liveReverseDie);
        }
      }
      this.updateHandPipText(target);
      this.refreshHandDieVisuals();
      this.renderDice();
      this.battleHud?.log(`↔️ ${this.getCombatDieName(reverseDie)} reverses pips with ${this.getCombatDieName(target)} (${reversePips} ↔ ${targetPips}).`);
    } catch (error) {
      this.battleHud?.log('Unable to reach the multiplayer server for the pip swap.');
      this.debug.warn('Multiplayer pip swap failed.', error);
    } finally {
      this.multiplayerReverseSubmitting = false;
    }
  }

private registerReverseUse(instanceId: string, reverseLimit: number | undefined, reverseCooldown: number | undefined, currentTurn: number) {
    if (reverseLimit === -1) return;
    this.reverseLastUsedTurnByInstance.set(instanceId, currentTurn);
    if (reverseLimit === undefined) return;
    const nextUses = (this.reverseUsesByInstance.get(instanceId) ?? 0) + 1;
    this.reverseUsesByInstance.set(instanceId, nextUses);
    if (nextUses < reverseLimit) return;
    const cooldownTurns = Math.max(0, Math.floor(reverseCooldown ?? 1));
    if (cooldownTurns > 0) {
      this.reverseCooldownUntilTurnByInstance.set(instanceId, currentTurn + cooldownTurns);
      return;
    }
    this.reverseCooldownUntilTurnByInstance.delete(instanceId);
    this.reverseUsesByInstance.delete(instanceId);
  }

private resetReverseCooldownsAtTurnStart() {
    const currentTurn = this.gameState.turn;
    this.reverseCooldownUntilTurnByInstance.forEach((availableTurn, instanceId) => {
      if (availableTurn <= currentTurn) {
        this.reverseCooldownUntilTurnByInstance.delete(instanceId);
        this.reverseUsesByInstance.delete(instanceId);
        this.reverseLastUsedTurnByInstance.delete(instanceId);
      }
    });
  }

private getReverseIndicatorText(die: DiceInstanceState, meta: ReturnType<typeof getRuntimeSkillMeta>): string {
    return formatReverseIndicatorText(meta.reverseLimit, this.reverseUsesByInstance.get(die.instanceId) ?? 0);
  }

private getReverseIndicatorColor(die: DiceInstanceState, meta: ReturnType<typeof getRuntimeSkillMeta>): string {
    return resolveReverseIndicatorColor(
      meta.reverseLimit,
      this.reverseUsesByInstance.get(die.instanceId) ?? 0,
      this.reverseCooldownUntilTurnByInstance.get(die.instanceId),
      this.gameState.turn
    );
  }

private renderReverseIndicator(container: Phaser.GameObjects.Container, x: number, y: number, die: DiceInstanceState, definition: DiceDefinition) {
    const meta = getRuntimeSkillMetaForTrigger(definition, 'Passive');
    if (!meta.canReversePips) return;
    const indicator = this.add.text(x, y + 36, this.getReverseIndicatorText(die, meta), {
      fontFamily: 'Orbitron',
      fontSize: '8px',
      color: this.getReverseIndicatorColor(die, meta),
      stroke: '#071018',
      strokeThickness: 2
    }).setOrigin(0.5);
    indicator.setName('die-info');
    indicator.setData('reverseIndicator', true);
    container.add(indicator);
  }

private updateReverseIndicator(container: Phaser.GameObjects.Container, die: DiceInstanceState) {
    const definition = this.getDefinitionForInstance(die);
    if (!definition) return;
    const meta = getRuntimeSkillMetaForTrigger(definition, 'Passive');
    const indicator = container.list.find((object) => object.getData('reverseIndicator')) as Phaser.GameObjects.Text | undefined;
    if (indicator) {
      indicator.setText(this.getReverseIndicatorText(die, meta));
      indicator.setColor(this.getReverseIndicatorColor(die, meta));
    }
  }

private getReverseTargetAtPoint(x: number, y: number, excludedInstanceId: string): DiceInstanceState | undefined {
    const handTarget = [...this.handDice.entries()]
      .filter(([instanceId]) => instanceId !== excludedInstanceId)
      .find(([, container]) => Phaser.Geom.Rectangle.Contains(container.getBounds(), x, y));
    if (handTarget) {
      return this.gameState.dice.find((die) =>
        die.instanceId === handTarget[0]
        && die.ownerId === 'player'
        && die.zone === 'hand'
        && !die.isDestroyed
      );
    }
    return this.getPlacedDieAtPoint(x, y, excludedInstanceId);
  }

private beginPlacedReverseDrag(die: DiceInstanceState, sourceRect: Phaser.GameObjects.Rectangle) {
    if (!this.canDragReverseDie(die.instanceId)) return;
    this.activePostCombatDragProxy?.destroy();
    const definition = this.getDefinitionForInstance(die);
    if (!definition) return;
    const bounds = sourceRect.getBounds();
    const color = Phaser.Display.Color.HexStringToColor(definition.accent).color;
    const proxy = this.add.container(bounds.centerX, bounds.centerY).setDepth(500);
    proxy.setSize(60, 70);
    const bg = this.add.rectangle(0, 0, 56, 56, color, 0.45).setStrokeStyle(2, color);
    const label = this.add.text(0, -15, definition.typeId.slice(0, 3).toUpperCase(), { fontFamily: 'Orbitron', fontSize: '12px', color: definition.accent }).setOrigin(0.5);
    const pipText = this.add.text(0, 5, `${this.getPipsForDie(die)}♦`, { fontFamily: 'Orbitron', fontSize: '14px', color: PALETTE.accent }).setOrigin(0.5);
    pipText.setName('pipText');
    proxy.add([bg, label, pipText]);
    this.renderReverseIndicator(proxy, 0, 0, die, definition);
    proxy.setInteractive({ draggable: true, useHandCursor: true });
    this.input.setDraggable(proxy);
    this.activePostCombatDragProxy = proxy;
    proxy.on('dragstart', () => {
      proxy.setScale(1.1);
      this.highlightValidDropZones(true, true);
    });
    proxy.on('drag', (_pointer: Phaser.Input.Pointer, dragX: number, dragY: number) => {
      proxy.x = dragX;
      proxy.y = dragY;
    });
    proxy.on('dragend', () => {
      const dropX = proxy.getBounds().centerX;
      const dropY = proxy.getBounds().centerY;
      proxy.setScale(1);
      this.highlightValidDropZones(false, true);
      if (this.gamePhase.stage !== 'placement') {
        proxy.destroy();
        if (this.activePostCombatDragProxy === proxy) this.activePostCombatDragProxy = null;
        return;
      }
      const liveDie = this.gameState.dice.find((candidate) => candidate.instanceId === die.instanceId);
      const reversed = liveDie ? this.tryReversePipsDrop(proxy, liveDie, dropX, dropY) : false;
      if (!reversed) this.battleHud?.log(`${this.getCombatDieName(die)} stayed in place.`);
      proxy.destroy();
      if (this.activePostCombatDragProxy === proxy) this.activePostCombatDragProxy = null;
    });
  }

private beginPlacedRepositionDrag(die: DiceInstanceState, sourceRect: Phaser.GameObjects.Rectangle) {
    if (this.isMultiplayerMatch && (this.multiplayerReady || this.multiplayerSubmitting)) return;
    if (!this.canDoubleClickDragPlacedDie(die)) return;
    const definition = this.getDefinitionForInstance(die);
    if (!definition || !getRuntimeSkillMetaForTrigger(definition, 'Passive').canBeRepositioned) return;
    const bounds = sourceRect.getBounds();
    const color = Phaser.Display.Color.HexStringToColor(definition.accent).color;
    const proxy = this.add.container(bounds.centerX, bounds.centerY).setDepth(500);
    proxy.setSize(60, 70);
    proxy.add([
      this.add.rectangle(0, 0, 56, 56, color, 0.45).setStrokeStyle(2, color),
      this.add.text(0, -15, definition.typeId.slice(0, 3).toUpperCase(), { fontFamily: 'Orbitron', fontSize: '12px', color: definition.accent }).setOrigin(0.5),
      this.add.text(0, 5, `${this.getPipsForDie(die)}♦`, { fontFamily: 'Orbitron', fontSize: '14px', color: PALETTE.accent }).setOrigin(0.5)
    ]);
    proxy.setInteractive({ draggable: true, useHandCursor: true });
    this.input.setDraggable(proxy);
    this.activePostCombatDragProxy = proxy;
    proxy.on('dragstart', () => {
      proxy.setScale(1.1);
      this.highlightValidDropZones(true, false);
    });
    proxy.on('drag', (_pointer: Phaser.Input.Pointer, dragX: number, dragY: number) => {
      proxy.x = dragX;
      proxy.y = dragY;
    });
    proxy.on('dragend', () => {
      const dropX = proxy.getBounds().centerX;
      const dropY = proxy.getBounds().centerY;
      proxy.setScale(1);
      this.highlightValidDropZones(false, false);
      if (this.gamePhase.stage !== 'placement') {
        proxy.destroy();
        if (this.activePostCombatDragProxy === proxy) this.activePostCombatDragProxy = null;
        return;
      }
      const droppedZone = this.gridDropZones.find((zone) => Phaser.Geom.Rectangle.Contains(zone.getBounds(), dropX, dropY));
      const liveDie = this.gameState.dice.find((candidate) => candidate.instanceId === die.instanceId && candidate.zone === 'board' && !candidate.isDestroyed);
      if (!droppedZone || !liveDie) {
        this.battleHud?.log(`${this.getCombatDieName(die)} stayed in place.`);
      } else {
        const gridPos = droppedZone.getData('gridPos') as { row: number; col: number };
        const footprint = this.getFootprintForDie(liveDie);
        const usedCells = this.collectOccupiedCells('player', liveDie.instanceId);
        if (!this.canPlaceFootprint(gridPos.row, gridPos.col, footprint, usedCells)) {
          this.battleHud?.log(`${this.getCombatDieName(die)} cannot be repositioned there.`);
        } else {
          this.gameState = placeDieOnBoard(this.gameState, liveDie.instanceId, gridPos.row, gridPos.col);
          this.clearRangeHighlights();
          this.renderDice();
          this.battleHud?.log(`↔️ Repositioned ${this.getCombatDieName(die)} to [${gridPos.row}, ${gridPos.col}].`);
        }
      }
      proxy.destroy();
      if (this.activePostCombatDragProxy === proxy) this.activePostCombatDragProxy = null;
    });
  }

private renderHandStatusEffects(container: Phaser.GameObjects.Container, x: number, y: number, die: DiceInstanceState) {
    this.getStatusEffects(die).forEach((effect, index) => {
      const px = x - 22 + index * 16;
      const py = y - 24;
      const graphics = this.add.graphics();
      graphics.name = 'status-effect';
      graphics.fillStyle(STATUS_EFFECT_VISUALS[effect].color, 0.9);
      graphics.fillCircle(px, py, 7);
      graphics.lineStyle(1, 0xffffff, 0.8);
      graphics.strokeCircle(px, py, 7);
      container.add(graphics);
      const icon = this.add.text(px, py, STATUS_EFFECT_VISUALS[effect].icon, {
        fontFamily: 'Orbitron',
        fontSize: STATUS_EFFECT_VISUALS[effect].fontSize ?? '9px',
        color: STATUS_EFFECT_VISUALS[effect].iconColor ?? '#071018'
      }).setOrigin(0.5);
      icon.name = 'status-effect';
      container.add(icon);
      const stacks = this.getStatusStackCount(die, effect);
      if (stacks > 1) {
        const stackLabel = this.add.text(px + 7, py + 5, `${stacks}`, {
          fontFamily: 'Orbitron',
          fontSize: '7px',
          color: '#ffffff',
          backgroundColor: '#173247',
          padding: { left: 1, right: 1, top: 0, bottom: 0 }
        }).setOrigin(0.5);
        stackLabel.name = 'status-effect';
        container.add(stackLabel);
      }
    });
  }

private createDraggableDie(instanceId: string, typeId: DiceTypeId, definition: DiceDefinition, x: number, y: number, draggable: boolean): Phaser.GameObjects.Container {
    const container = this.add.container(x, y);
    container.setSize(60, 70);

    const color = Phaser.Display.Color.HexStringToColor(definition.accent).color;

    const bg = this.add.rectangle(0, 0, 56, 56, color, 0.28)
      .setStrokeStyle(2, color);
    (bg as Phaser.GameObjects.Rectangle).setData('isDie', true);
    bg.name = 'dieBg';

    const label = this.add.text(0, -15, typeId.slice(0, 3).toUpperCase(), {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: definition.accent
    }).setOrigin(0.5);
    label.name = 'dieLabel';

    const pipText = this.add.text(0, 5, '?♦', {
      fontFamily: 'Orbitron',
      fontSize: '14px',
      color: PALETTE.textMuted
    }).setOrigin(0.5);
    (pipText as Phaser.GameObjects.Text).setName('pipText');

    container.add([bg, label, pipText]);
    const handDie = this.getPlayerHandDie(instanceId);
    if (handDie) {
      this.renderHandStatusEffects(container, 0, 0, handDie);
      this.renderReverseIndicator(container, 0, 0, handDie, definition);
    }

    if (draggable) {
      container.setInteractive({ draggable: true, useHandCursor: true });
      this.input.setDraggable(container);

      container.on('dragstart', () => {
        if (this.gamePhase.stage !== 'placement') return;
        const canReverse = this.canDragReverseDie(instanceId);
        if (!this.diceRolled && !this.canDragDiePostCombat(instanceId) && !canReverse) {
          return;
        }
        container.setScale(1.1);
        container.setDepth(100);
        this.highlightValidDropZones(true, canReverse);
      });

      container.on('drag', (_pointer: Phaser.Input.Pointer, dragX: number, dragY: number) => {
        if (this.gamePhase.stage !== 'placement') return;
        const canReverse = this.canDragReverseDie(instanceId);
        if (!this.diceRolled && !this.canDragDiePostCombat(instanceId) && !canReverse) return;
        container.x = dragX;
        container.y = dragY;
      });

      container.on('dragend', () => {
        const canReverse = this.canDragReverseDie(instanceId);
        if (!this.diceRolled && !this.canDragDiePostCombat(instanceId) && !canReverse) {
          this.returnDieToHand(container, instanceId);
          return;
        }
        const dropX = container.getBounds().centerX;
        const dropY = container.getBounds().centerY;
        container.setScale(1);
        container.setDepth(0);
        this.highlightValidDropZones(false, canReverse);
        if (this.gamePhase.stage !== 'placement') {
          this.reflowHandPositions(instanceId, container);
          return;
        }
        const reverseDie = this.gameState.dice.find((die) => die.instanceId === instanceId);
        if (reverseDie && this.tryReversePipsDrop(container, reverseDie, dropX, dropY)) return;
        this.tryPlaceDie(container, instanceId);
      });
    }

    return container;
  }

private applyHandDieTransformVisual(container: Phaser.GameObjects.Container, handDie: DiceInstanceState) {
    const visual = this.transforms.getTransformedVisual(handDie);
    const definition = this.getDefinitionForInstance(handDie);
    if (!definition) return;
    const accent = visual?.accent ?? definition.accent;
    const tint = Phaser.Display.Color.HexStringToColor(accent).color;
    const bg = container.list.find((obj) => obj.name === 'dieBg') as Phaser.GameObjects.Rectangle | undefined;
    const label = container.list.find((obj) => obj.name === 'dieLabel') as Phaser.GameObjects.Text | undefined;
    if (bg) {
      bg.setFillStyle(tint, visual ? 0.55 : 0.28);
      bg.setStrokeStyle(2, tint);
    }
    if (label) {
      label.setText(visual?.symbol ?? handDie.typeId.slice(0, 3).toUpperCase());
      label.setColor(accent);
    }
  }

private invisiRollForEnemies() {
    const enemyDice = this.gameState.dice.filter(die => die.ownerId === 'enemy' && die.zone === 'board');
    const pipRng = this.getDungeonEnemyPipRng();
    enemyDice.forEach(die => {
      const rolled = this.rollPipsForEnemyDie(die, pipRng);
      this.enemyDicePips.set(die.instanceId, rolled);
    });
    this.debug.log('Enemy invisiroll complete', { count: enemyDice.length });
  }

private getPipCount(typeId: DiceTypeId): number {
    switch (typeId) {
      default: return 1;
    }
  }

private getPipSidesForDie(die: DiceInstanceState): number {
    if (die.ownerId === 'enemy' && this.activeChallenge === 'dungeon' && this.isBossDie(die)) {
      const sides = getDungeonEliteDieSides(this.dungeon.state.wave, this.dungeon.state.hard);
      return this.dungeonDebuffBerserkInstances.has(die.instanceId)
        ? Math.max(sides, DUNGEON_DEBUFF_BERSERK_DIE_SIDES)
        : sides;
    }
    const bodySides = this.getDungeonCardBodySides(die.ownerId, die.typeId);
    return bodySides > 0 ? bodySides : 6;
  }

private getDungeonCardBodySides(ownerId: DiceInstanceState['ownerId'], typeId: string): number {
    if (ownerId !== 'player' || !this.areDungeonCardsEnabled()) return 0;
    return getDungeonCardEffects(this.dungeon.state.cardState, typeId).bodySides;
  }

private rollPipsForEnemyDie(die: DiceInstanceState, rng?: () => number): number {
    return this.rollSeededInt(1, this.getPipSidesForDie(die), rng);
  }

private getDungeonEnemySeedKey(): string {
    return resolveDungeonEncounterSeed(this.dungeon.state.eventKey, this.dungeon.state.sessionSeed);
  }

private getDungeonEnemyPlacementRng(): (() => number) | undefined {
    if (this.activeChallenge !== 'dungeon' || !this.dungeon.state.eventKey) return undefined;
    return createDungeonSeededRng(`${this.getDungeonEnemySeedKey()}:dungeon-enemy-placement:${this.dungeon.state.wave}:v1`);
  }

private getDungeonEnemyPipRng(): (() => number) | undefined {
    if (this.activeChallenge !== 'dungeon' || !this.dungeon.state.eventKey) return undefined;
    return createDungeonSeededRng(`${this.getDungeonEnemySeedKey()}:dungeon-enemy-pips:${this.dungeon.state.wave}:${Math.max(1, this.gameState.turn)}:v1`);
  }

private rollSeededInt(min: number, max: number, rng?: () => number): number {
    return rng ? rollDungeonSeededInt(rng, min, max) : Phaser.Math.Between(min, max);
  }

private rollSeededChance(chance: number, rng?: () => number): boolean {
    return (rng ? rng() : secureRandom()) < chance;
  }

private areDungeonCardsEnabled(): boolean {
    return this.activeChallenge === 'dungeon'
      && getDungeonDevState(this).dungeonCardsEnabled
      && canUseDungeonCards(this.dungeon.state.modifier);
  }

private getDungeonCardTypeName(typeId: string): string {
    const definition = this.definitions.get(typeId) ?? (this.cache.json.get(`dice:${typeId}`) as DiceDefinition | undefined);
    return (definition?.title ?? this.formatCombatTypeName(typeId)).replace(/\s+Dice$/i, '');
  }

private getDungeonCardEffectsForDie(die: DiceInstanceState): DungeonCardEffects | undefined {
    if (!this.areDungeonCardsEnabled() || die.ownerId !== 'player') return undefined;
    return getDungeonCardEffects(this.dungeon.state.cardState, die.typeId);
  }

private getDungeonCardReviveNote(die: DiceInstanceState): string {
    const granted = this.getDungeonCardEffectsForDie(die)?.extraRevives ?? 0;
    if (granted <= 0) return '';
    const used = this.reviveCountByInstance.get(die.instanceId)
      ?? this.gameState.reviveCounts?.[die.instanceId]
      ?? 0;
    return formatReviveNote(granted - used);
  }

private getDungeonCardEligibleTypeIds(): string[] {
    return [...new Set(this.gameState.dice
      .filter((die) => die.ownerId === 'player')
      .map((die) => die.typeId))];
  }

private getDungeonCardManaTypeIds(): string[] {
    const eligible = new Set<string>();
    this.gameState.dice.filter((die) => die.ownerId === 'player').forEach((die) => {
      if (eligible.has(die.typeId)) return;
      const definition = this.getDefinitionForInstance(die) ?? this.definitions.get(die.typeId);
      if (!definition) return;
      const classLevel = this.instanceClassLevels.get(die.instanceId) ?? 1;
      const hasActiveSkill = getValidSkillDefinitions(definition).some((skill) => {
        if (skill.type !== 'Active') return false;
        const lockClass = getSkillLockClass(skill);
        return lockClass === undefined || classLevel >= lockClass;
      });
      if (hasActiveSkill) eligible.add(die.typeId);
    });
    return [...eligible];
  }

private rollDungeonCardOffer(
    state: DungeonCardStateView = this.dungeon.state.cardState,
    bottomDeckKeys?: ReadonlySet<string>
  ): DungeonCard[] {
    const choices = rollDungeonCardChoices(
      state,
      {
        typeIds: this.getDungeonCardEligibleTypeIds(),
        activeSkillTypeIds: this.getDungeonCardManaTypeIds(),
        bottomDeckKeys
      },
      3,
      this.getDungeonCardOfferRng(state)
    );
    DebugManager.log('Dungeon', 'Card offer rolled', {
      wave: this.dungeon.state.wave,
      cardsPicked: state.cardsPicked,
      shufflesUsed: state.shufflesUsed,
      uniqueDraw: isDungeonCardUniqueDraw(state),
      bottomDeck: bottomDeckKeys?.size ?? 0,
      choices: choices.map((card) => getDungeonCardKey(card.kind, card.rarity, card.typeId))
    });
    return choices;
  }


private getDungeonCardOfferRng(state: DungeonCardStateView = this.dungeon.state.cardState): () => number {
    return createDungeonSeededRng(`dungeon-card-offer:${this.dungeon.state.eventKey}:${this.dungeon.state.wave}:${state.cardsPicked}:${state.shufflesUsed}:v1`);
  }

private getDungeonNextShuffleState(): DungeonCardState {
    const current = this.dungeon.state.cardState;
    return {
      ...cloneDungeonCardState(current),
      shufflesUsed: current.shufflesUsed + 1,
      draftShuffles: current.draftShuffles + 1
    };
  }

private payDungeonCardShuffle(cost: number, nextState: DungeonCardState): boolean {
    const walletBefore = getDiamonds(this);
    if (walletBefore < cost) return false;
    const walletAfter = walletBefore - cost;
    const spend = beginDungeonCardSpend(this, {
      eventKey: this.dungeon.state.eventKey,
      wave: this.dungeon.state.wave,
      turn: this.gameState.turn,
      cost,
      shufflesUsed: nextState.shufflesUsed,
      walletBefore,
      walletAfter
    });
    if (!spend) {
      AlertManager.toast(this, { type: 'warning', message: 'Shuffle could not be started — no Diamonds were spent.' });
      return false;
    }
    if (!setDiamonds(this, walletAfter)) {
      settleDungeonCardSpendRefund(this, this.dungeon.state.eventKey, this.dungeon.state.wave, this.buildDungeonCarryover());
      discardDungeonRunCache(this);
      AlertManager.toast(this, { type: 'warning', message: 'Shuffle could not be charged — no unsaved charge was kept.' });
      return false;
    }
    if (!markDungeonCardSpendDebited(this, spend)) {
      settleDungeonCardSpendRefund(this, this.dungeon.state.eventKey, this.dungeon.state.wave, this.buildDungeonCarryover());
      discardDungeonRunCache(this);
      AlertManager.toast(this, { type: 'warning', message: 'Shuffle could not be verified — the charge was refunded.' });
      return false;
    }
    if (this.persistDungeonCardState(nextState)) {
      clearDungeonCardSpend(this);
      return true;
    }
    settleDungeonCardSpendRefund(this, this.dungeon.state.eventKey, this.dungeon.state.wave, this.buildDungeonCarryover());
    discardDungeonRunCache(this);
    AlertManager.toast(this, { type: 'warning', message: 'Shuffle refunded — dungeon progress could not be saved.' });
    return false;
  }


private applyDungeonCardHealth(typeId: string, previousRate: number, nextRate: number) {
    if (nextRate <= previousRate) return;
    const effects = getDungeonCardEffects(this.dungeon.state.cardState, typeId);
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => {
        if (die.ownerId !== 'player' || die.typeId !== typeId) return die;
        const definition = this.getDefinitionForInstance(die);
        const baseDefinition = this.getCombatBaseDefinition(die);
        const uncardedHealth = Math.max(
          definition ? removeDungeonCardHealth(definition, effects).health : die.maxHealth,
          baseDefinition?.health ?? 0
        );
        const adjustment = resolveDungeonCardHealthAdjustment({
          maxHealth: die.maxHealth,
          currentHealth: die.currentHealth,
          isDestroyed: die.isDestroyed,
          uncardedHealth,
          previousRate,
          nextRate
        });
        return {
          ...die,
          ...adjustment
        };
      })
    };
  }

private applyDungeonCardChoice(card: DungeonCard, render: boolean) {
    const before = getDungeonCardEffects(this.dungeon.state.cardState, card.typeId);
    const { draftOffer: _draftOffer, ...stateWithoutOffer } = this.dungeon.state.cardState;
    const pickedState = pickDungeonCard({ ...stateWithoutOffer, draftShuffles: 0 }, card);
    if (pickedState.cards.length === stateWithoutOffer.cards.length) return;
    const nextState = cardHasDungeonScopeMarks(card.kind)
      ? ensureDungeonScopeMarks(pickedState, getDungeonScopeMarkRng(this.dungeon.state.eventKey, this.dungeon.state.wave, pickedState))
      : pickedState;
    this.dungeon.setCardState(nextState);
    this.gameState.dice.filter((die) => die.ownerId === 'player').forEach((die) => this.syncActiveManaCaps(die));
    const after = getDungeonCardEffects(nextState, card.typeId);
    this.applyDungeonCardHealth(card.typeId, before.healthBonusRate, after.healthBonusRate);
    if (card.kind === 'Soul Fest') this.refreshSoulBoostedStats(card.typeId);
    const stack = getDungeonCardStackCount(nextState, card);
    const targetName = this.getDungeonCardTypeName(card.typeId);
    const stackLabel = getDungeonCardPresentation(card, targetName, stack).stackLabel;
    this.battleHud?.log(`Dungeon Card: ${card.title} (${card.rarity}) → ${targetName} [${stackLabel}].`);
    if (card.kind === 'Die Revive') this.tryImmediateDungeonCardRevive(card.typeId, render);
    AudioManager.playSfx(this, AUDIO_KEYS.chestOpen);
    this.renderDiceCardInfoPanel();
    if (render) {
      this.renderDice();
      this.renderEnemyDice();
      this.updateCombatButtonState();
    }
  }

private tryImmediateDungeonCardRevive(typeId: string, refreshHand = false) {
    const fallenDice = this.gameState.dice.filter((die) => (
      die.ownerId === 'player' && die.typeId === typeId && die.isDestroyed
    ));
    if (fallenDice.length === 0) return;
    const extraRevives = getDungeonCardEffects(this.dungeon.state.cardState, typeId).extraRevives;
    const revivable = fallenDice.flatMap((die) => {
      const previousRevives = this.reviveCountByInstance.get(die.instanceId)
        ?? this.gameState.reviveCounts?.[die.instanceId]
        ?? 0;
      const nextReviveCount = resolveImmediateDungeonCardRevive({ extraRevives, previousRevives });
      return nextReviveCount === null ? [] : [{ die, nextReviveCount }];
    });
    if (revivable.length === 0) return;

    this.gameState = revivable.reduce((state, { die, nextReviveCount }) => {
      this.reviveCountByInstance.set(die.instanceId, nextReviveCount);
      this.releaseDefeatEvent(die.instanceId);
      return reviveDiceInState(state, die, {
        revived: true,
        cardRevive: true,
        nextReviveCount,
        stats: {
          maxHealth: Math.max(1, die.maxHealth),
          currentHealth: Math.max(1, die.maxHealth),
          attack: 1
        }
      }, undefined, { zone: 'hand', attacksRemaining: 0, hasFinishedAttacking: true });
    }, this.gameState);
    revivable.forEach(({ die }) => {
      this.battleHud?.log(`Dice Revive returns ${this.getCombatDieName(die)} to your hand — 1 revive token spent.`);
    });
    if (refreshHand && this.gamePhase.stage === 'placement' && this.handContainer) {
      this.layoutHandDice();
      if (!this.diceRolled) {
        const rollEnabled = this.currentHandOrder.length > 0;
        this.battleHud?.setRollAction({
          visible: true,
          enabled: rollEnabled,
          label: rollEnabled ? 'ROLL ALL!' : 'NO DICE',
          helperVisible: true
        });
      }
    }
  }

private isDungeonScopeMarked(die: DiceInstanceState): boolean {
    if (!die.gridPosition || !this.areDungeonCardsEnabled()) return false;
    const boardSide = this.getBoardSideForDie(die);
    if (this.scopeState.isMarked(die.instanceId) && boardSide !== die.ownerId) return true;
    const tileIndex = die.gridPosition.row * GRID_SIZE + die.gridPosition.col;
    return isDungeonScopeMarkHit(this.dungeon.state.cardState.scopeMarks, boardSide, tileIndex);
  }

private getDungeonScopeShotPlan(attacker: DiceInstanceState): {
    target: DiceInstanceState;
    meta: ReturnType<typeof getRuntimeSkillMeta>;
  } | null {
    if (attacker.ownerId !== 'player' || !this.isDungeonScopeMarked(attacker)) return null;
    const definition = this.getConditionedDefinitionForInstance(attacker);
    if (!definition) return null;
    const meta = getRuntimeSkillMeta(definition);
    const healTarget = meta.healOnAttack ? this.getWeakestInjuredAlly(attacker) : undefined;
    const target = meta.healOnAttack
      ? healTarget
      : this.findSkillTargetForArena(attacker, 'Strongest', false);
    return planScopeShot<DiceInstanceState>({ meta, target, healTarget }) ?? null;
  }

private async playDungeonScopeLockOn(target: DiceInstanceState): Promise<void> {
    const center = this.getTileCenter(target);
    let reticle: Phaser.GameObjects.Container | undefined;
    if (center) {
      reticle = this.add.container(center.x, center.y).setDepth(305);
      const ring = this.add.circle(0, 0, Math.max(20, BATTLE_TILE_SIZE * 0.38), 0xffd84d, 0.08)
        .setStrokeStyle(2, 0xffd84d, 0.95);
      const inner = this.add.circle(0, 0, Math.max(8, BATTLE_TILE_SIZE * 0.18), 0x000000, 0)
        .setStrokeStyle(1, 0xffffff, 0.8);
      const crosshair = this.add.text(0, 0, '⌖', {
        fontFamily: 'Orbitron',
        fontSize: `${Math.max(18, Math.round(BATTLE_TILE_SIZE * 0.44))}px`,
        color: '#ffd84d'
      }).setOrigin(0.5);
      reticle.add([ring, inner, crosshair]);
      this.tweens.add({ targets: reticle, angle: 180, duration: 1000, ease: 'Sine.easeInOut' });
      this.tweens.add({ targets: reticle, scale: { from: 1.45, to: 1 }, duration: 180, ease: 'Cubic.easeOut' });
    }
    AudioManager.playSfx(this, AUDIO_KEYS.sniperLockOn);
    await this.delay(1000);
    if (reticle) {
      this.tweens.killTweensOf(reticle);
      reticle.destroy(true);
    }
    AudioManager.playSfx(this, AUDIO_KEYS.sniperShoot);
  }

private applyDungeonCardManaAtCombatStart() {
    if (!this.areDungeonCardsEnabled()) return;
    this.gameState.dice
      .filter((die) => die.ownerId === 'player' && die.zone === 'board' && !die.isDestroyed)
      .forEach((die) => {
        const gain = this.getDungeonCardEffectsForDie(die)?.manaCharge ?? 0;
        if (gain > 0) this.addManaSplitAcrossActiveSlots(die, Math.floor(gain));
      });
  }

private applyDungeonDebuffManaAtCombatStart() {
    if (this.dungeonDebuffManaByInstance.size === 0) return;
    this.gameState.dice
      .filter((die) => die.ownerId === 'enemy' && die.zone === 'board' && !die.isDestroyed)
      .forEach((die) => {
        const gain = Math.floor(this.dungeonDebuffManaByInstance.get(die.instanceId) ?? 0);
        if (gain > 0 && this.getActiveManaSlots(die).length > 0) this.addManaSplitAcrossActiveSlots(die, gain);
      });
  }

private applyDungeonCardCombatEndRegen() {
    if (!this.areDungeonCardsEnabled()) return;
    const healed: Array<{ die: DiceInstanceState; heal: number; shield: number }> = [];
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => {
        if (die.ownerId !== 'player' || die.isDestroyed) return die;
        const rate = this.getDungeonCardEffectsForDie(die)?.regenRate ?? 0;
        const { heal, shield } = resolveCombatEndRegen(die.maxHealth, die.currentHealth, rate);
        if (heal <= 0 && shield <= 0) return die;
        healed.push({ die, heal, shield });
        if (shield > 0) {
          this.permanentShieldHpByInstance.set(die.instanceId, (this.permanentShieldHpByInstance.get(die.instanceId) ?? 0) + shield);
        }
        return heal > 0 ? { ...die, currentHealth: Math.min(die.maxHealth, die.currentHealth + heal) } : die;
      })
    };
    healed.forEach(({ die, heal, shield }) => {
      if (heal > 0) {
        this.showHealText(die, heal);
        this.battleHud?.log(`${this.getCombatDieName(die)} rejuvenates ${formatCompact(heal)} health at the end of combat!`);
      }
      if (shield > 0) {
        this.battleHud?.log(`${this.getCombatDieName(die)} gains ${formatCompact(shield)} shield at the end of combat!`);
      }
    });
  }

private applyDungeonDebuffCombatEndRegen() {
    if (this.dungeonDebuffRegenByInstance.size === 0) return;
    const healed: Array<{ die: DiceInstanceState; amount: number }> = [];
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => {
        if (die.ownerId !== 'enemy' || die.isDestroyed) return die;
        const rate = this.dungeonDebuffRegenByInstance.get(die.instanceId) ?? 0;
        if (rate <= 0) return die;
        const amount = resolveCombatEndHealAmount(die.maxHealth, die.currentHealth, rate);
        if (amount <= 0) return die;
        healed.push({ die, amount });
        return { ...die, currentHealth: Math.min(die.maxHealth, die.currentHealth + amount) };
      })
    };
    healed.forEach(({ die, amount }) => {
      this.showHealText(die, amount);
      this.battleHud?.log(`${this.getCombatDieName(die)} rejuvenates ${formatCompact(amount)} health at the end of combat!`);
    });
  }

private creditDungeonCardKill(defeated: DiceInstanceState) {
    // The claim guards one credit per lethal blow. The revive branch releases it so a later defeat counts again.
    if (defeated.ownerId !== 'enemy' || !claimDungeonCardKill(this.dungeonCardKillCreditedByInstance, defeated.instanceId)) return;
    this.recordDungeonCardKill(defeated);
  }

private recordDungeonCardKill(defeated: DiceInstanceState) {
    if (!this.areDungeonCardsEnabled() || defeated.ownerId !== 'enemy') return;
    const before = this.dungeon.state.cardState.pendingDraws;
    const bossDefeat = this.isBossDie(defeated);
    this.dungeon.setCardState(registerDungeonCardDefeat(this.dungeon.state.cardState, bossDefeat));
    if (this.dungeon.state.cardState.pendingDraws > before) {
      const source = bossDefeat ? 'Boss defeated — bonus' : 'Dungeon Card ready!';
      this.battleHud?.log(`${source} ${this.dungeon.state.cardState.pendingDraws} draw${this.dungeon.state.cardState.pendingDraws === 1 ? '' : 's'} waiting.`);
    }
    this.renderDiceCardInfoPanel();
  }

private setupGridDropZones() {
    for (let row = 0; row < GRID_SIZE; row++) {
      for (let col = 0; col < GRID_SIZE; col++) {
        const zone = this.createDropZone(row, col);
        if (!zone) continue;
        zone.setData('gridPos', { row, col });
        this.gridDropZones.push(zone);
      }
    }
  }

private highlightValidDropZones(highlight: boolean, reverseDrag = false) {
    if (reverseDrag && this.gamePhase.stage !== 'placement') {
      highlight = false;
      reverseDrag = false;
    }
    const occupiedCells = reverseDrag ? this.collectOccupiedCells('player') : undefined;
    this.gridDropZones.forEach((zone) => {
      const gridPos = zone.getData('gridPos') as { row: number; col: number } | undefined;
      const occupied = Boolean(reverseDrag && gridPos && occupiedCells?.has(`${gridPos.row},${gridPos.col}`));
      const tint = reverseDrag && occupied ? 0xffffff : 0x2ecc71;
      zone.setFillStyle(highlight ? tint : 0x00ff00, highlight ? 0.3 : 0);
      zone.setStrokeStyle(highlight && reverseDrag && occupied ? 2 : 0, 0xffffff, highlight && reverseDrag && occupied ? 0.75 : 0);
    });

    this.handDice.forEach((container, instanceId) => {
      const bg = container.list.find((object) => object.name === 'dieBg') as Phaser.GameObjects.Rectangle | undefined;
      const label = container.list.find((object) => object.name === 'dieLabel') as Phaser.GameObjects.Text | undefined;
      const die = this.getPlayerHandDie(instanceId);
      const definition = die ? this.getDefinitionForInstance(die) : undefined;
      if (!bg || !definition) return;
      if (!reverseDrag) {
        this.applyHandDieTransformVisual(container, die);
        return;
      }
      bg.setFillStyle(0xffffff, 0.42);
      bg.setStrokeStyle(2, 0xffffff);
      if (label) label.setColor('#ffffff');
    });

    this.highlightPlayerBoardDice(reverseDrag);
  }

private tryPlaceDie(container: Phaser.GameObjects.Container, instanceId: string) {
    if (this.isMultiplayerMatch && (this.multiplayerReady || this.multiplayerSubmitting)) {
      this.returnDieToHand(container, instanceId);
      return;
    }
    const droppedZone = this.gridDropZones.find((zone) => {
      const bounds = zone.getBounds();
      return Phaser.Geom.Intersects.RectangleToRectangle(
        new Phaser.Geom.Rectangle(container.getBounds().centerX - 10, container.getBounds().centerY - 10, 20, 20),
        bounds
      );
    });

    if (!droppedZone) {
      this.returnDieToHand(container, instanceId);
      return;
    }

    const gridPos = droppedZone.getData('gridPos') as { row: number; col: number };

    const existingDieInHand = this.gameState.dice.find((die) =>
      die.ownerId === 'player' &&
      die.instanceId === instanceId &&
      die.zone === 'hand' &&
      !die.isDestroyed
    );
    if (!existingDieInHand) {
      this.returnDieToHand(container, instanceId);
      return;
    }

    const footprint = this.getFootprintForDie(existingDieInHand);
    if (this.isFootprintGridLocked('player', gridPos.row, gridPos.col, footprint)) {
      this.battleHud?.log(`${this.getCombatDieName(existingDieInHand)} cannot be placed on a chained tile.`);
      this.returnDieToHand(container, instanceId);
      return;
    }
    const usedCells = this.collectOccupiedCells('player', instanceId);
    if (!this.canPlaceFootprint(gridPos.row, gridPos.col, footprint, usedCells)) {
      this.returnDieToHand(container, instanceId);
      return;
    }

    this.gameState = placeDieOnBoard(this.gameState, instanceId, gridPos.row, gridPos.col);
    this.clearRangeHighlights();

    container.destroy();
    this.handDice.delete(instanceId);
    this.placedDiceCount++;
    this.renderDice();
    this.updateCombatButtonState();
	  
    this.battleHud?.log(`Placed ${this.getCombatDieName(existingDieInHand)} at [${gridPos.row}, ${gridPos.col}] (${this.placedDiceCount}/${Math.min(25, this.currentHandOrder.length)})`);
    DebugManager.log('Placement', 'Placed die on board tile', {
      instanceId,
      typeId: existingDieInHand.typeId,
      ownerId: existingDieInHand.ownerId,
      row: gridPos.row,
      col: gridPos.col,
      footprint,
      placedDiceCount: this.placedDiceCount,
      handRemaining: this.handDice.size,
      turn: this.gameState.turn,
      phase: this.gamePhase.stage
    });
    this.reflowHandPositions();
  }

private returnDieToHand(container: Phaser.GameObjects.Container, instanceId: string) {
    this.reflowHandPositions(instanceId, container);
  }

private reflowHandPositions(activeInstanceId?: string, activeContainer?: Phaser.GameObjects.Container) {
    const handY = this.scale.height - 110;
    const remaining = this.currentHandOrder.filter((id) => this.handDice.has(id) || id === activeInstanceId);
    const startX = (this.scale.width - (remaining.length * 100)) / 2 + 50;
    remaining.forEach((id, idx) => {
      const dieContainer = id === activeInstanceId ? activeContainer : this.handDice.get(id);
      if (!dieContainer) return;
      this.tweens.add({ targets: dieContainer, x: startX + idx * 100, y: handY, duration: 180, ease: 'Power2' });
    });
  }

private updateCombatButtonState() {
    const requiredDice = Math.min(25, this.currentHandOrder.length);
    const boardPlaced = this.getHandPlacedDiceCount();
    this.placedDiceCount = boardPlaced;
    if (this.isMultiplayerMatch && (this.multiplayerReady || this.multiplayerSubmitting || this.multiplayerReverseSubmitting)) {
      this.battleHud?.setStartAction({ visible: true, enabled: false });
      return;
    }
    const allPlaced = this.placedDiceCount >= requiredDice;
    const canStart = this.diceRolled && (allPlaced || !this.hasPlaceableHandDice());
    this.battleHud?.setStartAction({ visible: true, enabled: canStart });
    if (canStart) {
      this.battleHud?.log(allPlaced ? 'All dice placed! Click START COMBAT' : 'No more dice fit on the board! Click START COMBAT');
    } else {
      this.battleHud?.log(requiredDice > 0 ? `Place ${requiredDice - this.placedDiceCount} more dice...` : 'No dice available to place.');
    }
  }

private cancelPostCombatDrag() {
    this.highlightValidDropZones(false, true);
    this.activePostCombatDragProxy?.disableInteractive();
    this.activePostCombatDragProxy?.destroy();
    this.activePostCombatDragProxy = null;
  }

private applyServerAuthoritativeState(
    serverState: unknown,
    classLevels?: Record<string, number>,
    talentIndices?: Record<string, number | null>
  ) {
    if (serverState === undefined || serverState === null) return;
    if (classLevels) {
      for (const [instanceId, rawLevel] of Object.entries(classLevels)) {
        const level = Math.max(1, Math.min(15, Math.floor(Number(rawLevel))));
        if (Number.isFinite(level)) this.instanceClassLevels.set(instanceId, level);
      }
    }
    if (talentIndices) {
      for (const [instanceId, rawIndex] of Object.entries(talentIndices)) {
        const index = rawIndex === null ? null : Math.max(0, Math.min(20, Math.floor(Number(rawIndex))));
        if (index === null || Number.isFinite(index)) this.instanceTalentIndices.set(instanceId, index);
      }
    }
    const sanitized = sanitizeServerBattleState(serverState, this.gameState, true);
    if (!sanitized) {
      this.debug.warn('Discarded malformed multiplayer state from the server.');
      return;
    }
    this.gameState = sanitized;
    this.shieldHpByInstance.clear();
    this.shieldDurationTurnsByInstance.clear();
    this.permanentShieldHpByInstance.clear();
    sanitized.dice.forEach((die) => {
      if ((die.shieldHp ?? 0) <= 0) return;
      this.shieldHpByInstance.set(die.instanceId, die.shieldHp!);
      this.shieldDurationTurnsByInstance.set(die.instanceId, die.shieldTurns ?? 1);
    });
    this.syncBubbleStateFromDice();
    this.gameState.dice.forEach((die) => {
      const base = this.definitions.get(die.typeId);
      if (!base) return;
      const classLevel = (this.multiplayer.rules?.useLevelling ?? false) ? (this.instanceClassLevels.get(die.instanceId) ?? 1) : 1;
      const talentIndex = areTalentsSuppressedForChallenge(this.activeChallenge) ? null : (this.instanceTalentIndices.get(die.instanceId) ?? null);
      let definition = this.applyClassProgress(applyDiceTalent(base, talentIndex, classLevel), classLevel);
      if (die.transformIndex !== undefined) {
        definition = applyTransformStats(definition, die.transformIndex);
        this.transforms.setIndex(die.instanceId, die.transformIndex);
      } else {
        this.transforms.clearInstance(die.instanceId);
      }
      this.instanceDefinitionOverrides.set(die.instanceId, definition);
      if (die.ownerId === 'enemy') this.enemyClassLevels.set(`${die.typeId}:${die.instanceId}`, classLevel);
    });
    this.renderDice();
    this.renderEnemyDice();
  }

private applySkillGrowth(instanceId: string, result: { applyGrowth?: boolean; growthDelta?: number; missingHealRate?: number }) {
    if (result.missingHealRate !== undefined && result.missingHealRate > 0) {
      const source = this.gameState.dice.find((die) => die.instanceId === instanceId && !die.isDestroyed);
      if (source) {
        const missing = Math.max(0, source.maxHealth - source.currentHealth);
        if (missing > 0) this.healDie(source.instanceId, Math.ceil(missing * result.missingHealRate), source);
      }
    }
    if (!result.applyGrowth) return;
    const die = this.gameState.dice.find((candidate) => candidate.instanceId === instanceId);
    const delta = result.growthDelta ?? 1;
    const current = this.growthDeltaByInstance.get(instanceId) ?? 0;
    const next = current + delta;
    this.growthDeltaByInstance.set(instanceId, next);
    this.recordAttackCountEffect(instanceId, delta);
    if (die) {
      const definition = this.getDefinitionForInstance(die);
      const meta = definition ? getRuntimeSkillMeta(definition, undefined, true) : undefined;
      if (meta) traceGrowthSkill(meta, { instanceId, delta });
      const sfx = delta > 0 ? meta?.growthSuccessSfxKey : meta?.growthFailedSfxKey;
      if (sfx) AudioManager.playSfx(this, sfx);
      this.animateGrowthEffect(die, delta > 0);
      this.writeAttackCountFeedback(die, delta);
    }
  }

private async applySpecialSkillAttack(
    source: DiceInstanceState,
    damage: number,
    explicitTarget: DiceInstanceState | undefined,
    meta: ReturnType<typeof getRuntimeSkillMeta>,
    label: string,
    historyLine?: (target: DiceInstanceState, damageFeedback: string) => string
  ) {
    if (this.specialSkillAttackDepth >= 8) return;
    const liveSource = this.gameState.dice.find((die) => die.instanceId === source.instanceId && !die.isDestroyed);
    const attackSource = liveSource ?? (label === 'On-death attack' ? source : undefined);
    if (!attackSource) return;
    const target = explicitTarget && !explicitTarget.isDestroyed
      ? this.gameState.dice.find((die) => die.instanceId === explicitTarget.instanceId && !die.isDestroyed)
      : this.findAttackTargetForArena(attackSource);
    if (!target || target.ownerId === attackSource.ownerId) return;

    this.specialSkillAttackDepth += 1;
    try {
      const adjusted = applySkillDamageModifiers(damage, attackSource, target, meta);
      const finalDamage = Math.max(1, Math.floor(adjusted
        * this.getCombanityDamageMultiplier(attackSource, target)
        * this.getDiceCardSkillDamageMultiplier(attackSource)));
      const hit = this.applyDamageWithRevive(target.instanceId, finalDamage, { source: attackSource });
      this.gameState = hit.state;
      this.showDamageText(target, hit.dealt, '#ffbf80');
      await this.applyDamageDefeatHooks(attackSource, target, hit.defeated || hit.killed);
      const damageFeedback = formatDamageFeedback(hit);
      if (historyLine) this.battleHud?.log(historyLine(target, damageFeedback));
      else this.addCombatActionDetail(`${label} hit ${this.getCombatDieName(target)} for ${damageFeedback}`);
    } finally {
      this.specialSkillAttackDepth -= 1;
    }
  }

private recordAttackCountEffect(instanceId: string, delta: number) {
    if (delta === 0) return;
    const seen = this.attackCountEffectSeenByInstance.get(instanceId) ?? { positive: false, negative: false };
    this.attackCountEffectSeenByInstance.set(instanceId, {
      positive: seen.positive || delta > 0,
      negative: seen.negative || delta < 0
    });
  }

private recordGrantedAttackCount(instanceId: string, delta: number) {
    if (!Number.isFinite(delta) || delta === 0) return;
    this.grantedAttackCountByInstance.set(instanceId, (this.grantedAttackCountByInstance.get(instanceId) ?? 0) + delta);
    this.recordAttackCountEffect(instanceId, delta);
    const die = this.gameState.dice.find((candidate) => candidate.instanceId === instanceId);
    if (die) this.writeAttackCountFeedback(die, delta);
  }

private writeAttackCountFeedback(die: DiceInstanceState, delta: number) {
    const hud = this.battleHud;
    if (!Number.isFinite(delta) || delta === 0 || !hud) return;
    const direction = delta > 0 ? 'gain' : 'loss';
    const feedback = this.attackCountFeedbackByInstance.get(die.instanceId) ?? { gain: undefined, loss: undefined };
    const previous = feedback[direction];
    const amount = (previous?.amount ?? 0) + Math.abs(delta);
    const line = `${this.getQualifiedCombatDieName(die)} ${delta > 0 ? 'gains' : 'loses'} ${formatCompact(amount)} attack count${amount === 1 ? '' : 's'}!`;
    if (previous) {
      if (hud.replaceHistoryEntry(previous.text, line)) {
        feedback[direction] = { amount, text: line };
        this.attackCountFeedbackByInstance.set(die.instanceId, feedback);
        return;
      }
    }
    hud.log(line);
    feedback[direction] = { amount, text: line };
    this.attackCountFeedbackByInstance.set(die.instanceId, feedback);
  }

private getAttackCountBuffLines(die: DiceInstanceState): Array<{ text: string; color: string }> {
    const seen = this.attackCountEffectSeenByInstance.get(die.instanceId);
    const passiveAttackCount = this.getPassiveAttackCount(die);
    const passiveProjectileCount = this.getPassiveProjectileCount(die);
    const rapidFireIncrease = this.getRapidFireIncrease(die);
    const dungeonCardEffects = this.getDungeonCardEffectsForDie(die);
    const dungeonAttackCount = dungeonCardEffects?.attackCount ?? 0;
    const dungeonProjectileCount = dungeonCardEffects?.projectileCount ?? 0;
    const dungeonDebuffAttackCount = this.dungeonDebuffAttackCountByInstance.get(die.instanceId) ?? 0;
    const dungeonDebuffProjectileCount = this.dungeonDebuffProjectileCountByInstance.get(die.instanceId) ?? 0;
    const timedAttackCount = Math.max(0, this.getTimedAttackBuff(die.instanceId)?.extra ?? 0);
    const timedProjectileCount = Math.max(0, (this.getTimedProjectileBuff(die.instanceId)?.count ?? 1) - 1);
    const attackDelta = this.statusEffects.getSlowDelta(die.instanceId);
    const growthDelta = this.growthDeltaByInstance.get(die.instanceId) ?? 0;
    const showAttackCount = Boolean(seen?.positive) || growthDelta > 0 || attackDelta > 0 || passiveAttackCount > 0 || timedAttackCount > 0 || dungeonAttackCount > 0 || dungeonDebuffAttackCount > 0;
    const showProjectileCount = Boolean(seen?.positive) || passiveProjectileCount > 0 || timedProjectileCount > 0 || dungeonProjectileCount > 0 || dungeonDebuffProjectileCount > 0;
    if (!seen && growthDelta === 0 && attackDelta <= 0 && passiveAttackCount <= 0 && passiveProjectileCount <= 0 && rapidFireIncrease <= 0 && timedAttackCount <= 0 && timedProjectileCount <= 0 && dungeonAttackCount <= 0 && dungeonProjectileCount <= 0 && dungeonDebuffAttackCount <= 0 && dungeonDebuffProjectileCount <= 0) return [];

    const basePips = die.ownerId === 'player'
      ? (this.dicePips.get(die.instanceId) ?? this.getPipCount(die.typeId))
      : (this.enemyDicePips.get(die.instanceId) ?? this.getPipCount(die.typeId));
    const combatDelta = this.combatAttackCountDeltaByInstance.get(die.instanceId);
    const combatPositiveDelta = this.combatAttackCountPositiveDeltaByInstance.get(die.instanceId);
    const combatNegativeDelta = this.combatAttackCountNegativeDeltaByInstance.get(die.instanceId);
    const fireSupportBonus = this.getFireSupportBonus(die);
    const projectileDelta = Math.max(0, (this.getTimedProjectileBuff(die.instanceId)?.count ?? 1) - 1) + passiveProjectileCount + dungeonProjectileCount + dungeonDebuffProjectileCount;
    const additiveDelta = (combatDelta ?? 0)
      + attackDelta
      + (this.getTimedAttackBuff(die.instanceId)?.extra ?? 0)
      + (this.grantedAttackCountByInstance.get(die.instanceId) ?? 0)
      + (this.growthDeltaByInstance.get(die.instanceId) ?? 0)
      + passiveAttackCount
      + dungeonAttackCount
      + dungeonDebuffAttackCount
      + fireSupportBonus;
    const multiplier = this.attackMultiplierTurnsByInstance.get(die.instanceId)?.multiplier ?? 1;
    const multiplierDelta = multiplier === 1 ? 0 : Math.floor(Math.max(0, basePips + additiveDelta) * multiplier) - Math.max(0, basePips + additiveDelta);
    const attackCountDelta = additiveDelta + multiplierDelta;

    const positiveDelta = [
      combatPositiveDelta ?? (combatDelta === undefined ? 0 : Math.max(0, combatDelta)),
      this.getTimedAttackBuff(die.instanceId)?.extra ?? 0,
      Math.max(0, this.grantedAttackCountByInstance.get(die.instanceId) ?? 0),
      Math.max(0, this.growthDeltaByInstance.get(die.instanceId) ?? 0),
      fireSupportBonus,
      Math.max(0, multiplierDelta),
      Math.max(0, attackDelta),
      passiveAttackCount,
      dungeonAttackCount,
      dungeonDebuffAttackCount
    ].reduce((sum, delta) => sum + Math.max(0, delta), 0);
    const negativeDelta = [
      combatNegativeDelta ?? (combatDelta === undefined ? 0 : Math.min(0, combatDelta)),
      attackDelta,
      Math.min(0, this.grantedAttackCountByInstance.get(die.instanceId) ?? 0),
      Math.min(0, this.growthDeltaByInstance.get(die.instanceId) ?? 0),
      Math.min(0, multiplierDelta)
    ].reduce((sum, delta) => sum + Math.min(0, delta), 0);
    const lines: Array<{ text: string; color: string }> = [];
    if (showAttackCount && positiveDelta > 0) lines.push({ text: `${countLabel(positiveDelta, 'Attack Count', 'Attack Counts')} +${positiveDelta}`, color: '#6dff8f' });
    if ((seen?.negative || growthDelta < 0) && negativeDelta < 0) lines.push({ text: `${countLabel(negativeDelta, 'Attack Count', 'Attack Counts')} ${negativeDelta}`, color: '#ff6b6b' });
    if (lines.length === 0) {
      if (attackCountDelta > 0 && showAttackCount) lines.push({ text: `${countLabel(attackCountDelta, 'Attack Count', 'Attack Counts')} +${attackCountDelta}`, color: '#6dff8f' });
      else if (attackCountDelta < 0 && (seen?.negative || growthDelta < 0)) lines.push({ text: `${countLabel(attackCountDelta, 'Attack Count', 'Attack Counts')} ${attackCountDelta}`, color: '#ff6b6b' });
    }
    if (showProjectileCount && projectileDelta > 0) lines.push({ text: `${countLabel(projectileDelta, 'Projectile Count', 'Projectile Counts')} +${projectileDelta}`, color: '#6dff8f' });
    if (rapidFireIncrease > 0) lines.push({ text: `Rapid Fire: ${countNoun(rapidFireIncrease, 'shot')}`, color: '#6dff8f' });
    return lines;
  }

private getFireSupportBonus(die: DiceInstanceState): number {
    if (!die.gridPosition) return 0;
    const isBackline = die.ownerId === 'player'
      ? die.gridPosition.col === 0
      : die.gridPosition.col === 4;
    if (!isBackline) return 0;
    return this.fireSupportByOwner[die.ownerId];
  }

private getPassiveAttackCount(die: DiceInstanceState): number {
    const definition = this.getConditionedDefinitionForInstance(die);
    if (!definition) return 0;
    const classLevel = this.instanceClassLevels.get(die.instanceId) ?? 1;
    return Math.max(0, Math.floor(getValidSkillDefinitions(definition)
      .filter((skill) => skill.type === 'Passive'
        && skill.modifiers?.skillRangeThreshold === undefined
        && (getSkillLockClass(skill) === undefined || classLevel >= getSkillLockClass(skill)!))
      .reduce((total, skill) => total + Math.max(0, skill.modifiers?.attackCount ?? 0), 0)));
  }

private getPassiveProjectileCount(die: DiceInstanceState): number {
    const definition = this.getConditionedDefinitionForInstance(die);
    if (!definition) return 0;
    const classLevel = this.instanceClassLevels.get(die.instanceId) ?? 1;
    return Math.max(0, Math.floor(getValidSkillDefinitions(definition)
      .filter((skill) => skill.type === 'Passive'
        && skill.modifiers?.skillRangeThreshold === undefined
        && (getSkillLockClass(skill) === undefined || classLevel >= getSkillLockClass(skill)!))
      .reduce((total, skill) => total + Math.max(0, skill.modifiers?.projectileCount ?? 0), 0)));
  }

private getRapidFireIncrease(die: DiceInstanceState): number {
    const definition = this.getConditionedDefinitionForInstance(die);
    if (!definition) return 0;
    const classLevel = this.instanceClassLevels.get(die.instanceId) ?? 1;
    return Math.max(0, Math.floor(
      resolveRapidFireIncrease(definition, classLevel)
      + (this.dungeonDebuffRapidFireByInstance?.get(die.instanceId) ?? 0)
    ));
  }

private computeAttackCount(instanceId: string, basePips: number, timeDelta = 0, die?: DiceInstanceState): number {
    const debuff = this.statusEffects.getSlowDelta(instanceId);
    const buff = this.getTimedAttackBuff(instanceId)?.extra ?? 0;
    const skillMult = this.attackMultiplierTurnsByInstance.get(instanceId)?.multiplier ?? 1;
    const comboMult = this.combanityAttackMultiplierByInstance.get(instanceId)?.multiplier ?? 1;
    const growthDelta = this.growthDeltaByInstance.get(instanceId) ?? 0;
    const fireSupportBonus = die ? this.getFireSupportBonus(die) : 0;
    const passiveSource = die ?? this.gameState.dice.find((candidate) => candidate.instanceId === instanceId);
    const passiveAttackCount = passiveSource ? this.getPassiveAttackCount(passiveSource) : 0;
    if (passiveAttackCount > 0) this.recordAttackCountEffect(instanceId, passiveAttackCount);
    const dungeonCardAttackCount = passiveSource ? (this.getDungeonCardEffectsForDie(passiveSource)?.attackCount ?? 0) : 0;
    if (dungeonCardAttackCount > 0) this.recordAttackCountEffect(instanceId, dungeonCardAttackCount);
    const dungeonDebuffAttackCount = this.dungeonDebuffAttackCountByInstance.get(instanceId) ?? 0;
    if (dungeonDebuffAttackCount > 0) this.recordAttackCountEffect(instanceId, dungeonDebuffAttackCount);
    const adjusted = Math.max(0, basePips + timeDelta + debuff + buff + growthDelta + fireSupportBonus + passiveAttackCount + dungeonCardAttackCount + dungeonDebuffAttackCount);
    return Math.max(0, Math.floor(adjusted * skillMult * comboMult));
  }

private selectChargedActiveSlot(attacker: DiceInstanceState) {
    const activeSlots = this.getActiveManaSlots(attacker)
      .map((slot) => ({ ...slot, mana: this.getActiveMana(attacker.instanceId, slot.key), meta: this.getActiveSkillMetaForSlot(attacker, slot) }));
    const meteorSlot = activeSlots.find((slot) => isMeteorSkill(slot.meta));
    const instakillSlot = activeSlots.find((slot) => slot.meta?.instakill === true);
    const primarySlot = activeSlots.find((slot) => slot.meta?.hasMeteor !== true && this.canActiveSlotFire(attacker, slot, slot.meta));
    const meteorFires = Boolean(meteorSlot && this.canActiveSlotFire(attacker, meteorSlot, meteorSlot.meta));
    const instakillFires = Boolean(instakillSlot && this.canActiveSlotFire(attacker, instakillSlot, instakillSlot.meta));
    const regularActiveFires = Boolean(primarySlot && !meteorFires && !instakillFires);
    return meteorFires ? meteorSlot : instakillFires ? instakillSlot : regularActiveFires ? primarySlot : undefined;
  }

private getActiveManaSlots(die: DiceInstanceState): Array<{ key: string; title: string; manaNeeded: number; skillIndex?: number }> {
    const def = this.getDefinitionForInstance(die);
    if (!def) return [];
    const classLevel = this.instanceClassLevels.get(die.instanceId) ?? 1;
    const skills = getValidSkillDefinitions(def);
    const adjacency = skills.some((skill) =>
      skill.modifiers?.checkForAdjacentAllies === true || skill.modifiers?.checkForAdjacentFoes === true
    ) ? this.getSkillAdjacencyContext(die) : { hasAdjacentAlly: false, hasAdjacentFoe: false };
    return skills
      .flatMap((skill, index) => (skill.type !== 'Active' || (skill.manaNeeded ?? 0) <= 0
        ? []
        : [{ skill, index }]))
       .filter(({ skill }) => {
         const lockClass = getSkillLockClass(skill);
         return (lockClass === undefined || classLevel >= lockClass)
           && !isSkillBlockedByAdjacency(skill.modifiers, adjacency);
       })
       .map(({ skill, index }) => ({ key: `${skill.title}:${index}`, title: skill.title, manaNeeded: Math.max(1, Math.floor(skill.manaNeeded ?? 1)), skillIndex: index }));
  }

private getActiveSkillMetaForSlot(die: DiceInstanceState, slot?: { skillIndex?: number }): ReturnType<typeof getRuntimeSkillMeta> | undefined {
    const definition = this.getDefinitionForInstance(die);
    if (!definition) return undefined;
    if (this.isSkillSlotBlockedByAdjacency(die, definition, 'Active', slot?.skillIndex)) return undefined;
    return getRuntimeSkillMetaForTrigger(this.getConditionedDefinitionForInstance(die, definition), 'Active', slot?.skillIndex);
  }

  private canActiveSlotFire(die: DiceInstanceState, slot: { key: string; manaNeeded: number; skillIndex?: number }, fallbackMeta?: ReturnType<typeof getRuntimeSkillMeta>): boolean {
    const definition = this.getDefinitionForInstance(die);
    if (!definition || this.isSkillSlotBlockedByAdjacency(die, definition, 'Active', slot.skillIndex)) return false;
    const slotMeta = this.getActiveSkillMetaForSlot(die, slot) ?? fallbackMeta;
    if (!slotMeta || (slotMeta.unlockAtClass !== undefined && (this.instanceClassLevels.get(die.instanceId) ?? 1) < slotMeta.unlockAtClass)) return false;
    if (!isActiveBubbleEligible(slotMeta)) return false;
    return this.getActiveMana(die.instanceId, slot.key) >= slot.manaNeeded && this.isActiveManaEligibleThisTurn(die.instanceId, slot.key);
  }

private getActiveMana(instanceId: string, key?: string): number {
    if (key) return this.activeManaByInstance.get(instanceId)?.get(key) ?? 0;
    return this.manaByInstance.get(instanceId) ?? 0;
  }

private setActiveMana(instanceId: string, key: string | undefined, value: number, cap: number) {
    const next = Phaser.Math.Clamp(Math.floor(value), 0, Math.max(1, cap));
    if (!key) {
      this.manaByInstance.set(instanceId, next);
      return;
    }
    const slots = new Map(this.activeManaByInstance.get(instanceId) ?? []);
    slots.set(key, next);
    this.activeManaByInstance.set(instanceId, slots);
    const maxCurrent = Math.max(0, ...Array.from(slots.values()));
    this.manaByInstance.set(instanceId, maxCurrent);
  }

private getManaSlotKey(instanceId: string, key?: string): string {
    return `${instanceId}:${key ?? 'default'}`;
  }

private isActiveManaEligibleThisTurn(instanceId: string, key?: string): boolean {
    return (this.manaFilledTurnBySlot.get(this.getManaSlotKey(instanceId, key)) ?? -1) <= this.gameState.turn;
  }

private resetActiveMana(instanceId: string, key?: string) {
    if (!key) {
      this.manaByInstance.set(instanceId, 0);
      this.activeManaByInstance.delete(instanceId);
      [...this.manaFilledTurnBySlot.keys()].filter((slotKey) => slotKey.startsWith(`${instanceId}:`)).forEach((slotKey) => this.manaFilledTurnBySlot.delete(slotKey));
      return;
    }
    const slots = new Map(this.activeManaByInstance.get(instanceId) ?? []);
    slots.set(key, 0);
    this.manaFilledTurnBySlot.delete(this.getManaSlotKey(instanceId, key));
    this.activeManaByInstance.set(instanceId, slots);
    this.manaByInstance.set(instanceId, Math.max(0, ...Array.from(slots.values())));
  }

private addMana(instanceId: string, manaNeeded: number, currentMana: number, gain = 1, key?: string) {
    if (this.manaPausedTurnsByInstance.has(instanceId)) return;
    const before = Phaser.Math.Clamp(Math.floor(currentMana), 0, Math.max(1, manaNeeded));
    this.setActiveMana(instanceId, key, currentMana + gain, manaNeeded);
    const after = this.getActiveMana(instanceId, key);
    if (gain > 0 && before < manaNeeded && after >= manaNeeded) {
      this.manaFilledTurnBySlot.set(this.getManaSlotKey(instanceId, key), this.gameState.turn);
    }
  }

private addManaToAllActiveSlots(die: DiceInstanceState, gain = 1) {
    if (this.manaPausedTurnsByInstance.has(die.instanceId)) return;
    const slots = this.getActiveManaSlots(die);
    if (slots.length === 0) return;
    slots.forEach((slot) => this.addMana(die.instanceId, slot.manaNeeded, this.getActiveMana(die.instanceId, slot.key), gain, slot.key));
    if (die.ownerId === 'player' && gain > 0) this.trackPlayerManaCharged(gain);
  }

private addManaSplitAcrossActiveSlots(
    die: DiceInstanceState,
    gain = 1
  ): { total: number; details: Array<{ title: string; amount: number }> } {
    if (this.manaPausedTurnsByInstance.has(die.instanceId)) return { total: 0, details: [] };
    const slots = this.getActiveManaSlots(die);
    if (slots.length === 0) return { total: 0, details: [] };
    const changes = splitActiveManaGain(slots, (key) => this.getActiveMana(die.instanceId, key), gain);
    let total = 0;
    const details: Array<{ title: string; amount: number }> = [];
    for (const change of changes) {
      const slot = slots.find((candidate) => candidate.key === change.key);
      if (!slot) continue;
      this.addMana(die.instanceId, slot.manaNeeded, this.getActiveMana(die.instanceId, slot.key), change.amount, slot.key);
      total += change.amount;
      details.push({ title: slot.title, amount: change.amount });
    }
    if (die.ownerId === 'player' && total > 0) this.trackPlayerManaCharged(total);
    return { total, details };
  }

private takeManaSplitFromActiveSlots(die: DiceInstanceState, amount: number): number {
    const slots = this.getActiveManaSlots(die);
    if (slots.length === 0) return 0;
    const changes = splitActiveManaDrain(slots, (key) => this.getActiveMana(die.instanceId, key), amount);
    let total = 0;
    for (const change of changes) {
      const slot = slots.find((candidate) => candidate.key === change.key);
      if (!slot) continue;
      const current = this.getActiveMana(die.instanceId, slot.key);
      this.setActiveMana(die.instanceId, slot.key, current - change.amount, slot.manaNeeded);
      total += change.amount;
    }
    return total;
  }

private trackPlayerManaCharged(gain: number) {
    this.playerManaChargedAccrued += gain;
    const total = AchievementStore.get(this).manaCharged + this.playerManaChargedAccrued;
    if (total >= 100) AchievementStore.unlock(this, 'magical_cycle');
  }

private getBasicAttackProjectileCount(attacker: DiceInstanceState): number {
    return getBasicAttackProjectileCount({
      timedProjectiles: (this.getTimedProjectileBuff(attacker.instanceId)?.count ?? 1)
        + (this.dungeonDebuffProjectileCountByInstance.get(attacker.instanceId) ?? 0),
      passiveProjectiles: this.getPassiveProjectileCount(attacker),
      dungeonCardProjectiles: this.getDungeonCardEffectsForDie(attacker)?.projectileCount ?? 0
    });
  }

private spendBasicAttack(attacker: DiceInstanceState): number {
    const chainedAttacks = this.getBasicAttackProjectileCount(attacker);
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => {
        if (die.instanceId !== attacker.instanceId || die.isDestroyed || die.zone !== 'board') return die;
        const attacksRemaining = Math.max(0, die.attacksRemaining - 1);
        return { ...die, attacksRemaining, hasFinishedAttacking: attacksRemaining === 0 };
      })
    };
    return chainedAttacks;
  }

private beginCombatPhaseWithRolledPips(): MatchBattleState {
    const playerBoardDice = getBoardDice(this.gameState, 'player');
    const enemyBoardDice = getBoardDice(this.gameState, 'enemy');
    this.grantPassiveBubblesAtCombatStart([...playerBoardDice, ...enemyBoardDice]);
    const classLevelForDie = (die: DiceInstanceState) => this.instanceClassLevels.get(die.instanceId) ?? 1;
    const playerCombatStartAuras = collectCombatStartAuras(playerBoardDice, (die) => this.getConditionedDefinitionForInstance(die), classLevelForDie);
    const enemyCombatStartAuras = collectCombatStartAuras(enemyBoardDice, (die) => this.getConditionedDefinitionForInstance(die), classLevelForDie);
    const combatStartBonusFor = (die: DiceInstanceState) => computeCombatStartBonus(die, playerCombatStartAuras, enemyCombatStartAuras, (candidate) => this.getFootprintForDie(candidate));
    const combatStartFoeBonusFor = (die: DiceInstanceState) => computeCombatStartFoeBonus(die, playerCombatStartAuras, enemyCombatStartAuras);
    const rolledPipsFor = (die: DiceInstanceState) => die.ownerId === 'player'
      ? (this.dicePips.get(die.instanceId) ?? this.getPipCount(die.typeId))
      : (this.enemyDicePips.get(die.instanceId) ?? this.getPipCount(die.typeId));
    const collectPipAttackAuras = (dice: DiceInstanceState[]) => dice
      .map((die) => {
        const definition = this.getConditionedDefinitionForInstance(die);
        if (!definition) return null;
        const meta = getRuntimeSkillMeta(definition);
        const allyDelta = meta.pipMatchAllyAttackDelta ?? 0;
        const foeDelta = meta.pipMatchFoeAttackDelta ?? 0;
        if (allyDelta === 0 && foeDelta === 0) return null;
        return { sourceId: die.instanceId, pips: rolledPipsFor(die), allyDelta, foeDelta };
      })
      .filter((aura): aura is { sourceId: string; pips: number; allyDelta: number; foeDelta: number } => aura !== null);
    const playerPipAttackAuras = collectPipAttackAuras(playerBoardDice);
    const enemyPipAttackAuras = collectPipAttackAuras(enemyBoardDice);
    const sumMatchingDelta = (auras: Array<{ sourceId: string; pips: number; allyDelta: number; foeDelta: number }>, die: DiceInstanceState, side: 'ally' | 'foe') =>
      auras.reduce((total, aura) => total + (aura.sourceId !== die.instanceId && aura.pips === rolledPipsFor(die) ? (side === 'ally' ? aura.allyDelta : aura.foeDelta) : 0), 0);
    const getMightyRoarMeta = (die: DiceInstanceState) => {
      const definition = this.getConditionedDefinitionForInstance(die);
      if (!definition) return undefined;
      return getValidSkillDefinitions(definition)
        .filter((skill) => skill.type === 'Passive')
        .map((skill) => skill.modifiers)
        .find((modifiers) => {
          const fireIndex = modifiers?.teleportSkillFireIndex;
          return typeof fireIndex === 'number' && Number.isInteger(fireIndex) && fireIndex >= 0;
        });
    };
    const shouldMightyRoar = (die: DiceInstanceState) => {
      if (!die.gridPosition || !getMightyRoarMeta(die)) return false;
      return !this.findAttackTargetForArena(die);
    };

    const statusTiming = this.battleStatuses.beginCombatTurnStatuses({
      dice: this.gameState.dice,
      pipsFor: rolledPipsFor,
      allyAurasFor: (die) => die.ownerId === 'player' ? playerPipAttackAuras : enemyPipAttackAuras,
      foeAurasFor: (die) => die.ownerId === 'player' ? enemyPipAttackAuras : playerPipAttackAuras
    });
    let nextState: MatchBattleState = {
      ...this.gameState,
      combatPhase: 'attacking',
      dice: this.gameState.dice.map((die) => {
        if (die.zone !== 'board' || die.isDestroyed) {
          return die;
        }

        const basePips = rolledPipsFor(die);
        const definition = this.getDefinitionForInstance(die);
        if (definition) {
          const pipTransform = this.transforms.wasPipTriggered(die.instanceId)
            ? undefined
            : this.transforms.tryAdvancePipTriggeredTransform(die, basePips);
          void pipTransform;
        }
        const transformedDie = this.gameState.dice.find((candidate) => candidate.instanceId === die.instanceId) ?? die;
        const combatStartBonus = combatStartBonusFor(transformedDie);
        const combatStartFoeBonus = combatStartFoeBonusFor(transformedDie);
        const pips = basePips + combatStartBonus + combatStartFoeBonus;
        const allyPipAttackAuras = transformedDie.ownerId === 'player' ? playerPipAttackAuras : enemyPipAttackAuras;
        const foePipAttackAuras = transformedDie.ownerId === 'player' ? enemyPipAttackAuras : playerPipAttackAuras;
        const pipAuraDelta = sumMatchingDelta(allyPipAttackAuras, transformedDie, 'ally') + sumMatchingDelta(foePipAttackAuras, transformedDie, 'foe');
        if (pipAuraDelta !== 0) this.animateTimeMark(transformedDie, pipAuraDelta > 0 ? 0x8fd5ff : 0xff6b6b);
        const combatAttackCountDelta = combatStartBonus + combatStartFoeBonus + pipAuraDelta;
        const combatPositiveDelta = [combatStartBonus, combatStartFoeBonus, pipAuraDelta].reduce((sum, delta) => sum + Math.max(0, delta), 0);
        const combatNegativeDelta = [combatStartBonus, combatStartFoeBonus, pipAuraDelta].reduce((sum, delta) => sum + Math.min(0, delta), 0);
        this.combatAttackCountDeltaByInstance.set(die.instanceId, combatAttackCountDelta);
        this.combatAttackCountPositiveDeltaByInstance.set(die.instanceId, combatPositiveDelta);
        this.combatAttackCountNegativeDeltaByInstance.set(die.instanceId, combatNegativeDelta);
        this.recordAttackCountEffect(die.instanceId, combatPositiveDelta);
        this.recordAttackCountEffect(die.instanceId, combatNegativeDelta);
        if (combatAttackCountDelta > 0) this.writeAttackCountFeedback(transformedDie, combatAttackCountDelta);
        const withPermanent = this.computeAttackCount(transformedDie.instanceId, pips, pipAuraDelta, transformedDie);
        const incapacitated = statusTiming.incapacitatedIds.has(transformedDie.instanceId);
        const mightyRoar = shouldMightyRoar(transformedDie);

        return {
          ...transformedDie,
          hasFinishedAttacking: incapacitated || (!mightyRoar && withPermanent <= 0),
          attacksRemaining: incapacitated ? 0 : Math.max(mightyRoar ? 1 : 0, withPermanent)
        };
      })
    };
    statusTiming.timeStatusEvents.forEach((event) => {
      const source = this.gameState.dice.find((candidate) => candidate.instanceId === event.sourceInstanceId);
      const target = this.gameState.dice.find((candidate) => candidate.instanceId === event.target.instanceId) ?? event.target;
      if (source) this.writeStatusApplicationFeedback(source, target, event.effect, event.turns);
    });
    if (this.randomModeActive && isCombanityGamemode(this.activeRandomModifier)) {
      nextState = this.applyCombanityBonuses(nextState);
    }
    nextState.dice.forEach((die) => {
      if (die.zone === 'board' && !die.isDestroyed) this.attackCapacityByInstance.set(die.instanceId, Math.max(0, die.attacksRemaining));
    });
    nextState.dice.forEach((die) => {
      if (die.zone !== 'board' || die.isDestroyed) return;
      const slow = this.getAttackDeltaSummary(die.instanceId);
      if (!slow || slow.delta >= 0) return;
      const lostAttackCounts = Math.abs(slow.delta);
      this.writeAttackCountFeedback(die, -lostAttackCounts);
    });
    [...playerBoardDice, ...enemyBoardDice].forEach((die) => {
      const definition = this.getConditionedDefinitionForInstance(die);
      if (!definition) return;
      const meta = getRuntimeSkillMeta(definition);
      const combatStartMeta = getRuntimeSkillMetaForTrigger(definition, 'CombatStart');
      const hasCombatStart = getValidSkillDefinitions(definition).some((skill) => skill.type === 'CombatStart') && (combatStartMeta.allyExtraAttacks ?? 0) > 0;
      const hasPassivePipAura = (meta.pipMatchAllyAttackDelta ?? 0) !== 0 || (meta.pipMatchFoeAttackDelta ?? 0) !== 0;
      if (hasPassivePipAura) {
        this.playSkillSfxForDie(die, meta);
      }
      if (hasCombatStart && die.gridPosition) {
        const center = this.getGridTileCenter(this.getBoardSideForDie(die), die.gridPosition.row, die.gridPosition.col);
        if (center) AnimationManager.animateLightCombatStart(this, center.x, center.y, Math.max(1, combatStartMeta.allyExtraAttacks ?? 1), this.getCombatPacingMultiplier());
      }
    });
    return nextState;
  }

private initializeCombanityReplacementTrackers(): void {
    this.combanityReplacementTrackers.clear();
    if (!this.randomModeActive || !isCombanityGamemode(this.activeRandomModifier)) return;
    for (const ownerId of ['player', 'enemy'] as const) {
      const ownerDice = this.gameState.dice.filter((die) => die.ownerId === ownerId);
      const loadoutIds = ownerDice
        .filter((die) => !this.isCombanitySummonedDie(die))
        .map((die) => die.instanceId);
      const defeatedLoadoutIds = ownerDice
        .filter((die) => !this.isCombanitySummonedDie(die) && die.isDestroyed)
        .map((die) => die.instanceId);
      this.combanityReplacementTrackers.set(ownerId, new CombanityReplacementTracker(loadoutIds, defeatedLoadoutIds));
    }
  }

private syncCombanityReplacements(ownerId: 'player' | 'enemy', state: MatchBattleState = this.gameState): void {
    const tracker = this.combanityReplacementTrackers.get(ownerId);
    if (!tracker) return;
    state.dice
      .filter((die) => die.ownerId === ownerId && !this.isCombanitySummonedDie(die))
      .forEach((die) => {
        if (die.isDestroyed) tracker.recordLoadoutDefeat(die.instanceId);
        else tracker.recordLoadoutRevive(die.instanceId);
      });
  }

private recordCombanitySummon(instanceId: string, ownerId: 'player' | 'enemy'): void {
    this.syncCombanityReplacements(ownerId);
    this.combanityReplacementTrackers.get(ownerId)?.recordSummon(instanceId);
  }

private isCombanitySummonedDie(die: DiceInstanceState): boolean {
    return this.summonedByInstance.has(die.instanceId) || isCombanitySummonDie(die);
  }

private getCombanityDice(ownerId: 'player' | 'enemy', state: MatchBattleState = this.gameState): DiceInstanceState[] {
    this.syncCombanityReplacements(ownerId, state);
    const tracker = this.combanityReplacementTrackers.get(ownerId);
    return selectCombanityDice(
      state.dice,
      ownerId,
      (die) => this.isCombanitySummonedDie(die),
      (die) => tracker?.isEligible(die.instanceId) ?? false
    );
  }

private isCombanityEligibleDie(die: DiceInstanceState, state: MatchBattleState = this.gameState): boolean {
    if (!this.isCombanitySummonedDie(die)) return true;
    return this.getCombanityDice(die.ownerId, state).some((candidate) => candidate.instanceId === die.instanceId);
  }

private getRollComboBonus(ownerId: 'player' | 'enemy', state: MatchBattleState = this.gameState): { multiplier: number; reduction: number; label: string } {
    const pips = ownerId === 'player' ? this.dicePips : this.enemyDicePips;
    const values = this.getCombanityDice(ownerId, state).map((die) => pips.get(die.instanceId) ?? 1);
    return getCombanityCombo(values);
  }

private refreshMultiplayerCombanityBonuses(): void {
    if (!this.isMultiplayerMatch || !isCombanityGamemode(this.activeRandomModifier)) return;
    const player = getCombanityCombo(this.getCombanityDice('player')
      .map((die) => this.dicePips.get(die.instanceId) ?? 1));
    const enemy = getCombanityCombo(this.getCombanityDice('enemy')
      .map((die) => this.enemyDicePips.get(die.instanceId) ?? 1));
    this.combanityBonusByOwner = {
      player: { ...player, reduction: clampDamageReduction(player.reduction) },
      enemy: { ...enemy, reduction: clampDamageReduction(enemy.reduction) }
    };
  }

private applyCombanityBonuses(state: MatchBattleState): MatchBattleState {
    const playerOnly = this.activeChallenge === 'dungeon';
    const player = this.getRollComboBonus('player', state);
    const enemy = playerOnly
      ? { multiplier: 1, reduction: 0, label: 'Classic' }
      : this.getRollComboBonus('enemy', state);
    this.combanityBonusByOwner = {
      player: { multiplier: player.multiplier, reduction: clampDamageReduction(player.reduction), label: player.label },
      enemy: { multiplier: enemy.multiplier, reduction: clampDamageReduction(enemy.reduction), label: enemy.label }
    };
    this.battleHud?.log(playerOnly
      ? `Combanity: You rolled ${player.label} (${player.multiplier}x).`
      : `Combanity: You rolled ${player.label} (${player.multiplier}x), Bot rolled ${enemy.label} (${enemy.multiplier}x).`);
    const eligibleIds = new Set([
      ...this.getCombanityDice('player', state).map((die) => die.instanceId),
      ...this.getCombanityDice('enemy', state).map((die) => die.instanceId)
    ]);
    return {
      ...state,
      dice: state.dice.map((die) => {
        if (die.zone !== 'board' || die.isDestroyed) return die;
        if (!eligibleIds.has(die.instanceId)) {
          this.combanityAttackMultiplierByInstance.delete(die.instanceId);
          this.damageReductionByInstance.delete(die.instanceId);
          return die;
        }
        const bonus = die.ownerId === 'player' ? player : enemy;
        this.combanityAttackMultiplierByInstance.set(die.instanceId, { multiplier: bonus.multiplier, turns: 1 });
        this.recordAttackCountEffect(die.instanceId, bonus.multiplier - 1);
        this.damageReductionByInstance.set(die.instanceId, clampDamageReduction(bonus.reduction));
        return die;
      })
    };
  }

private getComboSfxKey(comboLabel: string): string | null {
    switch (comboLabel) {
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

private getCombanityDamageMultiplier(attacker: DiceInstanceState, target: DiceInstanceState): number {
    if (!this.randomModeActive || !isCombanityGamemode(this.activeRandomModifier)) return 1;
    void target;
    if (!this.isCombanityEligibleDie(attacker)) return 1;
    return Math.max(0, this.combanityAttackMultiplierByInstance.get(attacker.instanceId)?.multiplier
      ?? this.combanityBonusByOwner[attacker.ownerId].multiplier);
  }

private animateTimeMark(die: DiceInstanceState, color: number) {
    if (!die.gridPosition) return;
    const center = this.getGridTileCenter(this.getBoardSideForDie(die), die.gridPosition.row, die.gridPosition.col);
    void color;
    if (center) AnimationManager.animateTimeActive(this, center.x, center.y, this.getCombatPacingMultiplier());
  }

private getManaCapForDie(die: DiceInstanceState): number {
    const slots = this.getActiveManaSlots(die);
    return slots.reduce((max, slot) => Math.max(max, slot.manaNeeded), 0);
  }

private async applyManaSkillEffectsAtCombatStart() {
    const boardDice = this.gameState.dice.filter((die) => die.zone === 'board' && !die.isDestroyed && die.gridPosition);
    for (const sourceSnapshot of boardDice) {
      const source = this.gameState.dice.find((die) =>
        die.instanceId === sourceSnapshot.instanceId
        && die.zone === 'board'
        && !die.isDestroyed
        && die.gridPosition
      );
      if (!source) continue;
      const definition = this.getConditionedDefinitionForInstance(source);
      if (!definition || !getValidSkillDefinitions(definition).some((skill) => skill.type === 'CombatStart')) continue;
      const manaEffect = getCombatStartManaEffect(
        definition,
        this.instanceClassLevels.get(source.instanceId) ?? 1
      );
      if (!manaEffect) continue;
      const meta = getRuntimeSkillMetaForTrigger(definition, 'CombatStart');
      const addTo = (die: DiceInstanceState, amount: number) => {
        if (amount <= 0 || this.getManaCapForDie(die) <= 0) return;
        this.addManaSplitAcrossActiveSlots(die, Math.floor(amount));
        if (die.gridPosition) {
          const center = this.getGridTileCenter(this.getBoardSideForDie(die), die.gridPosition.row, die.gridPosition.col);
          if (center) AnimationManager.animateBatteryCharge(this, center.x, center.y, die.instanceId === source.instanceId ? 0x95c2ff : 0x3f5573, this.getCombatPacingMultiplier());
        }
      };
      addTo(source, manaEffect.selfGain);
      const summonedParentId = this.summonedByInstance.get(source.instanceId);
      const allies = summonedParentId
        ? boardDice.filter((die) => die.instanceId === summonedParentId && die.ownerId === source.ownerId)
        : boardDice.filter((die) => die.ownerId === source.ownerId && die.instanceId !== source.instanceId);
      const foes = boardDice.filter((die) => die.ownerId !== source.ownerId);
      allies
        .filter((die) => this.isWithinSupportRadius(source, die, manaEffect.radius))
        .forEach((die) => addTo(die, manaEffect.allyGain));
      foes
        .filter((die) => this.isWithinSupportRadius(source, die, manaEffect.radius))
        .forEach((die) => addTo(die, manaEffect.foeGain));

      const stealAmount = manaEffect.steal;
      if (stealAmount > 0) {
        const stealType = manaEffect.stealType;
        const stealTargets = boardDice.filter((die) =>
          die.instanceId !== source.instanceId
          && ((stealType === 'ally' && die.ownerId === source.ownerId)
            || (stealType === 'enemy' && die.ownerId !== source.ownerId)
            || (stealType === 'both'))
        );
        let stolen = 0;
        const stolenFrom: string[] = [];
        stealTargets.forEach((target) => {
          const targetStolen = this.takeManaSplitFromActiveSlots(target, stealAmount);
          if (targetStolen <= 0) return;
          stolen += targetStolen;
          stolenFrom.push(`${this.getCombatDieName(target)} (${targetStolen})`);
        });
        addTo(source, stolen);
        if (stolen > 0) {
          const sourceName = this.getCombatDieName(source);
          const targetText = stolenFrom.length > 0 ? ` from ${stolenFrom.join(', ')}` : '';
          this.battleHud?.log(`💠 ${sourceName} steals ${stolen} mana${targetText}!`);
        }
      }
      if (manaEffect.selfGain > 0 || manaEffect.allyGain > 0 || manaEffect.foeGain > 0 || manaEffect.steal > 0) {
        this.playPhaseSkillSfxForDie(source, meta);
      }
    }
    await this.delay(250);
  }

private applyManaPotionAtCombatStart() {
    const boardDice = this.gameState.dice.filter((d) => d.zone === 'board' && !d.isDestroyed);
    boardDice.forEach((ally) => {
      const allyDef = this.getDefinitionForInstance(ally);
      if (!allyDef) return;
      if (this.getManaCapForDie(ally) <= 0) return;
      const gain = this.manaPotionGainByOwner[ally.ownerId];
      if (gain <= 0) return;
      this.addManaSplitAcrossActiveSlots(ally, gain);
    });
  }

private async maybeRunDiceCardDraft(render = true) {
    if (this.areDungeonCardsEnabled()) {
      await this.maybeRunDungeonCardDraft(render);
      return;
    }
    if (!this.configRandomMode || !isDiceCardGamemode(this.activeRandomModifier)) return;
    const draft = createDiceCardDraft({
      turn: this.gameState.turn,
      picksUsed: this.diceCardPicksUsed,
      activeChallenge: this.activeChallenge,
      dice: this.gameState.dice,
      definitions: this.definitions,
      activeKeys: this.activeDiceCardKeys,
      drawRng: () => secureRandom()
    });
    if (!draft) return;

    const picked = await this.showDiceCardPicker(draft.playerOffer);
    if (!picked) return;
    this.applyDiceCard(picked, 'player', render);
    const enemyCard = createDiceCardEnemyPick({
      rarity: draft.rarity,
      activeChallenge: this.activeChallenge,
      dice: this.gameState.dice,
      definitions: this.definitions,
      activeKeys: this.activeDiceCardKeys,
      drawRng: () => secureRandom(),
      randomInt: (min, max) => Phaser.Math.Between(min, max)
    });
    if (enemyCard) this.applyDiceCard(enemyCard, 'enemy', render);
    this.diceCardPicksUsed += 1;
  }

private async maybeRunDungeonCardDraft(render = true) {
    if (!this.areDungeonCardsEnabled() || this.dungeon.state.cardState.pendingDraws <= 0) return;
    DebugManager.log('Dungeon', 'Card draft started', {
      wave: this.dungeon.state.wave,
      pendingDraws: this.dungeon.state.cardState.pendingDraws,
      cardsPicked: this.dungeon.state.cardState.cardsPicked
    });
    let safety = 0;
    while (this.dungeon.state.cardState.pendingDraws > 0 && safety++ < 20) {
      let choices = this.dungeon.state.cardState.draftOffer?.length
        ? this.dungeon.state.cardState.draftOffer
        : this.rollDungeonCardOffer();
      if (choices.length === 0) {
        this.dungeon.setCardState({ ...this.dungeon.state.cardState, pendingDraws: 0 });
        break;
      }
      let picked: DungeonCard | null = null;
      while (!picked) {
        const action = await this.showDungeonCardPicker(choices);
        if (action !== 'shuffle') {
          picked = action;
          continue;
        }
        if (!canShuffleDungeonCards(this.dungeon.state.cardState)) continue;
        const cost = getDungeonCardShuffleCost(this.dungeon.state.cardState);
        if (cost === null || getDiamonds(this) < cost) continue;
        DebugManager.log('Dungeon', 'Card offer shuffle', {
          wave: this.dungeon.state.wave,
          cost,
          draftShuffles: this.dungeon.state.cardState.draftShuffles,
          offersBottomDecked: choices.length
        });
        const bottomDeckKeys = new Set(choices.map((card) => getDungeonCardKey(card.kind, card.rarity, card.typeId)));
        const nextShuffleState = this.getDungeonNextShuffleState();
        const nextChoices = this.rollDungeonCardOffer(nextShuffleState, bottomDeckKeys);
        if (nextChoices.length === 0) continue;
        const nextState: DungeonCardState = { ...nextShuffleState, draftOffer: nextChoices };
        if (!this.payDungeonCardShuffle(cost, nextState)) continue;
        this.dungeon.setCardState(nextState);
        choices = nextChoices;
      }
      DebugManager.log('Dungeon', 'Card selected', {
        wave: this.dungeon.state.wave,
        card: getDungeonCardKey(picked.kind, picked.rarity, picked.typeId),
        cardsPicked: this.dungeon.state.cardState.cardsPicked + 1
      });
      this.applyDungeonCardChoice(picked, render);
      this.persistDungeonCardState();
    }
  }

private showDungeonCardPicker(cards: readonly DungeonCard[]): Promise<DungeonCard | 'shuffle'> {
    return new Promise<DungeonCard | 'shuffle'>((resolve) => {
      const c = this.add.container(this.scale.width / 2, this.scale.height / 2).setDepth(500);
      const blocker = this.add.rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 0.52).setInteractive();
      const bg = this.add.rectangle(0, 0, 760, 360, 0x071018, 0.98).setStrokeStyle(2, 0x9b5f3a);
      const title = this.add.text(0, -154, 'CHOOSE A DUNGEON CARD', { fontFamily: 'Orbitron', fontSize: '20px', color: '#ffe8c6' }).setOrigin(0.5);
      const required = getDungeonCardKillsRequired(this.dungeon.state.cardState);
      const uniqueDraw = isDungeonCardUniqueDraw(this.dungeon.state.cardState);
      const drawHint = uniqueDraw ? ' • UNIQUE DRAW: Common 20% / Rare 40% / Epic 30% / Legendary 10%' : '';
      const subtitle = this.add.text(0, -126, `${this.dungeon.state.cardState.killsTowardNext}/${required} kills • ${this.dungeon.state.cardState.pendingDraws} draw${this.dungeon.state.cardState.pendingDraws === 1 ? '' : 's'} ready${drawHint}`, {
        fontFamily: 'Orbitron', fontSize: '10px', color: uniqueDraw ? '#ffd84d' : PALETTE.textMuted
      }).setOrigin(0.5);
      c.add([blocker, bg, title, subtitle]);

      const spacing = 220;
      const startX = -((cards.length - 1) * spacing) / 2;
      cards.forEach((card, index) => {
        const x = startX + index * spacing;
        const targetName = this.getDungeonCardTypeName(card.typeId);
        const owned = getDungeonCardStackCount(this.dungeon.state.cardState, card);
        const presentation = getDungeonCardPresentation(card, targetName, owned);
        const color = presentation.color;
        const btn = this.add.rectangle(x, -4, 200, 226, 0x16344a, 0.98).setStrokeStyle(2, Phaser.Display.Color.HexStringToColor(color).color).setInteractive({ useHandCursor: true });
        const accent = this.add.rectangle(x, -111, 196, 6, Phaser.Display.Color.HexStringToColor(color).color, 0.9);
        const icon = this.add.text(x, -78, presentation.icon, { fontSize: '28px', color }).setOrigin(0.5);
        const heading = this.add.text(x, -38, `${presentation.rarity}\n${presentation.title}`, { fontFamily: 'Orbitron', fontSize: '12px', color: '#ffffff', align: 'center', wordWrap: { width: 188 } }).setOrigin(0.5);
        const target = this.add.text(x, 18, targetName, { fontFamily: 'Orbitron', fontSize: '14px', color, align: 'center' }).setOrigin(0.5);
        const desc = this.add.text(x, 68, presentation.description, { fontFamily: 'Orbitron', fontSize: '9px', color: PALETTE.text, align: 'center', wordWrap: { width: 180 } }).setOrigin(0.5);
        const stack = this.add.text(x, 101, presentation.stackLabel, { fontFamily: 'Orbitron', fontSize: '9px', color: presentation.unique ? '#ffd84d' : PALETTE.textMuted }).setOrigin(0.5);
        btn.on('pointerdown', () => {
          c.destroy(true);
          resolve(card);
        });
        btn.on('pointerover', () => btn.setFillStyle(0x1f4360, 1));
        btn.on('pointerout', () => btn.setFillStyle(0x16344a, 0.98));
        c.add([btn, accent, icon, heading, target, desc, stack]);
      });

      const cost = getDungeonCardShuffleCost(this.dungeon.state.cardState);
      const canShuffleDraft = canShuffleDungeonCards(this.dungeon.state.cardState);
      const canAfford = cost !== null && getDiamonds(this) >= cost;
      const canShuffle = canShuffleDraft && canAfford;
      const shuffleLabel = !canShuffleDraft || cost === null
        ? 'SHUFFLES USED'
        : canAfford
          ? `SHUFFLE DECK (${cost} ◆)`
          : `NEED ${cost} ◆`;
      const shuffle = this.add.text(0, 138, shuffleLabel, {
        fontFamily: 'Orbitron', fontSize: '11px', color: canShuffle ? '#071018' : '#8ea1b2',
        backgroundColor: canShuffle ? '#f4b860' : '#243845', padding: { left: 14, right: 14, top: 7, bottom: 7 }
      }).setOrigin(0.5);
      if (canShuffle) {
        shuffle.setInteractive({ useHandCursor: true });
        shuffle.on('pointerdown', () => {
          c.destroy(true);
          resolve('shuffle');
        });
      }
      const wallet = this.add.text(0, 164, `DIAMONDS ${formatCompact(getDiamonds(this))}  •  PICK ONE CARD`, {
        fontFamily: 'Orbitron', fontSize: '9px', color: PALETTE.textMuted
      }).setOrigin(0.5);
      c.add([shuffle, wallet]);
    });
  }

private async showDiceCardPicker(cards: DiceCard[], cancelable = false): Promise<DiceCard | null> {
    this.diceCardPickerOpen = true;
    return await new Promise<DiceCard | null>((resolve) => {
      const c = this.add.container(this.scale.width / 2, this.scale.height / 2).setDepth(500);
      const blocker = this.add.rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 0.45).setInteractive();
      const bg = this.add.rectangle(0, 0, 560, 250, 0x071018, 0.96).setStrokeStyle(2, 0xc28f4a);
      const title = this.add.text(0, -95, 'Choose a Dice Card', { fontFamily: 'Orbitron', fontSize: '20px', color: '#ffe8c6' }).setOrigin(0.5);
      c.add([blocker, bg, title]);
      let settled = false;
      let cancel: (() => void) | null = null;
      const finish = (card: DiceCard | null) => {
        if (settled) return;
        settled = true;
        this.diceCardPickerOpen = false;
        if (this.multiplayerDiceCardPickerCancel === cancel) this.multiplayerDiceCardPickerCancel = null;
        if (c.active) c.destroy(true);
        resolve(card);
      };
      if (cancelable) {
        cancel = () => finish(null);
        this.multiplayerDiceCardPickerCancel = cancel;
      }
      cards.forEach((card, idx) => {
        const x = -170 + idx * 170;
        const info = getDiceCardInfo(card.key, (typeId) => this.definitions.get(typeId)?.title);
        const btn = this.add.rectangle(x, 10, 150, 130, 0x16344a, 0.95).setStrokeStyle(2, 0xf0c36a).setInteractive({ useHandCursor: true });
        const iconText = this.add.text(x, -34, info.icon, { fontSize: '30px', color: info.color ?? '#ffffff' }).setOrigin(0.5);
        const tx = this.add.text(x, 26, `${card.rarity}\n${card.title}`, { fontFamily: 'Orbitron', fontSize: '13px', color: '#ffffff', align: 'center', wordWrap: { width: 138 } }).setOrigin(0.5);
        btn.on('pointerdown', () => finish(card));
        c.add([btn, iconText, tx]);
      });
    });
  }

private cancelMultiplayerDiceCardPicker() {
    const cancel = this.multiplayerDiceCardPickerCancel;
    this.multiplayerDiceCardPickerCancel = null;
    this.multiplayerDiceCardDraftGeneration += 1;
    this.multiplayerDiceCardDraftOpen = false;
    cancel?.();
  }

private applyMultiplayerDiceCardState(
    cards: Partial<Record<'player' | 'enemy', DiceCard[]>> | undefined,
    offer: DiceCard[] | undefined,
    turn: number | undefined,
    picksUsed: number | undefined,
    selfReady = false
  ): void {
    if (!this.isMultiplayerMatch) return;
    this.cancelMultiplayerDiceCardPicker();
    this.diceCardPicksUsed = Math.max(0, Math.floor(picksUsed ?? this.diceCardPicksUsed));
    this.activeDiceCardKeys.clear();
    this.activeDiceCards = [];
    this.activeDiceCardKeysByOwner.player.clear();
    this.activeDiceCardKeysByOwner.enemy.clear();
    if (cards) this.resetDiceCardRuntimeEffects();
    (['player', 'enemy'] as const).forEach((owner) => {
      const ownerCards = cards?.[owner] ?? [];
      ownerCards.forEach((card) => {
        this.activeDiceCardKeys.add(card.key);
        this.activeDiceCardKeysByOwner[owner].add(card.key);
        if (cards) this.applyDiceCardRuntimeEffects(card, owner);
        if (owner === 'player' && !this.activeDiceCards.some((active) => active.key === card.key)) {
          this.activeDiceCards.push(card);
        }
      });
    });
    if (!offer || offer.length === 0) {
      this.multiplayerDiceCardKey = null;
      this.multiplayerDiceCardOfferSignature = '';
      this.multiplayerDiceCardDraftOpen = false;
      this.renderDiceCardInfoPanel();
      return;
    }
    const signature = `${turn ?? 0}:${offer.map((card) => card.key).join('|')}`;
    if (signature !== this.multiplayerDiceCardOfferSignature) {
      this.multiplayerDiceCardOfferSignature = signature;
      this.multiplayerDiceCardKey = null;
    }
    this.renderDiceCardInfoPanel();
    if (selfReady) return;
    if (this.multiplayerDiceCardKey || this.multiplayerDiceCardDraftOpen) return;
    const generation = ++this.multiplayerDiceCardDraftGeneration;
    this.multiplayerDiceCardDraftOpen = true;
    void this.showDiceCardPicker(offer, true).then((card) => {
      if (generation !== this.multiplayerDiceCardDraftGeneration) return;
      this.multiplayerDiceCardDraftOpen = false;
      if (!this.sys.isActive() || !this.isMultiplayerMatch) return;
      if (!card) return;
      this.multiplayerDiceCardKey = card.key;
      this.applyDiceCard(card, 'player', false);
      this.renderDiceCardInfoPanel();
      this.battleHud?.log(`Dice Card chosen: ${card.rarity} ${card.title}.`);
    });
  }

private resetDiceCardRuntimeEffects() {
    this.oddInvestmentByOwner = { player: { damage: 0, reduction: 0 }, enemy: { damage: 0, reduction: 0 } };
    this.evenInvestmentByOwner = { player: { damage: 0, reduction: 0 }, enemy: { damage: 0, reduction: 0 } };
    this.fireSupportByOwner = { player: 0, enemy: 0 };
    this.vanguardReductionByOwner = { player: 0, enemy: 0 };
    this.centrelineDamageByOwner = { player: 0, enemy: 0 };
    this.straightFaceRateByOwner = { player: 0, enemy: 0 };
    this.royalObedienceRateByOwner = { player: 0, enemy: 0 };
    this.crowdAttackByOwner = { player: { damage: 0, reduction: 0 }, enemy: { damage: 0, reduction: 0 } };
    this.diceTypeUpgradeBonus.clear();
    this.spotlightByInstance.clear();
    this.giantHunterRateByOwner = { player: 0, enemy: 0 };
    this.fountainHealRateByOwner = { player: 0, enemy: 0 };
    this.manaPotionGainByOwner = { player: 0, enemy: 0 };
  }

private applyDiceCardRuntimeEffects(card: DiceCard, owner: 'player' | 'enemy') {
    const effect = getDiceCardRuntimeContribution(card);
    this.fountainHealRateByOwner[owner] += effect.fountainHealRate;
    this.manaPotionGainByOwner[owner] += effect.manaPotionGain;
    this.giantHunterRateByOwner[owner] += effect.giantHunterRate;
    this.fireSupportByOwner[owner] += effect.fireSupportAttacks;
    this.vanguardReductionByOwner[owner] += effect.vanguardReduction;
    this.centrelineDamageByOwner[owner] += effect.centrelineDamage;
    this.straightFaceRateByOwner[owner] += effect.straightFaceRate;
    this.royalObedienceRateByOwner[owner] += effect.royalObedienceRate;
    if (effect.spotlightRate > 0) {
      this.gameState.dice.filter((d) => d.ownerId === owner).forEach((d) => {
        this.spotlightByInstance.set(d.instanceId, { mult: 1 + effect.spotlightRate, reduction: effect.spotlightRate });
      });
    }
    if (card.kind === 'Type Upgrade' && card.typeId) {
      const key = `${owner}:${card.typeId}`;
      this.diceTypeUpgradeBonus.set(key, (this.diceTypeUpgradeBonus.get(key) ?? 0) + effect.typeUpgradeRate);
    }
    if (effect.oddInvestmentDamage > 0 || effect.oddInvestmentReduction > 0) {
      this.oddInvestmentByOwner[owner] = {
        damage: this.oddInvestmentByOwner[owner].damage + effect.oddInvestmentDamage,
        reduction: this.oddInvestmentByOwner[owner].reduction + effect.oddInvestmentReduction
      };
    }
    if (effect.evenInvestmentDamage > 0 || effect.evenInvestmentReduction > 0) {
      this.evenInvestmentByOwner[owner] = {
        damage: this.evenInvestmentByOwner[owner].damage + effect.evenInvestmentDamage,
        reduction: this.evenInvestmentByOwner[owner].reduction + effect.evenInvestmentReduction
      };
    }
    if (effect.crowdAttackDamage > 0 || effect.crowdAttackReduction > 0) {
      this.crowdAttackByOwner[owner] = {
        damage: this.crowdAttackByOwner[owner].damage + effect.crowdAttackDamage,
        reduction: this.crowdAttackByOwner[owner].reduction + effect.crowdAttackReduction
      };
    }
    return effect;
  }

private syncActiveManaCaps(die: DiceInstanceState) {
    const stored = this.activeManaByInstance.get(die.instanceId);
    if (!stored) return;
    const slots = this.getActiveManaSlots(die);
    const capped = clampActiveManaToSlots(slots, stored);
    if ([...capped].some(([key, value]) => stored.get(key) !== value)) {
      this.activeManaByInstance.set(die.instanceId, capped);
    }
    if (slots.length > 0) {
      const aggregate = resolveActiveManaAggregate(slots, capped);
      if (this.manaByInstance.get(die.instanceId) !== aggregate) {
        this.manaByInstance.set(die.instanceId, aggregate);
      }
    }
}

private applyDiceCard(card: DiceCard, owner: 'player' | 'enemy', render = true) {
    this.activeDiceCardKeys.add(card.key);
    this.activeDiceCardKeysByOwner[owner].add(card.key);
    if (owner === 'player' && !this.activeDiceCards.some((active) => active.key === card.key)) this.activeDiceCards.push(card);
    const effect = this.applyDiceCardRuntimeEffects(card, owner);
    if (card.kind === 'Type Upgrade' && card.typeId) {
      const bonusRate = effect.typeUpgradeRate;
      if (owner === 'player' && isDiceCardGamemode(this.activeRandomModifier)) {
        const ownedKeys = this.activeDiceCardKeysByOwner.player;
        const hasAllRarities = (['Bronze', 'Silver', 'Gold'] as const).every((rarity) => ownedKeys.has(`${card.typeId} Upgrade:${rarity}`));
        if (hasAllRarities) AchievementStore.unlock(this, 'stacked_up');
      }
      this.gameState = {
        ...this.gameState,
        dice: this.gameState.dice.map((d) => {
          if (d.ownerId !== owner || d.typeId !== card.typeId) return d;
          const boostedMax = Math.max(1, Math.floor(d.maxHealth * (1 + bonusRate)));
          const maxDelta = Math.max(0, boostedMax - d.maxHealth);
          return { ...d, maxHealth: boostedMax, currentHealth: Math.min(boostedMax, Math.max(1, d.currentHealth + maxDelta)) };
        })
      };
    }
    if (card.kind === 'Straight Face') {
      this.applyBelowLegendaryMaxHealthBonus(owner, effect.straightFaceRate);
    }
    this.gameState.dice.filter((die) => die.ownerId === owner).forEach((die) => this.syncActiveManaCaps(die));
    if (render) this.renderDiceCardInfoPanel();
  }

private applyBelowLegendaryMaxHealthBonus(owner: 'player' | 'enemy', rate: number) {
    if (rate <= 0) return;
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => {
        if (die.ownerId !== owner) return die;
        const definition = this.getDefinitionForInstance(die);
        if (!definition || (DICE_RARITY_RANK[definition.rarity] ?? 0) >= DICE_RARITY_RANK.Legendary) return die;
        const boostedMax = Math.max(1, Math.floor(die.maxHealth * (1 + rate)));
        const maxDelta = Math.max(0, boostedMax - die.maxHealth);
        return { ...die, maxHealth: boostedMax, currentHealth: Math.min(boostedMax, die.currentHealth + maxDelta) };
      })
    };
  }

private expireUntimedShields() {
    this.shieldHpByInstance.forEach((_shieldHp, instanceId) => {
      if (!this.shieldDurationTurnsByInstance.has(instanceId)) this.shieldHpByInstance.delete(instanceId);
    });
    this.shieldDurationTurnsByInstance.forEach((_turns, instanceId) => {
      if (!this.shieldHpByInstance.has(instanceId)) this.shieldDurationTurnsByInstance.delete(instanceId);
    });
    this.shieldDamageTextByInstance.clear();
  }

private applyTauntEffects() {
    const boardDice = this.gameState.dice.filter((die) => die.zone === 'board' && !die.isDestroyed && die.gridPosition);
    this.battleStatuses.applyTauntEffects(boardDice, (shield) => {
      const definition = this.getConditionedDefinitionForInstance(shield);
      if (!definition) return [];
      const taunt = getCombatStartTauntEffect(definition, this.instanceClassLevels.get(shield.instanceId) ?? 1);
      if (!taunt) return [];
      return boardDice
        .filter((foe) => foe.ownerId !== shield.ownerId && this.getDistanceWithBoardSides(shield, foe) <= taunt.range)
        .map((target) => ({ target, duration: taunt.duration }));
    });
  }

private unlockChainedDie(instanceId: string) {
    const sourceId = this.chainedByInstance.get(instanceId);
    this.chainedByInstance.delete(instanceId);
    this.lockTurnsByInstance.delete(instanceId);
    this.retainedLockedDice.delete(instanceId);
    const unlockEffect = this.lockUnlockEffectByInstance.get(instanceId);
    this.lockUnlockEffectByInstance.delete(instanceId);
    if (!unlockEffect) return;
    const target = this.gameState.dice.find((die) => die.instanceId === instanceId && !die.isDestroyed);
    if (!target) return;
    const source = this.gameState.dice.find((die) => die.instanceId === sourceId) ?? target;
    this.applyStatusApplications([{
      source,
      target,
      effect: unlockEffect.effect,
      duration: unlockEffect.duration,
      delta: unlockEffect.delta
    }]);
    this.battleHud?.log(`🔓 ${this.getCombatDieName(target)} breaks free of its chains!`);
  }

private applyPendingHandDisorientation() {
    if (this.pendingHandDisorientation.length === 0) return;
    const pending = this.pendingHandDisorientation.shift();
    if (!pending) return;
    const source = this.gameState.dice.find((die) => die.instanceId === pending.sourceInstanceId);
    const opposingOwner = source?.ownerId === 'player' ? 'enemy' : 'player';
    const candidates = getAvailableHandDice(this.gameState, opposingOwner);
    if (candidates.length === 0) return;
    const target = candidates[secureRandomBetween(0, candidates.length - 1)];
    if (!target) return;
    if (this.battleStatuses.applyDisorientation(target.instanceId, pending.turns)) {
      this.writeStatusApplicationFeedback(source, target, 'disorientation', pending.turns);
    }
  }

private autoPlaceDisorientedDice(ownerId: 'player' | 'enemy') {
    const handDice = getAvailableHandDice(this.gameState, ownerId)
      .filter((die) => this.statusEffects.getDisorientationTurns(die.instanceId) > 0);
    if (handDice.length === 0) return;
    const usedCells = this.collectOccupiedCells(ownerId);
    handDice.forEach((die) => {
      const definition = this.getDefinitionForInstance(die) ?? this.definitions.get(die.typeId);
      const footprint = this.getFootprintForDefinition(definition);
      const position = this.findRandomFootprintPosition(
        footprint,
        usedCells,
        () => secureRandomBetween(0, GRID_SIZE - footprint)
      );
      if (!position) return;
      this.markFootprint(position.row, position.col, footprint, usedCells);
      this.gameState = placeDieOnBoard(this.gameState, die.instanceId, position.row, position.col);
      this.battleStatuses.consumeDisorientationTurn(die.instanceId);
      if (ownerId === 'player') {
        const container = this.handDice.get(die.instanceId);
        container?.destroy();
        this.handDice.delete(die.instanceId);
      }
      this.battleHud?.log(`😵 ${this.getCombatDieName(die)} places itself at [${position.row}, ${position.col}] while disoriented!`);
    });
    if (ownerId === 'player') {
      this.renderDice();
      this.reflowHandPositions();
      this.updateCombatButtonState();
    }
  }

private isFootprintGridLocked(ownerId: 'player' | 'enemy', row: number, col: number, footprint: number): boolean {
    const locks = this.gridLockTurnsByOwner[ownerId];
    for (let rowOffset = 0; rowOffset < footprint; rowOffset++) {
      for (let colOffset = 0; colOffset < footprint; colOffset++) {
        if ((locks.get(`${row + rowOffset},${col + colOffset}`) ?? 0) > 0) return true;
      }
    }
    return false;
  }

private restoreDurationLockedDice() {
    if (this.retainedLockPositions.size === 0) {
      this.retainedLockedDice.clear();
      return;
    }
    this.retainedLockedDice = new Set(this.retainedLockPositions.keys());
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => {
        const position = this.retainedLockPositions.get(die.instanceId);
        if (!position || die.isDestroyed) return die;
        return {
          ...die,
          zone: 'board' as const,
          gridPosition: position,
          attacksRemaining: 0,
          hasFinishedAttacking: true
        };
      })
    };
    this.writeRetainedChainFeedback();
    this.retainedLockPositions.clear();
  }

private writeRetainedChainFeedback() {
    const retained = this.gameState.dice
      .filter((die) => !die.isDestroyed && this.retainedLockedDice.has(die.instanceId) && die.gridPosition)
      .sort((left, right) => (left.gridPosition?.row ?? 0) - (right.gridPosition?.row ?? 0)
        || (left.gridPosition?.col ?? 0) - (right.gridPosition?.col ?? 0));
    (['player', 'enemy'] as const).forEach((ownerId) => {
      const dice = retained.filter((die) => die.ownerId === ownerId);
      if (dice.length === 0) return;
      const ownerLabel = ownerId === 'player' ? 'Your' : 'Enemy';
      if (dice.length === 1) {
        const die = dice[0]!;
        this.battleHud?.log(`${ownerLabel} ${this.getCombatDieName(die)} is chained in position ${die.gridPosition!.col + 1}, ${die.gridPosition!.row + 1} and cannot return to hand!`);
        return;
      }
      const entries = dice.map((die) => `${this.getCombatDieName(die)} (position: ${die.gridPosition!.col + 1}, ${die.gridPosition!.row + 1})`);
      this.battleHud?.log(`${ownerLabel} ${entries.slice(0, -1).join(', ')} and ${entries[entries.length - 1]} are chained and cannot return to hand!`);
    });
  }

private getHandPlacedDiceCount(): number {
    return getBoardDice(this.gameState, 'player')
      .filter((die) => !this.retainedLockedDice.has(die.instanceId)).length;
  }

private hasPlaceableHandDice(): boolean {
    const usedCells = this.collectOccupiedCells('player');
    return this.currentHandOrder.some((instanceId) => {
      const die = this.gameState.dice.find((candidate) =>
        candidate.ownerId === 'player'
        && candidate.instanceId === instanceId
        && candidate.zone === 'hand'
        && !candidate.isDestroyed
      );
      if (!die) return false;
      const footprint = this.getFootprintForDie(die);
      for (let row = 0; row <= GRID_SIZE - footprint; row++) {
        for (let col = 0; col <= GRID_SIZE - footprint; col++) {
          if (this.canPlaceFootprint(row, col, footprint, usedCells)) return true;
        }
      }
      return false;
    });
  }

private getActiveLockSource(die: DiceInstanceState): DiceInstanceState | undefined {
    const sourceId = this.chainedByInstance.get(die.instanceId);
    if (!sourceId) return undefined;
    return this.gameState.dice.find((source) =>
      source.instanceId === sourceId
      && (source.zone === 'board' && !source.isDestroyed || this.persistentLockSourceIds.has(source.instanceId)));
  }

private getNextCombatAttacker(owners: Array<'player' | 'enemy'>): DiceInstanceState | undefined {
    const ownerOrder = new Map(owners.map((owner, index) => [owner, index]));
    let candidates = this.gameState.dice
      .filter((die) => die.zone === 'board' && !die.isDestroyed && !this.healingWaitByInstance.has(die.instanceId) && !die.hasFinishedAttacking && die.attacksRemaining > 0 && die.gridPosition);
    if (candidates.length === 0 && this.healingWaitByInstance.size > 0) {
      this.healingWaitByInstance.forEach((instanceId) => this.healingRetryReadyByInstance.add(instanceId));
      this.healingWaitByInstance.clear();
      candidates = this.gameState.dice
        .filter((die) => die.zone === 'board' && !die.isDestroyed && !die.hasFinishedAttacking && die.attacksRemaining > 0 && die.gridPosition);
    }
    if (candidates.length === 0) return undefined;

    const unchained = candidates.filter((die) => !this.getActiveLockSource(die));
    const orderedCandidates = unchained.length > 0 ? unchained : candidates;
    return orderedCandidates.sort((a, b) => {
      const aDeferred = this.getActiveLockSource(a) ? 1 : 0;
      const bDeferred = this.getActiveLockSource(b) ? 1 : 0;
      return aDeferred - bDeferred
        || (ownerOrder.get(a.ownerId) ?? 0) - (ownerOrder.get(b.ownerId) ?? 0)
        || b.gridPosition!.row - a.gridPosition!.row
        || b.gridPosition!.col - a.gridPosition!.col
        || a.instanceId.localeCompare(b.instanceId);
    })[0];
  }

private getTypeUpgradeMultiplier(attacker: DiceInstanceState): number {
    const bonusRate = this.diceTypeUpgradeBonus.get(`${attacker.ownerId}:${attacker.typeId}`) ?? 0;
    return 1 + Math.max(0, bonusRate);
  }

private getSpotlightScale(die: DiceInstanceState): number {
    const data = this.spotlightByInstance.get(die.instanceId);
    if (!data) return 0;
    return this.getEffectivePipForInvestment(die) === 3 ? data.reduction : 0;
  }

private getEffectivePipForInvestment(die: DiceInstanceState): number {
    return die.ownerId === 'player' ? (this.dicePips.get(die.instanceId) ?? 1) : (this.enemyDicePips.get(die.instanceId) ?? 1);
  }

private getInvestmentDamageBonus(die: DiceInstanceState): number {
    const effectivePip = this.getEffectivePipForInvestment(die);
    return effectivePip % 2 === 0 ? this.evenInvestmentByOwner[die.ownerId].damage : this.oddInvestmentByOwner[die.ownerId].damage;
  }

private getCrowdAttackDamageBonus(die: DiceInstanceState): number {
    const effectivePip = this.getEffectivePipForInvestment(die);
    if (effectivePip === 1 || effectivePip === 2) {
      return this.crowdAttackByOwner[die.ownerId].damage;
    }
    return 0;
  }

private getOffenseMultiplier(attacker: DiceInstanceState): number {
    const typeBoost = this.getTypeUpgradeMultiplier(attacker);
    return typeBoost * (1 + this.getSpotlightScale(attacker) + this.getInvestmentDamageBonus(attacker) + this.getCrowdAttackDamageBonus(attacker) + this.getCentrelineDamageBonus(attacker) + this.getRarityDamageBonus(attacker));
  }

private getRarityDamageBonus(die: DiceInstanceState): number {
    const definition = this.getDefinitionForInstance(die);
    if (!definition) return 0;
    const rank = DICE_RARITY_RANK[definition.rarity] ?? 0;
    if (rank < DICE_RARITY_RANK.Legendary) return this.straightFaceRateByOwner[die.ownerId];
    if (rank >= DICE_RARITY_RANK.Legendary) return this.royalObedienceRateByOwner[die.ownerId];
    return 0;
  }

private getCentrelineDamageBonus(die: DiceInstanceState): number {
    if (!die.gridPosition || die.gridPosition.col !== 2) return 0;
    return this.centrelineDamageByOwner[die.ownerId];
  }

private getVanguardReduction(die: DiceInstanceState): number {
    if (!die.gridPosition) return 0;
    const isFrontline = die.ownerId === 'player' ? die.gridPosition.col === 4 : die.gridPosition.col === 0;
    return isFrontline ? this.vanguardReductionByOwner[die.ownerId] : 0;
  }

private getSkillPowerMultiplier(attacker: DiceInstanceState): number {
    const multiplier = this.getOffenseMultiplier(attacker);
    if (this.activeChallenge === 'dungeon' && attacker.ownerId === 'enemy' && this.isBossDie(attacker)) {
      const eliteMultiplier = getDungeonEliteSkillMultiplier(this.dungeon.state.wave, this.dungeon.state.hard);
      const berserkMultiplier = this.dungeonDebuffBerserkInstances.has(attacker.instanceId)
        ? Math.max(eliteMultiplier, DUNGEON_DEBUFF_BERSERK_SKILL_MULTIPLIER)
        : eliteMultiplier;
      return multiplier * berserkMultiplier;
    }
    return multiplier;
  }

private getDiceCardSkillDamageMultiplier(attacker: DiceInstanceState): number {
    return this.getSkillPowerMultiplier(attacker) * this.getDungeonCardAttackMultiplier(attacker);
  }

private getSkillSupportMultiplier(source: DiceInstanceState, target: DiceInstanceState = source): number {
    return this.getCombanityDamageMultiplier(source, target) * this.getSkillPowerMultiplier(source);
  }

private getBasicAttackDamageBonus(attacker: DiceInstanceState): number {
    const storedBonus = Math.max(0, this.basicAttackDamageBonusByInstance.get(attacker.instanceId) ?? 0);
    const definition = this.getConditionedDefinitionForInstance(attacker);
    if (!definition) return storedBonus;
    const meta = getRuntimeSkillMeta(definition);
    const statusBonusRate = Math.max(0, meta.bonusDamagePerStatus ?? 0);
    if (statusBonusRate <= 0) return storedBonus;
    const statusStacks = this.getTotalStatusStackCount(attacker);
    return storedBonus + Math.floor(definition.attack * statusBonusRate * statusStacks);
  }

private getTotalStatusStackCount(die: DiceInstanceState): number {
    return this.getStatusEffects(die)
      .reduce((total, effect) => total + this.getStatusStackCount(die, effect), 0);
  }

private getGiantHunterBonus(ownerId: 'player' | 'enemy', target: DiceInstanceState, bossEffectiveness: number): number {
    const rate = this.giantHunterRateByOwner[ownerId];
    if (rate <= 0) return 0;
    const bonus = Math.max(0, Math.floor(target.maxHealth * rate));
    return this.isBossDie(target) ? Math.floor(bonus * bossEffectiveness) : bonus;
  }

private getDungeonEnemyLoadoutDebuffLines(): string[] {
    if (this.activeChallenge !== 'dungeon' || !this.dungeon.state.hard || this.dungeon.state.debuffs.length === 0) return [];
    return this.dungeon.state.debuffs.map((debuff) => describeDungeonDebuff(debuff));
  }

private getDungeonDebuffLinesForDie(die: DiceInstanceState): string[] {
    if (this.activeChallenge !== 'dungeon' || !this.dungeon.state.hard || die.ownerId !== 'enemy') return [];
    if (this.dungeon.state.debuffs.length === 0 || this.isCombanitySummonedDie(die)) return [];
    const target = this.getDungeonMajorBossIndex() === 0 && this.isBossDie(die) ? 'boss' : 'minion';
    return this.dungeon.state.debuffs
      .filter((debuff) => debuff.target === target)
      .map((debuff) => describeDungeonDebuff(debuff));
  }

private getActiveBuffSummaryForDie(die: DiceInstanceState): string[] {
    const owner = die.ownerId;
    const pct = (rate: number) => formatPercent(rate);
    const buffs: string[] = [];
    const typeBonus = this.diceTypeUpgradeBonus.get(`${owner}:${die.typeId}`) ?? 0;
    if (typeBonus > 0) {
      const typeName = this.definitions.get(die.typeId)?.title?.replace(/\s+Dice$/i, '') ?? this.formatCombatTypeName(die.typeId);
      buffs.push(`${typeName} Upgrade +${pct(typeBonus)} dmg/HP`);
    }
    const basicAttackDamage = this.basicAttackDamageBonusByInstance.get(die.instanceId) ?? 0;
    if (basicAttackDamage > 0) buffs.push(`Basic Attack +${formatCompact(basicAttackDamage)} damage`);
    const dungeonCards = this.getDungeonCardEffectsForDie(die);
    const dungeonCardCount = this.dungeon.state.cardState.cards.filter((card) => card.typeId === die.typeId).length;
    if (dungeonCards && dungeonCardCount > 0) {
      const parts: string[] = [];
      if (dungeonCards.healthBonusRate > 0) parts.push(`+${pct(dungeonCards.healthBonusRate)} max HP`);
      if (dungeonCards.attackBonusRate > 0) parts.push(`+${pct(dungeonCards.attackBonusRate)} damage`);
      if (dungeonCards.rangeBonus > 0) parts.push(`+${dungeonCards.rangeBonus} range`);
      if (dungeonCards.regenRate > 0) parts.push(`${pct(dungeonCards.regenRate)} max HP end-of-combat heal`);
      if (dungeonCards.manaCharge > 0) parts.push(`+${dungeonCards.manaCharge} start mana`);
      if (dungeonCards.armorReduction > 0) parts.push(`${pct(dungeonCards.armorReduction)} DR`);
      if (dungeonCards.projectileCount > 0) parts.push(`+${countNoun(dungeonCards.projectileCount, 'projectile')}`);
      if (dungeonCards.attackCount > 0) parts.push(`+${countNoun(dungeonCards.attackCount, 'attack')}`);
      if (dungeonCards.bodySides > 0) parts.push(`D${dungeonCards.bodySides} body`);
      if (dungeonCards.extraRevives > 0) parts.push(`+${dungeonCards.extraRevives} immediate revive${dungeonCards.extraRevives === 1 ? '' : 's'}`);
      if (dungeonCards.ignitionRate > 0) parts.push(`${pct(dungeonCards.ignitionRate)} max HP Ignition`);
      if (dungeonCards.soulBonusMultiplier > 1) parts.push(`Soul Fest +${pct(dungeonCards.soulBonusMultiplier - 1)} soul bonus`);
      if (dungeonCards.cardOrbitCount > 0) parts.push(`${countNoun(dungeonCards.cardOrbitCount, 'orbiting card')} (${pct(dungeonCards.cardOrbitDamageRate)} damage)`);
      if (dungeonCards.acidRainTurns > 0) parts.push(`${dungeonCards.acidRainTurns}-turn Acid Rain`);
      if (dungeonCards.dazzlingRainTurns > 0) parts.push(`${dungeonCards.dazzlingRainTurns}-turn Dazzling Rain`);
      if (dungeonCards.transformDurationBonus > 0) parts.push(`+${countNoun(dungeonCards.transformDurationBonus, 'transform turn')}`);
      if (dungeonCards.rampageSplashRate > 0) parts.push(`${pct(dungeonCards.rampageSplashRate)} Rampage splash`);
      const overlayLabels = new Set<string>();
      dungeonCards.skillOverlays.forEach((overlay) => {
        const modifiers = overlay.modifiers;
        if (overlay.effect === 'meteor-strike' && typeof modifiers?.meteorCount === 'number') {
          overlayLabels.add(`${Math.max(1, Math.floor(modifiers.meteorCount))}× Meteor Strike`);
        } else if (overlay.effect === 'radiant-rally' && typeof modifiers?.grantAttacksToAlly === 'number') {
          overlayLabels.add(`Radiant Rally +${Math.max(0, Math.floor(modifiers.grantAttacksToAlly))} random ally attack`);
        } else if (overlay.effect === 'chain-spark' && modifiers?.chainTargets === -1) {
          overlayLabels.add('Chain Spark uncapped');
        } else if (overlay.effect === 'quick-charge' && typeof overlay.modifierDelta?.allyManaGain === 'number') {
          overlayLabels.add(`+${Math.max(0, Math.floor(overlay.modifierDelta.allyManaGain))} Battery ally mana`);
        } else if (overlay.effect === 'gale-tempo' && typeof modifiers?.projectileCountIncrease === 'number') {
          overlayLabels.add(`Gale Tempo +${Math.max(1, Math.floor(modifiers.projectileCountIncrease))} projectiles`);
        } else if (overlay.effect === 'gale-tempo' && typeof overlay.modifierDelta?.skillDuration === 'number') {
          overlayLabels.add(`Gale Tempo +${Math.max(0, Math.floor(overlay.modifierDelta.skillDuration))} turns`);
        } else if (overlay.effect === 'chill-lock' && modifiers?.hitsAllFoes === true) {
          overlayLabels.add('Chill Lock hits all foes');
        } else if (overlay.effect === 'backline-breach' && modifiers?.infiltrationFirstHitStatus === 'stun' && typeof modifiers.stunDuration === 'number') {
          overlayLabels.add(`Infiltrator stun ${countNoun(Math.max(1, Math.floor(modifiers.stunDuration)), 'turn')}`);
        } else if (overlay.effect === 'loose-defence' && typeof modifiers?.maxStacks === 'number') {
          overlayLabels.add(`Fracture up to ${Math.max(1, Math.floor(modifiers.maxStacks))} stacks`);
        } else if (overlay.effect === 'temporal-acceleration' && typeof modifiers?.pipMatchAllyAttackDelta === 'number') {
          overlayLabels.add(`Temporal Acceleration +${Math.max(0, Math.floor(modifiers.pipMatchAllyAttackDelta))} attack`);
        } else if (overlay.effect === 'temporal-dilation' && typeof modifiers?.pipMatchFoeAttackDelta === 'number') {
          overlayLabels.add(`Temporal Dilation ${Math.min(0, Math.floor(modifiers.pipMatchFoeAttackDelta))} attack`);
        } else if (overlay.effect === 'growth' && typeof modifiers?.growthDelta === 'number') {
          overlayLabels.add(`+${Math.max(1, Math.floor(modifiers.growthDelta))} growth`);
        } else if (overlay.effect === 'zombie-pandemic' && typeof modifiers?.plaguedDieHealth === 'number') {
          overlayLabels.add(`${pct(modifiers.plaguedDieHealth)} Zombie spawn HP`);
        } else if (overlay.effect === 'reaper-mana' && typeof overlay.manaNeededCap === 'number') {
          overlayLabels.add(`Reaper's Touch -${Math.max(0, 12 - overlay.manaNeededCap)} mana (Instakill Form)`);
        } else if (overlay.effect === 'awakening-melody' && (modifiers?.reverseLimit ?? 0) < 0) {
          overlayLabels.add('Unlimited pre-combat swaps');
        } else if (overlay.effect === 'lonely-dominion' && modifiers?.checkForAdjacentAllies === false) {
          overlayLabels.add('Solitude ignores adjacent allies');
        } else if (overlay.effect === 'solar-ignition' && typeof modifiers?.ignitionRate === 'number') {
          const turns = typeof modifiers.ignitionDuration === 'number' ? Math.max(1, Math.floor(modifiers.ignitionDuration)) : undefined;
          overlayLabels.add(`Solar attacks apply ${pct(modifiers.ignitionRate)} Ignition${turns ? ` for ${countNoun(turns, 'turn')}` : ''}`);
        } else if (overlay.effect === 'solar-heatwave' && typeof modifiers?.heatwaveRadius === 'number') {
          overlayLabels.add(`Heatwave ${modifiers.heatwaveRadius * 2 + 1}x${modifiers.heatwaveRadius * 2 + 1}`);
        }
      });
      overlayLabels.forEach((label) => parts.push(label));
      if (dungeonCards.grantedSkills.length > 0) parts.push(dungeonCards.grantedSkills.map((grant) => grant.skill.title).join(' / '));
      if (parts.length > 0) buffs.push(`Dungeon Cards ×${dungeonCardCount}: ${parts.join(' / ')}`);
    }
    const effectivePip = this.getEffectivePipForInvestment(die);
    const spotlight = this.spotlightByInstance.get(die.instanceId);
    if (spotlight && effectivePip === 3) buffs.push(`Spotlight +${pct(spotlight.reduction)} dmg & DR (3-pip)`);
    const odd = this.oddInvestmentByOwner[owner];
    if (effectivePip % 2 === 1 && (odd.damage > 0 || odd.reduction > 0)) buffs.push(`Odd Investment +${pct(odd.damage)} dmg / ${pct(odd.reduction)} DR (odd pips)`);
    const even = this.evenInvestmentByOwner[owner];
    if (effectivePip % 2 === 0 && (even.damage > 0 || even.reduction > 0)) buffs.push(`Even Investment +${pct(even.damage)} dmg / ${pct(even.reduction)} DR (even pips)`);
    const crowd = this.crowdAttackByOwner[owner];
    if ((effectivePip === 1 || effectivePip === 2) && (crowd.damage > 0 || crowd.reduction > 0)) buffs.push(`Crowd Attack +${pct(crowd.damage)} dmg / ${pct(crowd.reduction)} DR (1-2 pips)`);
    const fireSupport = this.fireSupportByOwner[owner];
    if (die.gridPosition) {
      const isBackline = owner === 'player' ? die.gridPosition.col === 0 : die.gridPosition.col === 4;
      if (isBackline && fireSupport > 0) buffs.push(`Fire Support +${countNoun(fireSupport, 'attack')} (backline)`);
      const vanguard = this.getVanguardReduction(die);
      if (vanguard > 0) buffs.push(`Vanguard ${pct(vanguard)} DR (frontline)`);
      const centreline = this.getCentrelineDamageBonus(die);
      if (centreline > 0) buffs.push(`Centreline +${pct(centreline)} dmg (centre)`);
    }
    if (this.fountainHealRateByOwner[owner] > 0) buffs.push(`Fountain of Love ${pct(this.fountainHealRateByOwner[owner])} max HP heal`);
    if (this.manaPotionGainByOwner[owner] > 0) buffs.push(`Mana Potion +${this.manaPotionGainByOwner[owner]} mana`);
    if (this.giantHunterRateByOwner[owner] > 0) buffs.push(`Giant Hunter ${pct(this.giantHunterRateByOwner[owner])} max HP`);
    if (this.randomModeActive && isCombanityGamemode(this.activeRandomModifier) && !(this.activeChallenge === 'dungeon' && owner === 'enemy')) {
      const combo = this.combanityBonusByOwner[owner];
      const drNote = combo.reduction > 0 ? ` / ${pct(combo.reduction)} DR` : '';
      buffs.push(`Combanity: ${combo.label} (${combo.multiplier}x dmg${drNote})`);
    }
    const rarity = this.getDefinitionForInstance(die)?.rarity;
    const rarityRank = rarity ? DICE_RARITY_RANK[rarity] ?? 0 : 0;
    const straightFace = this.straightFaceRateByOwner[owner];
    if (straightFace > 0 && rarityRank < DICE_RARITY_RANK.Legendary) buffs.push(`Straight Face +${pct(straightFace)} dmg & max HP (below Legendary)`);
    const royalObedience = this.royalObedienceRateByOwner[owner];
    if (royalObedience > 0 && rarityRank >= DICE_RARITY_RANK.Legendary) buffs.push(`Royal Obedience +${pct(royalObedience)} dmg (Legendary+)`);
    return buffs;
  }

private getBoardSideForDie(die: DiceInstanceState): 'player' | 'enemy' {
    return this.infiltratedBoardSideByInstance.get(die.instanceId) ?? die.ownerId;
  }

private areDiceOnSameBoardSide(first: DiceInstanceState, second: DiceInstanceState): boolean {
    return this.getBoardSideForDie(first) === this.getBoardSideForDie(second);
  }

private getDistanceWithBoardSides(
    attacker: DiceInstanceState,
    target: DiceInstanceState,
    attackerFootprint = this.getFootprintForDie(attacker),
    targetFootprint = this.getFootprintForDie(target)
  ): number {
    const attackerCells = this.getFootprintCells(attacker, attacker.gridPosition, attackerFootprint);
    const targetCells = this.getFootprintCells(target, target.gridPosition, targetFootprint);
    if (attackerCells.length === 0 || targetCells.length === 0) return Number.POSITIVE_INFINITY;
    const attackerSide = this.getBoardSideForDie(attacker);
    const targetSide = this.getBoardSideForDie(target);

    if (attackerSide === targetSide) {
      return this.getFootprintColumnDistance(attacker, target, attackerFootprint, targetFootprint);
    }

    let best = Number.POSITIVE_INFINITY;
    attackerCells.forEach((attackerCell) => {
      const attackerToFrontline = attackerSide === 'player'
        ? GRID_SIZE - attackerCell.col
        : attackerCell.col + 1;
      targetCells.forEach((targetCell) => {
        const targetFromFrontline = targetSide === 'player'
          ? GRID_SIZE - targetCell.col
          : targetCell.col + 1;
        best = Math.min(best, Math.max(0, attackerToFrontline + targetFromFrontline - 1));
      });
    });
    return best;
  }

private getAttackDistance(
    attacker: DiceInstanceState,
    target: DiceInstanceState,
    attackerFootprint = this.getFootprintForDie(attacker),
    targetFootprint = this.getFootprintForDie(target)
  ): number {
    if (!attacker.gridPosition || !target.gridPosition) return Number.POSITIVE_INFINITY;
    if (this.infiltratedBoardSideByInstance.has(attacker.instanceId)) {
      const attackerSide = this.getBoardSideForDie(attacker);
      const targetSide = this.getBoardSideForDie(target);
      if (attackerSide !== targetSide) return Number.POSITIVE_INFINITY;
      return Math.max(1, this.getFootprintChebyshevDistance(attacker, target, attackerFootprint, targetFootprint));
    }
    return this.getDistanceWithBoardSides(attacker, target, attackerFootprint, targetFootprint);
  }

private selectTargetCandidate(
    candidates: { die: DiceInstanceState & { gridPosition: { row: number; col: number } }; distance: number }[],
    mode: DiceTargetingMode
  ): DiceInstanceState | undefined {
    if (candidates.length === 0) return undefined;
    if (mode === 'Random') return securePick(candidates)!.die;
    return sortTargetCandidates(candidates.map(({ die, distance }) => ({
      die,
      distance,
      row: die.gridPosition.row,
      col: die.gridPosition.col,
      instanceId: die.instanceId,
      health: die.currentHealth
    })), mode)[0]?.die;
  }

private isBlockedByAllyChain(attacker: DiceInstanceState, target: DiceInstanceState): boolean {
    const sourceId = this.chainedByInstance.get(target.instanceId);
    if (!sourceId || sourceId === attacker.instanceId) return false;
    const source = this.gameState.dice.find((die) => die.instanceId === sourceId && die.ownerId === attacker.ownerId && !die.isDestroyed);
    return Boolean(source);
  }

  private findSkillTargetForArena(
    attacker: DiceInstanceState,
    mode: DiceTargetingMode,
    onlyTargetsAllies: boolean,
    excludeInstanceIds?: ReadonlySet<string>,
    requireDamagedAlly = false
  ): DiceInstanceState | undefined {
    const attackerDef = this.getDefinitionForInstance(attacker);
    if (!attackerDef || !attacker.gridPosition) return undefined;
    this.avoidChanceIgnoredTargetByInstance.delete(attacker.instanceId);
    const effectiveRange = this.getEffectiveAttackRange(attacker, attackerDef);
    let ignoredTargetId: string | undefined;
    const candidates = onlyTargetsAllies
      ? this.getAllySkillCandidates(attacker, excludeInstanceIds, requireDamagedAlly)
      : this.gameState.dice
        .filter((die): die is DiceInstanceState & { gridPosition: { row: number; col: number } } =>
          die.ownerId !== attacker.ownerId
          && die.zone === 'board'
          && !die.isDestroyed
          && !excludeInstanceIds?.has(die.instanceId)
          && Boolean(die.gridPosition))
        .map((die) => ({ die, distance: this.getAttackDistance(attacker, die) }))
        .filter(({ die, distance }) => {
          if (distance > Math.max(1, effectiveRange)) return false;
          const targetDefinition = this.getDefinitionForInstance(die);
          const avoidSkill = targetDefinition
            ? getValidSkillDefinitions(targetDefinition).find((skill) => {
              const chance = skill.modifiers?.avoidAttackChance;
              return typeof chance === 'number' && Number.isFinite(chance) && chance > 0;
            })
            : undefined;
          if (!targetDefinition || !avoidSkill) return true;
          const avoidMeta = getRuntimeSkillMeta({ ...targetDefinition, skills: [avoidSkill] });
          const avoidChance = Phaser.Math.Clamp(avoidMeta.avoidAttackChance ?? 0, 0, 1);
          const avoidRange = Math.max(1, Number.isFinite(targetDefinition.range) ? targetDefinition.range : effectiveRange);
          if (distance <= avoidRange && avoidChance > 0 && secureChance(avoidChance)) {
            ignoredTargetId ??= die.instanceId;
            return false;
          }
          return true;
        });
    const selected = this.selectTargetCandidate(candidates, mode);
    if (!selected && ignoredTargetId) this.avoidChanceIgnoredTargetByInstance.set(attacker.instanceId, ignoredTargetId);
    return selected;
  }

  private getAllySkillCandidates(
    attacker: DiceInstanceState,
    excludeInstanceIds: ReadonlySet<string> | undefined,
    requireDamagedAlly: boolean
  ): Array<{ die: DiceInstanceState & { gridPosition: { row: number; col: number } }; distance: number }> {
    const attackerDef = this.getDefinitionForInstance(attacker);
    if (!attackerDef || !attacker.gridPosition) return [];
    const effectiveRange = Math.max(1, this.getEffectiveAttackRange(attacker, attackerDef));
    return this.gameState.dice
      .filter((die): die is DiceInstanceState & { gridPosition: { row: number; col: number } } =>
        die.ownerId === attacker.ownerId
        && die.zone === 'board'
        && !die.isDestroyed
        && !excludeInstanceIds?.has(die.instanceId)
        && Boolean(die.gridPosition)
        && (!requireDamagedAlly || die.currentHealth < die.maxHealth))
      .map((die) => ({ die, distance: this.getAllyHealingDistance(attacker, die) }))
      .filter(({ distance }) => distance <= effectiveRange);
  }

private findActiveHealTargetForArena(attacker: DiceInstanceState, mode: DiceTargetingMode): DiceInstanceState | undefined {
    const candidates = this.getAllySkillCandidates(attacker, undefined, true);
    if (candidates.length === 0) return undefined;
    const allyCandidates = candidates.filter(({ die }) => die.instanceId !== attacker.instanceId);
    return this.selectTargetCandidate(allyCandidates.length > 0 ? allyCandidates : candidates, mode);
  }

private getActiveTargetForSlot(attacker: DiceInstanceState, meta: ReturnType<typeof getRuntimeSkillMeta>, forcedTarget?: DiceInstanceState): DiceInstanceState | undefined {
    const mode = meta.activeSkillTargeting ?? meta.skillTargeting ?? meta.targetingMode ?? 'Nearest';
    if (meta.skillHealing !== undefined) return this.findActiveHealTargetForArena(attacker, mode);
    if (meta.activeOnlyTargetsAllies && isBubbleSkill(meta)) {
      return this.bubbleSkills.selectActiveTarget(attacker, meta, mode);
    }
    if (meta.activeOnlyTargetsAllies) return this.findSkillTargetForArena(attacker, mode, true);
    const selected = this.findSkillTargetForArena(attacker, mode, false);
    return forcedTarget && this.isWithinActiveSkillReach(attacker, forcedTarget) ? forcedTarget : selected;
  }

private isWithinActiveSkillReach(attacker: DiceInstanceState, target: DiceInstanceState): boolean {
    const attackerDef = this.getDefinitionForInstance(attacker);
    if (!attackerDef) return false;
    const effectiveRange = this.getEffectiveAttackRange(attacker, attackerDef);
    return this.getAttackDistance(attacker, target) <= Math.max(1, effectiveRange);
  }

  private activeSkillRequiresTarget(meta: ReturnType<typeof getRuntimeSkillMeta>): boolean {
    if (meta.canFireWithNoTargets) return false;
    if ((meta.rapidFireCount ?? 0) > 0) return true;
    if (meta.skillHealing !== undefined || meta.activeOnlyTargetsAllies || isPierceSkill(meta) || meta.instakill) return true;
    if (isSplashSkill(meta) || isChainSkill(meta) || isHeatwaveSkill(meta)) return true;
    return meta.skillDamage !== undefined
      || meta.skillDamageRate !== undefined
      || meta.skillDamageRatesByPip !== undefined
      || meta.activeStatusEffect !== undefined
      || (meta.poisonDamage !== undefined && meta.activeStatusEffect === 'poison')
      || (meta.armorShredRate !== undefined && meta.activeDurationTurns !== undefined)
      || (meta.activeAttackDelta !== undefined && meta.activeDurationTurns !== undefined);
  }

private findAttackTargetForArena(attacker: DiceInstanceState): DiceInstanceState | undefined {
    const attackerDef = this.getDefinitionForInstance(attacker);
    if (!attackerDef || !attacker.gridPosition) return undefined;
    const meta = getRuntimeSkillMeta(attackerDef);
    const mode = meta.skillTargeting ?? meta.targetingMode ?? 'Nearest';
    return this.findSkillTargetForArena(attacker, mode, false);
  }

private findNearestFoeIgnoringRange(attacker: DiceInstanceState): DiceInstanceState | undefined {
    const enemyOwner = attacker.ownerId === 'player' ? 'enemy' : 'player';
    if (!attacker.gridPosition) return undefined;
    return sortTargetCandidates(
      this.gameState.dice
        .filter((die): die is DiceInstanceState & { gridPosition: { row: number; col: number } } =>
          die.ownerId === enemyOwner && die.zone === 'board' && !die.isDestroyed && Boolean(die.gridPosition))
        .map((die) => ({
          die,
          distance: this.getDistanceWithBoardSides(attacker, die),
          row: die.gridPosition.row,
          col: die.gridPosition.col,
          instanceId: die.instanceId,
          health: die.currentHealth
        })),
      'Nearest'
    )[0]?.die;
  }

private moveDieBesideTarget(die: DiceInstanceState, target: DiceInstanceState) {
    if (!target.gridPosition) return;
    const targetBoardSide = this.getBoardSideForDie(target);
    const usedCells = this.collectOccupiedCellsOnBoardSide(targetBoardSide, die.instanceId);
    const footprint = this.getFootprintForDie(die);
    const candidates: { row: number; col: number; distance: number; rowOffset: number; colOffset: number }[] = [];
    for (let row = 0; row <= GRID_SIZE - footprint; row++) {
      for (let col = 0; col <= GRID_SIZE - footprint; col++) {
        if (!this.canPlaceFootprint(row, col, footprint, usedCells)) continue;
        const offset = this.getClosestFootprintOffsets({ ...die, gridPosition: { row, col } }, target);
        candidates.push({
          row,
          col,
          distance: offset.distance,
          rowOffset: Math.abs(offset.rowOffset),
          colOffset: Math.abs(offset.colOffset)
        });
      }
    }
    const best = candidates.sort((a, b) => a.distance - b.distance || a.rowOffset - b.rowOffset || a.colOffset - b.colOffset || a.row - b.row || a.col - b.col)[0];
    if (!best) return;
    this.gameState = placeDieOnBoard(this.gameState, die.instanceId, best.row, best.col);
    if (targetBoardSide === die.ownerId) this.infiltratedBoardSideByInstance.delete(die.instanceId);
    else this.infiltratedBoardSideByInstance.set(die.instanceId, targetBoardSide);
  }

private resolveTauntForcedTarget(attacker: DiceInstanceState): DiceInstanceState | undefined {
    const taunt = this.statusEffects.getTaunt(attacker.instanceId);
    if (!taunt) return undefined;
    const shield = this.gameState.dice.find((d) => d.instanceId === taunt.sourceId && d.zone === 'board' && !d.isDestroyed && d.gridPosition);
    if (!shield || !shield.gridPosition || !attacker.gridPosition) return undefined;
    const distance = this.getDistanceWithBoardSides(attacker, shield);
    const shieldDef = this.getDefinitionForInstance(shield);
    const tauntRange = shieldDef ? getRuntimeSkillMeta(shieldDef).tauntRange ?? 2 : 2;
    return distance <= tauntRange && !this.isBlockedByAllyChain(attacker, shield) ? shield : undefined;
  }

private poolAffectsDie(pool: DicePoolInstance, die: DiceInstanceState): boolean {
    if (pool.affects === 'both') return true;
    if (pool.affects === 'allies') return die.ownerId === pool.sourceOwnerId;
    return die.ownerId !== pool.sourceOwnerId;
  }

private spawnPools(
    source: DiceInstanceState,
    poolType: string | undefined,
    boardSide: 'player' | 'enemy',
    origin: { row: number; col: number },
    pattern?: Array<[number, number]>,
    duration?: number
  ): void {
    const definition = getPoolDefinition(this, poolType);
    if (!definition) return;
    const sourceDefinition = this.getDefinitionForInstance(source);
    const classLevel = this.instanceClassLevels.get(source.instanceId) ?? 1;
    const poolDamage = resolvePoolDamage(definition.damage, classLevel, sourceDefinition?.isBoss === true);
    const turns = Math.max(0, Math.floor(duration ?? definition.duration ?? 1));
    if (turns <= 0) return;
    const offsets = pattern?.length ? pattern : definition.pattern?.length ? definition.pattern : [[0, 0]] as Array<[number, number]>;
    const accent = Phaser.Display.Color.HexStringToColor(definition.accent ?? '#ff4500').color;
    for (const [rowOffset, colOffset] of offsets) {
      if (!Array.isArray([rowOffset, colOffset]) || !Number.isFinite(rowOffset) || !Number.isFinite(colOffset)) continue;
      const row = origin.row + Math.trunc(rowOffset);
      const col = origin.col + Math.trunc(colOffset);
      if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) continue;
      this.poolsByTile.set(`${boardSide}:${row},${col}`, {
        typeId: definition.typeId,
        title: definition.title,
        damage: poolDamage,
        turns,
        sourceOwnerId: source.ownerId,
        sourceTypeId: source.typeId,
        sourceInstanceId: source.instanceId,
        statusEffect: definition.statusEffect,
        statusDuration: definition.statusDuration,
        maxStacks: definition.maxStacks,
        lingerSfx: definition.lingerSfx,
        affects: definition.affects ?? 'foes',
        accent
      });
    }
  }

private async applyPoolEffectsAtCombatStart() {
    if (this.poolsByTile.size === 0) return;
    const allBoardDice = this.gameState.dice.filter((die) => die.zone === 'board' && !die.isDestroyed && die.gridPosition);
    for (const die of allBoardDice) {
      const matchingPools = this.getFootprintCellKeys(die)
        .map((tileKey) => this.poolsByTile.get(tileKey))
        .filter((candidate): candidate is DicePoolInstance => Boolean(candidate && this.poolAffectsDie(candidate, die)));
      if (matchingPools.length === 0) continue;

      const groupedPools = new Map<string, DicePoolInstance[]>();
      for (const pool of matchingPools) {
        const group = groupedPools.get(pool.typeId) ?? [];
        group.push(pool);
        groupedPools.set(pool.typeId, group);
      }

      for (const pools of groupedPools.values()) {
        const pool = pools[0];
        if (pool.lingerSfx) AudioManager.playSfx(this, pool.lingerSfx);
        const liveSource = pool.sourceInstanceId
          ? this.gameState.dice.find((candidate) => candidate.instanceId === pool.sourceInstanceId && !candidate.isDestroyed)
          : undefined;
        const sourceProxy: DiceInstanceState = liveSource ?? {
          ...die,
          instanceId: pool.sourceInstanceId ?? `pool-${pool.typeId}`,
          ownerId: pool.sourceOwnerId,
          typeId: pool.sourceTypeId
        };
        const poolMultiplier = resolveStatMultiplier(this.getCombanityDamageMultiplier(sourceProxy, die))
          * resolveStatMultiplier(this.getDiceCardSkillDamageMultiplier(sourceProxy));
        let ticks = 0;
        let totalDealt = 0;
        let totalAbsorbed = 0;
        for (const tickPool of pools) {
          const currentDie = this.gameState.dice.find((candidate) => candidate.instanceId === die.instanceId);
          const storedDamage = resolveStatValue(tickPool.damage, 0);
          if (!currentDie || currentDie.isDestroyed || storedDamage <= 0) continue;
          const finalDamage = Math.max(1, Math.floor(storedDamage * poolMultiplier));
          const poolHit = this.applyDamageWithRevive(die.instanceId, finalDamage, { source: sourceProxy, allowGlobalCrit: false });
          this.gameState = poolHit.state;
          this.showDamageText(die, poolHit.dealt, '#ff9f58');
          await this.applyDamageDefeatHooks(sourceProxy, die, poolHit.defeated || poolHit.killed);
          ticks += 1;
          totalDealt += poolHit.dealt;
          totalAbsorbed += poolHit.absorbed;
        }
        const totalHit = { dealt: totalDealt, absorbed: totalAbsorbed };
        if (ticks > 1) {
          this.battleHud?.log(`${this.getQualifiedCombatDieName(die)} takes ${ticks} ticks of ${pool.title} damage, totaling ${formatDamageFeedback(totalHit)}!`);
        } else if (ticks === 1) {
          this.battleHud?.log(`${this.getQualifiedCombatDieName(die)} takes ${formatDamageFeedback(totalHit)} from a ${pool.title} pool!`);
        }
        const currentDie = this.gameState.dice.find((candidate) => candidate.instanceId === die.instanceId);
        if (currentDie && !currentDie.isDestroyed && pool.statusEffect) {
          this.applyStatusApplications([{
            source: liveSource ?? sourceProxy,
            target: currentDie,
            effect: pool.statusEffect,
            duration: pool.statusDuration ?? 1,
            damage: pool.statusEffect === 'poison' ? Math.max(1, pool.damage) : undefined,
            delta: pool.statusEffect === 'slow' ? -1 : undefined,
            rate: pool.statusEffect === 'fracture' ? 0.1 : undefined,
            maxStacks: pool.maxStacks
          }]);
        }
        const ignitionSource = liveSource ?? sourceProxy;
        const ignitionRate = pool.typeId === 'Lava'
          ? this.getDungeonCardEffectsForDie(ignitionSource)?.ignitionRate ?? 0
          : 0;
        if (ignitionRate > 0 && currentDie && !currentDie.isDestroyed) {
          this.applyStatusApplications([{
            source: ignitionSource,
            target: currentDie,
            effect: 'ignition',
            duration: DUNGEON_IGNITION_DURATION,
            rate: ignitionRate
          }]);
        }
      }
    }
  }

private renderPools() {
    this.renderBoardPools();
  }

private playAttackSfx(attacker: DiceInstanceState) {
    const baseKey = this.getDefinitionForInstance(attacker)?.attackSfx;
    if (baseKey) {
      AudioManager.playSfx(this, baseKey);
      return;
    }
    AudioManager.playRandomSfx(this, [AUDIO_KEYS.diceAttack01, AUDIO_KEYS.diceAttack02, AUDIO_KEYS.diceAttack03]);
  }

private applyNecromancyTurnEffect() {
    const result = resolveNecromancyTurn({
      state: this.gameState,
      activeChallenge: this.activeChallenge,
      definitions: getAllDiceDefinitions(this),
      getDefinition: (die) => this.getDefinitionForInstance(die),
      getClassLevel: (instanceId) => this.instanceClassLevels.get(instanceId) ?? 1,
      applyClassProgress: (definition, classLevel) => this.applyClassProgress(definition, classLevel),
      applyDungeonCardDefinitionForOwner: (definition, ownerId, classLevel) =>
        this.applyDungeonCardDefinitionForOwner(definition, ownerId, classLevel),
      randomInt: (min, max) => Phaser.Math.Between(min, max),
      now: Date.now()
    });
    this.gameState = result.state;
    result.revivedIds.forEach((instanceId) => {
      this.releaseDefeatEvent(instanceId);
      if (isNecromancyInstance(instanceId)) this.instanceTalentIndices.set(instanceId, null);
    });
    result.summoned.forEach(({ die, definition, classLevel }) => {
      this.instanceDefinitionOverrides.set(die.instanceId, definition);
      this.instanceClassLevels.set(die.instanceId, classLevel);
      this.instanceTalentIndices.set(die.instanceId, null);
    });
    this.battleHud?.log(getNecromancyLog(this.activeChallenge));
  }

private refreshHandAfterPoisonEffects() {
    const deadInHand: string[] = [];
    this.currentHandOrder.forEach((instanceId) => {
      const isDestroyed = this.gameState.dice.some(
        (d) => d.ownerId === 'player' && d.instanceId === instanceId && d.isDestroyed
      );
      if (isDestroyed) deadInHand.push(instanceId);
    });
    if (deadInHand.length === 0) return;

    deadInHand.forEach((typeId) => {
      this.handDice.get(typeId)?.destroy();
      this.handDice.delete(typeId);
    });
    this.currentHandOrder = this.currentHandOrder.filter((t) => !deadInHand.includes(t));
    this.battleHud?.log(
      `Some hand dice perished from poison between turns. ${this.currentHandOrder.length} dice remain.`
    );
    this.updateCombatButtonState();
  }

private resolveTurnLimitResult() {
    const playerLiving = getLivingDiceCount(this.gameState, 'player');
    const enemyLiving = getLivingDiceCount(this.gameState, 'enemy');
    if (this.activeChallenge === 'deucifer' && enemyLiving > 0) {
      this.endGame('defeat', 'Defeat: Deucifer and his minions survived the 10 bonus rounds.');
      return;
    }
    if (playerLiving > enemyLiving) {
      this.endGame('victory', `Turn limit reached! You have ${playerLiving} dice vs opponent's ${enemyLiving}.`);
    } else if (enemyLiving > playerLiving) {
      this.endGame('defeat', `Turn limit reached! Opponent has ${enemyLiving} dice vs your ${playerLiving}.`);
    } else {
      this.endGame('draw', `Turn limit reached — DRAW! Both sides have ${playerLiving} dice.`);
    }
  }

private isBerserkActive(die: DiceInstanceState): boolean {
    const definition = this.getConditionedDefinitionForInstance(die);
    if (!definition || die.isDestroyed || die.maxHealth <= 0) return false;
    const meta = getRuntimeSkillMeta(definition);

    return meta.berserkThresholdRate !== undefined && die.currentHealth / die.maxHealth < meta.berserkThresholdRate;
  }

private syncBerserkSfxState() {
    this.gameState.dice.forEach((die) => {
      if (die.zone !== 'board' || die.isDestroyed) {
        this.berserkTriggeredInstances.delete(die.instanceId);
        return;
      }
      const isActive = this.isBerserkActive(die);
      const wasActive = this.berserkTriggeredInstances.has(die.instanceId);
      if (isActive && !wasActive) {
        this.playSkillSfxForDie(die);
        this.berserkTriggeredInstances.add(die.instanceId);
      } else if (!isActive && wasActive) {
        this.berserkTriggeredInstances.delete(die.instanceId);
      }
    });
  }

private getAttackDeltaSummary(instanceId: string): {
    delta: number;
    turns: number;
    stacks: number;
    stackDetails: Array<{ delta: number; turns: number }>;
  } | undefined {
    return this.statusEffects.getSlowSummary(instanceId);
  }

private getStatusStackCount(die: DiceInstanceState, effect: 'slow' | 'poison' | 'ignition' | 'fracture' | 'taunt' | 'stun' | 'hibernation' | 'berserk' | 'acceleration' | 'dilation' | 'disorientation'): number {
    return this.statusEffects.getStatusStackCount(die.instanceId, effect, this.isBerserkActive(die));
  }

private getStatusEffects(die: DiceInstanceState): Array<'slow' | 'poison' | 'ignition' | 'berserk' | 'taunt' | 'fracture' | 'stun' | 'hibernation' | 'acceleration' | 'dilation' | 'disorientation'> {
    return this.statusEffects.getStatusEffects(die.instanceId, this.isBerserkActive(die)) as Array<'slow' | 'poison' | 'ignition' | 'berserk' | 'taunt' | 'fracture' | 'stun' | 'hibernation' | 'acceleration' | 'dilation' | 'disorientation'>;
  }

private getStatusEffectSummaryForDie(die: DiceInstanceState): string[] {
    const statusLines = this.statusEffects.getSummaryLines(die.instanceId);
    const lockTurns = this.lockTurnsByInstance.get(die.instanceId);
    if (this.getActiveLockSource(die)) {
      const lockLine = lockTurns !== undefined ? `Locked (${lockTurns} turn${lockTurns === 1 ? '' : 's'})` : 'Locked';
      const incapacitationIndex = statusLines.findIndex((line) => /^(Disorientation|Stun|Hibernation)/.test(line));
      statusLines.splice(incapacitationIndex >= 0 ? incapacitationIndex : statusLines.length, 0, lockLine);
    }
    const manaPausedTurns = this.manaPausedTurnsByInstance.get(die.instanceId);
    if (manaPausedTurns && manaPausedTurns > 0) {
      statusLines.push(`Mana paused (${manaPausedTurns} turn${manaPausedTurns === 1 ? '' : 's'})`);
    }
    if (this.isBerserkActive(die)) statusLines.push('Berserk active');
    const bubbleStacks = this.getBubbleStacks(die.instanceId);
    if (bubbleStacks > 0) statusLines.push(`Bubble (${bubbleStacks})`);
    return statusLines;
  }

private getPlayerHandDie(instanceId: string): DiceInstanceState | undefined {
    return this.gameState.dice.find((die) => die.ownerId === 'player' && die.instanceId === instanceId && die.zone === 'hand' && !die.isDestroyed);
  }

private getBaseCriticalChance(source?: DiceInstanceState): number {
    if (source?.ownerId !== 'enemy' || this.activeChallenge !== 'dungeon') return 0.05;
    const base = getDungeonEnemyCriticalChance(this.dungeon.state.wave, this.isBossDie(source), this.dungeon.state.hard);
    return this.dungeonDebuffBerserkInstances.has(source.instanceId)
      ? Math.max(base, DUNGEON_DEBUFF_BERSERK_CRITICAL_CHANCE)
      : base;
  }

private rollGlobalCritical(source?: DiceInstanceState): boolean {
    return secureChance(this.getBaseCriticalChance(source));
  }

private getCriticalChance(criticalChance: number, includesBaseChance = false, source?: DiceInstanceState): number {
    return Phaser.Math.Clamp(
      criticalChance
      + (includesBaseChance ? this.getBaseCriticalChance(source) : 0)
      + this.getBubbleCriticalChance(source),
      0,
      1
    );
  }

private applyCriticalDamage(damage: number, options: { allowGlobalCrit?: boolean; source?: DiceInstanceState } = {}): { damage: number; critical: boolean } {
    const chance = (options.allowGlobalCrit !== false ? this.getBaseCriticalChance(options.source) : 0)
      + this.getBubbleCriticalChance(options.source);
    const critical = secureChance(Phaser.Math.Clamp(chance, 0, 1));
    const bubbleDamage = this.getBubbleCriticalDamage(options.source);
    return { damage: critical ? damage * (2 + bubbleDamage) : damage, critical };
  }

private applyCriticalHealing(amount: number, source?: DiceInstanceState): { amount: number; critical: boolean } {
    const critical = this.rollGlobalCritical(source);
    return { amount: critical ? amount * 2 : amount, critical };
  }

getChainSequence(attacker: DiceInstanceState, target: DiceInstanceState | undefined, meta: DiceSkillRuntimeMeta): DiceInstanceState[] {
    return this.battleChain.getSequence(attacker, target, meta);
  }

getChainNext(attacker: DiceInstanceState, target: DiceInstanceState, meta: DiceSkillRuntimeMeta): DiceInstanceState | undefined {
    return this.battleChain.getNext(attacker, target, meta);
  }

private hasAdjacentAlly(die: DiceInstanceState): boolean {
    if (!die.gridPosition) return false;
    const allies = this.gameState.dice.filter((other) =>
      other.zone === 'board' &&
      !other.isDestroyed &&
      other.ownerId === die.ownerId &&
      other.instanceId !== die.instanceId &&
      other.gridPosition &&
      this.areDiceOnSameBoardSide(other, die)
    );
    return allies.some((other) => this.getFootprintChebyshevDistance(die, other) <= 1);
  }

private hasAdjacentFoe(die: DiceInstanceState): boolean {
    if (!die.gridPosition) return false;
    return this.gameState.dice.some((other) => {
      if (other.zone !== 'board' || other.isDestroyed || other.ownerId === die.ownerId || other.instanceId === die.instanceId || !other.gridPosition || !this.areDiceOnSameBoardSide(other, die)) return false;
      return this.getFootprintChebyshevDistance(die, other) <= 1;
    });
  }

private getMaxHpBasicAttackBonus(attacker: DiceInstanceState, target: DiceInstanceState): number {
    const definition = this.getConditionedDefinitionForInstance(attacker);
    if (!definition || !attacker.gridPosition) return 0;
    const meta = getRuntimeSkillMeta(definition);
    return resolveMaxHpBasicAttackBonus(
      meta,
      target.maxHealth,
      this.isBossDie(target),
      meta.checkForAdjacentAllies ? this.hasAdjacentAlly(attacker) : false,
      meta.checkForAdjacentFoes ? this.hasAdjacentFoe(attacker) : false
    );
  }

private getAllyHealingDistance(healer: DiceInstanceState, ally: DiceInstanceState): number {
    if (!healer.gridPosition || !ally.gridPosition || !this.areDiceOnSameBoardSide(healer, ally)) {
      return Number.POSITIVE_INFINITY;
    }
    return this.getFootprintColumnDistance(healer, ally);
  }

private getWeakestInjuredAlly(healer: DiceInstanceState): DiceInstanceState | undefined {
    const definition = this.getDefinitionForInstance(healer);
    if (!definition || !healer.gridPosition) return undefined;
    const effectiveRange = Math.max(1, this.getEffectiveAttackRange(healer, definition));
    return this.gameState.dice
      .filter((die): die is DiceInstanceState & { gridPosition: { row: number; col: number } } =>
        die.ownerId === healer.ownerId
        && die.zone === 'board'
        && !die.isDestroyed
        && Boolean(die.gridPosition)
        && die.currentHealth < die.maxHealth
        && this.getAllyHealingDistance(healer, die) <= effectiveRange)
      .sort((a, b) => (a.currentHealth / a.maxHealth) - (b.currentHealth / b.maxHealth) || a.currentHealth - b.currentHealth || a.instanceId.localeCompare(b.instanceId))[0];
  }

private getRicochetDistance(source: DiceInstanceState, target: DiceInstanceState): number {
    if (!source.gridPosition || !target.gridPosition || !this.areDiceOnSameBoardSide(source, target)) {
      return Number.POSITIVE_INFINITY;
    }
    return this.getFootprintManhattanDistance(source, target);
  }

private applyBasicHeal(
    attacker: DiceInstanceState,
    meta: ReturnType<typeof getRuntimeSkillMeta>
  ): { healed: number; ricochetHealed: number; critical: boolean; affectedIds: string[]; primaryTargetId?: string; details: string[] } {
    const primary = this.getWeakestInjuredAlly(attacker);
    if (!primary) return { healed: 0, ricochetHealed: 0, critical: false, affectedIds: [], details: [] };
    const definition = this.getDefinitionForInstance(attacker);
    const healAmount = Math.max(1, Math.floor(
      (definition?.attack ?? attacker.maxHealth)
        * this.getSkillSupportMultiplier(attacker, primary)
    ));
    const healedIds = new Set<string>();
    const affectedIds: string[] = [];
    const details: string[] = [];
    let primaryHealed = 0;
    let primaryTargetId: string | undefined;
    let ricochetHealed = 0;
    let critical = false;
    const healOne = (die: DiceInstanceState, amount = healAmount, isPrimary = false) => {
      if (healedIds.has(die.instanceId)) return;
      healedIds.add(die.instanceId);
      const healResult = this.healDie(die.instanceId, amount, attacker);
      if (isPrimary) {
        primaryHealed = healResult.healed;
        if (healResult.healed > 0) primaryTargetId = die.instanceId;
      } else {
        ricochetHealed += healResult.healed;
      }
      if (healResult.appliedHealed > 0) affectedIds.push(die.instanceId);
      if (healResult.critical) critical = true;
      this.animateSkillEffect('heal', attacker, die);
      if (!isPrimary && healResult.healed > 0) {
        details.push(`Ricochet heals ${die.instanceId === attacker.instanceId ? 'itself' : this.getCombatDieName(die)} for ${formatCombatAmount(healResult.healed, healResult.critical, 'health')}`);
      }
    };
    healOne(primary, healAmount, true);
    for (const { die, amount } of planRicochetHeal({
      meta,
      healAmount,
      primary,
      dice: this.gameState.dice,
      distance: (first, second) => this.getRicochetDistance(first, second)
    })) {
      healOne(die, amount);
    }
    return { healed: primaryHealed, ricochetHealed, critical, affectedIds, primaryTargetId, details };
  }

private getLeonFuriousClawDamage(attacker: DiceInstanceState, target: DiceInstanceState): { damage: number; critical: boolean } {
    const definition = this.getConditionedDefinitionForInstance(attacker);
    if (!definition) return { damage: 0, critical: false };
    const meta = getRuntimeSkillMeta(definition);
    const critical = secureChance(this.getCriticalChance(meta.criticalChanceIncrease ?? 0, true, attacker));
    const crit = critical ? 2 + (meta.criticalDamageIncrease ?? 0) + this.getBubbleCriticalDamage(attacker) : 1;
    return { damage: Math.max(1, Math.floor(definition.attack * this.getDiceCardSkillDamageMultiplier(attacker) * crit)), critical };
  }

private async executeLeonFuriousClaw(attacker: DiceInstanceState, target: DiceInstanceState, hitCount = 2) {
    const definition = this.getDefinitionForInstance(attacker);
    if (!definition || !target.gridPosition || target.isDestroyed) return;
    const targetCenter = this.getTileCenter(target);
    if (targetCenter && hitCount >= 2) {
      AnimationManager.animateDoubleSwipe(this, targetCenter.x, targetCenter.y, this.getDieAccentColor(attacker), 280, this.getCombatPacingMultiplier());
      await this.delayCombatVisualPaced(120);
    }
    this.playAttackSfx(attacker);
    AudioManager.playSfx(this, AUDIO_KEYS.leonFuriousClaw);
    for (let hitIndex = 0; hitIndex < hitCount; hitIndex++) {
      const freshTarget = this.gameState.dice.find((die) => die.instanceId === target.instanceId && !die.isDestroyed);
      if (!freshTarget) return;
      const leonDamage = this.getLeonFuriousClawDamage(attacker, freshTarget);
      const hit = this.applyDamageWithRevive(freshTarget.instanceId, leonDamage.damage, { source: attacker, resolvedCritical: leonDamage.critical });
      this.gameState = hit.state;
      this.showDamageText(freshTarget, hit.dealt, leonDamage.critical ? '#ff3333' : '#ffbf4a');
      if (hit.defeated || hit.killed) {
        await this.applyDamageDefeatHooks(attacker, freshTarget, true);
        this.addCombatActionDetail(`Furious Claw hit ${this.getCombatDieName(freshTarget)} for ${formatDamageFeedback(hit, leonDamage.critical)}${hit.defeated ? '' : ' (revived)'}`);
        return;
      }
      this.addCombatActionDetail(`Furious Claw hit ${this.getCombatDieName(freshTarget)} for ${formatDamageFeedback(hit, leonDamage.critical)}`);
    }
  }

private writeDefeatLog(defeated: DiceInstanceState) {
    const ownerName = defeated.ownerId === 'player' ? this.playerDisplayName : this.enemyDisplayName;
    this.battleHud?.log(`${ownerName}'s ${this.getCombatDieName(defeated)} was defeated!`);
  }

private writeStatusApplicationFeedback(
    source: DiceInstanceState | undefined,
    target: DiceInstanceState,
    effect: StatusEffectApplication['effect'],
    duration = 1,
    fallbackSourceName = 'Nasty Nightmare'
  ) {
    const sourceName = source ? this.getQualifiedCombatDieName(source) : fallbackSourceName;
    const targetName = this.getQualifiedCombatDieName(target, false);
    const statusName = effect.charAt(0).toUpperCase() + effect.slice(1);
    const turns = Math.max(1, Math.floor(duration));
    this.battleHud?.log(`${sourceName} applies ${statusName} to ${targetName} for ${turns} turn${turns === 1 ? '' : 's'}!`);
    DebugManager.log('StatusEffects', 'Status applied', {
      source: source?.instanceId,
      target: target.instanceId,
      effect,
      turns
    });
  }

private getTotalShieldHp(instanceId: string): number {
    return (this.shieldHpByInstance.get(instanceId) ?? 0) + (this.permanentShieldHpByInstance.get(instanceId) ?? 0);
  }

private grantShield(target: DiceInstanceState, amount: number) {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.shieldHpByInstance.set(target.instanceId, (this.shieldHpByInstance.get(target.instanceId) ?? 0) + amount);
    this.battleHud?.log(`${this.getQualifiedCombatDieName(target)} gains ${formatCompact(amount)} shield!`);
  }

private applyStatusApplications(applications: ScopedStatusEffectApplication[] | undefined) {
    if (!applications?.length) return;
    this.battleStatuses.apply(applications.filter((application) => {
      const definition = this.getConditionedDefinitionForInstance(application.target);
      if (!definition) return true;
      if (!isStatusBlockedByImmunity(application.effect, getRuntimeSkillMeta(definition))) return true;
      this.hud?.log(`⚡ ${this.getCombatDieName(application.target)} resists ${application.effect}.`);
      return false;
    }));
  }

private async runStatusTick(tick: StatusEffectTick): Promise<void> {
    const allowGlobalCrit = tick.effect !== 'ignition';
    const hit = this.applyDamageWithRevive(tick.target.instanceId, tick.amount, {
      source: tick.source,
      allowGlobalCrit
    });
    this.gameState = hit.state;
    this.showDamageText(tick.target, hit.dealt, tick.effect === 'poison' ? '#74d66f' : '#ff6b35');
    if (tick.effect === 'poison') {
      const poisonDieName = this.getQualifiedCombatDieName(tick.target);
      this.battleHud?.log(tick.stackCount > 1
        ? `${poisonDieName} takes ${tick.stackCount} ticks of poison damage! (total: ${formatDamageFeedback(hit)})`
        : `${poisonDieName} takes ${formatDamageAmount(hit)} poison damage${formatShieldAbsorption(hit.absorbed)}!`);
    } else {
      this.battleHud?.log(`${this.getQualifiedCombatDieName(tick.target)} takes ${formatDamageAmount(hit)} Ignition damage${formatShieldAbsorption(hit.absorbed)} (${formatPercent(tick.totalRate)} max HP${tick.bossReduced ? ', reduced against bosses' : ''})!`);
    }
    await this.applyDamageDefeatHooks(tick.source, tick.target, hit.defeated || hit.killed);
    if (hit.defeated) AudioManager.playSfx(this, AUDIO_KEYS.diceDie);
  }

private async applyTeleportSkillEffect(attacker: DiceInstanceState, target: DiceInstanceState, skillIndex: number) {
    const definition = this.getDefinitionForInstance(attacker);
    const skill = definition ? getValidSkillDefinitions(definition)[skillIndex] : undefined;
    if (!definition || !skill) return;
    if (skill.type === 'Passive') {
      const firedMeta = getRuntimeSkillMetaForTrigger(definition, 'Passive', skillIndex);
      if ((firedMeta.attackCount ?? 0) > 0 && firedMeta.skillRangeThreshold !== undefined) {
        await this.executeLeonFuriousClaw(attacker, target, 2);
      } else {
        await this.applyPassiveSkillEffects(attacker, target, skillIndex);
      }
      return;
    }
    if (skill.type !== 'Active') return;
    const slot = this.getActiveManaSlots(attacker).find((candidate) => candidate.skillIndex === skillIndex);
    if (!slot || !this.canActiveSlotFire(attacker, slot, this.getActiveSkillMetaForSlot(attacker, slot))) {
      this.addCombatActionDetail(`${skill.title} is not fully charged after teleport.`);
      return;
    }
    await this.applyActiveSkillEffects(attacker, target, slot);
  }

private getConjuredSoulCount(die: DiceInstanceState, meta = getRuntimeSkillMeta(this.getDefinitionForInstance(die)!)): number {
    return this.getSoulCount(die, meta) ?? 0;
  }

private restoreConjuredSouls(instanceId: string, count: number) {
    this.restoreSoulCount(instanceId, count);
  }

private getScopeStacksForDie(die: DiceInstanceState): number {
    return this.scopeState.getStacks(die.instanceId);
  }

private applyTimedSkillDecay() {
    this.lockTurnsByInstance.forEach((turns, instanceId) => {
      const nextTurns = turns - 1;
      if (nextTurns <= 0) this.unlockChainedDie(instanceId);
      else this.lockTurnsByInstance.set(instanceId, nextTurns);
    });
    (['player', 'enemy'] as const).forEach((ownerId) => {
      const locks = this.gridLockTurnsByOwner[ownerId];
      [...locks.entries()].forEach(([key, turns]) => {
        const nextTurns = turns - 1;
        if (nextTurns <= 0) locks.delete(key);
        else locks.set(key, nextTurns);
      });
    });
    this.retainedLockPositions.clear();
    this.lockTurnsByInstance.forEach((_turns, instanceId) => {
      const die = this.gameState.dice.find((candidate) => candidate.instanceId === instanceId && candidate.zone === 'board' && !candidate.isDestroyed);
      if (die?.gridPosition) this.retainedLockPositions.set(instanceId, { ...die.gridPosition });
    });
    this.battleStatuses.decayRound();
    this.decayTimedBuffs();
    this.attackMultiplierTurnsByInstance.forEach((value, key) => {
      const nextTurns = value.turns - 1;
      if (nextTurns <= 0) {
        this.attackMultiplierTurnsByInstance.delete(key);
      } else {
        this.attackMultiplierTurnsByInstance.set(key, { ...value, turns: nextTurns });
      }
    });
    this.manaPausedTurnsByInstance.forEach((turns, key) => {
      const nextTurns = turns - 1;
      if (nextTurns <= 0) {
        this.manaPausedTurnsByInstance.delete(key);
      } else {
        this.manaPausedTurnsByInstance.set(key, nextTurns);
      }
    });
    this.combanityAttackMultiplierByInstance.forEach((value, key) => {
      const nextTurns = value.turns - 1;
      if (nextTurns <= 0) {
        this.combanityAttackMultiplierByInstance.delete(key);
      } else {
        this.combanityAttackMultiplierByInstance.set(key, { ...value, turns: nextTurns });
      }
    });
    this.shieldDurationTurnsByInstance.forEach((turns, key) => {
      const decayed = decayShieldPools({
        timedHp: this.shieldHpByInstance.get(key) ?? 0,
        timedTurns: turns,
        permanentHp: this.permanentShieldHpByInstance.get(key) ?? 0
      });
      if (decayed.timedHp > 0) this.shieldHpByInstance.set(key, decayed.timedHp);
      else this.shieldHpByInstance.delete(key);
      if (decayed.timedTurns !== undefined) this.shieldDurationTurnsByInstance.set(key, decayed.timedTurns);
      else this.shieldDurationTurnsByInstance.delete(key);
      if (decayed.permanentHp > 0) this.permanentShieldHpByInstance.set(key, decayed.permanentHp);
      else this.permanentShieldHpByInstance.delete(key);
    });
    const expiredPools: string[] = [];
    this.transforms.tickDurations();
    this.poolsByTile.forEach((pool, key) => {
      const nextTurns = pool.turns - 1;
      if (nextTurns <= 0) {
        expiredPools.push(key);
      } else {
        this.poolsByTile.set(key, { ...pool, turns: nextTurns });
      }
    });
    expiredPools.forEach((key) => this.poolsByTile.delete(key));
  }

private applyFountainOfLoveCombatEndHealing() {
    const healed: Array<{ die: DiceInstanceState; amount: number }> = [];
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => {
        if (die.isDestroyed) return die;
        const rate = this.fountainHealRateByOwner[die.ownerId];
        if (rate <= 0) return die;
        const amount = resolveCombatEndHealAmount(die.maxHealth, die.currentHealth, rate);
        if (amount <= 0) return die;
        healed.push({ die, amount });
        return { ...die, currentHealth: Math.min(die.maxHealth, die.currentHealth + amount) };
      })
    };
    healed.forEach(({ die, amount }) => {
      this.showHealText(die, amount);
      this.battleHud?.log(`${this.getCombatDieName(die)} rejuvenates ${formatCompact(amount)} health at the end of combat!`);
    });
  }

  private applyPlagueResult(
    attacker: DiceInstanceState,
    defeated: DiceInstanceState,
    plague: { typeId: string; healthRate: number; attackRate: number }
  ): void {
    const spawned = spawnPlagueDie(attacker, defeated, plague, {
      ...this.createSpawnHostBase('plague', (boardSide) => this.collectOccupiedCellsOnBoardSide(boardSide)),
      getClassLevel: (die) => this.instanceClassLevels.get(die.instanceId) ?? 1,
      getBoardSide: (die) => this.getBoardSideForDie(die),
      getPips: (die) => this.getPipsForDie(die)
    });
    if (!spawned) return;
    this.renderDice();
    this.renderEnemyDice();
    this.battleHud?.log(`${this.getQualifiedCombatDieName(attacker)} spreads the plague, raising ${this.getCombatDieName(spawned)} on its side!`);
  }

  private createSpawnHostBase(
    label: 'summon' | 'plague',
    collectOccupiedCells: (ownerId: 'player' | 'enemy') => Set<string>
  ): SpawnHostBase {
    return {
      gridSize: GRID_SIZE,
      readDefinition: (typeId) => this.definitions.get(typeId as DiceTypeId),
      getFootprint: (definition) => this.getFootprintForDefinition(definition),
      collectOccupiedCells,
      canPlace: (row, col, footprint, usedCells) => this.canPlaceFootprint(row, col, footprint, usedCells),
      nextInstanceId: (ownerId, typeId) => `${ownerId}-${typeId}-${label}-${Date.now()}-${Phaser.Math.Between(1, 9999)}`,
      addDie: (die) => { this.gameState = { ...this.gameState, dice: [...this.gameState.dice, die] }; },
      applyClassProgression: (definition, classLevel) => this.applyClassProgress(definition, classLevel),
      applyDungeonCardDefinition: (definition, ownerId, classLevel) => this.applyDungeonCardDefinitionForOwner(definition, ownerId, classLevel),
      spawnStore: {
        instanceClassLevels: this.instanceClassLevels,
        instanceDefinitionOverrides: this.instanceDefinitionOverrides,
        summonedByInstance: this.summonedByInstance,
        infiltratedBoardSideByInstance: this.infiltratedBoardSideByInstance,
        playerPips: this.dicePips,
        enemyPips: this.enemyDicePips,
        recordCombanitySummon: (instanceId, ownerId) => this.recordCombanitySummon(instanceId, ownerId)
      }
    };
  }

private applySkillHealingResult(
    source: DiceInstanceState,
    result: { healAmount?: number; healTarget?: DiceInstanceState },
    skillType?: DiceSkillType
  ) {
    if (result.healAmount === undefined) return;
    const liveSource = this.gameState.dice.find((die) => die.instanceId === source.instanceId && !die.isDestroyed) ?? source;
    const requestedTarget = result.healTarget ?? liveSource;
    const liveTarget = this.gameState.dice.find((die) => die.instanceId === requestedTarget.instanceId && !die.isDestroyed);
    if (!liveTarget) return;
    const healingDefinition = this.getDefinitionForInstance(liveSource);
    if (healingDefinition) {
      traceSkillTrigger(`Healing ${skillType ?? 'skill'}`, getRuntimeSkillMeta(healingDefinition, undefined, true), {
        source: liveSource.instanceId,
        target: liveTarget.instanceId,
        amount: result.healAmount
      }, skillType ? { definition: healingDefinition, type: skillType, classLevel: this.instanceClassLevels.get(liveSource.instanceId) ?? 1 } : undefined);
    }
    const amount = Math.max(1, Math.ceil(result.healAmount * this.getSkillSupportMultiplier(liveSource, liveTarget)));
    const healResult = this.healDie(liveTarget.instanceId, amount, liveSource);
    if (healResult.healed <= 0) return;
    DebugManager.log('Healing', `${skillType ?? 'Skill'} heal resolved`, {
      source: liveSource.instanceId,
      target: liveTarget.instanceId,
      requested: result.healAmount,
      healed: healResult.healed,
      critical: healResult.critical,
      skillType
    });
    this.animateSkillEffect('heal', liveSource, liveTarget);
    this.addCombatActionDetail(formatHealingActionDetail(
      skillType,
      this.getCombatDieName(liveTarget),
      liveTarget.instanceId === liveSource.instanceId,
      healResult.healed,
      healResult.critical
    ));
  }

private getBubbleStacks(instanceId: string): number {
    return this.bubbles.getStacks(instanceId);
  }

private syncBubbleStateFromDice() {
    this.bubbles.syncFromDice(this.gameState.dice);
  }

  private setBubbleState(instanceId: string, stacks: number, critChance: number, critDamage: number) {
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => die.instanceId === instanceId
        ? {
          ...die,
          bubbleStacks: stacks > 0 ? stacks : undefined,
          bubbleCriticalChance: stacks > 0 ? critChance : undefined,
          bubbleCriticalDamage: stacks > 0 ? critDamage : undefined
        }
        : die)
    };
  }

private getBubbleCriticalChance(source?: DiceInstanceState): number {
    return source ? this.bubbles.getCritChance(source.instanceId) : 0;
  }

private getBubbleCriticalDamage(source?: DiceInstanceState): number {
    return source ? this.bubbles.getCritDamage(source.instanceId) : 0;
  }

  private playBubbleSfx(key: string) {
    if (!this.cache?.audio) return;
    AudioManager.playSfx(this, key);
  }

  private consumeBubbleShield(target: DiceInstanceState, effect: string): boolean {
    if (!NEGATIVE_STATUS_EFFECTS.has(effect as DiceStatusEffect)) return false;
    const consumed = this.bubbles.consume(target.instanceId, effect as DiceStatusEffect);
    if (!consumed) return false;
    this.playBubbleSfx(AUDIO_KEYS.bubblePop);
    traceBubbleConsumption({ target: target.instanceId, effect, remaining: consumed.stacks });
    this.setBubbleState(target.instanceId, consumed.stacks, consumed.critChance, consumed.critDamage);
    this.battleHud?.log(`🫧 ${this.getQualifiedCombatDieName(target)}'s bubble pops, blocking ${effect}.`);
    this.renderDice();
    this.renderEnemyDice();
    return true;
  }

  private consumeStatusAbsorption(target: DiceInstanceState, effect: DiceStatusEffect): boolean {
    const definition = this.getConditionedDefinitionForInstance(target);
    if (!definition) return false;
    if (POSITIVE_STATUS_EFFECTS.has(effect)) return false;
    const meta = getRuntimeSkillMeta(definition);
    if (!NEGATIVE_STATUS_EFFECTS.has(effect) || meta.immuneToNegativeStatusEffects !== true) return false;
    if (meta.consumeStatusForPermanentBoost !== true) {
      this.hud?.log(`⚡ ${this.getCombatDieName(target)} resists ${effect}.`);
      return true;
    }
    const current = this.basicAttackDamageBonusByInstance.get(target.instanceId) ?? 0;
    const next = resolveStatusAbsorptionDamageBonus({
      currentBonus: current,
      baseAttack: definition.attack,
      bonusPerStatus: meta.bonusDamagePerStatus ?? 0,
      type: meta.bonusDamagePerStatusType
    });
    const gained = Math.max(0, Math.floor(next - current));
    if (gained > 0) this.basicAttackDamageBonusByInstance.set(target.instanceId, next);
    this.hud?.log(`⚡ ${this.getCombatDieName(target)} consumes ${effect} for ${gained > 0 ? `+${formatCompact(gained)} permanent damage` : 'no damage boost'}!`);
    return true;
  }

  private isImmuneToNegativeStatus(target: DiceInstanceState): boolean {
    const definition = this.getConditionedDefinitionForInstance(target);
    return definition ? isNegativeStatusImmune(getRuntimeSkillMeta(definition)) : false;
  }

  private isImmuneToPositiveStatus(target: DiceInstanceState, effect: DiceStatusEffect): boolean {
    if (!POSITIVE_STATUS_EFFECTS.has(effect)) return false;
    const definition = this.getConditionedDefinitionForInstance(target);
    return definition ? isStatusBlockedByImmunity(effect, getRuntimeSkillMeta(definition)) : false;
  }

private applyBubbleResult(source: DiceInstanceState, result: { bubble?: BubbleApplication }): boolean {
    return this.bubbleSkills.apply(source, result.bubble);
  }

  private applySummonResult(
    parent: DiceInstanceState,
    result: { summonType?: string; summonCount?: number; summonPattern?: Array<[number, number]>; summonAllowRoll?: boolean; summonSelfTransform?: boolean }
  ): DiceInstanceState[] {
    return applySummonOutcome(parent, result, {
      getClassLevel: (summoner) => this.getSummonedMinionClassLevel(summoner),
      pickRandomType: (summoner) => pickRandomSummonTypeId(this.definitions.values(), summoner.typeId, secureRandomBetween),
      summon: (summoner, typeId, classLevel, options) => this.summonDieForOwner(
        summoner.ownerId,
        typeId as DiceTypeId,
        classLevel,
        options
      ),
      rollback: (instanceIds) => {
        const rolledBackIds = new Set(instanceIds);
        this.gameState = { ...this.gameState, dice: this.gameState.dice.filter((die) => !rolledBackIds.has(die.instanceId)) };
        rolledBackIds.forEach((instanceId) => {
          this.instanceClassLevels.delete(instanceId);
          this.instanceDefinitionOverrides.delete(instanceId);
          this.summonedByInstance.delete(instanceId);
          this.dicePips.delete(instanceId);
          this.enemyDicePips.delete(instanceId);
          this.combanityReplacementTrackers.get(parent.ownerId)?.removeSummon(instanceId);
        });
      },
      destroySummoner: (summoner) => {
        this.gameState = {
          ...this.gameState,
          dice: this.gameState.dice.map((die) => die.instanceId === summoner.instanceId
            ? { ...die, currentHealth: 0, isDestroyed: true, zone: 'eliminated', gridPosition: undefined, attacksRemaining: 0, hasFinishedAttacking: true }
            : die)
        };
      },
      log: (message) => this.addCombatActionDetail(message),
      render: () => {
        this.renderDice();
        this.renderEnemyDice();
      },
      getDieName: (die) => this.getCombatDieName(die)
    });
  }

private summonDieForOwner(
    ownerId: 'player' | 'enemy',
    typeId: DiceTypeId,
    classLevel = 1,
    options: { parent?: DiceInstanceState; pattern?: Array<[number, number]>; allowRoll?: boolean } = {}
  ): DiceInstanceState | undefined {
    try {
      return spawnSummonedDie(ownerId, typeId, classLevel, options, {
        ...this.createSpawnHostBase('summon', (owner) => this.collectOccupiedCells(owner)),
        readDefinition: (id) => this.definitions.get(id as DiceTypeId)
          ?? (this.cache.json.get(`dice:${id}`) as DiceDefinition | undefined),
        hasDefinition: (id) => this.definitions.has(id as DiceTypeId),
        cacheDefinition: (id, definition) => { this.definitions.set(id as DiceTypeId, definition); },
        findRandomPosition: ({ ownerId: owner, footprint, usedCells, range, bounds }) => {
          const pickColumn = () => owner === 'enemy'
            ? this.pickEnemyColumn(range)
            : Phaser.Math.Between(0, Math.max(0, GRID_SIZE - footprint));
          return this.findRandomFootprintPosition(footprint, usedCells, pickColumn, bounds);
        },
        bodySides: (owner, id) => this.getDungeonCardBodySides(owner, id),
        randomInt: secureRandomBetween,
        computeAttackCount: (instanceId, pips) => this.computeAttackCount(instanceId, pips)
      });
    } catch (error) {
      this.debug.warn('summonDieForOwner failed; no spawn happened.', { ownerId, typeId, classLevel, error });
      return undefined;
    }
  }

private getSummonedMinionClassLevel(parent: DiceInstanceState): number {
    return this.instanceClassLevels.get(parent.instanceId) ?? 1;
  }

private summonDeuciferBoss() {
    try {
      const baseDefinition = this.definitions.get('Deucifer');
      if (!baseDefinition) {
        this.debug.warn('Deucifer definition missing; boss not summoned.');
        return;
      }
      const definition = this.applyClassProgress(baseDefinition, 1);
      if (!definition) return;
      const maxHealth = Math.max(1, Math.floor(definition.health ?? baseDefinition.health ?? 1));
      const instanceId = `enemy-Deucifer-boss-${Date.now()}-${Phaser.Math.Between(1, 9999)}`;
      const boss: DiceInstanceState = {
        instanceId,
        ownerId: 'enemy',
        typeId: baseDefinition.typeId,
        currentHealth: maxHealth,
        maxHealth,
        attacksRemaining: 0,
        hasFinishedAttacking: false,
        isDestroyed: false,
        zone: 'hand',
        gridPosition: undefined
      };
      this.gameState = { ...this.gameState, dice: [...this.gameState.dice, boss] };
      this.enemyDicePips.set(instanceId, Phaser.Math.Between(1, 6));
      this.instanceClassLevels.set(instanceId, 1);
      this.deuciferBossPending = false;
      this.deuciferBossSummoned = true;
      if (this.activeChallenge === 'deucifer') this.turnLimit = Math.max(this.turnLimit, this.gameState.turn + 9);
      this.enemyLoadoutRevealed = true;
      this.battleHud?.log('Deucifer has spawned — defeat him within 10 bonus rounds!');
    } catch (error) {
      this.debug.warn('summonDeuciferBoss failed; no boss spawn.', { error });
      this.deuciferBossPending = false;
    }
  }

private healDie(
    instanceId: string,
    amount: number,
    source?: DiceInstanceState,
    options: { applyCardMultiplier?: boolean } = {}
  ): { healed: number; appliedHealed: number; critical: boolean } {
    const target = this.gameState.dice.find((die) => die.instanceId === instanceId && !die.isDestroyed);
    if (!target || amount <= 0) return { healed: 0, appliedHealed: 0, critical: false };
    const cardMultiplier = source && options.applyCardMultiplier !== false ? this.getDungeonCardAttackMultiplier(source) : 1;
    const scaledAmount = cardMultiplier === 1 ? amount : Math.max(1, Math.ceil(amount * cardMultiplier));
    const critHeal = this.applyCriticalHealing(scaledAmount, source);
    const healing = resolveHealingFeedback(target.maxHealth, target.currentHealth, critHeal.amount);
    if (healing.total <= 0) return { healed: 0, appliedHealed: 0, critical: false };
    if (healing.applied > 0) {
      this.gameState = {
        ...this.gameState,
        dice: this.gameState.dice.map((die) => die.instanceId === instanceId
          ? { ...die, currentHealth: Math.min(die.maxHealth, die.currentHealth + healing.applied) }
          : die)
      };
    }
    this.showHealText(target, healing.total, critHeal.critical);
    return { healed: healing.total, appliedHealed: healing.applied, critical: critHeal.critical };
  }

private async applyTurnBasedEffects() {
    await this.battleStatuses.tickPoison();
    await this.battleStatuses.tickIgnition();

    this.battleStatuses.decayFracture();
  }

private getSkillDurationTurns(rawTurns?: number): number | undefined {
    if (rawTurns === undefined) return undefined;
    if (!Number.isFinite(rawTurns)) return undefined;
    return Math.max(1, Math.floor(rawTurns));
  }

private async returnDiceToHand() {
    this.gamePhase = { stage: 'placement' };
    this.handContainer.setVisible(true);
    this.battleStatuses.clearTaunts();
    [...this.chainedByInstance.keys()].forEach((instanceId) => {
      if (!this.lockTurnsByInstance.has(instanceId)) this.chainedByInstance.delete(instanceId);
    });
    this.healingWaitByInstance.clear();
    this.healingRetryReadyByInstance.clear();
    this.avoidChanceIgnoredTargetByInstance.clear();
    this.combatTimeRemainingMs = COMBAT_TIME_LIMIT_MS;
    this.combatCountdownTriggered = false;
    this.updateCombatTimerUi();
    this.syncMusicEffects();
    this.placedDiceCount = 0;
    this.diceRolled = false;
    this.transforms.clearPipTriggers();
    this.dicePips.clear();
    this.enemyDicePips.clear();
    this.infiltratedBoardSideByInstance.clear();
    // A carried scope mark is current-wave state: keep it through the turn-end snapshot and save, then
    // drop it when the wave or battle resets so the next wave starts from its freshly drawn marks.
    this.infiltrationFirstHitAppliedByInstance.clear();
    this.gridDropZones.forEach((zone) => zone.setVisible(true));
    this.renderDice();
    this.renderEnemyDice();
    this.syncBerserkSfxState();
	  
    this.applyPendingHandDisorientation();
    this.layoutHandDice();
    const requiredDice = Math.min(25, this.currentHandOrder.length);
    this.diceRolled = requiredDice === 0;
    this.battleHud?.setRollAction({
      visible: true,
      helperVisible: true,
      enabled: requiredDice > 0,
      label: requiredDice > 0 ? 'ROLL ALL!' : 'NO DICE'
    });

    this.debug.log('Dice returned to hand', { turn: this.gameState.turn });
    await this.delay(300);
  }

private delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (!this.sys.isActive()) {
        resolve();
        return;
      }
      this.time.delayedCall(ms, () => resolve());
    });
  }

private getDieAccentColor(die: DiceInstanceState): number {
    const accent = this.getDefinitionForInstance(die)?.accent;
    if (!accent) return 0xffffff;
    const parsed = Number.parseInt(accent.replace('#', ''), 16);
    return Number.isFinite(parsed) ? parsed : 0xffffff;
  }

private animateGrowthEffect(die: DiceInstanceState, success: boolean) {
    const center = this.getTileCenter(die);
    if (!center) return;
    const color = success ? 0x2ecc71 : this.getDieAccentColor(die);
    AnimationManager.animateGrowthTurn(this, center.x, center.y, color, success, this.getCombatPacingMultiplier());
  }

private animateSkillEffect(kind: 'ice' | 'fire' | 'poison' | 'electric' | 'heal' | 'fracture' | 'heatwave' | 'physical', attacker: DiceInstanceState, target: DiceInstanceState) {
    const liveAttacker = this.gameState.dice.find((die) => die.instanceId === attacker.instanceId) ?? attacker;
    const liveTarget = this.gameState.dice.find((die) => die.instanceId === target.instanceId) ?? target;
    const attackerCenter = this.getTileCenter(liveAttacker);
    const targetCenter = this.getTileCenter(liveTarget);
    if (!attackerCenter || !targetCenter) return;
    const pacing = this.getCombatPacingMultiplier();
    if (kind === 'heal') {
      AnimationManager.animateHealingBeam(this, attackerCenter.x, attackerCenter.y, targetCenter.x, targetCenter.y, pacing);
      AnimationManager.animateHealingPulse(this, targetCenter.x, targetCenter.y, pacing);
      return;
    }
    if (kind === 'fracture') { AnimationManager.animateFracture(this, targetCenter.x, targetCenter.y, pacing); return; }
    if (kind === 'heatwave') { AnimationManager.animateHeatwave(this, targetCenter.x, targetCenter.y, pacing); return; }
    AnimationManager.animateElementalSkill(this, targetCenter.x, targetCenter.y, kind, { animated: false }, pacing);
  }

private animateAreaSkillEffect(kind: 'splash' | 'heatwave', attacker: DiceInstanceState, target: DiceInstanceState) {
    this.animateSkillEffect(kind === 'splash' ? 'fire' : 'heatwave', attacker, target);
  }

private isLiveDie(die: DiceInstanceState): boolean {
    const current = this.gameState.dice.find((candidate) => candidate.instanceId === die.instanceId);
    return Boolean(current && current.zone === 'board' && !current.isDestroyed);
  }

private animateChainLink(chainSource: DiceInstanceState, chainVictim: DiceInstanceState) {
    const sourceCenter = this.getTileCenter(chainSource);
    const chainTargetCenter = this.getTileCenter(chainVictim);
    if (!sourceCenter || !chainTargetCenter) return;
    AnimationManager.animateElectricChain(
      this,
      sourceCenter.x,
      sourceCenter.y,
      chainTargetCenter.x,
      chainTargetCenter.y,
      220,
      this.getCombatPacingMultiplier()
    );
  }

private pickRandomGridTile(): { row: number; col: number } {
    return { row: Phaser.Math.Between(0, GRID_SIZE - 1), col: Phaser.Math.Between(0, GRID_SIZE - 1) };
  }

private pickRandomOccupiedTile(
    boardSide: 'player' | 'enemy',
    ownerId?: 'player' | 'enemy',
    includeInfiltratedTargets = false
  ): { row: number; col: number; boardSide: 'player' | 'enemy' } | null {
    const candidates = this.gameState.dice.filter((die) => {
      if (die.zone !== 'board' || die.isDestroyed || !die.gridPosition) return false;
      if (ownerId !== undefined && die.ownerId !== ownerId) return false;
      const isOnRequestedBoard = this.getBoardSideForDie(die) === boardSide;
      const isInfiltratedTarget = includeInfiltratedTargets
        && ownerId !== undefined
        && this.infiltratedBoardSideByInstance.has(die.instanceId);
      return isOnRequestedBoard || isInfiltratedTarget;
    });
    if (candidates.length === 0) return null;
    const picked = candidates[Phaser.Math.Between(0, candidates.length - 1)]!;
    const cells = this.getFootprintCells(picked);
    const cell = cells[Phaser.Math.Between(0, cells.length - 1)];
    return cell ? { ...cell, boardSide: this.getBoardSideForDie(picked) } : null;
  }

private animateMeteorImpact(boardSide: 'player' | 'enemy', tile: { row: number; col: number }) {
    const center = this.getGridTileCenter(boardSide, tile.row, tile.col);
    if (center) AnimationManager.animateMeteorImpact(this, center.x, center.y, BATTLE_TILE_SIZE, this.getCombatPacingMultiplier());
  }

private animateNuclearMissile(boardSide: 'player' | 'enemy', tile: { row: number; col: number }) {
    const center = this.getGridTileCenter(boardSide, tile.row, tile.col);
    if (center) AnimationManager.animateNuclearMissile(this, center.x, center.y, BATTLE_TILE_SIZE, this.getCombatPacingMultiplier());
  }

private animateSkullRevive(die: DiceInstanceState) {
    if (!die.gridPosition) return;
    const center = this.getGridTileCenter(this.getBoardSideForDie(die), die.gridPosition.row, die.gridPosition.col);
    if (center) AnimationManager.animateSkullRevive(this, center.x, center.y, this.getCombatPacingMultiplier());
  }

private animateTransformEffect(die: DiceInstanceState) {
    if (!die.gridPosition) return;
    const center = this.getGridTileCenter(this.getBoardSideForDie(die), die.gridPosition.row, die.gridPosition.col);
    if (!center) return;
    const visual = this.transforms.getTransformedVisual(die);
    const color = visual ? Phaser.Display.Color.HexStringToColor(visual.accent).color : this.getDieAccentColor(die);
    AnimationManager.animateTransform(this, center.x, center.y, color, visual?.symbol, this.getCombatPacingMultiplier());
  }

private animateBasicAttackSequence(attacker: DiceInstanceState, target: DiceInstanceState, count = 1) {
    const attackCount = Math.max(1, Math.floor(count));
    const pacing = this.getCombatPacingMultiplier();
    const step = scaleAnimationDuration(120, pacing);
    for (let index = 0; index < attackCount; index++) {
      this.time.delayedCall(index * step, () => this.animateAttack(attacker, target));
    }
  }

private animateAttack(attacker: DiceInstanceState, target: DiceInstanceState) {
    if (!attacker.gridPosition || !target.gridPosition) return;

    const attackerCenter = this.getGridTileCenter(this.getBoardSideForDie(attacker), attacker.gridPosition.row, attacker.gridPosition.col);
    const targetCenter = this.getGridTileCenter(this.getBoardSideForDie(target), target.gridPosition.row, target.gridPosition.col);
    if (!attackerCenter || !targetCenter) return;

    const definition = this.getDefinitionForInstance(attacker);
    const beamHex = this.transforms.getTransformedVisual(attacker)?.accent ?? definition?.accent ?? '#ff6b6b';
    const beamColor = Phaser.Display.Color.HexStringToColor(beamHex).color;
    AnimationManager.animateAttackBeam(
      this,
      attackerCenter.x,
      attackerCenter.y,
      targetCenter.x,
      targetCenter.y,
      beamColor,
      this.getCombatPacingMultiplier()
    );
  }

private animateTranscendenceBeam(attacker: DiceInstanceState, target: DiceInstanceState, pattern: BeamPattern) {
    if (!attacker.gridPosition || !target.gridPosition) return;

    const targetBoardSide = this.getBoardSideForDie(target);
    const attackerCenter = this.getGridTileCenter(this.getBoardSideForDie(attacker), attacker.gridPosition.row, attacker.gridPosition.col);
    const targetNormalized = getBeamGridPosition(target.gridPosition, targetBoardSide);
    const points: Array<{ row: number; col: number }> = [];
    for (let offset = -GRID_SIZE * 2; offset <= GRID_SIZE * 2; offset++) {
      const row = targetNormalized.row + pattern.rowStep * offset;
      const normalizedCol = targetNormalized.col + pattern.colStep * offset;
      if (row >= 0 && row < GRID_SIZE && normalizedCol >= 0 && normalizedCol < GRID_SIZE) {
        points.push({
          row,
          col: targetBoardSide === 'player' ? normalizedCol : GRID_SIZE - 1 - normalizedCol
        });
      }
    }
    const first = points[0] ?? target.gridPosition;
    const last = points[points.length - 1] ?? target.gridPosition;
    const lineStart = this.getGridTileCenter(targetBoardSide, first.row, first.col);
    const lineEnd = this.getGridTileCenter(targetBoardSide, last.row, last.col);
    if (!attackerCenter || !lineStart || !lineEnd) return;

    AnimationManager.animateTranscendenceBeamFx(this, attackerCenter.x, attackerCenter.y, lineStart.x, lineStart.y, lineEnd.x, lineEnd.y, Phaser.Math.Distance.Between(lineStart.x, lineStart.y, lineEnd.x, lineEnd.y), this.getCombatPacingMultiplier());
  }

private animateSpearActive(attacker: DiceInstanceState, target: DiceInstanceState) {
    if (!attacker.gridPosition || !target.gridPosition) return;
    const attackerCenter = this.getGridTileCenter(this.getBoardSideForDie(attacker), attacker.gridPosition.row, attacker.gridPosition.col);
    const targetCenter = this.getGridTileCenter(this.getBoardSideForDie(target), target.gridPosition.row, target.gridPosition.col);
    if (!attackerCenter || !targetCenter) return;
    AnimationManager.animateSpearStrike(this, attackerCenter.x, attackerCenter.y, targetCenter.x, targetCenter.y, this.getCombatPacingMultiplier());
  }

private renderEnemyDice() {
    this.renderBoardEnemyDice();
    const enemyDice = getBoardDice(this.gameState, 'enemy');
    const statusDice = enemyDice.length > 0 || !this.enemyLoadoutRevealed
      ? enemyDice
      : this.gameState.dice.filter((die) => die.ownerId === 'enemy' && !die.isDestroyed);
    this.renderDiceStatusPanel(this.enemyStatusPanel, statusDice, "OPPONENT'S DICE", false, 'enemy', this.getDungeonEnemyLoadoutDebuffLines());
  }

private generateEnemyPositions() {
    const enemyHandDice = getAvailableHandDice(this.gameState, 'enemy');
    const usedCells = this.collectOccupiedCells('enemy');
    const placementRng = this.getDungeonEnemyPlacementRng();

    for (const die of enemyHandDice) {
      const definition = this.getDefinitionForInstance(die) ?? this.definitions.get(die.typeId);
      const range = definition?.range ?? 4;
      const footprint = this.getFootprintForDefinition(definition);
      const position = this.isBossDie(die)
        ? this.findRandomBossPosition(die, footprint, usedCells, placementRng)
        : this.findRandomFootprintPosition(footprint, usedCells, () => this.pickEnemyColumn(range, placementRng), { min: range >= 7 ? 2 : range >= 6 ? 1 : 0, max: GRID_SIZE - footprint }, placementRng);
      if (!position) continue;
      this.markFootprint(position.row, position.col, footprint, usedCells);
      this.gameState = placeDieOnBoard(this.gameState, die.instanceId, position.row, position.col);
    }
  }

private pickEnemyColumn(range: number, rng?: () => number): number {
    const minimumColumn = range >= 7 ? 2 : range >= 6 ? 1 : 0;
    const constrained = (columns: number[]) => this.pickRandomColumn(columns.filter((column) => column >= minimumColumn), rng);
    switch (this.configDifficulty) {
      case 'Baby':
        return this.rollSeededChance(0.85, rng) ? constrained([0, 1, 2]) : this.rollSeededInt(minimumColumn, GRID_SIZE - 1, rng);
      case 'Easy':
        return this.rollSeededChance(0.82, rng) ? constrained([1, 2]) : Math.max(minimumColumn, 0);
      case 'Hard':
        if (range <= 3) return this.rollSeededChance(0.75, rng) ? constrained([0, 1]) : this.rollSeededInt(minimumColumn, GRID_SIZE - 1, rng);
        if (range >= 5) return this.rollSeededChance(0.8, rng) ? constrained([2, 3, 4]) : this.rollSeededInt(minimumColumn, GRID_SIZE - 1, rng);
        return this.rollSeededInt(minimumColumn, GRID_SIZE - 1, rng);
      case 'Nightmare':
		if (this.shouldNightmareTakeInitiative()) {
          if (range >= 5) return constrained([0, 1, 2]);
          if (range === 4) return constrained([0, 1, 2]);
          return 0;
        }
        if (range <= 3) return 0;
        if (range === 4) return 1;
        if (range === 5) return 2;
        return constrained([3, 4]);
      case 'Medium':
      default:
        return this.rollSeededInt(minimumColumn, GRID_SIZE - 1, rng);
    }
  }

private shouldNightmareTakeInitiative(): boolean {
    if (this.configDifficulty !== 'Nightmare') return false;
    const playerDice = this.gameState.dice.filter((die) => die.ownerId === 'player' && die.zone === 'board' && !die.isDestroyed && die.gridPosition);
    if (playerDice.length === 0) return false;
    const backlineCount = playerDice.filter((die) => (die.gridPosition?.col ?? GRID_SIZE) <= 1).length;
    const longRangeCount = playerDice.filter((die) => (this.getDefinitionForInstance(die)?.range ?? 0) >= 5).length;
    return backlineCount / playerDice.length >= 0.6 || (backlineCount >= 2 && longRangeCount >= 2);
  }

private renderDiceCardInfoPanel() {
    this.diceCardInfoContainer?.destroy(true);
    const y = this.scale.height - 30;
    const c = this.add.container(0, 0).setDepth(350);
    this.diceCardInfoContainer = c;
    const tip = this.add.text(this.scale.width / 2 - 110, y - 70, '', { fontFamily: 'Orbitron', fontSize: '12px', color: '#fff2d8', backgroundColor: '#102030', padding: { x: 8, y: 6 }, wordWrap: { width: 210 } }).setDepth(351).setVisible(false);
    c.add(tip);
    const renderSide=(keys:string[], right:boolean)=>{
      keys.slice(-8).forEach((key, idx) => {
      const info = getDiceCardInfo(key, (typeId) => this.definitions.get(typeId)?.title);
      const px = right ? this.scale.width - 24 - (idx*24) : 24 + (idx*24);
      const icon = this.add.text(px, y, info.icon, { fontSize: '18px', color: info.color ?? '#ffffff' }).setOrigin(right ? 1 : 0, 1).setInteractive({ useHandCursor: true });
      icon.on('pointerover', () => { tip.setText(`${info.title} (${info.rarity})\n${info.desc}`).setVisible(true); });
      icon.on('pointerout', () => tip.setVisible(false));
      c.add(icon);
    });};
    if (this.areDungeonCardsEnabled()) {
      const grouped = new Map<string, { card: DungeonCard; count: number }>();
      this.dungeon.state.cardState.cards.forEach((card) => {
        const current = grouped.get(card.key);
        grouped.set(card.key, { card, count: (current?.count ?? 0) + 1 });
      });
      const entries = [...grouped.values()];
      const perRow = Math.max(8, Math.floor((this.scale.width / 2 - 48) / 32));
      const rows = Math.max(1, Math.ceil(entries.length / perRow));
      entries.forEach(({ card, count }, idx) => {
        const typeName = this.getDungeonCardTypeName(card.typeId);
        const row = Math.floor(idx / perRow);
        const column = idx % perRow;
        const px = 24 + column * 32;
        const py = y - row * 24;
        const presentation = getDungeonCardPresentation(card, typeName, count);
        const icon = this.add.text(px, py, presentation.icon, { fontSize: '18px', color: presentation.color }).setOrigin(0, 1).setInteractive({ useHandCursor: true });
        const stack = this.add.text(px + 17, py - 2, `×${count}`, { fontFamily: 'Orbitron', fontSize: '9px', color: presentation.color }).setOrigin(0, 1);
        icon.on('pointerover', () => {
          tip.setText(presentation.tooltip).setVisible(true);
        });
        icon.on('pointerout', () => tip.setVisible(false));
        c.add([icon, stack]);
      });
      const required = getDungeonCardKillsRequired(this.dungeon.state.cardState);
      c.add(this.add.text(24, y - 58 - Math.max(0, rows - 1) * 24, formatDungeonCardStatus(this.dungeon.state.cardState.cards.length, this.dungeon.state.cardState.killsTowardNext, required, this.dungeon.state.cardState.pendingDraws), {
        fontFamily: 'Orbitron', fontSize: '10px', color: '#ffd7a3'
      }).setOrigin(0, 1));
      return;
    }
    if (isDiceCardGamemode(this.activeRandomModifier)) {
      const playerCardKeys = [...this.activeDiceCardKeysByOwner.player];
      const enemyCardKeys = [...this.activeDiceCardKeysByOwner.enemy];
      renderSide(playerCardKeys, false);
      renderSide(enemyCardKeys, true);
    }
  }

private renderDice() {
    this.renderBoardDice();
    const playerDice = getBoardDice(this.gameState, 'player');
    const playerLoadoutDice = this.gameState.dice.filter((die) => die.ownerId === 'player');
    const livingPlayerDice = playerLoadoutDice.filter((die) => !die.isDestroyed);
    const statusDice = this.activeChallenge === 'dungeon'
      ? playerLoadoutDice
      : this.gameState.turn > 1 || this.gameState.combatPhase === 'attacking'
        ? livingPlayerDice
        : playerDice;
    this.renderDiceStatusPanel(this.playerStatusPanel, statusDice, 'YOUR DICE', true, 'player');
  }

private renderDiceStatusPanel(
    panel: Phaser.GameObjects.Container,
    dice: DiceInstanceState[],
    title: string,
    centered: boolean,
    side: 'player' | 'enemy',
    hardDebuffLines: readonly string[] = []
  ) {
    if (!panel?.active) return;
    const previousOffset = this.dicePreviewViews[side]?.scrollOffset ?? 0;
    this.destroyDicePreviewView(side);
    panel.removeAll(true);
    const ownerName = centered ? this.playerDisplayName : this.enemyDisplayName;
    const metrics = getDicePreviewScrollMetrics(dice.length, previousOffset);
    const titleLabel = metrics.maxScroll > 0 ? `${title}  ↕ SCROLL` : title;
    panel.add(this.add.text(0, 0, ownerName, { fontFamily: 'Orbitron', fontSize: '12px', color: PALETTE.text }).setOrigin(centered ? 0.5 : 0, 0));
    panel.add(this.add.text(0, 16, titleLabel, { fontFamily: 'Orbitron', fontSize: '13px', color: PALETTE.accentSoft }).setOrigin(centered ? 0.5 : 0, 0));
    let viewportTop = 36;
    if (hardDebuffLines.length > 0) {
      const hardTitle = this.add.text(0, 34, 'HARD DEBUFFS', {
        fontFamily: 'Orbitron',
        fontSize: '9px',
        color: '#ff9f6a'
      }).setOrigin(centered ? 0.5 : 0, 0);
      const hardBody = this.add.text(0, 46, hardDebuffLines.join('\n'), {
        fontFamily: 'Orbitron',
        fontSize: '8px',
        color: '#ffd7a3',
        lineSpacing: 1,
        wordWrap: { width: centered ? 350 : 230 }
      }).setOrigin(centered ? 0.5 : 0, 0);
      panel.add([hardTitle, hardBody]);
      viewportTop = 46 + hardBody.height + 6;
    }
    const content = this.add.container(0, viewportTop - metrics.scrollOffset);
    panel.add(content);
    dice.forEach((diceUnit, index) => {
      const visual = this.transforms.getTransformedVisual(diceUnit);
      const def = this.getDefinitionForInstance(diceUnit);
      const baseDef = this.getBaseDefinitionForInstance(diceUnit) ?? def;
      const baseTitle = baseDef?.title ?? diceUnit.typeId;
      const dieTitle = baseTitle.endsWith('Dice') ? baseTitle.slice(0, -4).trim() : baseTitle;
      const classLevel = this.instanceClassLevels.get(diceUnit.instanceId) ?? 1;
      const shieldHp = this.getTotalShieldHp(diceUnit.instanceId);
      const shieldTag = shieldHp > 0 ? ` | SH ${formatCompact(shieldHp)}` : '';
      const status = diceUnit.isDestroyed ? 'DEFEATED' : `${formatCompact(diceUnit.currentHealth)}/${formatCompact(diceUnit.maxHealth)} HP${shieldTag}${visual?.symbol ? ` ${visual.symbol}` : ''}`;
      const dungeonElite = this.activeChallenge === 'dungeon' && this.isBossDie(diceUnit);
      const classLabel = dungeonElite
        ? ` D${getDungeonEliteDieSides(this.dungeon.state.wave, this.dungeon.state.hard)}`
        : classLevel > 15 ? ` C${classLevel}` : ` C${classLevel}/15`;
      const bodySides = this.getDungeonCardEffectsForDie(diceUnit)?.bodySides ?? 0;
      const bodyLabel = bodySides > 0 ? ` • D${bodySides}` : '';
      content.add(this.add.text(0, index * metrics.rowHeight, `${dieTitle}${bodyLabel}${classLabel}: ${status}`, { fontFamily: 'Orbitron', fontSize: '11px', color: diceUnit.isDestroyed ? PALETTE.danger : (visual?.accent ?? PALETTE.textMuted) }).setOrigin(centered ? 0.5 : 0, 0));
    });
    const left = centered ? panel.x - 190 : panel.x;
    const width = centered ? 380 : 240;
    const top = panel.y + viewportTop;
    const mask = this.make.graphics({ x: 0, y: 0 }, false);
    mask.fillStyle(0xffffff, 1).fillRect(left, top, width, metrics.viewportHeight);
    content.setMask(mask.createGeometryMask());
    content.y = viewportTop - metrics.scrollOffset;
    this.dicePreviewViews[side] = {
      content,
      mask,
      left,
      top,
      width,
      viewportTop,
      viewportHeight: metrics.viewportHeight,
      rowHeight: metrics.rowHeight,
      maxScroll: metrics.maxScroll,
      scrollOffset: metrics.scrollOffset
    };
  }

private destroyDicePreviewView(side: 'player' | 'enemy') {
    const view = this.dicePreviewViews[side];
    if (!view) return;
    if (view.content.active) view.content.clearMask();
    view.mask.destroy();
    delete this.dicePreviewViews[side];
  }

private destroyDicePreviewViews() {
    (['player', 'enemy'] as const).forEach((side) => this.destroyDicePreviewView(side));
    this.dicePreviewViews = {};
  }

private releaseDicePreviewWheelHandler() {
    if (!this.dicePreviewWheelHandler) return;
    this.input.off('wheel', this.dicePreviewWheelHandler);
    this.dicePreviewWheelHandler = null;
  }

private handleDicePreviewWheel(pointer: Phaser.Input.Pointer, dy: number) {
    if (this.modalContainer?.active || dy === 0) return;
    (['player', 'enemy'] as const).forEach((side) => {
      const view = this.dicePreviewViews[side];
      if (!view || view.maxScroll <= 0) return;
      if (pointer.x < view.left || pointer.x > view.left + view.width) return;
      if (pointer.y < view.top || pointer.y > view.top + view.viewportHeight) return;
      view.scrollOffset = Phaser.Math.Clamp(view.scrollOffset - dy * 0.45, 0, view.maxScroll);
      view.content.y = view.viewportTop - view.scrollOffset;
    });
  }


private resolveLoadoutTalentIndex(definition: DiceDefinition, classLevel: number): number | null {
    if (areTalentsSuppressedForChallenge(this.activeChallenge)) return null;
    const equipped = getEquippedTalentIndex(this, definition, classLevel);
    if (!this.singleplayer.shouldRandomizeLoadoutAndClassUps()) return equipped;
    const owned = getOwnedTalentIndices(this, definition, classLevel);
    if (owned.length === 0) return null;
    return securePick([null, ...owned]) ?? null;
  }

private pickRandomLoadout(pool: DiceDefinition[], useDifficultyRarityRules: boolean): DiceDefinition[] {
    const weightedPool = useDifficultyRarityRules ? this.buildDifficultyWeightedPool(pool) : [...pool];
    const arr = [...weightedPool];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = secureRandomBetween(0, i);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }

    const selected: DiceDefinition[] = [];
    const used = new Set<string>();
    for (const def of arr) {
      if (selected.length >= 5) break;
      if (!used.has(def.typeId)) {
        selected.push(def);
        used.add(def.typeId);
      }
    }

    let safety = 0;
    while (selected.length < 5 && arr.length > 0 && safety++ < 100) {
      const pick = securePick(arr);
      if (!pick) continue;
      selected.push(pick);
    }

    return selected.slice(0, 5);
  }

private pickDungeonEnemyDefs(allDefinitions: DiceDefinition[]): DiceDefinition[] {
    const count = Math.max(1, this.dungeon.state.enemyClasses.length);
    const resolveDefinition = (typeId: string): DiceDefinition | undefined => (
      this.definitions.get(typeId as DiceTypeId)
      ?? allDefinitions.find((definition) => definition.typeId === typeId)
      ?? (this.cache.json.get(`dice:${typeId}`) as DiceDefinition | undefined)
    );
    const bossDef = this.dungeon.state.boss ? resolveDefinition(this.dungeon.state.boss) : undefined;
    const minionType = this.dungeon.state.bossRole === 'mini' ? this.dungeon.state.bossMinionType : null;
    const minionDef = minionType ? resolveDefinition(minionType) : undefined;
    const pool = allDefinitions.filter((definition) =>
      definition.isBoss !== true && definition.isMinion !== true
    );
    const typeIds = pickDungeonEnemyTypeIds({
      eventKey: this.dungeon.state.eventKey,
      sessionSeed: this.dungeon.state.sessionSeed || undefined,
      wave: this.dungeon.state.wave,
      hard: this.dungeon.state.hard,
      count,
      poolTypeIds: pool.map((definition) => definition.typeId),
      bossTypeId: this.dungeon.state.boss,
      miniBossTypeId: this.dungeon.state.bossRole === 'mini' ? this.dungeon.state.bossMinionType : null
    });
    const byTypeId = new Map(pool.map((definition) => [definition.typeId, definition] as const));
    const selected = typeIds.flatMap((typeId) => {
      const definition = typeId === this.dungeon.state.boss
        ? bossDef
        : this.dungeon.state.bossRole === 'mini' && typeId === this.dungeon.state.bossMinionType
          ? minionDef
          : byTypeId.get(typeId) ?? resolveDefinition(typeId);
      return definition ? [definition] : [];
    });
    for (const definition of [...pool].sort((a, b) => (a.typeId < b.typeId ? -1 : a.typeId > b.typeId ? 1 : 0))) {
      if (selected.length >= count) break;
      selected.push(definition);
    }
    return selected.slice(0, count);
  }

private pickDailySeededLoadout(pool: DiceDefinition[], label: string): DiceDefinition[] {
    const weighted = this.buildDifficultyWeightedPool(pool);
    const byId = new Map(weighted.map((d) => [d.typeId, d]));
    const unique = [...new Set(weighted.map((d) => d.typeId))].sort();
    const selected: DiceDefinition[] = [];
    for (let i = 0; i < 5 && unique.length > 0; i++) {
      const idx = getDailySeededIndex(this.activeDailyKey, `${label}-loadout-${i}`, unique.length);
      const typeId = unique.splice(idx, 1)[0];
      const def = byId.get(typeId);
      if (def) selected.push(def);
    }
    return selected.slice(0, 5);
  }

private buildDifficultyWeightedPool(pool: DiceDefinition[]): DiceDefinition[] {
    const allowed = pool.filter((definition) => {
      if (this.configDifficulty === 'Baby') return definition.rarity !== 'Epic' && definition.rarity !== 'Legendary';
      if (this.configDifficulty === 'Easy') return definition.rarity !== 'Legendary';
      if (this.configDifficulty === 'Nightmare') return definition.rarity !== 'Common';
      return true;
    });

    const source = allowed.length >= 5 ? allowed : pool;
    return source.flatMap((definition) => {
      let weight = 2;
      if (this.configDifficulty === 'Hard' && definition.rarity === 'Common') weight = 1;
      if (this.configDifficulty === 'Nightmare' && definition.rarity === 'Uncommon') weight = 1;
      return Array.from({ length: weight }, () => definition);
    });
  }

private isWithinSupportRadius(source: DiceInstanceState, target: DiceInstanceState, radius: number | undefined): boolean {
    return isWithinGridRadius(source, target, radius, (die) => this.getFootprintForDie(die as DiceInstanceState));
  }

private selectAllyAttackRecipient(source: DiceInstanceState, state: MatchBattleState, _bonus: number, skillTargeting?: DiceTargetingMode, radius?: number): DiceInstanceState | undefined {
    const definition = this.getConditionedDefinitionForInstance(source);
    const meta = definition ? getRuntimeSkillMeta(definition) : undefined;
    const mode = skillTargeting ?? meta?.grantAttacksTargeting ?? meta?.skillTargeting ?? 'Random';
    const candidates = state.dice
      .filter((die) => die.ownerId === source.ownerId && die.instanceId !== source.instanceId && die.zone === 'board' && !die.isDestroyed && Boolean(die.gridPosition))
      .filter((die) => this.isWithinSupportRadius(source, die, radius))
      .map((die) => ({ die: die as DiceInstanceState & { gridPosition: { row: number; col: number } }, distance: this.getAllyHealingDistance(source, die) }));
    return this.selectTargetCandidate(candidates, mode);
  }

private selectFoeAttackRecipient(source: DiceInstanceState, state: MatchBattleState, skillTargeting?: DiceTargetingMode): DiceInstanceState | undefined {
    const definition = this.getConditionedDefinitionForInstance(source);
    const meta = definition ? getRuntimeSkillMeta(definition) : undefined;
    const mode = skillTargeting ?? meta?.grantAttacksToFoeTargeting ?? meta?.skillTargeting ?? 'Random';
    const targetOwner = source.ownerId === 'player' ? 'enemy' : 'player';
    const candidates = state.dice
      .filter((die) => die.ownerId === targetOwner && die.zone === 'board' && !die.isDestroyed && Boolean(die.gridPosition))
      .map((die) => ({ die: die as DiceInstanceState & { gridPosition: { row: number; col: number } }, distance: this.getAttackDistance(source, die) }));
    return this.selectTargetCandidate(candidates, mode);
  }

private grantFoeAttacks(source: DiceInstanceState, amount: number, state: MatchBattleState, skillTargeting?: DiceTargetingMode): MatchBattleState {
    if (!Number.isFinite(amount) || amount <= 0) return state;
    const recipient = this.selectFoeAttackRecipient(source, state, skillTargeting);
    if (!recipient) return state;
    this.recordGrantedAttackCount(recipient.instanceId, amount);
    return {
      ...state,
      dice: state.dice.map((die) => die.instanceId === recipient.instanceId
        ? { ...die, attacksRemaining: die.attacksRemaining + amount, hasFinishedAttacking: false }
        : die)
    };
  }

private playSkillSfxForDie(die: DiceInstanceState, providedMeta?: ReturnType<typeof getRuntimeSkillMeta>) {
    const definition = this.getDefinitionForInstance(die);
    if (!definition) return;
    const meta = providedMeta ?? getRuntimeSkillMeta(definition);
    AudioManager.playSfx(this, meta.skillSfxKey ?? AUDIO_KEYS.skillTrigger);
  }

private playPhaseSkillSfxForDie(die: DiceInstanceState, meta: ReturnType<typeof getRuntimeSkillMeta>) {
    if (meta.skillSfxKey) AudioManager.playSfx(this, meta.skillSfxKey);
  }

private playSplashSfxForDie(_die: DiceInstanceState, meta: ReturnType<typeof getRuntimeSkillMeta>) {
    if (meta.skillSfxKey) AudioManager.playSfx(this, meta.skillSfxKey);
  }

private playPassiveSkillSfxForDie(die: DiceInstanceState, providedMeta?: ReturnType<typeof getRuntimeSkillMeta>) {
    const definition = this.getDefinitionForInstance(die);
    if (!definition) return;
    const meta = providedMeta ?? getRuntimeSkillMeta(definition);
    AudioManager.playSfx(this, meta.passiveSkillSfxKey ?? meta.skillSfxKey ?? AUDIO_KEYS.skillTrigger);
  }

private refreshHandDieVisuals() {
    this.handDice.forEach((container, instanceId) => {
      const die = this.getPlayerHandDie(instanceId);
      if (die) this.applyHandDieTransformVisual(container, die);
    });
  }

private getEffectiveAttackRange(die: DiceInstanceState, definition = this.getDefinitionForInstance(die)): number {
    if (!definition) return 0;
    const transform = this.transforms.getFlags(die, definition);
    const activeTransformIndex = this.transforms.getIndex(die.instanceId);
    const transformedStats = activeTransformIndex !== undefined && transform.isTransformed
      ? definition.transformStats?.[activeTransformIndex]
      : undefined;
    const baseRange = transformedStats?.range !== undefined
      ? (definition.transformIndex !== undefined ? definition.range : transformedStats.range)
      : definition.range;
    return getFootprintAdjustedRange(baseRange, this.getFootprintForDie(die));
  }

private getRangeCoverageText(die: DiceInstanceState): string {
    const definition = this.getDefinitionForInstance(die);
    if (!definition || !die.gridPosition) return `${this.getCombatDieName(die)} range unavailable.`;
    const targetOwner = die.ownerId === 'player' ? 'enemy' : 'player';
    const range = Math.max(1, this.getEffectiveAttackRange(die, definition));
    const attackerFootprint = this.getFootprintForDie(die);
    const coveredTiles: string[] = [];
    const coveredColumns = new Set<number>();
    const coveredRows = new Set<number>();
    for (let row = 0; row < GRID_SIZE; row++) {
      for (let col = 0; col < GRID_SIZE; col++) {
        const proxyTarget: DiceInstanceState = {
          ...die,
          instanceId: `${die.instanceId}:range-proxy:${targetOwner}:${row}:${col}`,
          ownerId: targetOwner,
          gridPosition: { row, col }
        };
        if (this.getAttackDistance(die, proxyTarget, attackerFootprint, 1) > range) continue;
        coveredTiles.push(`${row},${col}`);
        coveredColumns.add(col);
        coveredRows.add(row);
      }
    }
    const columnText = coveredColumns.size > 0 ? [...coveredColumns].sort((left, right) => left - right).map((col) => col + 1).join(', ') : 'none';
    const rowText = coveredRows.size === 0
      ? 'no rows'
      : coveredRows.size === GRID_SIZE
      ? 'all rows'
      : `rows ${[...coveredRows].sort((left, right) => left - right).map((row) => row + 1).join(', ')}`;
    const tintName = die.ownerId === 'player' ? 'blue' : 'red';
    return `${this.getCombatDieName(die)} C${this.instanceClassLevels.get(die.instanceId) ?? 1} range ${range}: ${tintName} coverage hits ${coveredTiles.length}/25 enemy tiles (columns ${columnText}, ${rowText}).`;
  }

private formatOrdinal(value: number): string {
    const mod100 = value % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
    switch (value % 10) {
      case 1: return `${value}st`;
      case 2: return `${value}nd`;
      case 3: return `${value}rd`;
      default: return `${value}th`;
    }
  }

private writeHeatwaveFeedback(
    attacker: DiceInstanceState,
    hits: Array<{ target: DiceInstanceState; dealt: number; critical?: boolean }>
  ) {
    if (hits.length === 0) return;
    const sourceName = this.getCombatDieName(attacker);
    if (hits.length === 1) {
      const entry = hits[0];
      if (!entry) return;
      this.battleHud?.log(`${sourceName} scorches ${this.getCombatDieName(entry.target)} nearby for ${formatCombatAmount(entry.dealt, entry.critical, 'damage')}!`);
      return;
    }
    const victimText = hits.map(({ target, dealt }) => `${this.getCombatDieName(target)} (damage: ${formatCompact(dealt)})`);
    const totalDamage = hits.reduce((sum, hit) => sum + hit.dealt, 0);
    const anyCritical = hits.some((hit) => hit.critical);
    const victimList = `${victimText.slice(0, -1).join(', ')}${victimText.length > 2 ? ',' : ''} and ${victimText[victimText.length - 1] ?? ''}`;
    this.battleHud?.log(`${sourceName} scorches ${victimList} for ${formatCombatAmount(totalDamage, anyCritical, 'total damage')}!`);
  }

private showDamageText(target: DiceInstanceState, amount: number, color = '#ffdf7a', textOverride?: string, absorbed = 0) {
    const critical = this.criticalDamageTextByInstance.delete(target.instanceId);
    const shieldAbsorbed = (this.shieldDamageTextByInstance.get(target.instanceId) ?? 0) + Math.max(0, absorbed);
    this.shieldDamageTextByInstance.delete(target.instanceId);
    const visibleDamage = Number(amount) || 0;
    if (critical) color = '#ff3333';
    if (!target.gridPosition || (visibleDamage <= 0 && shieldAbsorbed <= 0 && !textOverride)) return;
    const center = this.getTileCenter(target);
    if (!center) return;
    const damageLabel = textOverride
      ?? (shieldAbsorbed > 0
        ? visibleDamage > 0 ? `-${formatCompact(visibleDamage)}\n(-${formatCompact(shieldAbsorbed)})` : `-${formatCompact(shieldAbsorbed)}`
        : `-${formatCompact(visibleDamage)}`);
    if (shieldAbsorbed > 0 && !textOverride && !critical) color = '#7ddcff';
    this.showFloatingText(center.x, center.y - 18, damageLabel, color);
  }

private showHeadshotText(target: DiceInstanceState) {
    const center = this.getTileCenter(target);
    if (center) this.showHeadshot(center.x, center.y - 40);
  }

private showHealText(target: DiceInstanceState, amount: number, critical = false) {
    const fallbackHand = target.ownerId === 'player' ? this.handDice.get(target.instanceId) : undefined;
    const center = this.getTileCenter(target);
    if (!center && !fallbackHand) return;
    const x = center?.x ?? fallbackHand!.x;
    const y = center ? center.y - 18 : fallbackHand!.y - 24;
    this.showFloatingHealText(x, y, `+${formatCompact(amount)}`, critical);
  }

private showRangeHighlights(die: DiceInstanceState) {
    this.toggleRangeHighlights(die);
  }

private showDieInfoPopup(die: DiceInstanceState) {
    const liveDie = this.gameState.dice.find((candidate) => candidate.instanceId === die.instanceId) ?? die;
    const definition = this.getDefinitionForInstance(liveDie);
    if (!definition) return;
    if (this.dieInfoPopupInstanceId === liveDie.instanceId && this.dieInfoPopup) {
      this.dieInfoPopupTimer?.remove(false);
      this.dieInfoPopup.destroy(true);
      this.dieInfoPopup = null;
      this.dieInfoPopupInstanceId = null;
      return;
    }
    this.dieInfoPopupTimer?.remove(false);
    this.dieInfoPopup?.destroy(true);
    const { width } = this.scale;
    const activeBuffs = this.getActiveBuffSummaryForDie(liveDie);
    const attackCountBuffs = this.getAttackCountBuffLines(liveDie);
    const statusEffects = this.getStatusEffectSummaryForDie(liveDie);
    const hardDebuffs = this.getDungeonDebuffLinesForDie(liveDie);
    const baseDefinition = this.getBaseDefinitionForInstance(liveDie) ?? definition;
    const combatBaseDefinition = this.getCombatBaseDefinition(liveDie) ?? baseDefinition;
    const baseMeta = getRuntimeSkillMeta(combatBaseDefinition);
    const { isTransformed } = this.transforms.getFlags(liveDie, definition);
    const isAlternateTransformed = isTransformed;
    const activeTransformIndex = isAlternateTransformed ? this.transforms.getIndex(liveDie.instanceId) : undefined;
    const transformedStats = activeTransformIndex !== undefined ? baseDefinition.transformStats?.[activeTransformIndex] : undefined;
    const displayTitle = isAlternateTransformed && transformedStats?.title ? transformedStats.title : baseDefinition.title;
    const displayDefinition = getTransformedDisplayDefinition({
      baseDefinition: combatBaseDefinition,
      currentDefinition: definition,
      transformIndex: activeTransformIndex,
      isTransformed: isAlternateTransformed,
      applyDungeonCardDefinition: (candidate) => this.applyDungeonCardDefinitionForOwner(
        candidate,
        liveDie.ownerId,
        this.instanceClassLevels.get(liveDie.instanceId) ?? 1
      )
    });
    const skillDefinition = displayDefinition;
    const skillMeta = getRuntimeSkillMeta(skillDefinition);
    const offenseMultiplier = this.getOffenseMultiplier(liveDie);
    const skillDamageMultiplier = this.getDiceCardSkillDamageMultiplier(liveDie);
    const basicAttackBonus = this.getBasicAttackDamageBonus(liveDie);
    const effectiveAtk = applyStatModifiers(displayDefinition.attack, 1, basicAttackBonus, offenseMultiplier * this.getDungeonCardAttackMultiplier(liveDie));
    const soulCount = baseMeta.canConjureSouls ? this.getConjuredSoulCount(liveDie, baseMeta) : 0;
    const soulCap = baseMeta.maxSouls;
    const soulFestMultiplier = this.getDungeonCardEffectsForDie(liveDie)?.soulBonusMultiplier ?? 1;
    const soulBoost = baseMeta.soulBoostPercent !== undefined && soulCount > 0 ? ` (+${formatPercent(baseMeta.soulBoostPercent * soulFestMultiplier * soulCount)} stats)` : '';
    const soulNote = baseMeta.canConjureSouls ? `SOULS ${soulCount}${baseMeta.noMaxSouls || soulCap === undefined ? '' : `/${soulCap}`}${soulBoost}` : '';
    const skillFlags = resolveSkillHookFlags(skillMeta);
    const scopeStacks = skillFlags.hasScope ? this.getScopeStacksForDie(liveDie) : 0;
    const scopeCap = skillMeta.maxScopeStacks;
    const scopeBonus = scopeStacks * Math.max(0, skillMeta.scopeDamageIncreasePerStack ?? 0);
    const scopeNote = skillFlags.hasScope
      ? `SCOPE STACKS ${scopeStacks}${scopeCap === undefined ? '' : `/${scopeCap}`}${scopeBonus > 0 ? ` (+${formatPercent(scopeBonus)} scope damage)` : ''}`
      : '';
    const reviveNote = this.getDungeonCardReviveNote(liveDie);
    const stats = this.add.text(width / 2, 50, formatDiceInfoStats({
      title: displayTitle,
      currentHealth: liveDie.currentHealth,
      maxHealth: liveDie.maxHealth,
      attack: effectiveAtk,
      range: this.getEffectiveAttackRange(liveDie, displayDefinition),
      footprint: this.getFootprintForDefinition(definition),
      targetingMode: displayDefinition.targetingMode
    }), {
      fontFamily: 'Orbitron',
      fontSize: '13px',
      color: PALETTE.text
    }).setOrigin(0.5);
    const activeSlots = this.getActiveManaSlots(liveDie);
    const activeManaLines = activeSlots.map((slot) => `${slot.title} ${clampActiveMana(this.getActiveMana(liveDie.instanceId, slot.key), slot.manaNeeded)}/${slot.manaNeeded}`);
    const timedShieldHp = this.shieldHpByInstance.get(liveDie.instanceId) ?? 0;
    const permanentShieldHp = this.permanentShieldHpByInstance.get(liveDie.instanceId) ?? 0;
    const shieldHp = timedShieldHp + permanentShieldHp;
    const shieldTurns = this.shieldDurationTurnsByInstance.get(liveDie.instanceId);
    const shieldDurationNote = timedShieldHp > 0 && shieldTurns !== undefined
      ? ` (${shieldTurns} turn${shieldTurns === 1 ? '' : 's'})`
      : '';
    const shieldNote = shieldHp > 0 ? `SHIELD ${formatCompact(shieldHp)}${shieldDurationNote}` : '';
    const formatSkillType = (value: string) => value.replace(/([a-z])([A-Z])/g, '$1 $2');
    const classLevel = this.instanceClassLevels.get(liveDie.instanceId) ?? 1;
    const visibleSkills = skillDefinition.skills.filter((skill) => {
      const lockClass = getSkillLockClass(skill);
      return lockClass === undefined || classLevel >= lockClass;
    });
    const transformStats = activeTransformIndex !== undefined ? baseDefinition.transformStats?.[activeTransformIndex] : undefined;
    const formSkillsComingSoon = isSkillListComingSoon(transformStats?.skillsComingSoon);
    const skillSubheader = formatSkillSubheader({
      soul: soulNote,
      revive: reviveNote,
      scope: scopeNote,
      shield: shieldNote
    });
    const descriptionContext: SkillDescriptionContext = {
      diceDefinitions: Object.fromEntries([...getAllDiceDefinitions(this), ...getExclusiveDiceDefinitions(this)].map((candidate) => [candidate.typeId, candidate])),
      poolDefinitions: Object.fromEntries(getPoolDefinitions(this).map((candidate) => [candidate.typeId, candidate])),
      classLevel,
      isBoss: baseDefinition.isBoss === true
    };
    const skillDescription = formSkillsComingSoon
      ? 'Coming soon...'
      : visibleSkills.length === 0
      ? 'This dice does not have any special skills.'
      : visibleSkills.map((skill) =>
        `${skill.title} (${formatSkillType(skill.type)}): ${getClassScaledSkillDescription(skillDefinition, skill, skillDamageMultiplier, undefined, descriptionContext)}`
      ).join(' | ');
    const desc = this.add.text(width / 2, 78, `${skillSubheader ? `${skillSubheader}\n` : ''}${skillDescription}`, {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: PALETTE.textMuted,
      wordWrap: { width: 530 }
    }).setOrigin(0.5, 0);
    const panelTop = 24;
    let nextBuffY = desc.y + desc.height + 8;
    const popupElements: Phaser.GameObjects.GameObject[] = [stats, desc];
    if (activeManaLines.length > 0) {
      const manaText = this.add.text(width / 2, nextBuffY, `Mana: ${activeManaLines.join('  •  ')}`, {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: '#9ed0ff',
        align: 'center',
        wordWrap: { width: 530 }
      }).setOrigin(0.5, 0);
      popupElements.push(manaText);
      nextBuffY += manaText.height + 4;
    }
    if (statusEffects.length > 0) {
      const status = this.add.text(width / 2, nextBuffY, `Status Effects: ${statusEffects.join('  •  ')}`, {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: '#8fd5ff',
        align: 'center',
        wordWrap: { width: 530 }
      }).setOrigin(0.5, 0);
      popupElements.push(status);
      nextBuffY += status.height + 4;
    }
    if (hardDebuffs.length > 0) {
      const debuffs = this.add.text(width / 2, nextBuffY, `HARD DEBUFFS: ${hardDebuffs.join('  •  ')}`, {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: '#ff9f6a',
        align: 'center',
        wordWrap: { width: 530 }
      }).setOrigin(0.5, 0);
      popupElements.push(debuffs);
      nextBuffY += debuffs.height + 4;
    }
    if (activeBuffs.length > 0) {
      const buffs = this.add.text(width / 2, nextBuffY, `Active Buffs: ${activeBuffs.join('  •  ')}`, {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: '#f0c36a',
        align: 'center',
        wordWrap: { width: 530 }
      }).setOrigin(0.5, 0);
      popupElements.push(buffs);
      nextBuffY += buffs.height + 4;
    }
    attackCountBuffs.forEach((buff, index) => {
      const label = this.add.text(width / 2, nextBuffY + index * 14, buff.text, {
        fontFamily: 'Orbitron',
        fontSize: '10px',
        color: buff.color,
        align: 'center'
      }).setOrigin(0.5, 0);
      popupElements.push(label);
    });
    if (attackCountBuffs.length > 0) nextBuffY += attackCountBuffs.length * 14 + 4;
    const panelHeight = Math.max(112, nextBuffY - panelTop + 12);
    const panel = this.add.rectangle(width / 2, panelTop + panelHeight / 2, 560, panelHeight, 0x102434, 0.95).setStrokeStyle(2, 0x406987);
    popupElements.unshift(panel);
    this.dieInfoPopup = this.add.container(0, 0, popupElements).setDepth(330).setScale(0.96).setAlpha(0);
    this.dieInfoPopupInstanceId = liveDie.instanceId;
    this.tweens.add({ targets: this.dieInfoPopup, alpha: 1, scaleX: 1, scaleY: 1, duration: 120, ease: 'Back.Out' });
    this.dieInfoPopupTimer = this.time.delayedCall(2200, () => {
      if (!this.dieInfoPopup) return;
      this.tweens.add({ targets: this.dieInfoPopup, alpha: 0, scaleX: 0.98, scaleY: 0.98, duration: 140, ease: 'Sine.In', onComplete: () => {
        this.dieInfoPopup?.destroy(true);
        this.dieInfoPopup = null;
        this.dieInfoPopupInstanceId = null;
      } });
    });
  }

private playTurnBanner(text: string) {
    if (!this.sys.isActive()) return;
    const { width } = this.scale;
    const banner = this.add.text(width / 2, -80, text, {
      fontFamily: 'Orbitron',
      fontSize: '40px',
      color: PALETTE.accent
    }).setOrigin(0.5).setDepth(300);
    this.tweens.add({ targets: banner, y: this.scale.height / 2, duration: 300, ease: 'Cubic.easeOut' });
    this.time.delayedCall(1100, () => {
      if (!this.sys.isActive() || !banner.scene) return;
      this.tweens.add({ targets: banner, y: this.scale.height + 80, alpha: 0, duration: 300, ease: 'Cubic.easeIn', onComplete: () => banner.destroy() });
    });
  }

private updateCombatTimerUi() {
    if (!this.sys.isActive()) return;
    if (this.combatTimerText && !this.combatTimerText.active) {
      this.combatTimerText = null;
    }
    if (this.isMultiplayerMatch) {
      this.combatTimerText?.setVisible(false);
      return;
    }
    if (!this.gameUiContainer?.active) return;
    if (!this.combatTimerText) {
      this.combatTimerText = this.add.text(this.scale.width / 2, 92, '', {
        fontFamily: 'Orbitron',
        fontSize: '18px',
        color: '#ffcf7a'
      }).setOrigin(0.5).setDepth(220);
      this.gameUiContainer?.add(this.combatTimerText);
    }
    const secs = Math.max(0, Math.ceil(this.combatTimeRemainingMs / 1000));
    this.combatTimerText.setText(`COMBAT ${secs}s`);
    this.combatTimerText.setVisible(this.gamePhase.stage === 'combat');
  }

private getCurrentDungeonSpeedMultiplier() {
    return this.activeChallenge === 'dungeon' ? getDungeonSpeedMultiplier(this.dungeon.state.wave, this.dungeon.state.hard) : 1;
  }

private syncMusicEffects() {
    if (!this.sys.isActive()) return;
    const effects = this.activeChallenge === 'dungeon'
      ? getDungeonMusicEffects(this.dungeon.state.wave, this.dungeon.state.hard)
      : { speed: 1, pitch: 0 };
    AudioManager.setMusicRate(this, effects.speed / Math.pow(2, effects.pitch / 12));
    AudioManager.setMusicPitch(this, effects.pitch);
  }

private getCombatPacingMultiplier() {
    if (this.gamePhase.stage !== 'combat') return 1;
    return this.getCurrentDungeonSpeedMultiplier() * getCombatTimeSpeedMultiplier(this.combatTimeRemainingMs);
  }

private async delayCombatVisualPaced(ms: number): Promise<void> {
    const pacingMultiplier = this.getCombatPacingMultiplier();
    await this.delay(Math.max(1, Math.floor(ms / pacingMultiplier)));
  }

private async delayCombatPaced(ms: number): Promise<boolean> {
    if (!this.sys.isActive()) return false;
    const prevMs = this.combatTimeRemainingMs;
    const pacingMultiplier = this.getCombatPacingMultiplier();
    const actualDelay = Math.max(1, Math.floor(ms / pacingMultiplier));
    this.combatTimeRemainingMs = Math.max(0, prevMs - actualDelay);

    const prevSeconds = Math.ceil(prevMs / 1000);
    const nextSeconds = Math.ceil(this.combatTimeRemainingMs / 1000);
    if (!this.combatCountdownTriggered && prevMs > 15_000 && this.combatTimeRemainingMs <= 15_000) {
      this.combatCountdownTriggered = true;
    }
    for (let second = prevSeconds - 1; second >= nextSeconds; second--) {
      if (second === 30 || second === 15) {
        AudioManager.playSfx(this, AUDIO_KEYS.gameTimerTick, { volume: 0.62 });
      } else if (second < 10 && second > 0) {
        AudioManager.playSfx(this, AUDIO_KEYS.gameCountdown, { volume: 0.62 });
      }
    }
    this.updateCombatTimerUi();
    this.syncMusicEffects();
    await this.delay(actualDelay);
    return this.combatTimeRemainingMs > 0 && this.sys.isActive();
  }

private async resolveCombatWin(combatEndResolved = false): Promise<boolean> {
    if (!this.checkWinConditions()) return false;
    if (this.activeChallenge !== 'dungeon' || !this.dungeonVictoryPending) return true;
    this.dungeonVictoryPending = false;
    if (!combatEndResolved) {
      await this.applyCombatEndSkills();
      this.applyFountainOfLoveCombatEndHealing();
      this.applyDungeonCardCombatEndRegen();
      this.applyDungeonDebuffCombatEndRegen();
      const playerLiving = getLivingDiceCount(this.gameState, 'player');
      if (playerLiving === 0) {
        this.endGame('defeat', getLivingDiceCount(this.gameState, 'enemy') === 0
          ? 'Mutual destruction — no dice survived the wave.'
          : 'All your dice were defeated!');
        return true;
      }
      if (getLivingDiceCount(this.gameState, 'enemy') > 0) {
        this.dungeonVictoryPending = true;
        return false;
      }
    }
    this.endGame('victory', 'All enemy dice defeated!');
    return true;
  }

private checkWinConditions(): boolean {
    const playerLiving = getLivingDiceCount(this.gameState, 'player');
    const enemyLiving = getLivingDiceCount(this.gameState, 'enemy');
    const terminalOwner = getTerminalBattleOwner(playerLiving, enemyLiving);

    if (terminalOwner === 'mutual' && this.activeChallenge !== 'dungeon') {
      if (this.isMultiplayerMatch) this.finishMultiplayerMatch('draw', 'Mutual destruction — no dice survived.');
      else this.endGame('defeat', 'Mutual destruction — no dice survived the battle.');
      return true;
    }

    if (enemyLiving === 0) {
      if (this.activeChallenge === 'deucifer' && !this.deuciferBossSummoned) {
        return false;
      }
      if (this.activeChallenge === 'bossfight') {
        if (this.bossfightBossDefeatedThisTurn) return false;
        this.bossfightBossDefeatedThisTurn = true;
        this.bossfightPendingReward = { boss: this.bossfightCurrentBoss, level: this.bossfightLevel };
        completeBossfightLevel(this, this.bossfightCurrentBoss, this.bossfightLevel);
        this.endGame('victory', `${this.bossfightCurrentBoss} Lv.${this.bossfightLevel} defeated! Next stage unlocked.`);
        return true;
      }
      if (this.activeChallenge === 'dungeon') {
        if (playerLiving === 0) {
          this.endGame('defeat', 'Mutual destruction — no dice survived the wave.');
          return true;
        }
        this.dungeonVictoryPending = true;
        return true;
      }
      this.endGame('victory', 'All enemy dice defeated!');
      return true;
    }

    if (playerLiving === 0) {
      this.endGame('defeat', 'All your dice were defeated!');
      return true;
    }

    return false;
  }

private endGame(stage: MatchResultStage, message: string) {
    if (this.gamePhase.stage === 'victory' || this.gamePhase.stage === 'defeat' || this.gamePhase.stage === 'draw') return;
    if (this.activeChallenge !== 'dungeon') AudioManager.resetMusicEffects(this);
    if (this.matchStartedAtMs > 0 && Date.now() - this.matchStartedAtMs > SWEATY_MATCH_MS) {
      AchievementStore.unlock(this, 'that_was_sweaty');
    }
    this.gamePhase = { stage };
    let trophyLine = '';
    if (this.isMultiplayerMatch && this.multiplayerMatch) {
      const matchId = this.multiplayerMatch.matchId;
      const profile = ProfileStore.get(this);
      if (profile.lastTrophyMatchId !== matchId) {
        const delta = getTrophyMatchDelta(stage, profile.trophies, this.multiplayerMatch.opponentTrophies ?? profile.trophies);
        const nextTrophies = applyTrophyMatchDelta(profile.trophies, delta);
        ProfileStore.set(this, { trophies: nextTrophies, lastTrophyMatchId: matchId });
        trophyLine = formatTrophyMatchDelta(profile.trophies, nextTrophies);
      } else {
        trophyLine = `Trophy Road: ${formatTrophyCount(profile.trophies)} trophies (already recorded)`;
      }
    }
    this.multiplayerCountdownEvent?.remove(false);
    this.multiplayerCountdownEvent = null;
    this.multiplayerTimerText?.setVisible(false);

    if (this.activeChallenge === 'dungeon') {
      this.endDungeonRun(stage, message);
      return;
    }

    const versusBotVictory = stage === 'victory' && this.activeChallenge === null && !this.isMultiplayerMatch;
    const baseTokenReward = stage === 'victory' && this.activeChallenge === 'bossfight'
      ? 0
      : versusBotVictory
        ? this.singleplayer.getVictoryTokenReward(this.configDifficulty)
        : MATCH_TOKEN_REWARDS[stage];
    let tokenReward = baseTokenReward;
    let chipReward = 0;
    if (versusBotVictory) {
      const firstWinAward = this.singleplayer.getFirstWinAward(
        this.configDifficulty,
        this.singleplayer.hasClaimedBotFirstWin(this, this.configDifficulty)
      );
      if (firstWinAward) {
        tokenReward += firstWinAward.tokens;
        chipReward += firstWinAward.chips;
        this.singleplayer.markBotFirstWinClaimed(this, this.configDifficulty);
      }
    }
    if (stage === 'victory' && this.activeChallenge === 'daily') {
      const nextAchievements = AchievementStore.mutate(this, (state) => ({ ...state, dailyChallengeWins: state.dailyChallengeWins + 1 }));
      AchievementStore.unlock(this, 'challenger');
      if (nextAchievements.dailyChallengeWins >= 10) AchievementStore.unlock(this, 'problem_solver');
      setChallengeStatus(this, 'daily', 'completed', this.activeDailyKey);
      const dailyClaimKey = getChallengeClaimKey('daily', this.activeDailyKey);
      if (!hasChallengeRewardClaimed(this, dailyClaimKey)) {
        const reward = getChallengeReward('daily', this.dailyHard);
        tokenReward += reward.tokens;
        chipReward += reward.chips;
        markChallengeRewardClaimed(this, dailyClaimKey);
      }
    }
    if (stage === 'victory' && this.activeChallenge === 'deucifer') {
      AchievementStore.unlock(this, 'demonic_torment');
      setChallengeStatus(this, 'deucifer', 'completed', this.activeDailyKey);
      const deuciferClaimKey = getChallengeClaimKey('deucifer', this.activeDailyKey);
      if (!hasChallengeRewardClaimed(this, deuciferClaimKey)) {
        const reward = getChallengeReward('deucifer');
        tokenReward += reward.tokens;
        chipReward += reward.chips;
        markChallengeRewardClaimed(this, deuciferClaimKey);
      }
    }
    if (stage === 'victory' && this.activeChallenge === 'dopamine') {
      AchievementStore.unlock(this, 'hooked');
      setChallengeStatus(this, 'dopamine', 'completed', this.activeDailyKey);
      const dopamineClaimKey = getChallengeClaimKey('dopamine', this.activeDailyKey);
      if (!hasChallengeRewardClaimed(this, dopamineClaimKey)) {
        const reward = getChallengeReward('dopamine');
        tokenReward += reward.tokens;
        chipReward += reward.chips;
        markChallengeRewardClaimed(this, dopamineClaimKey);
      }
    }
    if (stage === 'victory' && this.activeChallenge === 'bossfight' && this.bossfightPendingReward) {
      const defeatedTier = this.bossfightPendingReward.level;
      AchievementStore.unlock(this, 'boss_slayer');
      if (defeatedTier >= 5) AchievementStore.unlock(this, 'boss_ripper');
      if (defeatedTier >= 10) AchievementStore.unlock(this, 'boss_hunter');
      const reward = claimBossfightReward(this, this.bossfightPendingReward.boss, this.bossfightPendingReward.level);
      tokenReward += reward.tokens;
      chipReward += reward.chips;
      this.bossfightPendingReward = null;
    }
    if (stage !== 'victory' && this.activeChallenge === 'daily') this.markChallengeFailed('daily');
    if (stage !== 'victory' && this.activeChallenge === 'deucifer') this.markChallengeFailed('deucifer');
    if (stage !== 'victory' && this.activeChallenge === 'dopamine') this.markChallengeFailed('dopamine');
    if (stage === 'victory') {
      const next = AchievementStore.mutate(this, (state) => ({ ...state, wins: state.wins + 1 }));
      AchievementStore.unlock(this, 'winner');
      if (next.wins >= 10) AchievementStore.unlock(this, 'veteran');
      if (next.wins >= 50) AchievementStore.unlock(this, 'master');
    }
    setDiceTokens(this, getDiceTokens(this) + tokenReward);
    if (chipReward > 0) {
      CasinoProgressStore.mutate(this, (progress) => ({ ...progress, chips: progress.chips + chipReward }));
    }
    const chipMessage = chipReward > 0 ? ` +${formatCompact(chipReward)} Casino Chips awarded.` : '';
    const rewardMessage = `${message} +${formatCompact(tokenReward)} Dice Tokens awarded.${chipMessage}`;

    const { width, height } = this.scale;
    const centerX = width / 2;
    const centerY = height / 2;

    this.add.rectangle(centerX, centerY, width, height, 0x000000, 0.7);

    const titleColor = stage === 'victory' ? PALETTE.success : (stage === 'draw' ? PALETTE.accentSoft : PALETTE.danger);
    const titleText = stage === 'victory' ? 'VICTORY!' : (stage === 'draw' ? 'DRAW!' : 'DEFEAT');

    this.add.text(centerX, centerY - 60, titleText, {
      fontFamily: 'Orbitron',
      fontSize: '48px',
      color: titleColor
    }).setOrigin(0.5);

    this.add.text(centerX, centerY, rewardMessage, {
      fontFamily: 'Orbitron',
      fontSize: '18px',
      color: PALETTE.text
    }).setOrigin(0.5);

    if (trophyLine) {
      this.add.text(centerX, centerY + 34, trophyLine, {
        fontFamily: 'Orbitron',
        fontSize: '13px',
        color: PALETTE.accentSoft
      }).setOrigin(0.5);
    }

    const continueBtn = this.add.rectangle(centerX, centerY + 80, 140, 44, 0x335770, 0.9)
      .setInteractive({ useHandCursor: true });
    this.add.text(centerX, centerY + 80, 'CONTINUE', {
      fontFamily: 'Orbitron',
      fontSize: '16px',
      color: PALETTE.text
    }).setOrigin(0.5);

    continueBtn.on('pointerover', () => continueBtn.setFillStyle(0x406987, 1));
    continueBtn.on('pointerout', () => continueBtn.setFillStyle(0x335770, 0.9));
    continueBtn.on('pointerdown', () => {
      this.scene.wake(SCENE_KEYS.Menu);
      this.scene.start(SCENE_KEYS.Arena);
      this.scene.bringToTop(SCENE_KEYS.Menu);
    });
  }

private endDungeonRun(stage: MatchResultStage, message: string) {
    const maxWaves = getDungeonMaxWaves(this.dungeon.state.hard);
    const transition = getDungeonResultTransition(stage, this.dungeon.state.wave, this.dungeon.state.hard);
    if (transition.captureCarryover) {
      this.captureDungeonCarryover();
    } else {
      this.dungeon.setCarryover(null);
    }
    if (transition.clearedWave > 0) recordDungeonBestWave(this, transition.clearedWave, this.dungeon.state.hard);
    const progress = getDungeonProgress(this);
    const bestWave = this.dungeon.state.hard ? progress.bestHardWave : progress.bestWave;
    const completed = transition.completed;
    let rewardText = '';
    if (transition.persistWave !== null) {
      // Legacy runs adopt a session seed only when they leave the already-saved wave.
      this.dungeon.hydrateRun({ sessionSeed: ensureDungeonSessionSeed(this.dungeon.state.sessionSeed, () => createDungeonSessionSeed()) });
      if (persistDungeonWaveRun(this.dungeon, this, transition.persistWave)) {
        rewardText = this.grantDungeonRewardForWave(transition.rewardWave);
      }
    } else {
      const cleared = clearDungeonRun(this);
      this.dungeon.setRunActive(false);
      this.dungeon.setLoadoutSnapshot(null);
      if (cleared) rewardText = this.grantDungeonRewardForWave(transition.rewardWave);
    }
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;
    const title = stage === 'victory'
      ? (completed ? 'DUNGEON CONQUERED!' : `WAVE ${this.dungeon.state.wave} CLEARED!`)
      : 'RUN ENDED';
    const subtitle = stage === 'victory'
      ? (completed ? `You survived all ${maxWaves} waves${this.dungeon.state.hard ? ' on HARD' : ''}.` : 'Your dice will carry over to the next wave. Beware!')
      : `${message} Best wave: ${bestWave}/${maxWaves}.`;
    const elements: Phaser.GameObjects.GameObject[] = [
      this.add.rectangle(cx, cy, width, height, 0x000000, 0.72),
      this.add.rectangle(cx, cy, 560, 340, 0x102434, 0.99).setStrokeStyle(2, 0xb87545),
      this.add.text(cx, cy - 126, title, {
        fontFamily: 'Orbitron',
        fontSize: '26px',
        color: stage === 'victory' ? PALETTE.success : PALETTE.danger
      }).setOrigin(0.5),
      this.add.text(cx, cy - 78, subtitle, {
        fontFamily: 'Orbitron',
        fontSize: '12px',
        color: PALETTE.text,
        align: 'center',
        wordWrap: { width: 480 }
      }).setOrigin(0.5),
      this.add.text(cx, cy - 26, `BEST WAVE: ${bestWave}/${maxWaves}${this.dungeon.state.hard ? ' (HARD)' : ''} • TICKETS LEFT: ${progress.ticketsRemaining}/${DUNGEON_DAILY_TICKETS}`, {
        fontFamily: 'Orbitron',
        fontSize: '11px',
        color: PALETTE.accentSoft
      }).setOrigin(0.5)
    ];
    if (rewardText) {
      elements.push(this.add.text(cx, cy + 20, `REWARD: ${rewardText}`, {
        fontFamily: 'Orbitron',
        fontSize: '13px',
        color: '#ffd7a3',
        align: 'center',
        wordWrap: { width: 460 }
      }).setOrigin(0.5));
    }
    const nextWave = transition.nextWave;
    const next = nextWave !== null;
    if (next) {
      elements.push(this.add.text(cx, cy + 54, 'The next wave is already gathering.', {
        fontFamily: 'Orbitron',
        fontSize: '11px',
        color: PALETTE.textMuted
      }).setOrigin(0.5));
    }
    const button = this.add.rectangle(cx, cy + 112, 260, 44, next ? 0x2ecc71 : 0x335770, 0.95)
      .setStrokeStyle(1, next ? 0xffffff : 0x406987)
      .setInteractive({ useHandCursor: true });
    const buttonLabel = this.add.text(cx, cy + 112, next ? 'NEXT WAVE →' : 'RETURN TO DUNGEONS', {
      fontFamily: 'Orbitron',
      fontSize: '14px',
      color: next ? '#071018' : PALETTE.text
    }).setOrigin(0.5);
    elements.push(button, buttonLabel);
    button.on('pointerdown', () => {
      if (nextWave !== null) {
        this.dungeonResultContainer?.destroy(true);
        this.dungeonResultContainer = null;
        const { launch } = launchDungeonWave(this.dungeon, this, nextWave);
        applyDungeonLaunchState(this, launch);
        this.startGame();
        return;
      }
      restoreDungeonConfig(this, this.dungeon);
      this.registry.set(DUNGEON_OPEN_MODAL_KEY, true);
      this.scene.wake(SCENE_KEYS.Menu);
      this.scene.start(SCENE_KEYS.Arena);
      this.scene.bringToTop(SCENE_KEYS.Menu);
    });
    this.dungeonResultContainer = this.add.container(0, 0, elements).setDepth(600);
  }

private quitDungeonRun() {
    const clearedWave = Math.max(0, this.dungeon.state.wave - 1);
    if (clearedWave > 0) recordDungeonBestWave(this, clearedWave, this.dungeon.state.hard);
    const rewardWave = getDungeonQuitRewardWave(this.dungeon.state.wave, this.dungeon.state.hard);
    const cleared = clearDungeonRun(this);
    this.dungeon.setRunActive(false);
    restoreDungeonConfig(this, this.dungeon);
    if (!cleared) {
      AlertManager.toast(this, { type: 'warning', message: 'Dungeon run could not be cleared; no quit reward was paid.' });
      return;
    }
    const rewardText = this.grantDungeonRewardForWave(rewardWave);
    if (rewardText) {
      AlertManager.toast(this, { type: 'success', message: `Dungeon quit reward paid: ${rewardText}.` });
    }
  }

private isHudBlocked(): boolean {
    const stage = this.gamePhase.stage;
    if (stage !== 'placement' && stage !== 'combat' && stage !== 'resolved') return true;
    return Boolean(this.modalContainer || this.modalEscHandler || this.diceCardPickerOpen || this.dungeonResultContainer);
  }

private canOpenExitPrompt(): boolean {
    if (this.isCombatHistoryOpen) return false;
    if (this.modalContainer || this.modalEscHandler || this.diceCardPickerOpen) return false;
    if (this.gamePhase.stage === 'victory' || this.gamePhase.stage === 'defeat' || this.gamePhase.stage === 'draw') return false;
    return !this.dungeonResultContainer;
  }

private getExitPromptContent() {
    if (this.activeChallenge !== 'dungeon') {
      return { title: 'Quit Arena Match?', hint: 'Press ESC again or Cancel to continue.', compact: true };
    }
    return {
      title: 'Quit Dungeon?',
      hint: `Press ESC again or Cancel to continue. Quitting pays any reward for the current wave (every ${this.dungeon.state.hard ? 'tenth' : 'fifth'} wave). Your ticket will not be refunded.`,
      compact: false
    };
  }

private confirmExit() {
    const wasFinished = this.gamePhase.stage === 'victory' || this.gamePhase.stage === 'defeat' || this.gamePhase.stage === 'draw';
    if (this.isMultiplayerMatch && !wasFinished) this.multiplayer.leaveSession();
    if (!wasFinished && this.activeChallenge === 'daily') this.markChallengeFailed('daily');
    if (!wasFinished && this.activeChallenge === 'deucifer') this.markChallengeFailed('deucifer');
    if (!wasFinished && this.activeChallenge === 'dopamine') this.markChallengeFailed('dopamine');
    if (this.activeChallenge === 'dungeon') this.quitDungeonRun();
    this.scene.wake(SCENE_KEYS.Menu);
    this.scene.start(SCENE_KEYS.Arena);
    this.scene.bringToTop(SCENE_KEYS.Menu);
  }

private placeEnemyDiceForTurn() {
    const enemyHandDice = getAvailableHandDice(this.gameState, 'enemy');
    const usedCells = this.collectOccupiedCells('enemy');
    enemyHandDice.forEach((die) => {
      this.placeEnemyDieUsingBehavior(die, usedCells);
    });
  }

private placeEnemyDieUsingBehavior(die: DiceInstanceState, usedCells: Set<string>) {
    const definition = this.getDefinitionForInstance(die) ?? this.definitions.get(die.typeId);
    const range = definition?.range ?? 4;
    const footprint = this.getFootprintForDefinition(definition);
    const position = this.isBossDie(die)
      ? this.findRandomBossPosition(die, footprint, usedCells)
      : this.findRandomFootprintPosition(footprint, usedCells, () => this.pickEnemyColumn(range), { min: range >= 7 ? 2 : range >= 6 ? 1 : 0, max: GRID_SIZE - footprint });
    if (!position) return;
    this.markFootprint(position.row, position.col, footprint, usedCells);
    this.gameState = placeDieOnBoard(this.gameState, die.instanceId, position.row, position.col);
  }

private pickRandomColumn(columns: number[], rng?: () => number): number {
    if (columns.length === 0) return 0;
    return columns[this.rollSeededInt(0, columns.length - 1, rng)] ?? 0;
  }

  private setupCombatHost() {
    this.adapter = this.createBattleRenderAdapter();
    this.actions = this.createBattleActionHandlers();
  }

private adapter: BattleRenderAdapter | null = null;

private readonly timedBuffs = new BattleTimedBuffState();

private readonly souls = new SoulState();

private readonly defeatLedger = new DefeatLedger();

getTimedAttackBuff(instanceId: string): Readonly<{ extra: number; turns: number }> | undefined {
    return this.timedBuffs.extraAttackTurnsByInstance.get(instanceId);
  }

getTimedProjectileBuff(instanceId: string): Readonly<{ count: number; turns: number }> | undefined {
    return this.timedBuffs.basicAttacksPerAttackByInstance.get(instanceId);
  }

clearTimedBuffs(): void {
    this.timedBuffs.clear();
  }

decayTimedBuffs(): void {
    this.timedBuffs.decayTurn();
  }

restoreTimedBuffs(instanceId: string, attack?: { extra: number; turns: number }, projectile?: { count: number; turns: number }): void {
    if (attack) this.timedBuffs.setAttackBuff(instanceId, attack.extra, attack.turns);
    if (projectile) this.timedBuffs.setProjectileBuff(instanceId, projectile.count, projectile.turns);
  }

getSoulCount(die: DiceInstanceState, meta: DiceSkillRuntimeMeta): number {
    return this.souls.getCount(die, meta);
  }

restoreSoulCount(instanceId: string, count: number): void {
    this.souls.restore(instanceId, count);
  }

clearSouls(): void {
    this.souls.clear();
  }

clearDefeatLedger(): void {
    this.defeatLedger.reset();
  }

releaseDefeatEvent(instanceId: string): void {
    this.defeatLedger.release(instanceId);
  }

refreshSoulBoostedStats(typeId?: string) {
    this.gameState.dice.forEach((die) => {
      if (die.ownerId !== 'player') return;
      if (typeId !== undefined && die.typeId !== typeId) return;
      const definition = this.getDefinitionForInstance(die);
      if (!definition) return;
      const meta = getRuntimeSkillMeta(definition);
      if (meta.soulBoostPercent === undefined) return;
      const souls = this.souls.getCount(die, meta);
      if (souls <= 0) return;
      const soulInput = this.getSoulStatInput(die, meta, souls);
      if (!soulInput) return;
      const soulStats = resolveDungeonSoulCarryoverStats({
        ...soulInput,
        savedMaxHealth: die.maxHealth,
        savedCurrentHealth: die.currentHealth,
        isDestroyed: die.isDestroyed
      });
      const boostedDefinition: DiceDefinition = { ...definition, attack: soulStats.attack, health: soulStats.health };
      this.gameState = {
        ...this.gameState,
        dice: this.gameState.dice.map((candidate) => candidate.instanceId === die.instanceId
          ? { ...candidate, maxHealth: soulStats.maxHealth, currentHealth: soulStats.currentHealth }
          : candidate)
      };
      this.instanceDefinitionOverrides.set(die.instanceId, boostedDefinition);
    });
  }

grantTimedAttackBuff(instanceId: string, extra: number, turns: number): void {
    this.timedBuffs.addAttackBuff(instanceId, extra, turns);
    DebugManager.log('Buffs', 'Attack count increased', { instanceId, extra, turns });
  }

grantTimedProjectileBuff(instanceId: string, count: number, turns: number): void {
    this.timedBuffs.addProjectileBuff(instanceId, count, turns);
    this.logProjectileBuff(instanceId, count, turns);
  }

setTimedProjectileBuff(instanceId: string, count: number, turns: number): void {
    this.timedBuffs.setProjectileBuff(instanceId, count, turns);
    this.logProjectileBuff(instanceId, count, turns);
  }

getTimedBuffCarryover(instanceId: string): TimedBuffCarryover {
    const attack = this.getTimedAttackBuff(instanceId);
    const projectile = this.getTimedProjectileBuff(instanceId);
    return {
      ...(attack && attack.extra > 0 && attack.turns > 0 ? { attackCountBuff: { ...attack } } : {}),
      ...(projectile && projectile.count > 1 && projectile.turns > 0 ? { projectileCountBuff: { ...projectile } } : {})
    };
  }

restoreTimedBuffCarryover(instanceId: string, saved: TimedBuffCarryover): void {
    const attack = saved.attackCountBuff;
    const projectile = saved.projectileCountBuff;
    if (attack && attack.extra > 0 && attack.turns > 0) {
      this.restoreTimedBuffs(instanceId, {
        extra: Math.max(1, Math.floor(attack.extra)),
        turns: Math.max(1, Math.floor(attack.turns))
      });
    }
    if (projectile && projectile.count > 1 && projectile.turns > 0) {
      this.restoreTimedBuffs(instanceId, undefined, {
        count: Math.max(2, Math.floor(projectile.count)),
        turns: Math.max(1, Math.floor(projectile.turns))
      });
    }
  }

private logProjectileBuff(instanceId: string, count: number, turns: number): void {
    DebugManager.log('Buffs', 'Projectile count increased', { instanceId, count, turns });
  }

private actions: BattleActionHandlers | null = null;

private hud: BattleHud | null = null;

private readonly combatSkillController = new BattleCombatController(
    DebugManager.attachScene(BattleScene.KEY),
    () => this.adapter?.getState()
  );

private battlefield: Phaser.GameObjects.Container | null = null;

private playerGrid: Phaser.GameObjects.Container | null = null;

private enemyGrid: Phaser.GameObjects.Container | null = null;

private enemyFogOverlay: Phaser.GameObjects.Rectangle | null = null;

private enemyFogText: Phaser.GameObjects.Text | null = null;

private rangeHighlightObjects: Phaser.GameObjects.GameObject[] = [];

private highlightedRangeInstanceId: string | null = null;

private gridLockOverlays: Phaser.GameObjects.GameObject[] = [];

private dungeonCardOrbitObjects: Phaser.GameObjects.Container[] = [];

private dungeonScopeMarkers: Phaser.GameObjects.GameObject[] = [];

private backgroundObjects: Phaser.GameObjects.GameObject[] = [];

private getCombatFlowContext(
    phase: CombatFlowPhase,
    source?: DiceInstanceState,
    target?: DiceInstanceState,
    skillType?: string,
    skillTitle?: string
  ): CombatFlowContext {
    return this.combatSkillController.context(phase, source, target, skillType, skillTitle);
  }

get combatHud(): BattleHud | null {
    return this.hud;
  }

get combatController(): BattleCombatController {
    return this.combatSkillController;
  }

get isCombatHistoryOpen(): boolean {
    return this.hud?.isHistoryOpen === true;
  }

mountBattleHud() {
    if (!this.sys.isActive() || !this.adapter || !this.actions) return;
    this.hud ??= new BattleHud(this, {
      normalizeText: (message) => this.adapter?.normalizeCombatLogText(message) ?? message,
      getFooterLabel: () => this.adapter?.getCombatLogFooterLabel() ?? '',
      colors: PALETTE,
      prepareHistoryOpen: () => this.adapter?.prepareCombatLogHistory(),
      getHistoryOverlayScene: () => this.adapter?.getCombatLogOverlayScene?.(),
      onRollAll: () => this.actions?.rollAll(),
      onStartCombat: () => this.actions?.startCombat(),
      canOpenExitPrompt: () => this.adapter?.canOpenExitPrompt() ?? false,
      getExitPromptContent: () => this.adapter?.getExitPromptContent() ?? {
        title: 'Quit Arena Match?',
        hint: 'Press ESC again or Cancel to continue.',
        compact: true
      },
      onConfirmExit: () => this.actions?.confirmExit(),
      isChromeBlocked: () => this.adapter?.isHudBlocked() ?? true
    });
    this.hud.mount();
  }

get isReady(): boolean {
    return Boolean(this.sys.isActive() && this.adapter && this.playerGrid && this.enemyGrid);
  }

hasStrikeFirstSkill(definition: DiceDefinition | undefined, die?: DiceInstanceState): boolean {
    if (!definition) return false;
    const effectiveDefinition = die ? this.getConditionedDefinitionForInstance(die, definition) ?? definition : definition;
    const classLevel = die ? this.instanceClassLevels.get(die.instanceId) ?? 1 : 1;
    if (die && getInfiltratorSkillEffect(effectiveDefinition, classLevel) && !this.infiltratedBoardSideByInstance.has(die.instanceId)) return false;
    return canSkillStrikeFirst(effectiveDefinition, classLevel);
  }

applyInfiltratorCombatStart() {
    const infiltrators = this.gameState.dice.filter((die) =>
      die.zone === 'board' && !die.isDestroyed && Boolean(die.gridPosition) && Boolean(this.getDefinitionForInstance(die))
    );
    infiltrators.forEach((infiltrator) => {
      const definition = this.getConditionedDefinitionForInstance(infiltrator);
      if (!definition) return;
      const previousPosition = infiltrator.gridPosition;
      if (!previousPosition) return;
      const previousBoardSide = this.getBoardSideForDie(infiltrator);
      const targetBoardSide = infiltrator.ownerId === 'player' ? 'enemy' : 'player';
      const foes = this.gameState.dice.filter((die) =>
        die.zone === 'board'
        && !die.isDestroyed
        && die.ownerId !== infiltrator.ownerId
        && die.gridPosition
      );
      const occupied = new Set(
        this.gameState.dice
          .filter((die) => die.zone === 'board' && !die.isDestroyed && die.instanceId !== infiltrator.instanceId && die.gridPosition)
          .filter((die) => this.getBoardSideForDie(die) === targetBoardSide)
          .flatMap((die) => this.getFootprintCells(die).map((cell) => `${cell.row},${cell.col}`))
      );
      const classLevel = this.instanceClassLevels.get(infiltrator.instanceId) ?? 1;
      if (!getInfiltratorSkillEffect(definition, classLevel)) return;
      const passiveMeta = getRuntimeSkillMetaForTrigger(definition, 'Passive');
      const boostedAttacks = Math.max(0, Math.floor(passiveMeta.numAttacksBoosted ?? 0));
      this.assassinBoostAttacksByInstance.set(infiltrator.instanceId, boostedAttacks);
      const placement = chooseInfiltratorPlacement(
        infiltrator,
        definition,
        classLevel,
        foes,
        occupied,
        BATTLE_GRID_SIZE,
        (from, to) => this.getDistanceWithBoardSides(from, to),
        (die) => this.getFootprintForDie(die)
      );
      if (!placement) return;
      this.gameState = {
        ...this.gameState,
        dice: this.gameState.dice.map((die) => die.instanceId === infiltrator.instanceId
          ? { ...die, gridPosition: placement.tile }
          : die)
      };
      this.infiltratedBoardSideByInstance.set(infiltrator.instanceId, placement.targetBoardSide);
      if (
        infiltrator.ownerId === 'player'
        && isScopeSkill(getRuntimeSkillMeta(definition))
        && isDungeonScopeMarkHit(
          this.dungeon.state.cardState.scopeMarks,
          previousBoardSide,
          previousPosition.row * BATTLE_GRID_SIZE + previousPosition.col
        )
      ) {
        this.scopeState.mark(infiltrator.instanceId);
      }
      this.infiltrationFirstHitAppliedByInstance.delete(infiltrator.instanceId);
      this.hud?.log(`${infiltrator.ownerId === 'player' ? 'Your' : 'Enemy'} ${this.getCombatDieName(infiltrator)} infiltrates the enemy board!`);
    });
  }

applyInfiltrationFirstHitStatus(
    attacker: DiceInstanceState,
    target: DiceInstanceState,
    meta: DiceSkillRuntimeMeta
  ) {
    if (this.infiltrationFirstHitAppliedByInstance.has(attacker.instanceId)) return;
    if (!this.infiltratedBoardSideByInstance.has(attacker.instanceId)) return;
    const effect = meta.infiltrationFirstHitStatus;
    if (!effect) return;
    const liveTarget = this.gameState.dice.find((die) => die.instanceId === target.instanceId && !die.isDestroyed);
    if (!liveTarget) return;
    const definition = this.getDefinitionForInstance(attacker);
    if (!definition) return;
    const duration = this.getSkillDurationTurns(getStatusEffectDuration(meta, effect) ?? meta.statusDuration);
    if (!duration) return;
    const application: StatusEffectApplication = {
      source: attacker,
      target: liveTarget,
      effect,
      duration,
      maxStacks: meta.maxStacks
    };
    if (effect === 'poison') {
      const pips = attacker.ownerId === 'player' ? (this.dicePips.get(attacker.instanceId) ?? 1) : (this.enemyDicePips.get(attacker.instanceId) ?? 1);
      application.damage = resolvePipScaledDamage(meta.poisonDamage, definition.attack, meta.poisonDamageRate, meta.poisonDamageRatesByPip, pips);
    } else if (effect === 'ignition') {
      application.rate = meta.ignitionRate;
    } else if (effect === 'fracture') {
      application.rate = meta.armorShredRate;
    } else if (effect === 'slow') {
      application.delta = -1;
    }
    if ((effect === 'ignition' || effect === 'fracture') && application.rate === undefined) return;
    this.infiltrationFirstHitAppliedByInstance.add(attacker.instanceId);
    this.applyStatusApplications([application]);
    this.writeStatusApplicationFeedback(attacker, liveTarget, effect, duration);
  }

resolveSplashPlan(attacker: DiceInstanceState, target: DiceInstanceState, damage: number) {
    return resolveSplashPlanForState(
      attacker,
      target,
      this.gameState.dice,
      damage,
      (die) => this.getBoardSideForDie(die),
      (die) => this.getFootprintCells(die)
    );
  }

resolveActiveAreaPlan(attacker: DiceInstanceState, target: DiceInstanceState, damage: number) {
    return resolveActiveAreaPlanForState(
      target,
      this.gameState.dice,
      damage,
      (die) => this.getBoardSideForDie(die),
      (die) => this.getFootprintCells(die),
      attacker
    );
  }

resolveHeatwavePlan(attacker: DiceInstanceState, radius: number, damage: number) {
    return resolveHeatwavePlanForState(
      attacker,
      this.gameState.dice,
      radius,
      damage,
      (die) => this.getBoardSideForDie(die),
      (die) => this.getFootprintCells(die),
      (first, second) => this.getDistanceWithBoardSides(first, second)
    );
  }

selectMeteorImpactVictims(
    impactTiles: ReadonlyArray<{ row: number; col: number; boardSide: 'player' | 'enemy' }>,
    enemyOwner: 'player' | 'enemy'
  ) {
    return selectMeteorImpactVictimsForState(
      this.gameState.dice,
      impactTiles,
      enemyOwner,
      (die) => this.getBoardSideForDie(die),
      (die) => this.getFootprintCells(die)
    );
  }

private getAreaSkillDamage(
    attacker: DiceInstanceState,
    victim: DiceInstanceState,
    baseDamage: number,
    mode: AreaSkillMode,
    kind: 'splash' | 'heatwave' | 'pierce'
  ): number {
    return resolveAreaSkillDamage(
      baseDamage,
      mode,
      kind,
      this.getCombanityDamageMultiplier(attacker, victim),
      this.getDiceCardSkillDamageMultiplier(attacker)
    );
  }

async applyActiveSkillEffects(attacker: DiceInstanceState, target: DiceInstanceState | undefined, activeSlot: { key: string; title: string; manaNeeded: number; skillIndex?: number }) {
    const rawDefinition = this.getDefinitionForInstance(attacker);
    if (!rawDefinition || this.isSkillSlotBlockedByAdjacency(attacker, rawDefinition, 'Active', activeSlot.skillIndex)) return;
    const definition = this.getConditionedDefinitionForInstance(attacker, rawDefinition) ?? rawDefinition;
    const meta = getRuntimeSkillMetaForTrigger(definition, 'Active', activeSlot.skillIndex);
    if (meta.hasMeteor === true && !isMeteorSkill(meta)) return;
    if (!isActiveBubbleEligible(meta)) return;
    const classLevel = this.instanceClassLevels.get(attacker.instanceId) ?? 1;
    const currentMana = this.getActiveMana(attacker.instanceId, activeSlot.key);
    if (currentMana < activeSlot.manaNeeded || !this.isActiveManaEligibleThisTurn(attacker.instanceId, activeSlot.key)) {
      this.addCombatActionDetail('Building mana...');
      return;
    }
    const activePips = attacker.ownerId === 'player' ? (this.dicePips.get(attacker.instanceId) ?? 1) : (this.enemyDicePips.get(attacker.instanceId) ?? 1);
    const activeSkill = activeSlot.skillIndex === undefined
      ? getValidSkillDefinitions(definition).find((skill) => skill.type === 'Active')
      : getValidSkillDefinitions(definition)[activeSlot.skillIndex];
    DebugManager.log('ActiveSkill', 'Active skill fired', {
      instanceId: attacker.instanceId,
      typeId: attacker.typeId,
      ownerId: attacker.ownerId,
      skill: activeSlot.title,
      skillIndex: activeSlot.skillIndex,
      classLevel,
      target: target?.instanceId,
      mana: currentMana,
      manaNeeded: activeSlot.manaNeeded,
      activePips
    });
    const result = await this.runCombatSkillHook(
      this.getCombatFlowContext('Active', attacker, target, 'Active', activeSkill?.title),
      () => executeActiveSkillEffects(attacker, definition, classLevel, target, currentMana, activeSlot, activePips),
      { needsMana: true }
    );
    await this.applyNuclearStrike(attacker, meta, definition);
    this.applySkillGrowth(attacker.instanceId, result);
    const bubbled = this.applyBubbleResult(attacker, result);
    const didLock = !result.needsMana ? this.applySkillLocks(attacker, meta) : false;
    if (didLock || bubbled) {
      const sfxKey = meta.instakill === true
        ? AUDIO_KEYS.deathInstakill
        : meta.activeSkillSfxKey ?? meta.skillSfxKey ?? AUDIO_KEYS.skillTrigger;
      AudioManager.playSfx(this, sfxKey);
    }

    if (result.needsMana) {
      this.addCombatActionDetail('Building mana...');
      this.addManaToAllActiveSlots(attacker);
    }

    if (result.transformToAlternateForm) {
      await this.transformToAlternateForm(attacker);
      this.resetActiveMana(attacker.instanceId, activeSlot.key);
      return;
    }

    if (result.summonType) {
      this.applySummonResult(attacker, result);
      this.resetActiveMana(attacker.instanceId, activeSlot.key);
      return;
    }

    if (result.meteorStrike) {
      await this.executeMeteorStrike(attacker, result.meteorStrike, activeSlot.key, meta);
      return;
    }

    if (result.instakill) {
      const freshTarget = target ? this.gameState.dice.find(d => d.instanceId === target.instanceId) : undefined;
      if (freshTarget && !freshTarget.isDestroyed) {
        const targetIsBoss = this.isBossDie(freshTarget);
        const reaperDamage = targetIsBoss
          ? Math.max(1, Math.floor((result.instakill.bossDamage ?? definition.attack)
            * this.getCombanityDamageMultiplier(attacker, freshTarget)
            * this.getDiceCardSkillDamageMultiplier(attacker)))
          : freshTarget.currentHealth;
        const instakillHit = this.applyDamageWithRevive(freshTarget.instanceId, reaperDamage, targetIsBoss ? { source: attacker } : { ignoreDamageReduction: true, ignoreShield: true, source: attacker });
        this.gameState = instakillHit.state;
        this.showDamageText(freshTarget, instakillHit.dealt, '#c57cff');
        await this.applyDamageDefeatHooks(attacker, freshTarget, instakillHit.defeated || instakillHit.killed);
        this.addCombatActionDetail(targetIsBoss
          ? `${activeSlot.title} hit ${this.getCombatDieName(freshTarget)} for ${this.formatDamageFeedback(instakillHit)}`
          : `${activeSlot.title} instantly defeated ${this.getCombatDieName(freshTarget)}`);
      }
      this.resetActiveMana(attacker.instanceId, activeSlot.key);
      return;
    }

    if (result.spearStrike) {
      const freshTarget = target ? this.gameState.dice.find(d => d.instanceId === target.instanceId) : undefined;
      if (freshTarget && !freshTarget.isDestroyed) {
        this.animateSpearActive(attacker, freshTarget);
        const hit = this.applyActiveSkillDirectDamage(attacker, freshTarget, result.spearStrike.damage, meta);
        this.showDamageText(freshTarget, hit.dealt, '#dbe7e4');
        await this.applyDamageDefeatHooks(attacker, freshTarget, hit.defeated || hit.killed);
        this.addCombatActionDetail(`Spear hit ${this.getCombatDieName(freshTarget)} for ${this.formatDamageFeedback(hit)}`);
        await this.executePierce(attacker, freshTarget, result.spearStrike.pierceRange, result.spearStrike.pierceDamage, 'active', meta);
      }
      this.resetActiveMana(attacker.instanceId, activeSlot.key);
      return;
    }

    if (result.healTarget && result.healAmount !== undefined) {
      this.playSkillSfxForDie(attacker, meta);
      this.applySkillHealingResult(attacker, result, 'Active');
    }

    if (result.shieldGain !== undefined) {
      this.playSkillSfxForDie(attacker, meta);
      const shieldGain = resolveShieldGainAmount(result.shieldGain, {
        supportMultiplier: this.getSkillSupportMultiplier(attacker),
        damageMultiplier: this.getDungeonCardAttackMultiplier(attacker)
      });
      this.grantShield(attacker, shieldGain);
      if (result.shieldTurns !== undefined) {
        const durationTurns = this.getSkillDurationTurns(result.shieldTurns);
        if (durationTurns !== undefined) this.shieldDurationTurnsByInstance.set(attacker.instanceId, durationTurns);
      }
      this.showHealText(attacker, shieldGain);
    }

    if (result.activeSplashDamageAmount !== undefined && target?.gridPosition) {
      await this.executeSplash(attacker, target, result.activeSplashDamageAmount, 'active', { meta });
    }

    if (result.heatwaveDamageAmount !== undefined && target?.gridPosition) {
      await this.executeHeatwave(attacker, target, result.heatwaveDamageAmount, 'active', { meta });
    }

    if (result.chainTarget) {
      await this.executeChain(attacker, target, result.chainTarget, meta, 'active', result.chainDamageAmount ?? definition.attack);
    }

    const completedActiveResolution = await this.resolveActiveSkillCombatResolution(
      attacker,
      result,
      activeSlot,
      meta
    );
    if (!completedActiveResolution) return;

    if (meta.disableManaGain && meta.skillDuration !== undefined && meta.skillDuration > 0) {
      this.setManaPausedTurns(attacker.instanceId, meta.skillDuration);
    }

    this.applyStatusApplications(result.statusApplications);
    this.resetActiveMana(attacker.instanceId, activeSlot.key);
  }

applyActiveSkillDirectDamage(
    attacker: DiceInstanceState,
    victim: DiceInstanceState,
    baseDamage: number,
    meta: DiceSkillRuntimeMeta
  ): { state: MatchBattleState; dealt: number; absorbed: number; defeated: boolean; killed: boolean; critical: boolean } {
    const adjustedSkillDamage = applySkillDamageModifiers(baseDamage, attacker, victim, meta);
    const giantHunter = this.getGiantHunterBonus(attacker.ownerId, victim, 0.25);
    const { damage, proportionalDamage } = resolveActiveSkillHitDamage(
      adjustedSkillDamage,
      this.getCombanityDamageMultiplier(attacker, victim),
      this.getDiceCardSkillDamageMultiplier(attacker),
      giantHunter
    );
    const hit = this.applyDamageWithRevive(victim.instanceId, damage, { proportionalDamage, source: attacker });
    this.gameState = hit.state;
    DebugManager.log('ActiveSkill', 'Active skill direct damage resolved', {
      source: attacker.instanceId,
      target: victim.instanceId,
      baseDamage,
      adjustedSkillDamage,
      dealt: hit.dealt,
      absorbed: hit.absorbed,
      critical: hit.critical,
      defeated: hit.defeated || hit.killed
    });
    return {
      state: hit.state,
      dealt: hit.dealt,
      absorbed: hit.absorbed,
      defeated: hit.defeated,
      killed: hit.killed,
      critical: hit.critical
    };
  }

applySkillLocks(source: DiceInstanceState, meta: DiceSkillRuntimeMeta, persistsAfterSourceDefeat = false): boolean {
    const definition = this.getDefinitionForInstance(source);
    if (!definition || !source.gridPosition) return false;
    const plan = planSkillLocks({
      state: this.gameState,
      source,
      definition,
      meta,
      chainedIds: this.chainedByInstance,
      isBoss: (die) => this.isBossDie(die),
      isImmune: (die) => this.isImmuneToNegativeStatus(die),
      distance: (first, second) => this.getDistanceWithBoardSides(first, second),
      effectiveRange: (candidate, candidateDefinition) => this.getEffectiveAttackRange(candidate, candidateDefinition),
      selectTarget: (candidates: LockCandidate[], mode) => this.selectTargetCandidate(candidates, mode),
      randomInt: (min, max) => secureRandomBetween(min, max),
      gridSize: BATTLE_GRID_SIZE,
      activeGridLockKeys: (ownerId) => new Set(this.gridLockTurnsByOwner[ownerId].keys())
    });
    if (!plan) return false;

    plan.targets.forEach(({ target, duration }) => registerLockTarget(
      target,
      source,
      duration,
      persistsAfterSourceDefeat,
      plan.unlockEffect,
      this.chainedByInstance,
      this.lockTurnsByInstance,
      this.persistentLockSourceIds,
      this.lockUnlockEffectByInstance
    ));
    if (plan.targets.length > 0) {
      const lockedNames = plan.targets.map(({ target }) => this.getCombatDieName(target));
      this.hud?.log(`🔗 ${this.getCombatDieName(source)} chains ${lockedNames.join(', ')}${plan.durationLabel}!`);
    }
    plan.tiles.forEach((tile) => {
      this.gridLockTurnsByOwner[tile.ownerId].set(`${tile.row},${tile.col}`, tile.duration);
    });
    if (plan.tiles.length > 0) {
      const tileList = plan.tiles.map((tile) => `[${tile.row}, ${tile.col}]`).join(', ');
      const tileDuration = plan.tiles[0]!.duration;
      this.hud?.log(`⛓️ ${this.getCombatDieName(source)} locks ${tileList} for ${tileDuration} turns!`);
    }
    traceLockSkill(meta, { source: source.instanceId, persistsAfterSourceDefeat });
    return true;
  }

async applyNuclearStrike(
    source: DiceInstanceState,
    meta: DiceSkillRuntimeMeta,
    definition: DiceDefinition,
    options: { allowRepeat?: boolean; onDeath?: boolean } = {}
  ): Promise<void> {
    const plan = planNuclearStrike(source, this.gameState.dice, meta, {
      used: this.nuclearUsedByInstance,
      allowRepeat: options.allowRepeat,
      footprintCells: (die) => this.getFootprintCells(die),
      gridSize: BATTLE_GRID_SIZE
    });
    if (!plan) return;
    this.nuclearUsedByInstance.add(source.instanceId);
    const enemyOwner: 'player' | 'enemy' = source.ownerId === 'player' ? 'enemy' : 'player';
    traceNuclearSkill(meta, { source: source.instanceId, onDeath: options.onDeath === true, victims: plan.victims.length });
    const { origin, top, left, rows, cols, victims } = plan;
    const baseDamage = meta.nuclearDamage ?? definition.attack;
    let anyCritical = false;
    let totalDealt = 0;
    let totalAbsorbed = 0;
    const victimDetails: string[] = [];
    for (const { victim, damage } of resolveNuclearStrikeHits(
      victims,
      baseDamage,
      () => this.getDiceCardSkillDamageMultiplier(source),
      (candidate) => this.getCombanityDamageMultiplier(source, candidate)
    )) {
      const hit = this.applyDamageWithRevive(victim.instanceId, damage, { source });
      this.gameState = hit.state;
      anyCritical = anyCritical || hit.critical;
      totalDealt += hit.dealt;
      totalAbsorbed += hit.absorbed;
      victimDetails.push(`${this.getCombatDieName(victim)} ${formatCombatAmount(hit.dealt, hit.critical)}`);
      this.showDamageText(victim, hit.dealt, '#ff3b30');
      await this.applyDamageDefeatHooks(source, victim, hit.defeated || hit.killed);
      this.addCombatActionDetail(`Nuclear blast hit ${this.getCombatDieName(victim)} for ${this.formatDamageFeedback(hit)}`);
    }
    if (meta.nuclearPool) {
      for (let row = top; row < top + rows; row++) {
        for (let col = left; col < left + cols; col++) {
          if (row < 0 || row >= BATTLE_GRID_SIZE || col < 0 || col >= BATTLE_GRID_SIZE) continue;
          this.spawnPools(source, meta.nuclearPool, enemyOwner, { row, col }, [[0, 0]], meta.nuclearPoolLifespan);
        }
      }
      this.renderPools();
    }
    this.playSkillSfxForDie(source, meta);
    this.animateNuclearMissile(enemyOwner, origin);
    const trigger = options.onDeath ? ', with its dying breath,' : '';
    const impact = victims.length > 0
      ? ` for ${formatCombatAmount(totalDealt, anyCritical, victims.length > 1 ? 'total damage' : 'damage')} (${victimDetails.join('; ')})`
      : ', but no foes are caught in the blast';
    const absorbed = totalAbsorbed > 0 ? ` Shields absorb ${formatCompact(totalAbsorbed)}.` : '';
    this.hud?.log(`☢️ ${this.getCombatDieName(source)}${trigger} detonates a nuclear strike on the opposite board${impact}!${absorbed}`);
  }

  // Holy Sword is a Passive/Active attack replacement: the module owns the roll, strike and spend contract.
  async executeHolySwordBasicAttack(
    attacker: DiceInstanceState,
    target: DiceInstanceState,
    attackerMeta: DiceSkillRuntimeMeta | undefined
  ): Promise<{ procced: boolean; defeated: boolean; dealt: number; absorbed: number; critical: boolean; hits: number }> {
    return executeHolySwordStrike(attacker, target, attackerMeta, {
      getLiveTarget: (candidate) => this.gameState.dice.find((die) => die.instanceId === candidate.instanceId && !die.isDestroyed),
      isBoss: (candidate) => this.isBossDie(candidate),
      getCardMultiplier: (source) => this.getDungeonCardAttackMultiplier(source),
      heal: (candidate, amount, source) => {
        const supportedHeal = Math.max(1, Math.ceil(amount * this.getSkillSupportMultiplier(source, candidate)));
        return this.healDie(candidate.instanceId, supportedHeal, source, { applyCardMultiplier: false });
      },
      applyDamage: (candidate, amount, source) => {
        const hit = this.applyDamageWithRevive(candidate.instanceId, amount, { proportionalDamage: amount, source });
        this.gameState = hit.state;
        this.showDamageText(candidate, hit.dealt, '#fff3a0');
        return hit;
      },
      animate: (kind, source, candidate) => this.animateSkillEffect(kind, source, candidate),
      onDefeat: (source, candidate, defeated) => this.applyDamageDefeatHooks(source, candidate, defeated),
      getProjectileCount: (source) => this.getBasicAttackProjectileCount(source),
      getRapidFireIncrease: (source) => this.getRapidFireIncrease(source),
      spendAttack: (source) => { this.spendBasicAttack(source); }
    });
  }

  async applyBasicRicochet(
    attacker: DiceInstanceState,
    target: DiceInstanceState,
    meta: DiceSkillRuntimeMeta,
    baseDamage: number
  ): Promise<{ dealt: number; absorbed: number; critical: boolean; affectedIds: string[]; details: string[] }> {
    const result = { dealt: 0, absorbed: 0, critical: false, affectedIds: [] as string[], details: [] as string[] };
    const plan = planRicochet({
      attacker,
      target,
      dice: this.gameState.dice,
      meta,
      baseDamage,
      boardSideForDie: (die) => this.getBoardSideForDie(die),
      sameSideDistance: (first, second) => this.getFootprintChebyshevDistance(first, second),
      crossBoardDistance: (first, second) => this.getDistanceWithBoardSides(first, second)
    });
    if (!plan) return result;
    traceRicochetSkill(meta, { attacker: attacker.instanceId, victims: plan.victims.length });
    for (const { victim: die, damage: bounceDamage } of plan.hits) {
      const hit = this.applyDamageWithRevive(die.instanceId, bounceDamage, { source: attacker });
      this.gameState = hit.state;
      this.showDamageText(die, hit.dealt, '#ffd166');
      this.animateSkillEffect('physical', attacker, die);
      await this.applyDamageDefeatHooks(attacker, die, hit.defeated || hit.killed);
      if (hit.dealt > 0 || hit.absorbed > 0 || hit.defeated || hit.killed) {
        result.affectedIds.push(die.instanceId);
        result.details.push(`Ricochet damages ${this.getCombatDieName(die)} for ${this.formatDamageFeedback(hit)}`);
      }
      result.dealt += hit.dealt;
      result.absorbed += hit.absorbed;
      if (hit.critical) result.critical = true;
    }
    return result;
  }

  async executeDungeonScopeShot(
    attacker: DiceInstanceState,
    target: DiceInstanceState,
    basicDamage: number,
    meta: DiceSkillRuntimeMeta,
    critical = false,
    proportionalDamage = 0,
    shots = 1
  ): Promise<ScopeShotOutcome> {
    const targetName = this.getCombatDieName(target);
    return executeScopeShot({
      attackerId: attacker.instanceId,
      target,
      targetId: target.instanceId,
      basicDamage,
      proportionalDamage,
      shots,
      meta,
      critical,
      host: {
        getStacks: () => this.getScopeStacksForDie(attacker),
        setStacks: (stacks) => this.scopeState.setStacks(attacker.instanceId, stacks),
        heal: (candidate, amount) => {
          const heal = this.healDie(candidate.instanceId, amount, attacker, { applyCardMultiplier: false });
          this.animateSkillEffect('heal', attacker, candidate);
          this.hud?.log(`🔭 ${this.getCombatDieName(attacker)} mends ${targetName} with a scope shot for ${formatCombatAmount(heal.healed, heal.critical, 'health')}!`);
          const healedTarget = this.gameState.dice.find((die) => die.instanceId === candidate.instanceId && !die.isDestroyed);
          return {
            ...heal,
            targetFull: !healedTarget || healedTarget.currentHealth >= healedTarget.maxHealth
          };
        },
        lockOn: (candidate) => this.playDungeonScopeLockOn(candidate),
        damage: async (candidate, amount, proportional) => {
          const hit = this.applyDamageWithRevive(candidate.instanceId, amount + proportional, {
            source: attacker,
            resolvedCritical: critical,
            proportionalDamage: proportional
          });
          this.gameState = hit.state;
          this.showDamageText(candidate, hit.dealt, '#ffd84d');
          this.showHeadshotText(candidate);
          const liveCandidate = this.gameState.dice.find((die) => die.instanceId === candidate.instanceId);
          if (liveCandidate && !liveCandidate.isDestroyed) await this.applyPassiveSkillEffects(attacker, liveCandidate);
          await this.applyDamageDefeatHooks(attacker, candidate, hit.defeated || hit.killed);
          this.hud?.log(`🔭 ${this.getCombatDieName(attacker)} lands a scope shot on ${targetName} for ${this.formatDamageFeedback(hit)}!`);
          return hit;
        }
      }
    });
  }

async applyRevengeSkillEffect(source: DiceInstanceState, revenge: { hits: number; damage: number; range: number; mode: DiceTargetingMode }) {
    if (revenge.hits <= 0) return;
    const liveSource = this.gameState.dice.find((die) => die.instanceId === source.instanceId && !die.isDestroyed && die.gridPosition);
    const definition = liveSource ? this.getDefinitionForInstance(liveSource) : undefined;
    if (!liveSource?.gridPosition || !definition) return;
    const candidates = this.gameState.dice
      .filter((die): die is DiceInstanceState & { gridPosition: { row: number; col: number } } =>
        die.ownerId !== liveSource.ownerId
        && die.zone === 'board'
        && !die.isDestroyed
        && Boolean(die.gridPosition)
        && this.getAttackDistance(liveSource, die) <= revenge.range
      )
      .map((die) => ({ die, distance: this.getAttackDistance(liveSource, die) }));
    const target = this.selectTargetCandidate(candidates, revenge.mode);
    if (!target) return;
    traceRevengeSkill(
      { transformFlags: [], targetingMode: revenge.mode, hasRevenge: true } as DiceSkillRuntimeMeta,
      { source: source.instanceId, hits: revenge.hits, damage: revenge.damage }
    );
    const hits: string[] = [];
    for (let index = 0; index < revenge.hits; index++) {
      const freshTarget = this.gameState.dice.find((die) => die.instanceId === target.instanceId && !die.isDestroyed);
      if (!freshTarget) break;
      const revengeDamage = Math.max(1, Math.floor(revenge.damage * this.getDiceCardSkillDamageMultiplier(liveSource)));
      const hit = this.applyDamageWithRevive(freshTarget.instanceId, revengeDamage, { source: liveSource });
      this.gameState = hit.state;
      this.showDamageText(freshTarget, hit.dealt, '#6abf69');
      await this.applyDamageDefeatHooks(liveSource, freshTarget, hit.defeated || hit.killed);
      this.addCombatActionDetail(`Revenge hit ${this.getCombatDieName(freshTarget)} for ${this.formatDamageFeedback(hit)}`);
      hits.push(`${this.getCombatDieName(freshTarget)} ${this.formatDamageFeedback(hit)}`);
      if (hit.defeated) break;
    }
    const hitSummary = hits.length > 0 ? ` (${hits.join('; ')})` : '';
    this.hud?.log(`${this.getCombatDieName(liveSource)} unleashes Revenge!${hitSummary}`);
  }

async executeRapidFire(
    attacker: DiceInstanceState,
    rapidFire: { hits: number; damage: number },
    activeSlot: { key: string },
    meta: DiceSkillRuntimeMeta = { transformFlags: [], targetingMode: 'Nearest' }
  ): Promise<void> {
    const targetingMode = meta.activeSkillTargeting ?? meta.skillTargeting ?? meta.targetingMode ?? 'Nearest';
    let totalDamage = 0;
    let hitCount = 0;
    let defeatedCount = 0;
    let anyCritical = false;
    const hitsByVictim = new Map<string, { name: string; dealt: number; absorbed: number; critical: boolean }>();
    for (let shot = 0; shot < rapidFire.hits; shot++) {
      const forcedTarget = this.battleStatuses ? this.resolveTauntForcedTarget(attacker) : undefined;
      const victim = forcedTarget && this.isWithinActiveSkillReach(attacker, forcedTarget)
        ? forcedTarget
        : this.findSkillTargetForArena(attacker, targetingMode, false);
      if (!victim) break;
      const hit = this.applyActiveSkillDirectDamage(attacker, victim, rapidFire.damage, meta);
      this.gameState = hit.state;
      hitCount += 1;
      totalDamage += hit.dealt;
      anyCritical = anyCritical || hit.critical;
      if (hit.defeated || hit.killed) defeatedCount += 1;
      this.showDamageText(victim, hit.dealt, '#ff9f58');
      await this.applyDamageDefeatHooks(attacker, victim, hit.defeated || hit.killed);
      const previous = hitsByVictim.get(victim.instanceId);
      hitsByVictim.set(victim.instanceId, {
        name: this.getCombatDieName(victim),
        dealt: (previous?.dealt ?? 0) + hit.dealt,
        absorbed: (previous?.absorbed ?? 0) + hit.absorbed,
        critical: Boolean(previous?.critical || hit.critical)
      });
    }
    [...hitsByVictim.values()].forEach((hit) => {
      this.addCombatActionDetail(`Slugfest hit ${hit.name} for ${formatCompact(hit.dealt)} damage`);
    });
    const hitBreakdown = [...hitsByVictim.values()]
      .map((hit) => `${hit.name} (${formatCombatAmount(hit.dealt, hit.critical)})`)
      .join('; ');
    const breakdownLabel = hitBreakdown ? ` (${hitBreakdown})` : '';
    this.hud?.log(`💥 ${this.getCombatDieName(attacker)} unleashes Slugfest — ${hitCount} shot${hitCount === 1 ? '' : 's'} for ${formatCombatAmount(totalDamage, anyCritical, 'total damage')}${breakdownLabel}${defeatedCount > 0 ? `, defeating ${defeatedCount}` : ''}!`);
    DebugManager.log('Buffs', 'Rapid fire resolved', {
      instanceId: attacker.instanceId,
      hits: hitCount,
      damage: totalDamage,
      defeated: defeatedCount
    });
    this.resetActiveMana(attacker.instanceId, activeSlot.key);
  }

async tryExecuteRapidFireBranch(
    attacker: DiceInstanceState,
    result: { rapidFire?: { hits: number; damage: number } },
    activeSlot: { key: string },
    meta: DiceSkillRuntimeMeta = { transformFlags: [], targetingMode: 'Nearest' }
  ): Promise<boolean> {
    if (!result.rapidFire) return false;
    await this.executeRapidFire(attacker, result.rapidFire, activeSlot, meta);
    return true;
  }

async resolveActiveSkillCombatResolution(
    attacker: DiceInstanceState,
    result: ActiveEffectResult,
    activeSlot: { key: string; title: string; manaNeeded: number; skillIndex?: number },
    meta: DiceSkillRuntimeMeta
  ): Promise<boolean> {
    if (await this.tryExecuteRapidFireBranch(attacker, result, activeSlot, meta)) return false;
    if (await this.applyActiveSkillRemainingEffects(attacker, result, activeSlot, meta)) return false;
    this.applyActiveTimedBuffBranches(attacker, result);
    return true;
  }

applyActiveTimedBuffBranches(
    attacker: DiceInstanceState,
    result: {
      projectileCountIncrease?: number;
      projectileCountTurns?: number;
      attackCountIncrease?: number;
      attackCountTurns?: number;
    }
  ): void {
    this.applyProjectileCountBuff(attacker, result);
    this.applyAttackCountBuff(attacker, result);
  }

applyProjectileCountBuff(attacker: DiceInstanceState, result: { projectileCountIncrease?: number; projectileCountTurns?: number }): void {
    const buff = resolveTimedProjectileBuff(result.projectileCountIncrease, result.projectileCountTurns);
    if (!buff) return;
    if (attacker.gridPosition) {
      const center = this.getGridTileCenter(this.getBoardSideForDie(attacker), attacker.gridPosition.row, attacker.gridPosition.col);
      if (center) AnimationManager.animateElementalSkill(this, center.x, center.y, 'wind', { tint: 0x9fe7d9, animated: false }, this.getCombatPacingMultiplier());
    }
    this.setTimedProjectileBuff(attacker.instanceId, buff.count, buff.turns);
    this.recordAttackCountEffect(attacker.instanceId, result.projectileCountIncrease ?? 0);
  }

applyAttackCountBuff(attacker: DiceInstanceState, result: { attackCountIncrease?: number; attackCountTurns?: number }): void {
    const buff = resolveTimedAttackBuff(result.attackCountIncrease, result.attackCountTurns);
    if (!buff) return;
    if (attacker.gridPosition) {
      const center = this.getGridTileCenter(this.getBoardSideForDie(attacker), attacker.gridPosition.row, attacker.gridPosition.col);
      if (center) AnimationManager.animateElementalSkill(this, center.x, center.y, 'wind', { tint: 0x9fe7d9, animated: false }, this.getCombatPacingMultiplier());
    }
    this.grantTimedAttackBuff(attacker.instanceId, buff.increase, buff.turns);
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => die.instanceId === attacker.instanceId
        ? { ...die, attacksRemaining: Math.max(0, die.attacksRemaining + buff.increase), hasFinishedAttacking: false }
        : die)
    };
    this.recordAttackCountEffect(attacker.instanceId, buff.increase);
    this.writeAttackCountFeedback(attacker, buff.increase);
  }

async applyActiveSkillRemainingEffects(
    attacker: DiceInstanceState,
    result: ActiveEffectResult,
    activeSlot: { key: string; title: string; manaNeeded: number; skillIndex?: number },
    meta: DiceSkillRuntimeMeta
  ): Promise<boolean> {
    if (result.cardSwarm) {
      const definition = this.getDefinitionForInstance(attacker);
      const orbitMeta = definition ? getRuntimeSkillMeta(definition) : undefined;
      const healing = orbitMeta?.healOnAttack === true;
      const rapidFireHits = Math.max(0, Math.floor(this.getRapidFireIncrease(attacker)));
      const hitCount = Math.max(0, Math.floor(result.cardSwarm.hits)) + rapidFireHits;
      const target = healing
        ? this.getWeakestInjuredAlly(attacker)
        : selectCardSwarmTarget(
          this.gameState.dice.filter((die) => die.ownerId !== attacker.ownerId && die.zone === 'board' && !die.isDestroyed),
          secureRandom
        );
      const attackerCenter = this.getTileCenter(attacker);
      const cardAccent = this.getDieAccentColor(attacker);
      let cardHitDamage: number | undefined;
      const execution = target
        ? await executeCardSwarmSequence({
          target,
          healing,
          hits: hitCount,
          host: {
            liveTarget: (candidate) => this.gameState.dice.find((die) => die.instanceId === candidate.instanceId && !die.isDestroyed),
            isFullHealth: (candidate) => candidate.currentHealth >= candidate.maxHealth,
            damageForHit: () => {
              if (cardHitDamage !== undefined) return cardHitDamage;
              const randomDamage = orbitMeta?.randomDamage
                ? secureRandomBetween(orbitMeta.randomDamage.min, orbitMeta.randomDamage.max)
                : Math.max(1, definition?.attack ?? 1);
              cardHitDamage = Math.max(1, Math.floor(randomDamage * result.cardSwarm!.damageRate));
              return cardHitDamage;
            },
            heal: (candidate, amount) => {
              const supportedHeal = Math.max(1, Math.ceil(amount * this.getSkillSupportMultiplier(attacker, candidate)));
              const heal = this.healDie(candidate.instanceId, supportedHeal, attacker, { applyCardMultiplier: false });
              this.animateSkillEffect('heal', attacker, candidate);
              this.addCombatActionDetail(`Card Swarm mends ${this.getCombatDieName(candidate)} for ${formatCombatAmount(heal.healed, heal.critical, 'health')}`);
              return heal;
            },
            damage: async (candidate, amount, hitIndex, hitsForAnimation) => {
              const hit = this.applyActiveSkillDirectDamage(attacker, candidate, amount, meta);
              this.gameState = hit.state;
              this.showDamageText(candidate, hit.dealt, '#ffd84d');
              const victimCenter = this.getTileCenter(candidate);
              if (attackerCenter && victimCenter) {
                const angle = (Math.PI * 2 * hitIndex) / Math.max(1, hitsForAnimation) - Math.PI / 2;
                AnimationManager.animateCardStrike(
                  this,
                  attackerCenter.x + Math.cos(angle) * 28,
                  attackerCenter.y + Math.sin(angle) * 28,
                  victimCenter.x,
                  victimCenter.y,
                  cardAccent,
                  this.getCombatPacingMultiplier()
                );
              } else {
                this.animateSkillEffect('physical', attacker, candidate);
              }
              this.addCombatActionDetail(`Card Swarm hit ${this.getCombatDieName(candidate)} for ${this.formatDamageFeedback(hit)}`);
              await this.applyDamageDefeatHooks(attacker, candidate, hit.defeated || hit.killed);
              return hit;
            }
          }
        })
        : { totalAmount: 0, hits: 0, defeatedCount: 0, anyCritical: false };
      const { totalAmount, hits, defeatedCount, anyCritical } = execution;
      const hitTargetName = target ? this.getCombatDieName(target) : '';
      const breakdownLabel = hitTargetName
        ? ` (${hitTargetName} (${formatCombatAmount(totalAmount, anyCritical)}))`
        : '';
      if (!target) {
        this.hud?.log(`🃏 ${this.getCombatDieName(attacker)} finds no ${healing ? 'injured ally' : 'target'} for Card Swarm!`);
      } else if (healing) {
        this.hud?.log(`🃏 ${this.getCombatDieName(attacker)} mends ${this.getCombatDieName(target)} with ${hits} card${hits === 1 ? '' : 's'} for ${formatCombatAmount(totalAmount, anyCritical, 'total health')}!`);
      } else {
        this.hud?.log(`🃏 ${this.getCombatDieName(attacker)} unleashes Card Swarm — ${hits} card${hits === 1 ? '' : 's'} for ${formatCombatAmount(totalAmount, anyCritical, 'total damage')}${breakdownLabel}${defeatedCount > 0 ? `, defeating ${defeatedCount}` : ''}!`);
      }
      traceCardSwarmSkill(meta, { source: attacker.instanceId, hits, totalDamage: totalAmount, defeated: defeatedCount });
      this.resetActiveMana(attacker.instanceId, activeSlot.key);
      return true;
    }

    if (result.directDamage) {
      const damageTargets = selectActiveSkillHitTargets(attacker, result, this.gameState.dice);
      const isAllFoeRain = result.hitsAllFoes === true;
      const rainCardEffects = this.getDungeonCardEffectsForDie(attacker);
      const acidRainTurns = rainCardEffects?.acidRainTurns ?? 0;
      const dazzlingRainTurns = rainCardEffects?.dazzlingRainTurns ?? 0;
      const acidRainStatus = rainCardEffects?.acidRainStatus;
      const dazzlingRainStatus = rainCardEffects?.dazzlingRainStatus;
      for (const freshTarget of damageTargets) {
        if (freshTarget.isDestroyed) continue;
        if (isAllFoeRain) {
          const targetCenter = this.getTileCenter(freshTarget);
          if (targetCenter) {
            AnimationManager.animateDrizzleRain(this, targetCenter.x, targetCenter.y, this.getDieAccentColor(attacker), this.getCombatPacingMultiplier());
          }
        }
        const hit = this.applyActiveSkillDirectDamage(attacker, freshTarget, result.directDamage!.damage, meta);
        this.showDamageText(freshTarget, hit.dealt, '#ffbf80');
        if (!hit.defeated && !hit.killed && acidRainTurns > 0 && acidRainStatus) {
          const basicDamage = Math.max(1, Math.floor(this.getDefinitionForInstance(attacker)?.attack ?? result.directDamage!.damage));
          this.applyStatusApplications([{ source: attacker, target: freshTarget, effect: acidRainStatus, duration: acidRainTurns, damage: basicDamage }]);
        }
        if (!hit.defeated && !hit.killed && dazzlingRainTurns > 0 && isAllFoeRain && dazzlingRainStatus) {
          this.applyStatusApplications([{ source: attacker, target: freshTarget, effect: dazzlingRainStatus, duration: dazzlingRainTurns, delta: -1 }]);
        }
        await this.applyDamageDefeatHooks(attacker, freshTarget, hit.defeated || hit.killed);
        this.addCombatActionDetail(`Active hit ${this.getCombatDieName(freshTarget)} for ${this.formatDamageFeedback(hit)}`);
      }
    }

    if (result.bonusAttacks && result.bonusAttacks > 0) {
      const recipient = result.grantAttacksToAlly !== undefined
        ? this.selectAllyAttackRecipient(attacker, this.gameState, result.grantAttacksToAlly, meta.activeSkillTargeting, result.grantAttacksToAllyRadius)
        : attacker;
      if (recipient) {
        this.gameState = {
          ...this.gameState,
          dice: this.gameState.dice.map((die) => die.instanceId === recipient.instanceId
            ? { ...die, attacksRemaining: die.attacksRemaining + result.bonusAttacks!, hasFinishedAttacking: false }
            : die)
        };
        this.recordGrantedAttackCount(recipient.instanceId, result.bonusAttacks);
        this.addCombatActionDetail(`${activeSlot.title} grants +${result.bonusAttacks} attack${result.bonusAttacks === 1 ? '' : 's'} to ${recipient.instanceId === attacker.instanceId ? 'itself' : this.getCombatDieName(recipient)}`);
      }
    }
    if (result.grantAttacksToFoe && result.grantAttacksToFoe > 0) {
      this.gameState = this.grantFoeAttacks(attacker, result.grantAttacksToFoe, this.gameState, meta.activeSkillTargeting);
      this.addCombatActionDetail(`${activeSlot.title} grants +${result.grantAttacksToFoe} attack${result.grantAttacksToFoe === 1 ? '' : 's'} to the opposing side`);
    }
    return false;
  }

async executeSplash(
    attacker: DiceInstanceState,
    target: DiceInstanceState,
    baseDamage: number,
    mode: AreaSkillMode,
    options: { targets?: readonly DiceInstanceState[]; meta?: DiceSkillRuntimeMeta } = {}
  ): Promise<SkillExecutionSummary> {
    if (!this.sys.isActive()) return { hits: 0, totalDamage: 0 };
    const plan = options.targets
      ? { targets: [...options.targets], damage: baseDamage }
      : mode === 'active'
        ? this.resolveActiveAreaPlan(attacker, target, baseDamage)
        : this.resolveSplashPlan(attacker, target, baseDamage);
    if (options.meta && plan.targets.length > 0) traceSplashSkill(options.meta, { source: attacker.instanceId, target: target.instanceId, mode, targets: plan.targets.length });
    let hits = 0;
    let totalDamage = 0;
    for (const planTarget of plan.targets) {
      const liveTarget = this.gameState.dice.find((die) =>
        die.instanceId === planTarget.instanceId && die.zone === 'board' && !die.isDestroyed && die.gridPosition
      );
      if (!liveTarget) continue;
      const hit = mode === 'active' && options.meta
        ? this.applyActiveSkillDirectDamage(attacker, liveTarget, plan.damage, options.meta)
        : this.applyDamageWithRevive(
            liveTarget.instanceId,
            this.getAreaSkillDamage(attacker, liveTarget, plan.damage, mode, 'splash'),
            { source: attacker }
          );
      this.gameState = hit.state;
      this.showDamageText(liveTarget, hit.dealt, '#ff9f58');
      this.animateAreaSkillEffect('splash', attacker, liveTarget);
      await this.applyDamageDefeatHooks(attacker, liveTarget, hit.defeated || hit.killed);
      const label = mode === 'combat-start' ? 'Combat-start splash hit' : mode === 'active' ? 'Active splash hit' : 'Fire splash hit';
      this.addCombatActionDetail(`${label} ${this.getCombatDieName(liveTarget)} for ${this.formatDamageFeedback(hit)}`);
      hits += 1;
      totalDamage += hit.dealt;
    }
    return { hits, totalDamage };
  }

async executeHeatwave(
    attacker: DiceInstanceState,
    target: DiceInstanceState,
    baseDamage: number,
    mode: AreaSkillMode,
    options: { radius?: number; meta?: DiceSkillRuntimeMeta } = {}
  ): Promise<SkillExecutionSummary> {
    if (!this.sys.isActive()) return { hits: 0, totalDamage: 0 };
    const heatwaveRadius = Math.max(1, Math.floor(options.meta?.heatwaveRadius ?? options.radius ?? 1));
    const plan = this.resolveHeatwavePlan(attacker, heatwaveRadius, baseDamage);
    if (options.meta && plan.targets.length > 0) traceHeatwaveSkill(options.meta, { source: attacker.instanceId, target: target.instanceId, mode, targets: plan.targets.length });
    const heatwaveHits: Array<{ target: DiceInstanceState; dealt: number; critical?: boolean }> = [];
    let totalDamage = 0;
    for (const planTarget of plan.targets) {
      const liveTarget = this.gameState.dice.find((die) =>
        die.instanceId === planTarget.instanceId && die.zone === 'board' && !die.isDestroyed && die.gridPosition
      );
      if (!liveTarget) continue;
      const hit = mode === 'active' && options.meta
        ? this.applyActiveSkillDirectDamage(attacker, liveTarget, plan.damage, options.meta)
        : this.applyDamageWithRevive(
            liveTarget.instanceId,
            this.getAreaSkillDamage(attacker, liveTarget, plan.damage, mode, 'heatwave'),
            { source: attacker }
          );
      this.gameState = hit.state;
      this.showDamageText(liveTarget, hit.dealt, '#ff7a35');
      this.animateAreaSkillEffect('heatwave', attacker, liveTarget);
      await this.applyDamageDefeatHooks(attacker, liveTarget, hit.defeated || hit.killed);
      heatwaveHits.push({ target: liveTarget, dealt: hit.dealt, critical: hit.critical });
      totalDamage += hit.dealt;
    }
    this.writeHeatwaveFeedback(attacker, heatwaveHits);
    return { hits: heatwaveHits.length, totalDamage };
  }

async executePierce(
    attacker: DiceInstanceState,
    target: DiceInstanceState,
    range: number,
    baseDamage: number,
    mode: 'passive' | 'active',
    meta?: DiceSkillRuntimeMeta
  ): Promise<SkillExecutionSummary> {
    if (!this.sys.isActive()) return { hits: 0, totalDamage: 0 };
    const targets = selectPierceTargets(
      attacker,
      target,
      this.gameState.dice,
      range,
      (die) => this.getBoardSideForDie(die),
      (die) => this.getFootprintCells(die),
      (die) => this.getFootprintForDie(die)
    );
    if (meta && targets.length > 0) tracePierceSkill(meta, { source: attacker.instanceId, target: target.instanceId, mode, range, targets: targets.length });
    let hits = 0;
    let totalDamage = 0;
    for (const planTarget of targets) {
      const liveTarget = this.gameState.dice.find((die) =>
        die.instanceId === planTarget.instanceId && die.zone === 'board' && !die.isDestroyed && die.gridPosition
      );
      if (!liveTarget) continue;
      const hit = mode === 'active' && meta
        ? this.applyActiveSkillDirectDamage(attacker, liveTarget, baseDamage, meta)
        : this.applyDamageWithRevive(
            liveTarget.instanceId,
            this.getAreaSkillDamage(attacker, liveTarget, baseDamage, 'passive', 'pierce'),
            { source: attacker }
          );
      this.gameState = hit.state;
      this.showDamageText(liveTarget, hit.dealt, mode === 'active' ? '#b58cff' : '#c9d6d3');
      await this.applyDamageDefeatHooks(attacker, liveTarget, hit.defeated || hit.killed);
      this.addCombatActionDetail(`${mode === 'active' ? 'Spear pierce hit' : 'Pierce hit'} ${this.getCombatDieName(liveTarget)} for ${this.formatDamageFeedback(hit)}`);
      hits += 1;
      totalDamage += hit.dealt;
    }
    return { hits, totalDamage };
  }

async executeChain(
    attacker: DiceInstanceState,
    target: DiceInstanceState | undefined,
    chainTarget: DiceInstanceState,
    meta: DiceSkillRuntimeMeta,
    mode: AreaSkillMode,
    baseDamage: number
  ): Promise<SkillExecutionSummary> {
    if (!this.sys.isActive()) return { hits: 0, totalDamage: 0 };
    const firstTarget = mode === 'active'
      ? chainTarget.instanceId !== target?.instanceId
        ? chainTarget
        : target
          ? this.getChainNext(attacker, target, meta)
          : undefined
      : chainTarget;
    const sequence = firstTarget ? this.getChainSequence(attacker, firstTarget, meta) : [];
    if (sequence.length > 0) traceChainSkill(meta, { source: attacker.instanceId, target: chainTarget.instanceId, mode, targets: sequence.length });
    let chainSource = target ?? firstTarget ?? chainTarget;
    let hits = 0;
    let totalDamage = 0;
    for (const planTarget of sequence) {
      const liveVictim = this.gameState.dice.find((die) =>
        die.instanceId === planTarget.instanceId && die.zone === 'board' && !die.isDestroyed && die.gridPosition
      );
      if (!liveVictim) continue;
      this.animateChainLink(chainSource, liveVictim);
      const hit = mode === 'active'
        ? this.applyActiveSkillDirectDamage(attacker, liveVictim, baseDamage, meta)
        : this.applyDamageWithRevive(
            liveVictim.instanceId,
            this.getAreaSkillDamage(attacker, liveVictim, baseDamage, mode, 'splash'),
            { source: attacker }
          );
      this.gameState = hit.state;
      this.showDamageText(liveVictim, hit.dealt, '#fff176');
      await this.applyDamageDefeatHooks(attacker, liveVictim, hit.defeated || hit.killed);
      if (mode !== 'combat-start') {
        this.addCombatActionDetail(`${mode === 'active' ? 'Chain hit' : 'Electric chain hit'} ${this.getCombatDieName(liveVictim)} for ${this.formatDamageFeedback(hit)}`);
      }
      chainSource = liveVictim;
      hits += 1;
      totalDamage += hit.dealt;
    }
    return { hits, totalDamage };
  }

async executeMeteorStrike(
    attacker: DiceInstanceState,
    strike: MeteorStrike,
    activeSlotKey: string | undefined,
    meta: DiceSkillRuntimeMeta
  ): Promise<SkillExecutionSummary> {
    if (!this.sys.isActive()) return { hits: 0, totalDamage: 0 };
    const targetBoardSide: 'player' | 'enemy' = attacker.ownerId === 'player' ? 'enemy' : 'player';
    const enemyOwner: 'player' | 'enemy' = attacker.ownerId === 'player' ? 'enemy' : 'player';
    const meteorCount = Math.max(1, strike.meteorCount);
    let meteorCritical = false;
    let totalDamage = 0;
    let hitCount = 0;
    const meteorHitsByVictim = new Map<string, { name: string; dealt: number; absorbed: number; critical: boolean }>();
    for (let meteorIndex = 0; meteorIndex < meteorCount; meteorIndex++) {
      const origin = strike.meteorRandomOrientation
        ? { ...this.pickRandomGridTile(), boardSide: targetBoardSide }
        : this.pickRandomOccupiedTile(targetBoardSide, enemyOwner, true);
      if (!origin) break;
      const meteorBoardSide = origin.boardSide;
      this.animateMeteorImpact(meteorBoardSide, origin);
      await this.delayCombatVisualPaced(1000);
      const impactTiles = resolveMeteorImpactTiles(origin);
      this.spawnPools(attacker, strike.poolType, meteorBoardSide, origin, strike.poolPattern, strike.poolDuration);
      const victims = this.selectMeteorImpactVictims(impactTiles, enemyOwner);
      for (const victim of victims) {
        const liveVictim = this.gameState.dice.find((die) =>
          die.instanceId === victim.instanceId && die.zone === 'board' && !die.isDestroyed && die.gridPosition
        );
        if (!liveVictim) continue;
        const hit = this.applyActiveSkillDirectDamage(attacker, liveVictim, strike.damage, meta);
        this.showDamageText(liveVictim, hit.dealt, '#ff9f58');
        await this.applyDamageDefeatHooks(attacker, liveVictim, hit.defeated || hit.killed);
        const previousHit = meteorHitsByVictim.get(liveVictim.instanceId);
        meteorHitsByVictim.set(liveVictim.instanceId, {
          name: this.getCombatDieName(liveVictim),
          dealt: (previousHit?.dealt ?? 0) + hit.dealt,
          absorbed: (previousHit?.absorbed ?? 0) + hit.absorbed,
          critical: Boolean(previousHit?.critical || hit.critical)
        });
        if (hit.critical) meteorCritical = true;
        totalDamage += hit.dealt;
        hitCount += 1;
      }
      this.renderPools();
    }
    if (hitCount > 0) traceMeteorSkill(meta, { source: attacker.instanceId, meteors: meteorCount, hits: hitCount, damage: totalDamage });
    const meteorHits = [...meteorHitsByVictim.values()];
    meteorHits.forEach((hit) => {
      this.addCombatActionDetail(`Meteor hit ${hit.name} for ${this.formatDamageFeedback(hit)}`);
    });
    const scorchedNames = [...new Set(meteorHits.map((hit) => hit.name))];
    const scorchedLabel = scorchedNames.length > 0 ? ` marked ${scorchedNames.join(', ')}` : '';
    this.hud?.log(`☄️ ${this.getCombatDieName(attacker)} meteor scorches ${meteorHits.length} foe${meteorHits.length === 1 ? '' : 's'}${scorchedLabel} in + patterns for ${formatCombatAmount(totalDamage, meteorCritical, 'total damage')} and leaves lava!`);
    this.resetActiveMana(attacker.instanceId, activeSlotKey);
    return { hits: hitCount, totalDamage };
  }

runCombatSkillHook<T>(context: CombatFlowContext, operation: () => T | Promise<T>, fallback: T): Promise<T> {
    return this.combatSkillController.run(context, operation, fallback);
  }

runCombatSkillHookSync<T>(context: CombatFlowContext, operation: () => T, fallback: T): T {
    return this.combatSkillController.runSync(context, operation, fallback);
  }

clearCombatSkillHooks() {
    this.combatSkillController.clear();
  }

private drawBackdrop() {
    this.backgroundObjects.forEach((object) => object.destroy());
    const { width, height } = this.scale;
    const layout = getLayout(this);
    this.backgroundObjects = [
      this.add.rectangle(width / 2, height / 2, width, height, 0x0a1925, 1).setDepth(-10),
      this.add.rectangle(width / 2, height / 2, layout.content.width, layout.content.height, 0x12293a, 0.95)
        .setStrokeStyle(2, 0x335770)
        .setDepth(-9)
    ];
  }

createBattlefield(layout: BattlefieldLayout) {
    this.resetBattlefield();
    const battlefield = this.add.container(0, 0);
    this.battlefield = battlefield;

    const enemyX = layout.playerX + BOARD_WIDTH * layout.boardScale + 36;
    this.playerGrid = this.createGrid(layout.playerX, layout.gridY, 'YOUR GRID', true);
    this.enemyGrid = this.createGrid(enemyX, layout.gridY, 'ENEMY GRID', false);
    this.playerGrid.setScale(layout.boardScale);
    this.enemyGrid.setScale(layout.boardScale);
    battlefield.add([this.playerGrid, this.enemyGrid]);

    this.drawBackdrop();
    this.mountBattleHud();
  }

resetBattlefield() {
    this.hud?.destroy();
    this.hud = null;
    this.backgroundObjects.forEach((object) => object.destroy());
    this.backgroundObjects = [];
    this.combatSkillController.clear();
    this.clearRangeHighlights();
    this.gridLockOverlays.forEach((object) => object.destroy());
    this.gridLockOverlays = [];
    this.dungeonScopeMarkers.forEach((object) => object.destroy());
    this.dungeonScopeMarkers = [];
    this.dungeonCardOrbitObjects.forEach((object) => {
      this.tweens.killTweensOf(object);
      object.destroy();
    });
    this.dungeonCardOrbitObjects = [];
    this.battlefield?.destroy(true);
    this.battlefield = null;
    this.playerGrid = null;
    this.enemyGrid = null;
    this.enemyFogOverlay = null;
    this.enemyFogText = null;
  }

createDropZone(row: number, col: number): Phaser.GameObjects.Rectangle {
    const x = col * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;
    const y = row * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;
    const zone = this.add.rectangle(x, y, BATTLE_TILE_SIZE - 4, BATTLE_TILE_SIZE - 4, 0x00ff00, 0);
    this.playerGrid?.add(zone);
    return zone;
  }

renderBoardDice() {
    const adapter = this.adapter;
    if (!adapter || !this.playerGrid) return;
    const state = adapter.getState();
    this.removeBoardDice(this.playerGrid);
    state.dice
      .filter((die) => die.zone === 'board' && !die.isDestroyed && die.gridPosition && adapter.getBoardSide(die) === 'player')
      .forEach((die) => this.renderDie(this.playerGrid!, die, die.gridPosition!.row, die.gridPosition!.col, true));
    this.renderDungeonCardOrbits();
    this.renderDungeonScopeMarks();
    this.renderGridLocks();
  }

renderBoardEnemyDice() {
    const adapter = this.adapter;
    if (!adapter || !this.enemyGrid) return;
    const state = adapter.getState();
    this.removeBoardDice(this.enemyGrid);
    state.dice
      .filter((die) => die.zone === 'board' && !die.isDestroyed && die.gridPosition && adapter.getBoardSide(die) === 'enemy')
      .forEach((die) => this.renderDie(this.enemyGrid!, die, die.gridPosition!.row, die.gridPosition!.col, false));
    this.renderGridLocks();
    this.bringEnemyFogToFront();
  }

renderBoardPools() {
    const adapter = this.adapter;
    if (!adapter) return;
    for (const grid of [this.playerGrid, this.enemyGrid]) {
      if (!grid) continue;
      const stale: Phaser.GameObjects.GameObject[] = [];
      grid.each((child: Phaser.GameObjects.GameObject) => {
        if (child.name === 'pool' || child.name === 'lava-pool') stale.push(child);
      });
      stale.forEach((child) => child.destroy());
    }

    adapter.getPools().forEach((pool) => {
      const grid = pool.ownerId === 'player' ? this.playerGrid : this.enemyGrid;
      if (!grid) return;
      const tileX = pool.col * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;
      const tileY = pool.row * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;
      const accentText = `#${pool.accent.toString(16).padStart(6, '0')}`;
      const graphics = this.add.graphics();
      graphics.name = 'pool';
      graphics.fillStyle(pool.accent, 0.45);
      graphics.fillRoundedRect(tileX - BATTLE_TILE_SIZE / 2 + 4, tileY - BATTLE_TILE_SIZE / 2 + 4, BATTLE_TILE_SIZE - 8, BATTLE_TILE_SIZE - 8, 4);
      graphics.lineStyle(2, pool.accent, 0.85);
      graphics.strokeRoundedRect(tileX - BATTLE_TILE_SIZE / 2 + 4, tileY - BATTLE_TILE_SIZE / 2 + 4, BATTLE_TILE_SIZE - 8, BATTLE_TILE_SIZE - 8, 4);
      grid.add(graphics);
      this.tweens.add({ targets: graphics, alpha: 0.35, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.InOut' });

      const turnLabel = this.add.text(tileX, tileY + BATTLE_TILE_SIZE / 2 - 10, `${pool.turns}T`, {
        fontFamily: 'Orbitron', fontSize: '9px', color: accentText
      }).setOrigin(0.5);
      turnLabel.name = 'pool';
      grid.add(turnLabel);
    });
  }

toggleRangeHighlights(die: DiceInstanceState) {
    if (this.highlightedRangeInstanceId === die.instanceId) {
      this.clearRangeHighlights();
      return;
    }
    this.clearRangeHighlights();
    const adapter = this.adapter;
    if (!adapter || !die.gridPosition) return;
    this.highlightedRangeInstanceId = die.instanceId;
    const color = die.ownerId === 'player' ? 0x2f8cff : 0xff4d4d;
    const label = die.ownerId === 'player' ? 'BLUE' : 'RED';
    const renderOnGrid = (targetOwner: 'player' | 'enemy') => {
      const targetGrid = targetOwner === 'enemy' ? this.enemyGrid : this.playerGrid;
      if (!targetGrid) return;
      for (let row = 0; row < BATTLE_GRID_SIZE; row++) {
        for (let col = 0; col < BATTLE_GRID_SIZE; col++) {
          if (!adapter.isRangeHighlightedTile(die, targetOwner, row, col)) continue;
          const x = col * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;
          const y = row * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;
          const highlight = this.add.rectangle(x, y, BATTLE_TILE_SIZE - 6, BATTLE_TILE_SIZE - 6, color, targetOwner === die.ownerId ? 0.16 : 0.24)
            .setStrokeStyle(2, color, targetOwner === die.ownerId ? 0.6 : 0.85);
          highlight.name = 'range-highlight';
          const text = this.add.text(x, y, label, {
            fontFamily: 'Orbitron',
            fontSize: '10px',
            color: die.ownerId === 'player' ? '#9fd0ff' : '#ffaaaa'
          }).setOrigin(0.5);
          text.name = 'range-highlight';
          targetGrid.add([highlight, text]);
          this.rangeHighlightObjects.push(highlight, text);
        }
      }
    };
    renderOnGrid(die.ownerId);
    renderOnGrid(die.ownerId === 'player' ? 'enemy' : 'player');
  }

clearRangeHighlights() {
    this.rangeHighlightObjects.forEach((object) => object.destroy());
    this.rangeHighlightObjects = [];
    this.highlightedRangeInstanceId = null;
  }

getTileCenter(die: DiceInstanceState): { x: number; y: number } | undefined {
    const adapter = this.adapter;
    if (!adapter || !die.gridPosition) return undefined;
    const grid = adapter.getBoardSide(die) === 'player' ? this.playerGrid : this.enemyGrid;
    if (!grid) return undefined;
    const footprintOffset = (adapter.getFootprintForDie(die) - 1) * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) / 2;
    return {
      x: grid.x + die.gridPosition.col * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2 + footprintOffset,
      y: grid.y + die.gridPosition.row * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2 + footprintOffset
    };
  }

getGridTileCenter(boardSide: 'player' | 'enemy', row: number, col: number): { x: number; y: number } | undefined {
    const grid = boardSide === 'player' ? this.playerGrid : this.enemyGrid;
    if (!grid) return undefined;
    return {
      x: grid.x + col * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2,
      y: grid.y + row * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2
    };
  }

getPlayerDieInstanceAtPoint(x: number, y: number, excludedInstanceId: string): string | undefined {
    const renderedTarget = this.playerGrid?.list.find((child) =>
      child instanceof Phaser.GameObjects.Rectangle
      && child.getData('isDie')
      && child.getData('dieInstanceId')
      && child.getData('dieInstanceId') !== excludedInstanceId
      && Phaser.Geom.Rectangle.Contains(child.getBounds(), x, y)
    );
    const renderedTargetId = renderedTarget?.getData('dieInstanceId') as string | undefined;
    if (renderedTargetId) return renderedTargetId;
    const adapter = this.adapter;
    if (!adapter || !this.playerGrid) return undefined;
    const scale = this.playerGrid.scaleX || 1;
    return adapter.getState().dice
      .filter((die) => die.ownerId === 'player' && die.zone === 'board' && !die.isDestroyed && die.instanceId !== excludedInstanceId && die.gridPosition)
      .find((die) => {
        const footprint = adapter.getFootprintForDie(die);
        const visualSize = footprint * BATTLE_TILE_SIZE + (footprint - 1) * BATTLE_TILE_GAP - 8;
        const centerX = this.playerGrid!.x + (die.gridPosition!.col * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2 + (footprint - 1) * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) / 2) * scale;
        const centerY = this.playerGrid!.y + (die.gridPosition!.row * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2 + (footprint - 1) * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) / 2) * scale;
        const halfSize = visualSize * scale / 2;
        return Math.abs(x - centerX) <= halfSize && Math.abs(y - centerY) <= halfSize;
      })?.instanceId;
  }

highlightPlayerBoardDice(reverseDrag: boolean) {
    const adapter = this.adapter;
    if (!adapter || !this.playerGrid) return;
    const boardDice = this.playerGrid.list.filter((child) => child instanceof Phaser.GameObjects.Rectangle && child.getData('isDie')) ?? [];
    boardDice.forEach((child) => {
      const dieRect = child as Phaser.GameObjects.Rectangle;
      const instanceId = dieRect.getData('dieInstanceId') as string | undefined;
      const die = instanceId ? adapter.getState().dice.find((candidate) => candidate.instanceId === instanceId) : undefined;
      const definition = die ? adapter.getDefinition(die) : undefined;
      if (!definition) return;
      const visual = adapter.getTransformedVisual(die!);
      const accent = Phaser.Display.Color.HexStringToColor(visual?.accent ?? definition.accent).color;
      const alpha = visual ? 0.55 : 0.28;
      dieRect.setFillStyle(reverseDrag ? 0xffffff : accent, reverseDrag ? 0.42 : alpha);
      dieRect.setStrokeStyle(2, reverseDrag ? 0xffffff : accent);
    });
  }

showFloatingText(x: number, y: number, text: string, color: string, depth = 300, fontSize = '16px') {
    const label = this.add.text(x, y, text, {
      fontFamily: 'Orbitron',
      fontSize,
      color,
      stroke: '#071018',
      strokeThickness: 4
    }).setOrigin(0.5).setDepth(depth);
    this.tweens.add({ targets: label, y: y - 24, alpha: 0, duration: 640, ease: 'Cubic.easeOut', onComplete: () => label.destroy() });
  }

showHeadshot(x: number, y: number) {
    const label = this.add.text(x, y, 'HEADSHOT!', {
      fontFamily: 'Orbitron',
      fontSize: '24px',
      color: '#ff8a1f',
      stroke: '#071018',
      strokeThickness: 5
    }).setOrigin(0.5).setDepth(301);
    this.tweens.add({ targets: label, y: y - 34, alpha: 0, duration: 900, ease: 'Cubic.easeOut', onComplete: () => label.destroy() });
  }

showFloatingHealText(x: number, y: number, amount: string, critical: boolean) {
    const label = this.add.text(x, y, amount, {
      fontFamily: 'Orbitron',
      fontSize: '16px',
      color: critical ? '#006b2f' : '#7dff9f',
      stroke: '#071018',
      strokeThickness: 4
    }).setOrigin(0.5).setDepth(300);
    this.tweens.add({ targets: label, y: y - 24, alpha: 0, duration: 640, ease: 'Cubic.easeOut', onComplete: () => label.destroy() });
  }

setEnemyFogVisible(visible: boolean) {
    this.enemyFogOverlay?.setVisible(visible);
    this.enemyFogText?.setVisible(visible);
    if (visible) this.bringEnemyFogToFront();
  }

restoreEnemyFogForNewTurn() {
    this.setEnemyFogVisible(true);
  }

bringEnemyFogToFront() {
    if (!this.enemyGrid || !this.enemyFogOverlay || !this.enemyFogText) return;
    this.enemyGrid.bringToTop(this.enemyFogOverlay);
    this.enemyGrid.bringToTop(this.enemyFogText);
  }

private createGrid(x: number, y: number, title: string, isPlayer: boolean): Phaser.GameObjects.Container {
    const container = this.add.container(x, y);
    container.add(this.add.text(BOARD_WIDTH / 2, -30, title, {
      fontFamily: 'Orbitron',
      fontSize: '18px',
      color: isPlayer ? PALETTE.ice : PALETTE.danger
    }).setOrigin(0.5));
    container.add(this.add.rectangle(BOARD_WIDTH / 2, BOARD_HEIGHT / 2, BOARD_WIDTH + 16, BOARD_HEIGHT + 16, 0x102434, 0.96)
      .setStrokeStyle(2, isPlayer ? 0x406987 : 0x6b4c4c));

    for (let row = 0; row < BATTLE_GRID_SIZE; row++) {
      for (let col = 0; col < BATTLE_GRID_SIZE; col++) {
        const tileX = col * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP);
        const tileY = row * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP);
        container.add(this.add.rectangle(tileX + BATTLE_TILE_SIZE / 2, tileY + BATTLE_TILE_SIZE / 2, BATTLE_TILE_SIZE, BATTLE_TILE_SIZE, 0x183447, 0.98)
          .setStrokeStyle(1, 0x42657f));
      }
    }

    if (!isPlayer) {
      this.enemyFogOverlay = this.add.rectangle(BOARD_WIDTH / 2, BOARD_HEIGHT / 2, BOARD_WIDTH + 16, BOARD_HEIGHT + 16, 0x0a1925, 0.92)
        .setStrokeStyle(2, 0x6b4c4c);
      container.add(this.enemyFogOverlay);
      this.enemyFogText = this.add.text(BOARD_WIDTH / 2, BOARD_HEIGHT / 2, 'HIDDEN', {
        fontFamily: 'Orbitron',
        fontSize: '16px',
        color: PALETTE.danger
      }).setOrigin(0.5);
      container.add(this.enemyFogText);
    }

    return container;
  }

private removeBoardDice(container: Phaser.GameObjects.Container) {
    const stale: Phaser.GameObjects.GameObject[] = [];
    container.each((child: Phaser.GameObjects.GameObject) => {
      if (child instanceof Phaser.GameObjects.Rectangle && child.getData('isDie')) stale.push(child);
      if (child instanceof Phaser.GameObjects.Text && (child.name === 'die-info' || child.name === 'status-effect')) stale.push(child);
      if (child instanceof Phaser.GameObjects.Graphics && (child.name === 'hp-bar' || child.name === 'ammo-bar' || child.name === 'mana-bar' || child.name === 'status-effect' || child.name === 'shield-bubble' || child.name === 'bubble-shield')) stale.push(child);
    });
    stale.forEach((child) => child.destroy());
  }

private renderDie(container: Phaser.GameObjects.Container, die: DiceInstanceState, row: number, col: number, isPlayer: boolean) {
    const adapter = this.adapter;
    if (!adapter) return;
    const definition = adapter.getDefinition(die);
    if (!definition) return;

    const visual = adapter.getTransformedVisual(die);
    const accentHex = visual?.accent ?? definition.accent;
    const color = Phaser.Display.Color.HexStringToColor(accentHex).color;
    const x = col * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;
    const y = row * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;

    if ((adapter.getBubbleStacks?.(die.instanceId) ?? 0) > 0) {
      const bubbleShield = this.add.graphics();
      bubbleShield.name = 'bubble-shield';
      bubbleShield.lineStyle(2, 0x9fe8ff, 0.95);
      bubbleShield.fillStyle(0x72d5ff, 0.16);
      bubbleShield.fillCircle(x, y, 31);
      bubbleShield.strokeCircle(x, y, 31);
      container.add(bubbleShield);
    }

    if (adapter.getTotalShieldHp(die.instanceId) > 0) {
      const shieldBubble = this.add.graphics();
      shieldBubble.name = 'shield-bubble';
      shieldBubble.lineStyle(2, 0x3a8dde, 0.95);
      shieldBubble.fillStyle(0x1c4f8f, 0.22);
      shieldBubble.fillCircle(x, y, 28);
      shieldBubble.strokeCircle(x, y, 28);
      container.add(shieldBubble);
    }

    if (adapter.hasActiveLock(die)) {
      const chain = this.add.graphics();
      chain.name = 'status-effect';
      chain.lineStyle(3, 0x9ed0ff, 0.95);
      chain.strokeCircle(x, y, 25);
      chain.lineStyle(2, 0xd7f0ff, 0.9);
      chain.beginPath();
      chain.moveTo(x - 22, y - 9);
      chain.lineTo(x + 22, y + 9);
      chain.moveTo(x - 22, y + 9);
      chain.lineTo(x + 22, y - 9);
      chain.strokePath();
      container.add(chain);
    }

    const footprint = adapter.getFootprint(definition);
    const visualSize = footprint * BATTLE_TILE_SIZE + (footprint - 1) * BATTLE_TILE_GAP - 8;
    const centerX = x + (footprint - 1) * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) / 2;
    const centerY = y + (footprint - 1) * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) / 2;

    const dieRect = this.add.rectangle(centerX, centerY, visualSize, visualSize, color, visual ? 0.55 : 0.28)
      .setStrokeStyle(2, color)
      .setInteractive({ useHandCursor: true });
    dieRect.setData('isDie', true);
    dieRect.setData('dieInstanceId', die.instanceId);
    dieRect.on('pointerdown', () => adapter.onDiePointerDown(die, dieRect, isPlayer));
    container.add(dieRect);

    const shortLabel = visual?.symbol ?? definition.typeId.slice(0, 3).toUpperCase();
    const label = this.add.text(centerX, centerY - 12, shortLabel, {
      fontFamily: 'Orbitron',
      fontSize: '11px',
      color: accentHex
    }).setOrigin(0.5);
    label.name = 'die-info';
    container.add(label);

    const pips = adapter.getPips(die, isPlayer);
    const pipLabel = this.add.text(centerX, centerY + 2, `${pips}♦`, {
      fontFamily: 'Orbitron',
      fontSize: '12px',
      color: PALETTE.accent
    }).setOrigin(0.5);
    pipLabel.name = 'die-info';
    container.add(pipLabel);

    this.renderStatusEffects(container, centerX, centerY, die);
    const reverse = adapter.getReverseIndicator(die, definition);
    if (reverse) {
      const indicator = this.add.text(centerX, centerY + 36, reverse.text, {
        fontFamily: 'Orbitron',
        fontSize: '8px',
        color: reverse.color,
        stroke: '#071018',
        strokeThickness: 2
      }).setOrigin(0.5);
      indicator.name = 'die-info';
      indicator.setData('reverseIndicator', true);
      container.add(indicator);
    }
    this.renderHealthBar(container, centerX, centerY + 18, die.currentHealth, die.maxHealth);
    const maxAmmo = Math.max(1, adapter.getState().combatPhase === 'attacking'
      ? Math.max(adapter.getAttackCapacity(die.instanceId) ?? 1, die.attacksRemaining)
      : adapter.getPipCount(die.typeId));
    adapter.setAttackCapacity(die.instanceId, maxAmmo);
    this.renderAmmoBar(container, centerX, centerY + 28, Math.max(0, die.attacksRemaining), maxAmmo);

    const meta = getRuntimeSkillMeta(definition);
    const activeSlots = adapter.getActiveManaSlots(die);
    let nextBarY = centerY + 40;
    if (meta.canConjureSouls && !adapter.isTransformed(die)) {
      const souls = this.souls.getCount(die, meta);
      const soulCap = meta.noMaxSouls ? Math.max(1, souls) : Math.max(1, meta.maxSouls ?? 2);
      this.renderManaBar(container, centerX, nextBarY, souls, soulCap, 0xc06bdb);
      if (activeSlots.length > 0) nextBarY += 7;
    }
    activeSlots.forEach((skill, index) => {
      const barColor = index === 0 ? 0x6fa8ff : 0x9ed0ff;
      this.renderManaBar(container, centerX, nextBarY + index * 7, clampActiveMana(adapter.getActiveMana(die.instanceId, skill.key), skill.manaNeeded), skill.manaNeeded, barColor);
    });
  }

private renderStatusEffects(container: Phaser.GameObjects.Container, x: number, y: number, die: DiceInstanceState) {
    const adapter = this.adapter;
    if (!adapter) return;
    adapter.getStatusEffects(die).forEach((effect, index) => {
      const px = x - 22 + index * 16;
      const py = y - 24;
      const graphics = this.add.graphics();
      graphics.name = 'status-effect';
      graphics.fillStyle(STATUS_EFFECT_VISUALS[effect].color, 0.9);
      graphics.fillCircle(px, py, 7);
      graphics.lineStyle(1, 0xffffff, 0.8);
      graphics.strokeCircle(px, py, 7);
      container.add(graphics);
      const icon = this.add.text(px, py, STATUS_EFFECT_VISUALS[effect].icon, {
        fontFamily: 'Orbitron',
        fontSize: STATUS_EFFECT_VISUALS[effect].fontSize ?? '9px',
        color: STATUS_EFFECT_VISUALS[effect].iconColor ?? '#071018'
      }).setOrigin(0.5);
      icon.name = 'status-effect';
      container.add(icon);
      const stacks = adapter.getStatusStackCount(die, effect);
      if (stacks > 1) {
        const stackLabel = this.add.text(px + 7, py + 5, `${stacks}`, {
          fontFamily: 'Orbitron',
          fontSize: '7px',
          color: '#ffffff',
          backgroundColor: '#173247',
          padding: { left: 1, right: 1, top: 0, bottom: 0 }
        }).setOrigin(0.5);
        stackLabel.name = 'status-effect';
        container.add(stackLabel);
      }
    });
  }

private renderHealthBar(container: Phaser.GameObjects.Container, x: number, y: number, hp: number, maxHp: number) {
    const ratio = Phaser.Math.Clamp(maxHp > 0 ? hp / maxHp : 0, 0, 1);
    const graphics = this.add.graphics();
    graphics.name = 'hp-bar';
    graphics.fillStyle(0x1f2f3d, 0.95);
    graphics.fillRoundedRect(x - 20, y - 3, 40, 6, 2);
    graphics.fillStyle(ratio > 0.5 ? 0x2ecc71 : ratio > 0.25 ? 0xf1c40f : 0xe74c3c, 1);
    graphics.fillRoundedRect(x - 20, y - 3, 40 * ratio, 6, 2);
    container.add(graphics);
  }

private renderAmmoBar(container: Phaser.GameObjects.Container, x: number, y: number, ammo: number, maxAmmo: number) {
    const ratio = Phaser.Math.Clamp(maxAmmo > 0 ? ammo / maxAmmo : 0, 0, 1);
    const graphics = this.add.graphics();
    graphics.name = 'ammo-bar';
    graphics.fillStyle(0x1f2f3d, 0.95);
    graphics.fillRoundedRect(x - 18, y - 3, 36, 5, 2);
    graphics.fillStyle(0xf1c40f, 1);
    graphics.fillRoundedRect(x - 18, y - 3, 36 * ratio, 5, 2);
    container.add(graphics);
  }

private renderManaBar(container: Phaser.GameObjects.Container, x: number, y: number, mana: number, maxMana: number, fillColor = 0x6fa8ff) {
    const ratio = Phaser.Math.Clamp(maxMana > 0 ? mana / maxMana : 0, 0, 1);
    const graphics = this.add.graphics();
    graphics.name = 'mana-bar';
    graphics.fillStyle(0x1f2f3d, 0.95);
    graphics.fillRoundedRect(x - 18, y - 3, 36, 5, 2);
    graphics.fillStyle(fillColor, 1);
    if (ratio > 0) graphics.fillRoundedRect(x - 18, y - 3, 36 * ratio, 5, 2);
    container.add(graphics);
  }

private renderGridLocks() {
    this.gridLockOverlays.forEach((object) => object.destroy());
    this.gridLockOverlays = [];
    const adapter = this.adapter;
    if (!adapter) return;
    (['player', 'enemy'] as const).forEach((ownerId) => {
      const grid = ownerId === 'player' ? this.playerGrid : this.enemyGrid;
      if (!grid) return;
      adapter.getGridLocks(ownerId).forEach((turns, key) => {
        if (turns <= 0) return;
        const [row, col] = key.split(',').map(Number);
        if (!Number.isInteger(row) || !Number.isInteger(col)) return;
        const x = col! * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;
        const y = row! * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2;
        const tile = this.add.rectangle(x, y, BATTLE_TILE_SIZE - 6, BATTLE_TILE_SIZE - 6, 0x9aa0a8, 0.3)
          .setStrokeStyle(2, 0xd6d9de, 0.85);
        tile.name = 'grid-lock';
        const label = this.add.text(x, y, `⛓${turns}`, {
          fontFamily: 'Orbitron',
          fontSize: '12px',
          color: '#eef0f3'
        }).setOrigin(0.5);
        label.name = 'grid-lock';
        grid.add([tile, label]);
        this.gridLockOverlays.push(tile, label);
      });
    });
  }

private renderDungeonCardOrbits() {
    const adapter = this.adapter;
    const existing = new Map<string, { orbit: Phaser.GameObjects.Container; count: number }>();
    this.dungeonCardOrbitObjects.forEach((orbit) => {
      const dieInstanceId = orbit.getData('dieInstanceId') as string | undefined;
      if (dieInstanceId) existing.set(dieInstanceId, { orbit, count: Number(orbit.getData('orbitCount')) || 0 });
      else {
        this.tweens.killTweensOf(orbit);
        orbit.destroy();
      }
    });
    const nextOrbits: Phaser.GameObjects.Container[] = [];
    if (!adapter || !adapter.areDungeonCardsEnabled() || !this.battlefield) {
      existing.forEach(({ orbit }) => {
        this.tweens.killTweensOf(orbit);
        orbit.destroy();
      });
      this.dungeonCardOrbitObjects = [];
      return;
    }
    const symbols = ['♠', '♥', '♣', '♦', '★', '✦'];
    adapter.getState().dice
      .filter((die) => die.ownerId === 'player' && die.zone === 'board' && !die.isDestroyed && die.gridPosition)
      .forEach((die) => {
        const count = Math.max(0, Math.floor(adapter.getDungeonCardOrbitCount(die)));
        const center = this.getTileCenter(die);
        if (count <= 0 || !center) return;
        const current = existing.get(die.instanceId);
        if (current && current.count === count) {
          current.orbit.setPosition(center.x, center.y);
          nextOrbits.push(current.orbit);
          existing.delete(die.instanceId);
          return;
        }
        if (current) {
          this.tweens.killTweensOf(current.orbit);
          current.orbit.destroy();
        }
        existing.delete(die.instanceId);
        const orbit = this.add.container(center.x, center.y).setDepth(21);
        const radius = Math.max(25, BATTLE_TILE_SIZE * 0.44);
        for (let index = 0; index < count; index++) {
          const angle = (index / count) * Math.PI * 2;
          const card = this.add.rectangle(0, 0, 13, 18, 0x101c2b, 0.96).setStrokeStyle(1, 0xffd84d, 0.9);
          const pip = this.add.text(0, 0, symbols[index % symbols.length]!, {
            fontFamily: 'Orbitron',
            fontSize: '8px',
            color: '#ffd84d'
          }).setOrigin(0.5);
          orbit.add(this.add.container(Math.cos(angle) * radius, Math.sin(angle) * radius, [card, pip]));
        }
        this.battlefield!.add(orbit);
        this.tweens.add({ targets: orbit, angle: 360, duration: 4800, repeat: -1 });
        orbit.setData('dieInstanceId', die.instanceId);
        orbit.setData('orbitCount', count);
        nextOrbits.push(orbit);
      });
    existing.forEach(({ orbit }) => {
      this.tweens.killTweensOf(orbit);
      orbit.destroy();
    });
    this.dungeonCardOrbitObjects = nextOrbits;
  }

private renderDungeonScopeMarks() {
    this.dungeonScopeMarkers.forEach((marker) => marker.destroy());
    this.dungeonScopeMarkers = [];
    const adapter = this.adapter;
    if (!adapter || !this.playerGrid || !this.battlefield || !adapter.areDungeonCardsEnabled()) return;
    const marks = adapter.getDungeonScopeMarks();
    const drawMarker = (tileIndex: number) => {
      const grid = getDungeonScopeMarkBoard(tileIndex) === 'player' ? this.playerGrid : this.enemyGrid;
      if (!grid) return;
      const localTile = getDungeonScopeMarkTile(tileIndex);
      const row = Math.floor(localTile / BATTLE_GRID_SIZE);
      const col = localTile % BATTLE_GRID_SIZE;
      const scale = Math.max(0.01, grid.scaleX || 1);
      const x = grid.x + (col * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2) * scale;
      const y = grid.y + (row * (BATTLE_TILE_SIZE + BATTLE_TILE_GAP) + BATTLE_TILE_SIZE / 2) * scale;
      const marker = this.add.container(x, y).setDepth(18);
      const ring = this.add.circle(0, 0, Math.max(8, BATTLE_TILE_SIZE * 0.23 * scale), 0xffb347, 0.12).setStrokeStyle(2, 0xffd84d, 0.95);
      const crosshair = this.add.text(0, 0, '⌖', {
        fontFamily: 'Orbitron',
        fontSize: `${Math.max(12, Math.round(BATTLE_TILE_SIZE * 0.32 * scale))}px`,
        color: '#ffd84d'
      }).setOrigin(0.5).setAlpha(0.85);
      marker.add([ring, crosshair]);
      this.battlefield!.add(marker);
      this.dungeonScopeMarkers.push(marker);
    };
    marks.forEach(drawMarker);
    this.scopeState.marks.forEach((instanceId) => {
      const die = this.gameState.dice.find((candidate) => candidate.instanceId === instanceId && !candidate.isDestroyed);
      if (!die?.gridPosition || this.getBoardSideForDie(die) === die.ownerId) return;
      const tileIndex = getDungeonScopeMarkIndex(this.getBoardSideForDie(die), die.gridPosition.row * BATTLE_GRID_SIZE + die.gridPosition.col);
      if (!marks.includes(tileIndex)) drawMarker(tileIndex);
    });
  }

async startCombat() {
    if (this.isMultiplayerMatch) {
      await this.readyForMultiplayerCombat();
      return;
    }
    this.attackCountFeedbackByInstance.clear();
    const requiredDice = Math.min(25, this.currentHandOrder.length);
    const boardPlaced = this.getHandPlacedDiceCount();
    if (!this.diceRolled || (boardPlaced < requiredDice && this.hasPlaceableHandDice())) {
      this.hud?.log(`Place all ${requiredDice} rolled dice before combat.`);
      this.updateCombatButtonState();
      return;
    }
    this.hud?.setStartAction({ enabled: false });
    this.hud?.setRollAction({ visible: false, helperVisible: false, enabled: false });
    this.enterCombatBoard();
    this.cancelPostCombatDrag();
    this.highlightValidDropZones(false);
    this.renderDice();
    this.clearRangeHighlights();
    this.placeEnemyDiceForTurn();
    this.enemyDicePips.clear();
    this.attackCapacityByInstance.clear();
    [...this.chainedByInstance.keys()].forEach((instanceId) => {
      if (!this.lockTurnsByInstance.has(instanceId)) this.chainedByInstance.delete(instanceId);
    });
    this.hitDuringAttackAction.clear();
    this.healingWaitByInstance.clear();
    this.healingRetryReadyByInstance.clear();
    this.avoidChanceIgnoredTargetByInstance.clear();
    this.invisiRollForEnemies();
    if (this.randomModeActive && isCombanityGamemode(this.activeRandomModifier)) {
      const player = this.getRollComboBonus('player');
      const enemy = this.activeChallenge === 'dungeon'
        ? { multiplier: 0, label: 'Classic' }
        : this.getRollComboBonus('enemy');
      const comboSfxKey = this.getComboSfxKey(player.multiplier >= enemy.multiplier ? player.label : enemy.label);
      if (comboSfxKey) this.time.delayedCall(500, () => AudioManager.playSfx(this, comboSfxKey));
    }

    this.setEnemyFogVisible(false);
    this.renderEnemyDice();

    this.playTurnBanner('START!');
    AudioManager.playSfx(this, AUDIO_KEYS.gameStart);
    this.hud?.log('Combat started! Revealing enemy positions...');
    await this.delay(1000);

    this.gameState = await this.runCombatSkillHook(
      this.getCombatFlowContext('CombatStart'),
      () => this.beginCombatPhaseWithRolledPips(),
      this.gameState
    );
    await this.runCombatSkillHook(
      this.getCombatFlowContext('CombatStart'),
      () => this.applyCombatStartSkillEffects(),
      undefined
    );
    this.runCombatSkillHookSync(
      this.getCombatFlowContext('CombatStart'),
      () => this.applyInfiltratorCombatStart(),
      undefined
    );
    this.expireUntimedShields();
    this.runCombatSkillHookSync(
      this.getCombatFlowContext('CombatStart'),
      () => this.applyTauntEffects(),
      undefined
    );
    await this.runCombatSkillHook(
      this.getCombatFlowContext('CombatStart'),
      () => this.applyManaSkillEffectsAtCombatStart(),
      undefined
    );
    this.runCombatSkillHookSync(
      this.getCombatFlowContext('CombatStart'),
      () => this.applyManaPotionAtCombatStart(),
      undefined
    );
    this.runCombatSkillHookSync(
      this.getCombatFlowContext('CombatStart'),
      () => this.applyDungeonCardManaAtCombatStart(),
      undefined
    );
    this.runCombatSkillHookSync(
      this.getCombatFlowContext('CombatStart'),
      () => this.applyDungeonDebuffManaAtCombatStart(),
      undefined
    );
    await this.runCombatSkillHook(
      this.getCombatFlowContext('CombatStart'),
      () => this.applyPoolEffectsAtCombatStart(),
      undefined
    );
    this.renderDice();
    this.renderEnemyDice();
    this.renderPools();

    if (await this.resolveCombatWin()) return;
    await this.runCombatSkillHook(
      this.getCombatFlowContext('Attack'),
      () => this.runCombatLoop(),
      undefined
    );
  }

private forceCombatResolutionState() {
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => (
        die.zone === 'board' && !die.isDestroyed
          ? { ...die, hasFinishedAttacking: true, attacksRemaining: 0 }
          : die
      ))
    };
  }

private async runCombatLoop() {
    this.combatTimeRemainingMs = COMBAT_TIME_LIMIT_MS;
    this.combatCountdownTriggered = false;
    this.updateCombatTimerUi();
    this.syncMusicEffects();
    const owners: Array<'player' | 'enemy'> = ['player', 'enemy'];
    const openingOwners: Array<'player' | 'enemy'> = ['player', 'enemy'];
    for (const openingOwner of openingOwners) {
      while (true) {
        const assassin = this.gameState.dice.find((die) => {
          if (die.ownerId !== openingOwner || die.zone !== 'board' || die.isDestroyed || die.hasFinishedAttacking) return false;
          if ((die.attacksRemaining ?? 0) <= 0 || !die.gridPosition) return false;
          if (this.getActiveLockSource(die)) return false;
          return this.hasStrikeFirstSkill(this.getDefinitionForInstance(die), die);
        });
        if (!assassin) break;
        const target = this.findAttackTargetForArena(assassin);
        if (!target) {
          this.gameState = {
            ...this.gameState,
            dice: this.gameState.dice.map((die) => die.instanceId === assassin.instanceId ? { ...die, attacksRemaining: 0, hasFinishedAttacking: true } : die)
          };
          continue;
        }
        const attackerDefinition = this.getConditionedDefinitionForInstance(assassin);
        if (!attackerDefinition) continue;
        const defs = this.getDefinitionsForCombat(assassin, target);
        const rawResult = executeAttack(this.gameState, assassin.instanceId, target.instanceId, defs, {
          attacker: attackerDefinition,
          target: this.getDefinitionForInstance(target)
        });
        const multiplier = this.getCombanityDamageMultiplier(assassin, target);
        const maxHpBonus = this.getMaxHpBasicAttackBonus(assassin, target);
        const offenseMult = this.getOffenseMultiplier(assassin);
        const attackerMeta = getRuntimeSkillMeta(attackerDefinition);
        const strikeFirstMeta = getRuntimeSkillMetaForTrigger(attackerDefinition, 'CombatStart');
        const ironRate = attackerMeta?.targetCurrentHpBonusRate ?? 0;
        const ironBaseBonus = Math.max(0, Math.floor(target.currentHealth * ironRate));
        const ironBonus = this.isBossDie(target) ? Math.floor(ironBaseBonus * 0.25) : ironBaseBonus;
        const nonProportional = Math.max(1, rawResult.damage - ironBaseBonus);
        const scaledNonProportional = Math.floor(nonProportional * multiplier);
        const basicDamageBonus = this.getBasicAttackDamageBonus(assassin);
        const giantHunter = this.getGiantHunterBonus(assassin.ownerId, target, 0.25);
        const executionBoost = getExecutionRhythmBoost({
          remaining: this.assassinBoostAttacksByInstance.get(assassin.instanceId) ?? 0,
          damageMultiplier: attackerMeta.numAttacksDamageMult
        });
        const proportionalDamage = ironBonus + maxHpBonus + giantHunter;
        const adjustedDamage = Math.max(1, Math.floor((scaledNonProportional + basicDamageBonus) * offenseMult * this.getDungeonCardAttackMultiplier(assassin) * executionBoost.multiplier) + proportionalDamage);
        const projectileCount = this.spendBasicAttack(assassin);
        let totalDealt = 0;
        let totalAbsorbed = 0;
        let anyCritical = false;
        const projectileTarget = this.gameState.dice.find((die) => die.instanceId === target.instanceId && !die.isDestroyed);
        if (projectileTarget) {
          const volleyDamage = adjustedDamage * projectileCount;
          const volleyProportional = Math.min(volleyDamage, proportionalDamage * projectileCount);
          const hit = this.applyDamageWithRevive(projectileTarget.instanceId, volleyDamage, {
            proportionalDamage: volleyProportional,
            source: assassin
          });
          this.gameState = hit.state;
          totalDealt = hit.dealt;
          totalAbsorbed = hit.absorbed;
          anyCritical = hit.critical;
          this.showDamageText(projectileTarget, hit.dealt, hit.critical ? '#ff3333' : this.statusEffects.hasFracture(projectileTarget.instanceId) ? '#ff4fd8' : '#ffdf7a');
          await this.applyPassiveSkillEffects(assassin, projectileTarget);
          await this.applyDamageDefeatHooks(assassin, projectileTarget, hit.defeated || hit.killed);
          this.applyInfiltrationFirstHitStatus(assassin, projectileTarget, strikeFirstMeta);
        }
        if (executionBoost.consume) {
          const remainingBoost = this.assassinBoostAttacksByInstance.get(assassin.instanceId) ?? 0;
          if (remainingBoost > 0) this.assassinBoostAttacksByInstance.set(assassin.instanceId, remainingBoost - 1);
        }
        const projectileFeedback = projectileCount >= 2 ? ` ${projectileCount} times` : '';
        const shieldFeedback = totalAbsorbed > 0 ? ` (${formatCompact(totalAbsorbed)} absorbed by shield)` : '';
        this.hud?.log(`${openingOwner === 'player' ? 'Your' : 'Enemy'} ${this.getCombatDieName(assassin)} strikes ${this.getCombatDieName(target)} first${projectileFeedback} for ${formatCombatAmount(totalDealt, anyCritical, 'damage')}${shieldFeedback}!`);
        this.renderDice();
        this.renderEnemyDice();
        if (!(await this.delayCombatPaced(350))) return;
        if (await this.resolveCombatWin()) return;
      }
    }

    let timedOut = false;
    while (true) {
        if (this.combatTimeRemainingMs <= 0) {
          timedOut = true;
          break;
        }

        const attacker = this.getNextCombatAttacker(owners);
        if (!attacker) break;
        this.hitDuringAttackAction.clear();
        const ownerName = attacker.ownerId === 'player' ? 'Your' : 'Enemy';

        const attackerDef = this.getConditionedDefinitionForInstance(attacker);
        const attackerMeta = attackerDef ? getRuntimeSkillMeta(attackerDef) : undefined;
        const infiltrationFirstHitMeta = getRuntimeSkillMetaForTrigger(attackerDef, 'CombatStart');
        const teleportTrigger = attackerDef
          ? getValidSkillDefinitions(attackerDef)
            .map((skill, index) => ({ skill, index, fireIndex: skill.modifiers?.teleportSkillFireIndex }))
            .find(({ fireIndex }) => typeof fireIndex === 'number' && Number.isInteger(fireIndex) && fireIndex >= 0)
          : undefined;
        const teleportSkillFireIndex = teleportTrigger?.fireIndex;
        const teleportTriggerMeta = attackerDef && teleportTrigger
          ? getRuntimeSkillMetaForTrigger(attackerDef, teleportTrigger.skill.type, teleportTrigger.index)
          : undefined;
        const forcedTarget = this.resolveTauntForcedTarget(attacker);
        let activeSlot = this.selectChargedActiveSlot(attacker);
        let activeTarget: DiceInstanceState | undefined;
        let unavailableActiveTitle: string | undefined;
        if (activeSlot) {
          const meta = this.getActiveSkillMetaForSlot(attacker, activeSlot);
          activeTarget = this.getActiveTargetForSlot(attacker, meta, forcedTarget);
          if (!activeTarget && meta && this.activeSkillRequiresTarget(meta)) {
            if (meta.skillHealing === undefined) unavailableActiveTitle = activeSlot.title;
            activeSlot = undefined;
          }
        }
        const activeSlotMeta = activeSlot ? this.getActiveSkillMetaForSlot(attacker, activeSlot) : undefined;
        const anyActiveFires = Boolean(activeSlot);
        const skipBasicAttack = anyActiveFires;
        if (unavailableActiveTitle && teleportSkillFireIndex === undefined) {
          const charge = this.addManaSplitAcrossActiveSlots(attacker, attacker.attacksRemaining);
          const chargeDetails = formatManaChargeDetails(charge.details);
          const chargeSuffix = chargeDetails ? `, charging ${chargeDetails}` : '';
          if (chargeDetails) this.addCombatActionDetail(`Charged ${chargeDetails}`);
          this.gameState = {
            ...this.gameState,
            dice: this.gameState.dice.map((die) => die.instanceId === attacker.instanceId
              ? { ...die, attacksRemaining: 0, hasFinishedAttacking: true }
              : die)
          };
          const targetMessage = 'a valid target';
          this.hud?.log(`${ownerName} ${this.getCombatDieName(attacker)} cannot find ${targetMessage} for ${unavailableActiveTitle} and skips${chargeSuffix}!`);
          this.renderDice();
          this.renderEnemyDice();
          if (!(await this.delayCombatPaced(500))) {
            timedOut = true;
            break;
          }
          continue;
        }
        const lockSource = this.getActiveLockSource(attacker);
        if (lockSource) {
          this.gameState = {
            ...this.gameState,
            dice: this.gameState.dice.map((die) => die.instanceId === attacker.instanceId ? { ...die, attacksRemaining: 0, hasFinishedAttacking: true } : die)
          };
          this.hud?.log(`${ownerName} ${this.getCombatDieName(attacker)} is chained by ${this.getCombatDieName(lockSource)} and skips!`);
          this.renderDice();
          this.renderEnemyDice();
          if (!(await this.delayCombatPaced(500))) {
            timedOut = true;
            break;
          }
          continue;
        }
        const beamLine = this.findTranscendenceBeamTarget(attacker, forcedTarget);
        const beamTarget = beamLine?.target;
        let target = forcedTarget ?? beamTarget ?? (attackerMeta?.healOnAttack
          ? this.findSkillTargetForArena(attacker, attackerMeta.skillTargeting ?? attackerMeta.targetingMode ?? 'Weakest', true, undefined, true)
          : this.findAttackTargetForArena(attacker));
        if (activeTarget) target = activeTarget;
        const scopePlan = !activeSlot && !beamTarget
          ? this.getDungeonScopeShotPlan(attacker)
          : null;
        if (scopePlan) target = scopePlan.target;
        if (!target && !activeSlot) {
          const passiveMeta = attackerDef ? getRuntimeSkillMetaForTrigger(attackerDef, 'Passive') : undefined;
          if (passiveMeta?.canFireWithNoTargets) {
            await this.applyPassiveSkillEffects(attacker);
          }
          if (teleportSkillFireIndex !== undefined && teleportTriggerMeta) {
            const roarTarget = this.findNearestFoeIgnoringRange(attacker);
            if (roarTarget) {
              this.moveDieBesideTarget(attacker, roarTarget);
              AudioManager.playSfx(this, AUDIO_KEYS.leonMightyRoar);
              const movedLeon = this.gameState.dice.find((die) => die.instanceId === attacker.instanceId) ?? attacker;
              await this.applyTeleportSkillEffect(movedLeon, roarTarget, teleportSkillFireIndex);
              const stunDuration = getStatusEffectDurationFromModifiers(
                getValidSkillDefinitions(attackerDef!)[teleportSkillFireIndex]?.modifiers,
                'stun'
              ) ?? teleportTriggerMeta.statusDuration;
              if (teleportTriggerMeta.statusEffect === 'stun' || stunDuration !== undefined) {
                const stunTurns = this.getSkillDurationTurns(stunDuration) ?? 1;
                this.battleStatuses.applyStun(roarTarget.instanceId, stunTurns);
                this.writeStatusApplicationFeedback(attacker, roarTarget, 'stun', stunTurns);
              }
              this.gameState = spendAttack(this.gameState, attacker.instanceId);
              this.hud?.log(`${ownerName} ${this.getCombatDieName(attacker)} teleports beside ${this.getCombatDieName(roarTarget)} and fires ${getValidSkillDefinitions(attackerDef!)[teleportSkillFireIndex]?.title ?? 'its teleport skill'}!`);
              this.renderDice();
              this.renderEnemyDice();
              if (!(await this.delayCombatPaced(500))) {
                timedOut = true;
                break;
              }
              if (await this.resolveCombatWin()) return;
              continue;
            }
          }
          if (attackerMeta?.healOnAttack && !this.healingRetryReadyByInstance.has(attacker.instanceId)) {
            this.healingWaitByInstance.add(attacker.instanceId);
            this.hud?.log(`${ownerName} ${this.getCombatDieName(attacker)} holds its attack until a damaged ally is available.`);
            this.renderDice();
            this.renderEnemyDice();
            if (!(await this.delayCombatPaced(300))) {
              timedOut = true;
              break;
            }
            continue;
          }
          this.healingRetryReadyByInstance.delete(attacker.instanceId);
          const charge = this.addManaSplitAcrossActiveSlots(attacker, attacker.attacksRemaining);
          const chargeDetails = formatManaChargeDetails(charge.details);
          const chargeSuffix = chargeDetails ? `, charging ${chargeDetails}` : '';
          if (chargeDetails) this.addCombatActionDetail(`Charged ${chargeDetails}`);
          const ignoredAvoidTargetId = this.avoidChanceIgnoredTargetByInstance.get(attacker.instanceId);
          const ignoredAvoidTarget = ignoredAvoidTargetId
            ? this.gameState.dice.find((die) => die.instanceId === ignoredAvoidTargetId)
            : undefined;
          this.gameState = {
            ...this.gameState,
            dice: this.gameState.dice.map((die) => die.instanceId === attacker.instanceId ? { ...die, attacksRemaining: 0, hasFinishedAttacking: true } : die)
          };
          this.renderDice();
          this.renderEnemyDice();
          if (ignoredAvoidTarget) {
            const avoiderDefinition = this.getDefinitionForInstance(ignoredAvoidTarget);
            const avoidSkill = avoiderDefinition
              ? getValidSkillDefinitions(avoiderDefinition).find((skill) => {
                const chance = skill.modifiers?.avoidAttackChance;
                return typeof chance === 'number' && Number.isFinite(chance) && chance > 0;
              })
              : undefined;
            const avoiderName = this.getCombatDieName(ignoredAvoidTarget);
            const avoidSkillTitle = avoidSkill?.title ?? 'avoidance skill';
            this.hud?.log(`👁️ ${ownerName} ${this.getCombatDieName(attacker)} ignored its attack on ${avoiderName} because ${avoiderName}'s ${avoidSkillTitle} triggered${chargeSuffix}.`);
          } else {
            this.hud?.log(attackerMeta?.healOnAttack
              ? `${ownerName} ${this.getCombatDieName(attacker)} has no damaged ally in range and skips${chargeSuffix}!`
              : `${ownerName} ${this.getCombatDieName(attacker)} is out of range and skips${chargeSuffix}!`);
          }
          if (!(await this.delayCombatPaced(500))) {
            timedOut = true;
            break;
          }
          continue;
        }

        this.combatActionDetails = [];
        let damage = 0;
        let damageAbsorbed = 0;
        let targetDefeated = false;
        let didPerformBasicAction = false;
        let basicAttackVisualCount = 1;
        let basicAttackHitCount = 1;
        let basicAttackCritical = false;
        let basicHealCritical = false;
        let basicHealPrimaryTargetId: string | undefined;
        let basicHealPrimaryHealed = 0;
        let basicHealRicochetHealed = 0;
        let basicHealAffectedIds: string[] = [];
        let basicHealAggregate = false;
        let basicDamageAggregate = false;
        let scopeShotPerformed = false;
        let holySwordPerformed = false;
        let basicAttackTargetCount = 1;
        let ricochetDealt = 0;
        let ricochetAbsorbed = 0;
        let ricochetCritical = false;

        if (!skipBasicAttack) {
          if (beamLine && (!forcedTarget || forcedTarget.instanceId === beamLine.target.instanceId)) {
            this.playAttackSfx(attacker);
            const result = await this.executeTranscendenceBeam(attacker, target, beamLine.pattern);
            damage = result.damage;
            targetDefeated = result.targetDestroyed;
            didPerformBasicAction = true;
          } else {
            this.playAttackSfx(attacker);
            const holySword = scopePlan ? null : await this.executeHolySwordBasicAttack(attacker, target, attackerMeta);
            if (holySword?.procced) {
              damage = holySword.dealt;
              damageAbsorbed = holySword.absorbed;
              targetDefeated = holySword.defeated;
              basicAttackHitCount = holySword.hits;
              basicAttackVisualCount = holySword.hits;
              basicAttackCritical = holySword.critical;
              holySwordPerformed = true;
              didPerformBasicAction = true;
              if (attackerMeta?.healOnAttack) {
                basicHealPrimaryTargetId = target.instanceId;
                basicHealPrimaryHealed = holySword.dealt;
                basicHealAffectedIds = [target.instanceId];
                basicHealCritical = holySword.critical;
              }
            } else if (attackerMeta?.healOnAttack && !scopePlan) {
              const healProjectiles = this.spendBasicAttack(attacker);
              damage = 0;
              basicAttackHitCount = 0;
              let healCritical = false;
              let primaryHealed = 0;
              let ricochetHealed = 0;
              const healAffectedIds = new Set<string>();
              const healDetails: string[] = [];
              for (let projectileIndex = 0; projectileIndex < healProjectiles; projectileIndex++) {
                const healed = this.applyBasicHeal(attacker, attackerMeta);
                if (healed.healed <= 0) break;
                if (healed.critical) healCritical = true;
                basicHealPrimaryTargetId ??= healed.primaryTargetId;
                basicAttackHitCount += 1;
                primaryHealed += healed.healed;
                ricochetHealed += healed.ricochetHealed;
                healed.affectedIds.forEach((instanceId) => healAffectedIds.add(instanceId));
                healDetails.push(...healed.details);
              }
              basicHealAggregate = healAffectedIds.size > 2;
              this.combatActionDetails.push(...healDetails);
              basicHealPrimaryHealed = primaryHealed;
              basicHealRicochetHealed = ricochetHealed;
              basicHealAffectedIds = [...healAffectedIds];
              damage = basicHealAggregate ? primaryHealed + ricochetHealed : primaryHealed;
              basicHealCritical = healCritical;
              didPerformBasicAction = damage > 0;
            } else {
            const defs = this.getDefinitionsForCombat(attacker, target);
            const rawResult = executeAttack(this.gameState, attacker.instanceId, target.instanceId, defs, {
              attacker: attackerDef,
              target: this.getDefinitionForInstance(target)
            });
            const multiplier = this.getCombanityDamageMultiplier(attacker, target);
            const maxHpBonus = this.getMaxHpBasicAttackBonus(attacker, target);
            const offenseMult = this.getOffenseMultiplier(attacker);
            const ironRate = attackerMeta?.targetCurrentHpBonusRate ?? 0;
            const ironBaseBonus = Math.max(0, Math.floor(target.currentHealth * ironRate));
            const ironBonus = this.isBossDie(target) ? Math.floor(ironBaseBonus * 0.25) : ironBaseBonus;
            const nonProportional = Math.max(1, rawResult.damage - ironBaseBonus);
            const scaledNonProportional = Math.floor(nonProportional * multiplier);
            const basicDamageBonus = this.getBasicAttackDamageBonus(attacker);
            const giantHunter = this.getGiantHunterBonus(attacker.ownerId, target, 0.25);
            const executionBoost = getExecutionRhythmBoost({
              remaining: this.assassinBoostAttacksByInstance.get(attacker.instanceId) ?? 0,
              damageMultiplier: attackerMeta?.numAttacksDamageMult
            });
            const pips = attacker.ownerId === 'player' ? (this.dicePips.get(attacker.instanceId) ?? 1) : (this.enemyDicePips.get(attacker.instanceId) ?? 1);
            const pipDamageRate = pips % 2 === 0
              ? (attackerMeta?.evenPipDamageRate ?? 0)
              : (attackerMeta?.oddPipDamageRate ?? 0);
            const pipDamageMult = 1 + Math.max(0, pipDamageRate);
            const pipSiphonRate = pips % 2 === 0
              ? (attackerMeta?.evenPipSiphonRate ?? 0)
              : (attackerMeta?.oddPipSiphonRate ?? 0);
            const lowHpExploitMult = target.currentHealth < target.maxHealth * (attackerMeta?.lowHpThresholdRate ?? 0)
              ? 1 + (attackerMeta?.lowHpDamageBonusRate ?? 0)
              : 1;
            const gatedAttackerMeta = attackerMeta
              ? gateMetaByRangeThreshold(
                attackerMeta,
                isRangeThresholdSatisfied(attackerMeta, this.getAttackDistance(attacker, target), this.getEffectiveAttackRange(attacker, attackerDef))
              )
              : undefined;
            const criticalChance = gatedAttackerMeta?.criticalChanceIncrease ?? 0;
            const criticalDamageMultiplier = 2 + (gatedAttackerMeta?.criticalDamageIncrease ?? 0) + (this.getBubbleCriticalDamage?.(attacker) ?? 0);
            const bearCrit = secureChance(this.getCriticalChance(criticalChance, true, attacker));
            const bearCritMult = bearCrit ? criticalDamageMultiplier : 1;
             const proportionalDamage = ironBonus + maxHpBonus + giantHunter;
             const adjustedCoreDamage = Math.max(1, Math.floor((scaledNonProportional + basicDamageBonus) * offenseMult * this.getDungeonCardAttackMultiplier(attacker) * executionBoost.multiplier * pipDamageMult * lowHpExploitMult));
             const adjustedDamage = Math.max(1, Math.floor(adjustedCoreDamage * bearCritMult) + proportionalDamage);
            if (adjustedDamage > 200) AchievementStore.unlock(this, 'lotta_damage');
            const projectileCount = this.spendBasicAttack(attacker);
            const scopeShotCount = projectileCount + this.getRapidFireIncrease(attacker);
            damage = 0;
            basicAttackHitCount = 0;
            if (scopePlan) {
              const scopeSequence = await fireScopeShotSequence({
                target,
                projectileCount: scopeShotCount,
                isLive: (die) => this.gameState.dice.some((candidate) =>
                  candidate.instanceId === die.instanceId && !candidate.isDestroyed
                ),
                fire: (scopeTarget, shots) => this.executeDungeonScopeShot(
                  attacker,
                  scopeTarget,
                  scopePlan.meta.healOnAttack
                    ? adjustedCoreDamage
                    : Math.max(1, Math.floor(adjustedCoreDamage * bearCritMult)),
                  scopePlan.meta,
                  !scopePlan.meta.healOnAttack && bearCritMult > 1,
                  proportionalDamage,
                  shots
                )
              });
              damage += scopeSequence.dealt;
              damageAbsorbed += scopeSequence.absorbed;
              targetDefeated = targetDefeated || scopeSequence.defeated;
              basicAttackHitCount += scopeSequence.hits;
              basicAttackVisualCount = Math.max(1, basicAttackHitCount);
              scopeShotPerformed = true;
              if (!scopePlan.meta.healOnAttack && (scopeSequence.critical || bearCritMult > 1)) basicAttackCritical = true;
              if (scopeSequence.defeated) {
                const bonus = formatPercent(scopeSequence.stacks * (scopePlan.meta.scopeDamageIncreasePerStack ?? 0));
                const cap = scopePlan.meta.maxScopeStacks;
                this.renderDiceCardInfoPanel();
                this.hud?.log(`🔭 Scope kill confirmed — ${scopeSequence.stacks}${cap === undefined ? '' : `/${cap}`} stack${scopeSequence.stacks === 1 ? '' : 's'}, +${bonus} scope damage.`);
              }
              if (attackerMeta?.healOnAttack) {
                basicHealPrimaryTargetId = target.instanceId;
                basicHealPrimaryHealed = damage;
                basicHealAffectedIds = [target.instanceId];
              }
            } else {
              const liveProjectileTarget = this.gameState.dice.find((die) =>
                die.instanceId === target.instanceId && !die.isDestroyed
              );
              if (liveProjectileTarget) {
                // All projectiles in one basic volley land together. Applying the combined
                // damage once keeps shields, on-damaged effects, overkill and revives atomic.
                const volleyDamage = adjustedDamage * projectileCount;
                const volleyProportional = Math.min(volleyDamage, proportionalDamage * projectileCount);
                const hit = this.applyDamageWithRevive(liveProjectileTarget.instanceId, volleyDamage, {
                  resolvedCritical: bearCritMult > 1,
                  proportionalDamage: volleyProportional,
                  source: attacker
                });
                basicAttackHitCount = projectileCount;
                this.gameState = hit.state;
                damage = hit.dealt;
                damageAbsorbed = hit.absorbed;
                if (bearCritMult > 1 || hit.critical) basicAttackCritical = true;
                if (damage > 200) AchievementStore.unlock(this, 'lotta_damage');
                targetDefeated = hit.defeated || hit.killed;
                this.showDamageText(liveProjectileTarget, hit.dealt, bearCritMult > 1 || hit.critical ? '#ff3333' : this.statusEffects.hasFracture(liveProjectileTarget.instanceId) ? '#ff4fd8' : '#ffdf7a');
                if (pipSiphonRate > 0) {
                  const siphonHeal = this.healDie(attacker.instanceId, Math.floor(hit.appliedDealt * pipSiphonRate), attacker);
                  if (siphonHeal.appliedHealed > 0) {
                    this.hud?.log(formatSiphonHealLine(this.getCombatDieName(attacker), siphonHeal.appliedHealed));
                  }
                }
                await this.applyPassiveSkillEffects(attacker, liveProjectileTarget);
                await this.applyDamageDefeatHooks(attacker, liveProjectileTarget, targetDefeated);
                this.applyInfiltrationFirstHitStatus(attacker, liveProjectileTarget, infiltrationFirstHitMeta);
              }
            }
            if (executionBoost.consume) {
              const remainingBoost = this.assassinBoostAttacksByInstance.get(attacker.instanceId) ?? 0;
              if (remainingBoost > 0) this.assassinBoostAttacksByInstance.set(attacker.instanceId, remainingBoost - 1);
            }
            const rampageRate = this.getDungeonCardEffectsForDie(attacker)?.rampageSplashRate ?? 0;
            if (!scopeShotPerformed && rampageRate > 0 && this.isBerserkActive(attacker)) {
              const splashSource = this.gameState.dice.find((die) => die.instanceId === target.instanceId) ?? target;
              const splashTargets = this.getFootprintTargetsWithin(
                splashSource,
                this.gameState.dice.filter((die) => die.ownerId !== attacker.ownerId && die.zone === 'board' && !die.isDestroyed),
                1
              );
              for (const victim of splashTargets) {
                const splashHit = this.applyDamageWithRevive(victim.instanceId, Math.max(1, Math.floor(adjustedDamage * rampageRate)), { source: attacker, resolvedCritical: bearCritMult > 1 });
                this.gameState = splashHit.state;
                this.showDamageText(victim, splashHit.dealt, '#ff9f58');
                await this.applyDamageDefeatHooks(attacker, victim, splashHit.defeated || splashHit.killed);
                this.addCombatActionDetail(`Rampage splash hit ${this.getCombatDieName(victim)} for ${this.formatDamageFeedback(splashHit)}`);
              }
            }
            const damageAffectedIds = new Set<string>([target.instanceId]);
            basicAttackTargetCount = damageAffectedIds.size;
            if (!scopeShotPerformed && attackerMeta) {
              const ricochet = await this.applyBasicRicochet(attacker, target, attackerMeta, Math.max(1, Math.floor(adjustedDamage)));
              ricochetDealt = ricochet.dealt;
              ricochetAbsorbed = ricochet.absorbed;
              ricochetCritical = ricochet.critical;
              ricochet.affectedIds.forEach((instanceId) => damageAffectedIds.add(instanceId));
              this.combatActionDetails.push(...ricochet.details);
            }
            basicDamageAggregate = damageAffectedIds.size > 2;
            if (basicDamageAggregate) {
              damage += ricochetDealt;
              damageAbsorbed += ricochetAbsorbed;
            }
            didPerformBasicAction = true;
            basicAttackVisualCount = Math.max(basicAttackVisualCount, basicAttackHitCount);
            }
          }
        } else if ((activeSlotMeta?.consumeAttack ?? attackerMeta?.consumeAttack ?? true) !== false) {
          this.gameState = spendAttack(this.gameState, attacker.instanceId);
        }

        if (didPerformBasicAction) {
          this.addManaToAllActiveSlots(attacker);
        }

        if (anyActiveFires && (!activeSlotMeta || !resolveSkillHookFlags(activeSlotMeta).hasLock)) {
          const sfxKey = activeSlotMeta?.instakill === true
            ? AUDIO_KEYS.deathInstakill
            : activeSlotMeta?.activeSkillSfxKey ?? activeSlotMeta?.skillSfxKey ?? AUDIO_KEYS.skillTrigger;
          AudioManager.playSfx(this, sfxKey);
        }
        if (activeSlot) await this.applyActiveSkillEffects(attacker, target, activeSlot);
        if (this.combatTimeRemainingMs <= 0) {
          timedOut = true;
          break;
        }
        const details = this.combatActionDetails.length > 0 ? ` (${this.combatActionDetails.join('; ')})` : '';
        const projectileFeedback = basicAttackHitCount >= 2 ? ` ${basicAttackHitCount} times` : '';
        const shieldFeedback = this.formatShieldAbsorption(damageAbsorbed);
        const basicHealTarget = basicHealPrimaryTargetId
          ? this.gameState.dice.find((die) => die.instanceId === basicHealPrimaryTargetId) ?? target
          : target;
        if (!scopeShotPerformed) {
          if (holySwordPerformed) {
            this.hud?.log(attackerMeta?.healOnAttack
              ? `✨ ${ownerName} ${this.getCombatDieName(attacker)}'s Holy Sword mends ${this.getCombatDieName(target)}${projectileFeedback} for ${formatCompact(damage)} health!`
              : `⚔️ ${ownerName} ${this.getCombatDieName(attacker)}'s Holy Sword smites ${this.getCombatDieName(target)}${projectileFeedback} for ${formatCombatAmount(damage, basicAttackCritical, 'damage')}${shieldFeedback}!`);
          } else this.hud?.log(
            skipBasicAttack
              ? formatActiveSkillActionLabel(ownerName, this.getCombatDieName(attacker), activeSlot?.title, details)
              : attackerMeta?.healOnAttack
                ? basicHealAggregate
                  ? `${formatRicochetAggregationLabel(ownerName, this.getCombatDieName(attacker), 'heals', damage, basicHealCritical)}${details}!`
                  : formatBasicHealActionLabel(
                    ownerName,
                    this.getCombatDieName(attacker),
                    basicHealTarget.instanceId === attacker.instanceId ? 'itself' : this.getCombatDieName(basicHealTarget),
                    damage,
                    basicHealCritical,
                    projectileFeedback,
                    details
                  )
                : basicDamageAggregate
                  ? `${formatRicochetAggregationLabel(ownerName, this.getCombatDieName(attacker), 'attacks', damage, basicAttackCritical || ricochetCritical)}${details}!`
                  : `${ownerName} ${this.getCombatDieName(attacker)} attacks ${basicAttackTargetCount > 1 ? `${basicAttackTargetCount} foes` : this.getCombatDieName(target)}${projectileFeedback} for ${formatCombatAmount(damage, basicAttackCritical, 'damage')}${shieldFeedback}${details}!`
          );
        }

        if (!skipBasicAttack) {
          DebugManager.log('Combat', attackerMeta?.healOnAttack ? 'Basic heal resolved' : 'Basic attack resolved', {
            owner: attacker.ownerId,
            source: attacker.instanceId,
            sourceTypeId: attacker.typeId,
            target: attackerMeta?.healOnAttack ? basicHealTarget.instanceId : target.instanceId,
            targetTypeId: attackerMeta?.healOnAttack ? basicHealTarget.typeId : target.typeId,
            targetOwner: attackerMeta?.healOnAttack ? basicHealTarget.ownerId : target.ownerId,
            targetAllied: (attackerMeta?.healOnAttack ? basicHealTarget.ownerId : target.ownerId) === attacker.ownerId,
            isHeal: attackerMeta?.healOnAttack === true,
            damage: attackerMeta?.healOnAttack ? 0 : damage,
            healed: attackerMeta?.healOnAttack
              ? basicHealAggregate ? damage : damage + basicHealRicochetHealed
              : 0,
            healedPrimary: attackerMeta?.healOnAttack ? basicHealPrimaryHealed : 0,
            healedRicochet: attackerMeta?.healOnAttack ? basicHealRicochetHealed : 0,
            healedTargets: attackerMeta?.healOnAttack ? basicHealAffectedIds : [],
            absorbed: damageAbsorbed,
            hitCount: basicAttackHitCount,
            targetCount: attackerMeta?.healOnAttack ? basicHealAffectedIds.length || 1 : basicAttackTargetCount,
            critical: attackerMeta?.healOnAttack ? basicHealCritical : basicAttackCritical,
            defeated: targetDefeated
          });
        }

        if (!beamTarget && !skipBasicAttack && !attackerMeta?.healOnAttack && !scopeShotPerformed && !holySwordPerformed) this.animateBasicAttackSequence(attacker, target, basicAttackVisualCount);
        this.renderDice();
        this.renderEnemyDice();
        this.syncBerserkSfxState();

        if (!(await this.delayCombatPaced(500))) {
          timedOut = true;
          break;
        }

        if (await this.resolveCombatWin()) {
          return;
        }
      }
    if (timedOut) {
      this.forceCombatResolutionState();
      this.hud?.log('⏱️ Time is up! Advancing to next turn...');
    } else {
      this.hud?.log('Combat phase complete!');
    }
    this.clearRangeHighlights();
    this.enemyLoadoutRevealed = true;
    await this.delay(1000);

    await this.applyCombatEndSkills();
    this.applyFountainOfLoveCombatEndHealing();
    this.applyDungeonCardCombatEndRegen();
    this.applyDungeonDebuffCombatEndRegen();
    this.applyTimedSkillDecay();
    this.gameState = resolveCombatPhase(this.gameState);
    this.restoreDurationLockedDice();
    this.statusEffects.clearTaunts();
    this.combatAttackCountDeltaByInstance.clear();
    this.combatAttackCountPositiveDeltaByInstance.clear();
    this.combatAttackCountNegativeDeltaByInstance.clear();
    this.grantedAttackCountByInstance.clear();
    await this.applyTurnBasedEffects();
    this.renderDice();
    this.renderEnemyDice();
    this.renderPools();

    if (await this.resolveCombatWin(true)) {
      return;
    }

    if (
      this.activeChallenge === 'deucifer' &&
      !this.deuciferBossSummoned &&
      (this.gameState.turn >= 10 || getLivingDiceCount(this.gameState, 'enemy') === 0)
    ) {
      this.deuciferBossPending = true;
    }

    if (this.turnLimit !== -1 && this.gameState.turn >= this.turnLimit && !this.deuciferBossPending) {
      this.resolveTurnLimitResult();
      return;
    }

    const completedTurn = this.gameState.turn;
    this.gameState = endTurn(this.gameState);
    this.resetReverseCooldownsAtTurnStart();
    this.restoreEnemyFogForNewTurn();
    if (this.deuciferBossPending) this.summonDeuciferBoss();
    await this.maybeRunDiceCardDraft();
    if (this.configRandomMode && isNecromancyGamemode(this.activeRandomModifier) && this.gameState.turn > 1) {
      this.applyNecromancyTurnEffect();
    }
    this.updateTurnLabel();
    this.playTurnBanner(this.getTurnBannerText());
    AudioManager.playSfx(this, AUDIO_KEYS.uiRound);
    this.hud?.log(`Turn ${this.gameState.turn} - Roll and place your dice!`);

    await this.returnDiceToHand();
    this.refreshHandAfterPoisonEffects();
    this.renderDice();
    this.renderEnemyDice();
    this.renderPools();
    this.updateCombatButtonState();
    if (this.activeChallenge === 'dungeon' && this.dungeon.state.runActive) {
      this.persistDungeonTurnSnapshot(completedTurn);
    }
  }

applyDamageWithRevive(instanceId: string, damage: number, options: { ignoreDamageReduction?: boolean; ignoreShield?: boolean; allowGlobalCrit?: boolean; resolvedCritical?: boolean; proportionalDamage?: number; source?: DiceInstanceState } = {}): { state: MatchBattleState; dealt: number; appliedDealt: number; absorbed: number; defeated: boolean; killed: boolean; critical: boolean } {
    this.hitDuringAttackAction.add(instanceId);
    let shieldAbsorbed = 0;
    const proportionalDamage = Phaser.Math.Clamp(options.proportionalDamage ?? 0, 0, damage);
    const criticalDamage = options.resolvedCritical === undefined
      ? this.applyCriticalDamage(damage - proportionalDamage, { allowGlobalCrit: options.allowGlobalCrit, source: options.source })
      : { damage: damage - proportionalDamage, critical: options.resolvedCritical };
    damage = criticalDamage.damage + proportionalDamage;
    if (criticalDamage.critical) this.criticalDamageTextByInstance.add(instanceId);
    const die = this.gameState.dice.find((d) => d.instanceId === instanceId);
    if (damage > 0 && this.statusEffects.wakeHibernation(instanceId) && die) {
      this.hud?.log(`${this.getCombatDieName(die)} is jolted awake and loses Hibernation!`);
    }
    const reductionSources: number[] = [];
    if (!options.ignoreDamageReduction) {
      reductionSources.push(this.damageReductionByInstance.get(instanceId) ?? 0);
      if (die) {
        reductionSources.push(this.getSpotlightScale(die));
        reductionSources.push(this.getVanguardReduction(die));
        reductionSources.push(this.getDungeonCardEffectsForDie(die)?.armorReduction ?? 0);
        const effectivePip = this.getEffectivePipForInvestment(die);
        reductionSources.push(effectivePip % 2 === 0
          ? this.evenInvestmentByOwner[die.ownerId].reduction
          : this.oddInvestmentByOwner[die.ownerId].reduction);
        if (effectivePip === 1 || effectivePip === 2) {
          reductionSources.push(this.crowdAttackByOwner[die.ownerId].reduction);
        }
      }
    }
    const reduction = combineDamageReduction(reductionSources);
    if (reduction > 0) damage = Math.max(0, Math.floor(damage * (1 - reduction)));
    const armorShred = this.statusEffects.getFracture(instanceId);
    if (armorShred && armorShred.rate > 0) damage = Math.max(1, Math.floor(damage * (1 + armorShred.rate)));
    const before = this.gameState.dice.find((targetDie) => targetDie.instanceId === instanceId);
    const grantOnDamagedShield = (targetDie: DiceInstanceState, incomingDamage: number) => {
      const definition = this.getConditionedDefinitionForInstance(targetDie);
      if (!definition) return;
      const classLevel = this.instanceClassLevels.get(instanceId) ?? 1;
      const onDamagedSkill = getValidSkillDefinitions(definition).find((skill) => skill.type === 'OnDamaged');
      const onDamagedResult = this.runCombatSkillHookSync(
        this.getCombatFlowContext('OnDamaged', options.source ?? targetDie, targetDie, 'OnDamaged', onDamagedSkill?.title),
        () => executeOnDamagedSkillEffects(targetDie, definition, classLevel, options.source ?? targetDie, incomingDamage, false),
        {}
      );
      this.applySkillGrowth(targetDie.instanceId, onDamagedResult);
      this.applySummonResult(targetDie, onDamagedResult);
      const onDamagedMeta = getRuntimeSkillMetaForTrigger(definition, 'OnDamaged');
      this.applySkillLocks(targetDie, onDamagedMeta);
      this.applyStatusApplications(onDamagedResult.statusApplications);
      if (onDamagedResult.specialAttackDamage !== undefined) {
        void this.applySpecialSkillAttack(
          targetDie,
          onDamagedResult.specialAttackDamage,
          onDamagedResult.specialAttackTarget,
          onDamagedMeta,
          'On-hit attack',
          (target, feedback) => `${this.getCombatDieName(targetDie)} prickles ${this.getCombatDieName(target)} for ${feedback} damage!`
        );
      }
      this.applySkillHealingResult(targetDie, onDamagedResult, 'OnDamaged');
      const onDamagedShield = onDamagedResult.shieldGain && onDamagedResult.shieldGain > 0
        ? resolveShieldGainAmount(onDamagedResult.shieldGain, {
            supportMultiplier: this.getSkillSupportMultiplier(targetDie),
            damageMultiplier: this.getDungeonCardAttackMultiplier(targetDie)
          })
        : 0;
      if (onDamagedShield > 0) {
        this.grantShield(targetDie, onDamagedShield);
        this.showHealText(targetDie, onDamagedShield);
        this.playSkillSfxForDie(targetDie, getRuntimeSkillMeta(definition));
      }
    };
    const timedShieldHp = options.ignoreShield ? 0 : (this.shieldHpByInstance.get(instanceId) ?? 0);
    const permanentShieldHp = options.ignoreShield ? 0 : (this.permanentShieldHpByInstance.get(instanceId) ?? 0);
    if (timedShieldHp > 0 || permanentShieldHp > 0) {
      const shieldAbsorption = absorbShieldPools({ timedHp: timedShieldHp, permanentHp: permanentShieldHp }, damage);
      if (shieldAbsorption.absorbed > 0) {
        if (shieldAbsorption.timedHp > 0) this.shieldHpByInstance.set(instanceId, shieldAbsorption.timedHp);
        else {
          this.shieldHpByInstance.delete(instanceId);
          this.shieldDurationTurnsByInstance.delete(instanceId);
        }
        if (shieldAbsorption.permanentHp > 0) this.permanentShieldHpByInstance.set(instanceId, shieldAbsorption.permanentHp);
        else this.permanentShieldHpByInstance.delete(instanceId);
        this.shieldDamageTextByInstance.set(instanceId, (this.shieldDamageTextByInstance.get(instanceId) ?? 0) + shieldAbsorption.absorbed);
        shieldAbsorbed = shieldAbsorption.absorbed;
      }
      if (shieldAbsorption.remaining <= 0) {
        if (before && shieldAbsorption.absorbed > 0) grantOnDamagedShield(before, shieldAbsorption.absorbed);
        this.criticalDamageTextByInstance.delete(instanceId);
        return { state: this.gameState, dealt: 0, appliedDealt: 0, absorbed: shieldAbsorbed, defeated: false, killed: false, critical: criticalDamage.critical };
      }
      damage = shieldAbsorption.remaining;
    }
    const beforePosition = before?.gridPosition;
    const nextState = applyDamage(this.gameState, instanceId, damage);
    const after = nextState.dice.find((die) => die.instanceId === instanceId);
    let resolvedState = nextState;
    if (before && after) {
      const definition = this.getConditionedDefinitionForInstance(before);
      const classLevel = this.instanceClassLevels.get(instanceId) ?? 1;
      if (definition) {
        const onDamagedSkill = getValidSkillDefinitions(definition).find((skill) => skill.type === 'OnDamaged');
        const onDamagedResult = this.runCombatSkillHookSync(
          this.getCombatFlowContext('OnDamaged', options.source ?? before, before, 'OnDamaged', onDamagedSkill?.title),
          () => executeOnDamagedSkillEffects(before, definition, classLevel, options.source ?? before, damage, after.isDestroyed),
          {}
        );
        this.applySkillGrowth(before.instanceId, onDamagedResult);
        this.applySummonResult(before, onDamagedResult);
        const onDamagedMeta = getRuntimeSkillMetaForTrigger(definition, 'OnDamaged');
        this.applySkillLocks(before, onDamagedMeta);
        this.applyStatusApplications(onDamagedResult.statusApplications);
        if (onDamagedResult.specialAttackDamage !== undefined) {
          void this.applySpecialSkillAttack(
            before,
            onDamagedResult.specialAttackDamage,
            onDamagedResult.specialAttackTarget,
            onDamagedMeta,
            'On-hit attack',
            (target, feedback) => `${this.getCombatDieName(before)} prickles ${this.getCombatDieName(target)} for ${feedback} damage!`
          );
        }
        this.applySkillHealingResult(before, onDamagedResult, 'OnDamaged');
        if (!after.isDestroyed && onDamagedResult.bonusAttacks && onDamagedResult.bonusAttacks > 0) {
          const recipient = onDamagedResult.grantAttacksToAlly !== undefined
            ? this.selectAllyAttackRecipient(before, resolvedState, onDamagedResult.grantAttacksToAlly, undefined, onDamagedResult.grantAttacksToAllyRadius)
            : after;
          const recipientId = recipient?.instanceId ?? instanceId;
          if (!this.chainedByInstance.has(recipientId)) {
            this.recordGrantedAttackCount(recipientId, onDamagedResult.bonusAttacks);
            resolvedState = {
              ...resolvedState,
              dice: resolvedState.dice.map((die) => {
                if (die.instanceId !== recipientId) return die;
                return { ...die, attacksRemaining: die.attacksRemaining + onDamagedResult.bonusAttacks!, hasFinishedAttacking: false };
              })
            };
            this.gameState = resolvedState;
          }
        }
        if (!after.isDestroyed && onDamagedResult.grantAttacksToFoe && onDamagedResult.grantAttacksToFoe > 0) {
          resolvedState = this.grantFoeAttacks(before, onDamagedResult.grantAttacksToFoe, resolvedState);
          this.gameState = resolvedState;
        }
        const onDamagedShield = !after.isDestroyed && onDamagedResult.shieldGain && onDamagedResult.shieldGain > 0
          ? resolveShieldGainAmount(onDamagedResult.shieldGain, {
              supportMultiplier: this.getSkillSupportMultiplier(after),
              damageMultiplier: this.getDungeonCardAttackMultiplier(after)
            })
          : 0;
        if (onDamagedShield > 0) {
          this.grantShield(after, onDamagedShield);
          this.showHealText(after, onDamagedShield);
          this.playSkillSfxForDie(after, getRuntimeSkillMeta(definition));
        }
        if (onDamagedResult.extraEffects?.length) {
          this.hud?.log(onDamagedResult.extraEffects.join('; '));
        }
      }
    }
    if (before && after && !after.isDestroyed) {
      const definition = this.getConditionedDefinitionForInstance(before);
      const classLevel = this.instanceClassLevels.get(before.instanceId) ?? 1;
      if (definition) {
        const revengeSkill = findConfiguredRevengeSkill(definition, classLevel);
        const revengeResult = this.runCombatSkillHookSync(
          this.getCombatFlowContext('OnDamaged', before, after, revengeSkill?.type, revengeSkill?.title),
          () => executeRevengeSkillEffects(
            after,
            definition,
            classLevel,
            before.currentHealth,
            after.currentHealth
          ),
          {}
        );
        if (revengeResult.revenge) {
          this.gameState = resolvedState;
          this.applySkillGrowth(after.instanceId, revengeResult);
          void this.applyRevengeSkillEffect(after, revengeResult.revenge);
        }
      }
    }
    if (!before || !after?.isDestroyed) return {
      state: resolvedState,
      dealt: before ? Math.max(0, damage) : 0,
      appliedDealt: Math.max(0, (before?.currentHealth ?? 0) - (after?.currentHealth ?? 0)),
      absorbed: shieldAbsorbed,
      defeated: false,
      killed: false,
      critical: criticalDamage.critical
    };
    // A defeated Sniper loses the mark it carried; the save normalizer drops the same flag.
    if (before.ownerId === 'player') this.scopeState.unmark(instanceId);
    AudioManager.playSfx(this, AUDIO_KEYS.diceDie);
    const beforeDefinition = before ? this.getDefinitionForInstance(before) : undefined;
    const reviveClassLevel = this.instanceClassLevels.get(instanceId) ?? 1;
    const reviveSkills = beforeDefinition
      ? getValidSkillDefinitions(beforeDefinition).filter((skill) => skill.type === 'OnDeath'
        && (getSkillLockClass(skill) === undefined || reviveClassLevel >= getSkillLockClass(skill)!))
      : [];
    const reviveMeta = beforeDefinition && reviveSkills.length > 0
      ? getRuntimeSkillMetaForTrigger({ ...beforeDefinition, skills: reviveSkills }, 'OnDeath')
      : undefined;
    const previousRevives = this.reviveCountByInstance.get(instanceId) ?? 0;
    const hasOtherLivingAlly = before ? nextState.dice.some((die) =>
      die.ownerId === before.ownerId
      && die.instanceId !== before.instanceId
      && !die.isDestroyed
      && (die.zone === 'board' || die.zone === 'hand')
    ) : false;
    const cardRevives = before ? Math.max(0, Math.floor(this.getDungeonCardEffectsForDie(before)?.extraRevives ?? 0)) : 0;
    const reviveApplication = resolveReviveApplication({
      meta: reviveMeta,
      previousRevives,
      hasOtherLiving: hasOtherLivingAlly,
      cardRevives,
      maxHealth: before.maxHealth,
      baseAttack: beforeDefinition?.attack ?? 1,
      healthRate: reviveMeta?.reviveHealth,
      attackRate: reviveMeta?.reviveAttack
    });
    if (!reviveApplication.revived) {
      this.defeatLedger.reserve(instanceId);
      return {
        state: resolvedState,
        dealt: Math.max(0, damage),
        appliedDealt: Math.max(0, before.currentHealth - (after?.currentHealth ?? 0)),
        absorbed: shieldAbsorbed,
        defeated: true,
        killed: true,
        critical: criticalDamage.critical
      };
    }
    const nextReviveCount = reviveApplication.nextReviveCount;
    const reviveStats = reviveApplication.stats!;
    traceReviveSkill(reviveMeta, { die: instanceId, previousRevives, cardRevive: reviveApplication.cardRevive });
    if (beforeDefinition) {
      this.instanceDefinitionOverrides.set(instanceId, this.stripDungeonCardHealth({
        ...beforeDefinition,
        attack: reviveStats.attack,
        health: reviveStats.maxHealth
      }));
    }
    this.reviveCountByInstance.set(instanceId, nextReviveCount);
    this.defeatLedger.release(instanceId);
    const reviveSkillDuration = Math.max(0, Math.floor(reviveMeta?.skillDuration ?? 0));
    if (reviveSkillDuration > 0) {
      const attackIncrease = Math.max(0, Math.floor(reviveMeta?.attackCountIncrease ?? 0));
      const projectileIncrease = Math.max(0, Math.floor(reviveMeta?.projectileCountIncrease ?? 0));
      if (attackIncrease > 0) {
        this.grantTimedAttackBuff(instanceId, attackIncrease, reviveSkillDuration);
        this.recordAttackCountEffect(instanceId, attackIncrease);
        this.writeAttackCountFeedback(before, attackIncrease);
      }
      if (projectileIncrease > 0) {
        this.grantTimedProjectileBuff(instanceId, 1 + projectileIncrease, reviveSkillDuration);
        this.recordAttackCountEffect(instanceId, projectileIncrease);
      }
    }
    this.animateSkullRevive(before);
    this.hud?.log(`${this.getCombatDieName(before)} immediately revives and comes back in action!`);
    return {
      dealt: Math.max(0, damage),
      appliedDealt: Math.max(0, before.currentHealth - (after?.currentHealth ?? 0)),
      absorbed: shieldAbsorbed,
      defeated: false,
      killed: true,
      critical: criticalDamage.critical,
      state: reviveDiceInState(nextState, before, reviveApplication, beforePosition)
    };
  }

async applyOnKillSkillEffects(attacker: DiceInstanceState, _defeated: DiceInstanceState, context?: { judgmentHammerDepth?: number }) {
    const definition = this.getConditionedDefinitionForInstance(attacker);
    if (!definition) return;
    const meta = getRuntimeSkillMeta(definition);
    const classLevel = this.instanceClassLevels.get(attacker.instanceId) ?? 1;
    const onKillSkill = getValidSkillDefinitions(definition).find((skill) => skill.type === 'OnKill');
    const result = await this.runCombatSkillHook(
      this.getCombatFlowContext('OnKill', attacker, _defeated, 'OnKill', onKillSkill?.title),
      () => executeOnKillSkillEffects(attacker, definition, classLevel, _defeated),
      {}
    );
    this.applySkillGrowth(attacker.instanceId, result);
    this.applySummonResult(attacker, result);
    if (result.plague) this.applyPlagueResult(attacker, _defeated, result.plague);
    const onKillMeta = getRuntimeSkillMetaForTrigger(definition, 'OnKill');
    this.applySkillLocks(attacker, onKillMeta);
    this.applyStatusApplications(result.statusApplications);
    if (result.specialAttackDamage !== undefined) {
      await this.applySpecialSkillAttack(
        attacker,
        result.specialAttackDamage,
        result.specialAttackTarget,
        onKillMeta,
        'On-kill attack',
        (target, feedback) => `${this.getCombatDieName(attacker)} sentences ${this.getCombatDieName(target)} for ${feedback} damage!`
      );
    }
    this.applySkillHealingResult(attacker, result, 'OnKill');

    if (result.bonusAttacks && result.bonusAttacks > 0) {
      this.playSkillSfxForDie(attacker, meta);
      const recipient = result.grantAttacksToAlly !== undefined
        ? this.selectAllyAttackRecipient(attacker, this.gameState, result.grantAttacksToAlly, undefined, result.grantAttacksToAllyRadius)
        : attacker;
      if (recipient) {
        this.gameState = {
          ...this.gameState,
          dice: this.gameState.dice.map((die) => {
            if (die.instanceId !== recipient.instanceId) return die;
            this.recordGrantedAttackCount(die.instanceId, result.bonusAttacks!);
            return { ...die, attacksRemaining: die.attacksRemaining + result.bonusAttacks!, hasFinishedAttacking: false };
          })
        };
      }
    }
    if (result.grantAttacksToFoe && result.grantAttacksToFoe > 0) {
      this.gameState = this.grantFoeAttacks(attacker, result.grantAttacksToFoe, this.gameState);
    }
    if (result.bonusDamage && result.bonusDamage > 0) {
      const current = this.basicAttackDamageBonusByInstance.get(attacker.instanceId) ?? 0;
      this.basicAttackDamageBonusByInstance.set(attacker.instanceId, current + result.bonusDamage);
      this.playSkillSfxForDie(attacker, meta);
    }
    if (result.hammerTarget && result.hammerDamage !== undefined) {
      const hammerDepth = context?.judgmentHammerDepth ?? 0;
      const canSpawnHammer = hammerDepth === 0
        || (result.canRetriggerSkill === true && hammerDepth < (result.maxSkillRetriggers ?? 10));
      if (canSpawnHammer) {
        this.playSkillSfxForDie(attacker, meta);
        await this.dropJudgmentHammer(attacker, result.hammerDamage, result.hammerRadius, hammerDepth, meta);
      }
    }
  }

async applyOnDeathSkillEffects(defeated: DiceInstanceState, _attacker: DiceInstanceState) {
    const definition = this.getConditionedDefinitionForInstance(defeated);
    if (!definition) return;
    const meta = getRuntimeSkillMeta(definition);
    const classLevel = this.instanceClassLevels.get(defeated.instanceId) ?? 1;
    const onDeathSkill = getValidSkillDefinitions(definition).find((skill) => skill.type === 'OnDeath');
    const result = await this.runCombatSkillHook(
      this.getCombatFlowContext('OnDeath', defeated, _attacker, 'OnDeath', onDeathSkill?.title),
      () => executeOnDeathSkillEffects(defeated, definition, classLevel, _attacker),
      {}
    );
    this.applySkillGrowth(defeated.instanceId, result);
    this.applySummonResult(defeated, result);
    const onDeathMeta = getRuntimeSkillMetaForTrigger(definition, 'OnDeath');
    const onDeathUnlocked = getValidSkillDefinitions(definition).some((skill) => skill.type === 'OnDeath'
      && (getSkillLockClass(skill) === undefined || classLevel >= getSkillLockClass(skill)!));
    if (onDeathUnlocked) await this.applyNuclearStrike(defeated, onDeathMeta, definition, { allowRepeat: true, onDeath: true });
    this.applySkillLocks(defeated, onDeathMeta, true);
    this.applyStatusApplications(result.statusApplications);
    if (result.specialAttackDamage !== undefined) {
      await this.applySpecialSkillAttack(
        defeated,
        result.specialAttackDamage,
        result.specialAttackTarget,
        onDeathMeta,
        'On-death attack',
        (target, feedback) => `${this.getCombatDieName(defeated)} leaves a nasty surprise for ${this.getCombatDieName(target)} after getting taken down, resulting in ${feedback} damage!`
      );
    }
    this.applySkillHealingResult(defeated, result, 'OnDeath');

    if (result.bonusAttacks && result.bonusAttacks > 0 && result.extraEffects?.length) {
      this.playSkillSfxForDie(defeated, meta);
      const ally = result.grantAttacksToAlly !== undefined ? this.selectAllyAttackRecipient(defeated, this.gameState, result.grantAttacksToAlly, undefined, result.grantAttacksToAllyRadius) : undefined;
      if (ally) {
        this.gameState = {
          ...this.gameState,
          dice: this.gameState.dice.map((die) => {
            if (die.instanceId !== ally.instanceId) return die;
            this.recordGrantedAttackCount(die.instanceId, result.bonusAttacks!);
            return { ...die, attacksRemaining: die.attacksRemaining + result.bonusAttacks!, hasFinishedAttacking: false };
          })
        };
      }
      result.extraEffects.forEach((effect) => this.addCombatActionDetail(effect));
    }
    if (result.grantAttacksToFoe && result.grantAttacksToFoe > 0) {
      this.gameState = this.grantFoeAttacks(defeated, result.grantAttacksToFoe, this.gameState);
    }
  }

private grantPassiveBubblesAtCombatStart(boardDice: DiceInstanceState[]) {
    this.bubbleSkills.grantPassiveAtCombatStart(boardDice);
  }

private async applyCombatStartSkillEffects() {
    const boardDice = this.gameState.dice.filter((die) => die.zone === 'board' && !die.isDestroyed && die.gridPosition);
    for (const attackerSnapshot of boardDice) {
      const attacker = this.gameState.dice.find((die) =>
        die.instanceId === attackerSnapshot.instanceId
        && die.zone === 'board'
        && !die.isDestroyed
        && die.gridPosition
      );
      if (!attacker) continue;
      this.hitDuringAttackAction.clear();
      const definition = this.getConditionedDefinitionForInstance(attacker);
      if (!getValidSkillDefinitions(definition).some((skill) => skill.type === 'CombatStart')) continue;
      const classLevel = this.instanceClassLevels.get(attacker.instanceId) ?? 1;
      const startMeta = this.runCombatSkillHookSync(
        this.getCombatFlowContext('CombatStart', attacker, undefined, 'CombatStart'),
        () => getRuntimeSkillMetaForTrigger(definition, 'CombatStart'),
        { transformFlags: [], targetingMode: definition.targetingMode }
      );
      const target = this.findSkillTargetForArena(attacker, startMeta.targetingMode ?? 'Nearest', false);
      const targets = isSplashSkill(startMeta) || isChainSkill(startMeta)
        ? this.gameState.dice.filter((die) => die.zone === 'board' && !die.isDestroyed && die.gridPosition)
        : [];
      const pips = attacker.ownerId === 'player' ? (this.dicePips.get(attacker.instanceId) ?? 1) : (this.enemyDicePips.get(attacker.instanceId) ?? 1);
      const startSkill = getValidSkillDefinitions(definition).find((skill) => skill.type === 'CombatStart');
      const activationTurns = Math.max(0, Math.floor(startMeta.combatStartTurnActivation ?? 0));
      if (activationTurns > 0) {
        if (this.combatStartActivatedByInstance.has(attacker.instanceId)) continue;
        const turnsPresent = (this.combatStartTurnsByInstance.get(attacker.instanceId) ?? 0) + 1;
        this.combatStartTurnsByInstance.set(attacker.instanceId, turnsPresent);
        if (turnsPresent < activationTurns) {
          this.addCombatActionDetail(`${this.getCombatDieName(attacker)}'s ${startSkill?.title ?? 'Combat-start skill'} charges (${turnsPresent}/${activationTurns}).`);
          continue;
        }
      }
      const result = await this.runCombatSkillHook(
        this.getCombatFlowContext('CombatStart', attacker, target, 'CombatStart', startSkill?.title),
        () => executeCombatStartSkillEffects(attacker, definition, classLevel, target, targets, pips, (die) => this.getFootprintForDie(die), (die) => this.getBoardSideForDie(die)),
        { combatStartAuras: [] }
      );
      const startSkillFired = Boolean(
        startSkill
        && (result.applyGrowth
          || result.summonType
          || result.specialAttackDamage !== undefined
          || result.bonusAttacks !== undefined
          || result.grantAttacksToAlly !== undefined
          || result.grantAttacksToFoe !== undefined
          || result.statusApplications?.length
          || result.splashTargets?.length
          || result.heatwaveDamageAmount !== undefined
          || result.chainTarget
          || result.missingHealRate !== undefined)
      );
      const hasAreaDamage = Boolean(result.splashTargets?.length || result.heatwaveDamageAmount !== undefined);
      this.applySkillGrowth(attacker.instanceId, result);
      const summonedDice = this.applySummonResult(attacker, result);
      const bubbled = this.applyBubbleResult(attacker, result);
      if (activationTurns > 0) {
        const requestedSummons = Math.max(1, Math.floor(result.summonCount ?? 1));
        if (!result.summonType || summonedDice.length >= requestedSummons) {
          this.combatStartActivatedByInstance.add(attacker.instanceId);
        } else {
          this.addCombatActionDetail(`${this.getCombatDieName(attacker)}'s ${startSkill?.title ?? 'Combat-start skill'} could not summon yet.`);
        }
      }
      const didLock = this.applySkillLocks(attacker, startMeta);
      if ((startSkillFired || bubbled || didLock) && !hasAreaDamage) this.playPhaseSkillSfxForDie(attacker, startMeta);
      if (result.specialAttackDamage !== undefined) {
        await this.applySpecialSkillAttack(
          attacker,
          result.specialAttackDamage,
          result.specialAttackTarget,
          startMeta,
          'Combat-start attack',
          (target, feedback) => `${this.getCombatDieName(attacker)} hits ${this.getCombatDieName(target)} first for ${feedback} damage!`
        );
      }
      this.applySkillHealingResult(attacker, result, 'CombatStart');
      if (startMeta.activeStatusEffect !== 'taunt') this.applyStatusApplications(result.statusApplications);
      if (result.grantAttacksToAlly && result.grantAttacksToAlly > 0) {
        const recipient = this.selectAllyAttackRecipient(attacker, this.gameState, result.grantAttacksToAlly, undefined, result.grantAttacksToAllyRadius);
        if (recipient) {
          this.recordGrantedAttackCount(recipient.instanceId, result.grantAttacksToAlly);
          this.gameState = {
            ...this.gameState,
            dice: this.gameState.dice.map((die) => die.instanceId === recipient.instanceId
              ? { ...die, attacksRemaining: die.attacksRemaining + result.grantAttacksToAlly!, hasFinishedAttacking: false }
              : die)
          };
          this.addCombatActionDetail(`${startSkill?.title ?? 'Combat-start skill'} grants +${result.grantAttacksToAlly} attack${result.grantAttacksToAlly === 1 ? '' : 's'} to ${this.getCombatDieName(recipient)}`);
        }
      }
      if (result.grantAttacksToFoe && result.grantAttacksToFoe > 0) {
        this.gameState = this.grantFoeAttacks(attacker, result.grantAttacksToFoe, this.gameState);
        this.addCombatActionDetail(`${startSkill?.title ?? 'Combat-start skill'} grants +${result.grantAttacksToFoe} attack${result.grantAttacksToFoe === 1 ? '' : 's'} to the opposing side`);
      }
      const splashSummary = result.splashDamageAmount !== undefined && target
        ? await this.executeSplash(attacker, target, result.splashDamageAmount, 'combat-start', { meta: startMeta })
        : { hits: 0, totalDamage: 0 };
      if (splashSummary.hits > 0) this.playSplashSfxForDie(attacker, startMeta);
      const heatwaveSummary = result.heatwaveDamageAmount !== undefined && target
        ? await this.executeHeatwave(attacker, target, result.heatwaveDamageAmount, 'combat-start', { meta: startMeta })
        : { hits: 0, totalDamage: 0 };
      if (heatwaveSummary.hits > 0 && splashSummary.hits === 0) this.playSplashSfxForDie(attacker, startMeta);
      if (result.chainTarget) {
        await this.executeChain(attacker, target, result.chainTarget, startMeta, 'combat-start', result.chainDamageAmount ?? definition.attack);
      }
    }
  }

private getPassiveOnceGate(
    instanceId: string,
    definition: DiceDefinition,
    skillIndex?: number
  ): { key?: string; block: boolean } {
    const skills = getValidSkillDefinitions(definition);
    const index = skillIndex !== undefined
      ? (skills[skillIndex]?.modifiers?.triggersOncePerMatch === true ? skillIndex : undefined)
      : skills.findIndex((skill) => skill.type === 'Passive' && skill.modifiers?.triggersOncePerMatch === true);
    if (index === undefined || index < 0) return { block: false };
    const key = `${instanceId}:${index}`;
    return { key, block: this.passiveOnceFiredKeys.has(key) };
  }

async applyPassiveSkillEffects(attacker: DiceInstanceState, target?: DiceInstanceState, passiveSkillIndex?: number) {
    const rawDefinition = this.getDefinitionForInstance(attacker);
    if (!rawDefinition) return;
    if (passiveSkillIndex !== undefined && this.isSkillSlotBlockedByAdjacency(attacker, rawDefinition, 'Passive', passiveSkillIndex)) return;
    const definition = this.getConditionedDefinitionForInstance(attacker, rawDefinition) ?? rawDefinition;
    if (passiveSkillIndex === undefined) {
      const passiveIndices = getValidSkillDefinitions(definition)
        .map((skill, index) => (skill.type === 'Passive' ? index : -1))
        .filter((index) => index >= 0);
      const hasOncePassive = passiveIndices.some((index) =>
        getValidSkillDefinitions(definition)[index]?.modifiers?.triggersOncePerMatch === true
      );
      if (passiveIndices.length > 1 && hasOncePassive) {
        for (const index of passiveIndices) await this.applyPassiveSkillEffects(attacker, target, index);
        return;
      }
    }
    const meta = getRuntimeSkillMetaForTrigger(definition, 'Passive', passiveSkillIndex);
    const onceGate = this.getPassiveOnceGate(attacker.instanceId, definition, passiveSkillIndex);
    if (onceGate.block) return;
    const classLevel = this.instanceClassLevels.get(attacker.instanceId) ?? 1;
    const foeTargets = isSplashSkill(meta) || isChainSkill(meta)
      ? this.gameState.dice.filter((die) => die.zone === 'board' && !die.isDestroyed && die.gridPosition)
      : [];

    const pips = attacker.ownerId === 'player'
      ? (this.dicePips.get(attacker.instanceId) ?? 1)
      : (this.enemyDicePips.get(attacker.instanceId) ?? 1);
    const passiveSkill = getValidSkillDefinitions(definition).find((skill) => skill.type === 'Passive');
    const result = this.runCombatSkillHookSync(
      this.getCombatFlowContext('Passive', attacker, target, 'Passive', passiveSkill?.title),
      () => executePassiveSkillEffects(attacker, definition, classLevel, target, foeTargets, pips, passiveSkillIndex, (die) => this.getFootprintForDie(die), (die) => this.getBoardSideForDie(die)),
      {}
    );
    this.applySkillGrowth(attacker.instanceId, result);
    const summonedDice = this.applySummonResult(attacker, result);
    const bubbled = this.applyBubbleResult(attacker, result);
    const didLock = this.applySkillLocks(attacker, meta);
    this.applyStatusApplications(result.statusApplications);
    if (bubbled || (!target && (result.applyGrowth || result.summonType || (result.bonusAttacks ?? 0) > 0 || result.missingHealRate !== undefined))) {
      this.playPassiveSkillSfxForDie(attacker, meta);
    }
    if (result.bonusAttacks && result.bonusAttacks > 0) {
      const recipient = result.grantAttacksToAlly !== undefined
        ? this.selectAllyAttackRecipient(attacker, this.gameState, result.grantAttacksToAlly, undefined, result.grantAttacksToAllyRadius)
        : attacker;
      if (recipient) {
        this.recordGrantedAttackCount(recipient.instanceId, result.bonusAttacks);
        this.gameState = {
          ...this.gameState,
          dice: this.gameState.dice.map((die) => die.instanceId === recipient.instanceId
            ? { ...die, attacksRemaining: die.attacksRemaining + result.bonusAttacks!, hasFinishedAttacking: false }
            : die)
        };
      }
    }
    if (result.grantAttacksToFoe && result.grantAttacksToFoe > 0) {
      this.gameState = this.grantFoeAttacks(attacker, result.grantAttacksToFoe, this.gameState);
    }

    const splashTargets = result.splashTargets?.filter((die) => this.isLiveDie(die)) ?? [];
    if (splashTargets.length > 0 && target) {
      this.playSplashSfxForDie(attacker, meta);
      await this.executeSplash(attacker, target, result.splashDamageAmount ?? meta.splashDamage ?? definition.attack, 'passive', { targets: splashTargets, meta });
    }

    if (result.chainTarget && target) {
      const chainSummary = await this.executeChain(attacker, target, result.chainTarget, meta, 'passive', result.chainDamageAmount ?? meta.chainDamage ?? definition.attack);
      if (chainSummary.hits > 0) this.playPassiveSkillSfxForDie(attacker, meta);
    }

    if (result.heatwaveDamageAmount !== undefined && target?.gridPosition) {
      const heatwaveRadius = Math.max(1, Math.floor(meta.heatwaveRadius ?? 1));
      const heatwaveSummary = await this.executeHeatwave(attacker, target, result.heatwaveDamageAmount, 'passive', { radius: heatwaveRadius, meta });
      if (heatwaveSummary.hits > 0 && splashTargets.length === 0) this.playSplashSfxForDie(attacker, meta);
    }

    let didPierce = false;
    if (isPierceSkill(meta) && target) {
      const pierceRange = Math.max(1, Math.floor(meta.pierceBehindRange ?? 1));
      const freshTarget = this.gameState.dice.find((die) => die.instanceId === target.instanceId && die.zone === 'board' && !die.isDestroyed && die.gridPosition);
      if (freshTarget) {
        const pierceSummary = await this.executePierce(attacker, freshTarget, pierceRange, definition.attack, 'passive', meta);
        didPierce = pierceSummary.hits > 0;
        if (didPierce) this.playPassiveSkillSfxForDie(attacker, meta);
      }
    }

    let didClaw = false;
    if (result.leonFuriousClaw && target) {
      const threshold = Math.max(0, meta.skillRangeThreshold ?? 2);
      const skillRangeLimit = Math.max(1, this.getEffectiveAttackRange(attacker, definition) - threshold);
      if (this.getAttackDistance(attacker, target) <= skillRangeLimit) {
        await this.executeLeonFuriousClaw(attacker, target, 1);
        didClaw = true;
      }
    }

    const producedEffect = Boolean(
      result.applyGrowth
      || summonedDice.length > 0
      || bubbled
      || result.statusApplications?.length
      || (result.bonusAttacks ?? 0) > 0
      || result.grantAttacksToAlly !== undefined
      || result.grantAttacksToFoe !== undefined
      || result.splashTargets?.length
      || result.chainTarget
      || result.heatwaveDamageAmount !== undefined
      || result.missingHealRate !== undefined
      || didPierce
      || didClaw
      || didLock
    );
    if (onceGate.key && producedEffect) this.passiveOnceFiredKeys.add(onceGate.key);
  }

async applyOnTransformedSkillEffects(transformed: DiceInstanceState) {
    const definition = this.getConditionedDefinitionForInstance(transformed);
    if (!definition) return;
    const classLevel = this.instanceClassLevels.get(transformed.instanceId) ?? 1;
    const transformedSkill = getValidSkillDefinitions(definition).find((skill) => skill.type === 'OnTransformed');
    const result = await this.runCombatSkillHook(
      this.getCombatFlowContext('OnTransformed', transformed, transformed, 'OnTransformed', transformedSkill?.title),
      () => executeOnTransformedSkillEffects(transformed, definition, classLevel),
      {}
    );
    this.applySkillGrowth(transformed.instanceId, result);
    this.applySummonResult(transformed, result);
    const onTransformedMeta = getRuntimeSkillMetaForTrigger(definition, 'OnTransformed');
    const onTransformedUnlocked = getValidSkillDefinitions(definition).some((skill) => skill.type === 'OnTransformed'
      && (getSkillLockClass(skill) === undefined || classLevel >= getSkillLockClass(skill)!));
    if (onTransformedUnlocked) await this.applyNuclearStrike(transformed, onTransformedMeta, definition);
    this.applySkillLocks(transformed, onTransformedMeta);
    this.applyStatusApplications(result.statusApplications);
    if (result.specialAttackDamage !== undefined) {
      const target = result.specialAttackTarget ?? this.findNearestFoeIgnoringRange(transformed);
      if (target) {
        if (onTransformedMeta.teleportToTarget) this.moveDieBesideTarget(transformed, target);
        const moved = this.gameState.dice.find((die) => die.instanceId === transformed.instanceId) ?? transformed;
        const targetCenter = this.getTileCenter(target);
        if (targetCenter) {
          AnimationManager.animateDoubleSwipe(this, targetCenter.x, targetCenter.y, this.getDieAccentColor(transformed), 280, this.getCombatPacingMultiplier());
          await this.delayCombatVisualPaced(120);
        }
        const maulDamage = Math.max(1, Math.floor(applySkillDamageModifiers(result.specialAttackDamage, moved, target, onTransformedMeta)
          * this.getCombanityDamageMultiplier(moved, target)
          * this.getDiceCardSkillDamageMultiplier(moved)));
        const hit = this.applyDamageWithRevive(target.instanceId, maulDamage, { source: moved });
        this.gameState = hit.state;
        this.showDamageText(target, hit.dealt, '#d79a4a');
        this.animateSkillEffect('physical', moved, target);
        await this.applyDamageDefeatHooks(moved, target, hit.defeated || hit.killed);
        const transformIndex = this.getTransformIndex(moved.instanceId) ?? 0;
        this.hud?.log(`${this.getCombatDieName(moved)} after its ${this.formatOrdinal(transformIndex + 1)} transformation mauls ${this.getCombatDieName(target)} for ${this.formatDamageFeedback(hit)}!`);
      }
    }
    this.applySkillHealingResult(transformed, result, 'OnTransformed');
    const meta = getRuntimeSkillMeta(definition);
    const bonusAttacks = Number.isFinite(result.bonusAttacks) ? Math.max(0, result.bonusAttacks ?? 0) : 0;
    if (bonusAttacks > 0) {
      const recipient = result.grantAttacksToAlly !== undefined
        ? this.selectAllyAttackRecipient(transformed, this.gameState, result.grantAttacksToAlly, undefined, result.grantAttacksToAllyRadius)
        : transformed;
      if (recipient) {
        this.playSkillSfxForDie(transformed, meta);
        const turns = Number.isFinite(result.extraAttacksTurns) ? Math.max(1, result.extraAttacksTurns) : 1;
        this.recordAttackCountEffect(recipient.instanceId, bonusAttacks);
        this.writeAttackCountFeedback(recipient, bonusAttacks);
        this.grantTimedAttackBuff(recipient.instanceId, bonusAttacks, turns);
        this.gameState = {
          ...this.gameState,
          dice: this.gameState.dice.map((die) => die.instanceId === recipient.instanceId
            ? { ...die, attacksRemaining: die.attacksRemaining + bonusAttacks, hasFinishedAttacking: false }
            : die)
        };
      }
    }
    if (result.grantAttacksToFoe && result.grantAttacksToFoe > 0) {
      this.gameState = this.grantFoeAttacks(transformed, result.grantAttacksToFoe, this.gameState);
    }
    if (result.extraEffects?.length) result.extraEffects.forEach((effect) => this.addCombatActionDetail(effect));
  }

async applyCombatEndSkills() {
    const boardDice = this.gameState.dice.filter((die) => die.zone === 'board' && !die.isDestroyed);
    for (const die of boardDice) {
      const definition = this.getConditionedDefinitionForInstance(die);
      if (!definition) continue;
      const classLevel = this.instanceClassLevels.get(die.instanceId) ?? 1;
      const endSkill = getValidSkillDefinitions(definition).find((skill) => skill.type === 'CombatEnd');
      const result = await this.runCombatSkillHook(
        this.getCombatFlowContext('CombatEnd', die, undefined, 'CombatEnd', endSkill?.title),
        () => executeCombatEndSkillEffects(die, definition, classLevel),
        {}
      );
      const endMeta = getRuntimeSkillMetaForTrigger(definition, 'CombatEnd');
      if (endMeta.statusToOpposingHand === true && endMeta.statusEffect) {
        const turns = endMeta.statusEffect === 'disorientation'
          ? (endMeta.disorientationDuration ?? 1)
          : (endMeta.statusDuration ?? 1);
        this.queueHandDisorientation(die.instanceId, Math.max(1, Math.floor(turns)));
      }
      const endSkillFired = Boolean(
        endSkill
        && (result.applyGrowth
          || result.summonType
          || result.specialAttackDamage !== undefined
          || result.bonusAttacks !== undefined
          || result.statusApplications?.length
          || result.missingHealRate !== undefined)
      );
      this.applySummonResult(die, result);
      const bubbled = this.applyBubbleResult(die, result);
      if (endSkillFired || bubbled) this.playPhaseSkillSfxForDie(die, endMeta);
      this.applySkillLocks(die, endMeta);
      this.applyStatusApplications(result.statusApplications);
      this.applySkillGrowth(die.instanceId, result);
      if (result.specialAttackDamage !== undefined) {
        await this.applySpecialSkillAttack(
          die,
          result.specialAttackDamage,
          result.specialAttackTarget,
          endMeta,
          'Combat-end attack',
          (target, feedback) => `${this.getCombatDieName(die)} hits ${this.getCombatDieName(target)} last for ${feedback} damage!`
        );
      }
      this.applySkillHealingResult(die, result, 'CombatEnd');

      if (result.bonusAttacks && result.bonusAttacks > 0) {
        const recipient = result.grantAttacksToAlly !== undefined
          ? this.selectAllyAttackRecipient(die, this.gameState, result.grantAttacksToAlly, undefined, result.grantAttacksToAllyRadius)
          : die;
        if (recipient) {
          this.recordGrantedAttackCount(recipient.instanceId, result.bonusAttacks);
          this.gameState = {
            ...this.gameState,
            dice: this.gameState.dice.map((candidate) => candidate.instanceId === recipient.instanceId
              ? { ...candidate, attacksRemaining: Math.max(0, candidate.attacksRemaining + result.bonusAttacks!), hasFinishedAttacking: false }
              : candidate)
          };
        }
      }
      if (result.grantAttacksToFoe && result.grantAttacksToFoe > 0) {
        this.gameState = this.grantFoeAttacks(die, result.grantAttacksToFoe, this.gameState);
      }
    }
  }

applySoulCapture(defeated: DiceInstanceState) {
    const captures = resolveSoulCaptures(defeated, this.gameState.dice, {
      getConjuredMeta: (die) => this.getSoulMeta(die, false),
      getDeathFormMeta: (die) => this.getSoulMeta(die, true),
      getSoulCount: (die, meta) => this.souls.getCount(die, meta),
      hasTransform: (instanceId) => this.hasTransform(instanceId),
      isTimedTransform: (instanceId) => this.isTimedTransform(instanceId)
    });
    captures.forEach((capture) => this.applySoulCaptureEntry(capture, defeated));
  }

private getSoulMeta(die: DiceInstanceState, base: boolean): DiceSkillRuntimeMeta | undefined {
    const definition = base
      ? this.getBaseDefinitionForInstance(die) ?? this.getDefinitionForInstance(die)
      : this.getDefinitionForInstance(die);
    return definition ? getRuntimeSkillMeta(definition) : undefined;
  }

private applySoulCaptureEntry(capture: SoulCapture, defeated: DiceInstanceState) {
    traceSoulSkill(capture.meta, { source: capture.source.instanceId, defeated: defeated.instanceId, souls: capture.souls, form: capture.form });
    this.souls.setCount(capture.source, capture.meta, capture.souls);
    if (capture.form === 'death-form') {
      DebugManager.log('Souls', 'Death-form soul captured', {
        source: capture.source.instanceId,
        sourceTypeId: capture.source.typeId,
        owner: capture.source.ownerId,
        defeated: defeated.instanceId,
        defeatedTypeId: defeated.typeId,
        souls: capture.souls,
        cap: capture.cap,
        soulCapReached: capture.soulCapReached
      });
    } else {
      DebugManager.log('Souls', 'Soul captured', {
        source: capture.source.instanceId,
        sourceTypeId: capture.source.typeId,
        owner: capture.source.ownerId,
        defeated: defeated.instanceId,
        defeatedTypeId: defeated.typeId,
        defeatedOwner: defeated.ownerId,
        captureType: capture.kind,
        souls: capture.souls,
        soulBoostPercent: capture.meta.soulBoostPercent
      });
    }

    if (capture.form === 'conjured' && capture.meta.soulBoostPercent !== undefined) {
      this.applySoulStatBoost(capture);
    }

    const soulCenter = this.getTileCenter(capture.source);
    const defeatedCenter = this.getTileCenter(defeated);
    if (soulCenter && defeatedCenter) {
      AnimationManager.animateSoulHarvest(
        this,
        defeatedCenter.x,
        defeatedCenter.y,
        soulCenter.x,
        soulCenter.y,
        capture.source.ownerId === 'enemy',
        this.getCombatPacingMultiplier()
      );
    }

    if (capture.form === 'death-form') {
      if (capture.soulCapReached) this.transformFromSoulCap(capture.source);
      return;
    }

    const capturedLabel = capture.meta.conjureType === 'both'
      ? capture.kind
      : capture.meta.conjureType === 'enemy' ? 'enemy' : 'ally';
    const soulFestMultiplier = this.getDungeonCardEffectsForDie(capture.source)?.soulBonusMultiplier ?? 1;
    const totalBoostText = capture.meta.soulBoostPercent === undefined
      ? ''
      : `, +${formatPercent(capture.meta.soulBoostPercent * soulFestMultiplier * capture.souls)} total stats`;
    this.hud?.log(`${this.getCombatDieName(capture.source)} captured ${capturedLabel} soul from ${this.getCombatDieName(defeated)}! (${capture.souls} souls${totalBoostText})`);
    AudioManager.playSfx(this, AUDIO_KEYS.soulHarvest);
  }

private getSoulStatInput(die: DiceInstanceState, meta: DiceSkillRuntimeMeta, souls: number) {
    if (meta.soulBoostPercent === undefined) return undefined;
    const baseDefinition = this.getBaseDefinitionForInstance(die);
    if (!baseDefinition) return undefined;
    const cardEffects = this.getDungeonCardEffectsForDie(die);
    return {
      baseAttack: baseDefinition.attack,
      baseHealth: baseDefinition.health,
      classLevel: this.instanceClassLevels.get(die.instanceId) ?? 1,
      soulBoostPercent: meta.soulBoostPercent,
      soulBonusMultiplier: cardEffects?.soulBonusMultiplier ?? 1,
      healthBonusRate: cardEffects?.healthBonusRate ?? 0,
      souls
    };
  }

private applySoulStatBoost(capture: SoulCapture) {
    const { source, meta, souls } = capture;
    const soulInput = this.getSoulStatInput(source, meta, souls);
    const scaledDefinition = this.getDefinitionForInstance(source);
    const liveDie = this.gameState.dice.find((die) => die.instanceId === source.instanceId);
    if (!soulInput || !scaledDefinition || !liveDie) return;
    const classLevel = soulInput.classLevel;
    const soulStats = resolveSoulBoostedStats(soulInput);
    const boostedDefinition: DiceDefinition = { ...scaledDefinition, attack: soulStats.attack, health: soulStats.maxHealth };
    const maxHealth = this.getDiceCardMaxHealthForDefinition(
      this.applyDungeonCardDefinitionForOwner(boostedDefinition, source.ownerId, classLevel),
      source.ownerId
    );
    const currentHealth = resolveMaxHealthGainCurrentHealth(liveDie.currentHealth, liveDie.maxHealth, maxHealth);
    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => die.instanceId === source.instanceId
        ? { ...die, attack: soulStats.attack, maxHealth, currentHealth }
        : die)
    };
    this.instanceDefinitionOverrides.set(source.instanceId, boostedDefinition);
  }

async applyDamageDefeatHooks(attacker: DiceInstanceState, defeated: DiceInstanceState, wasDefeated: boolean, context?: { judgmentHammerDepth?: number }) {
    if (!wasDefeated) return;
    const { fresh } = this.defeatLedger.begin(defeated.instanceId);
    if (!fresh) return;
    await this.applyOnKillSkillEffects(attacker, defeated, context);
    this.applySoulCapture(defeated);
    const liveDefeated = this.gameState.dice.find((die) => die.instanceId === defeated.instanceId);
    if (!liveDefeated?.isDestroyed) {
      this.combanityReplacementTrackers.get(defeated.ownerId)?.recordLoadoutRevive(defeated.instanceId);
      this.defeatLedger.release(defeated.instanceId);
      this.creditDungeonCardKill(defeated);
      this.dungeonCardKillCreditedByInstance.delete(defeated.instanceId);
      const revivedDefinition = this.getConditionedDefinitionForInstance(liveDefeated);
      const revivedClassLevel = this.instanceClassLevels.get(liveDefeated.instanceId) ?? 1;
      const revivedNuclear = revivedDefinition
        ? getValidSkillDefinitions(revivedDefinition).some((skill) => skill.type === 'OnDeath'
          && isNuclearSkill(skill.modifiers)
          && (getSkillLockClass(skill) === undefined || revivedClassLevel >= getSkillLockClass(skill)!))
        : false;
      if (revivedDefinition && revivedNuclear) {
        const revivedMeta = getRuntimeSkillMetaForTrigger(revivedDefinition, 'OnDeath');
        await this.applyNuclearStrike(liveDefeated, revivedMeta, revivedDefinition, { allowRepeat: true, onDeath: true });
      }
      return;
    }
    this.syncCombanityReplacements(liveDefeated.ownerId);
    this.combanityReplacementTrackers.get(liveDefeated.ownerId)?.recordLoadoutDefeat(liveDefeated.instanceId);
    this.writeDefeatLog(defeated);
    this.creditDungeonCardKill(defeated);
    await this.applyOnDeathSkillEffects(defeated, attacker);
  }

async dropJudgmentHammer(attacker: DiceInstanceState, damage: number, radius = 1, chainDepth = 0, meta?: DiceSkillRuntimeMeta) {
    if (!this.sys.isActive()) return;
    const plan = selectJudgmentHammerPlan(
      this.gameState,
      attacker,
      damage,
      radius,
      (center, candidates, ring, includeCenter) => this.getFootprintTargetsWithin(center, candidates, ring, includeCenter)
    );
    if (!plan) return;
    const freshWeakest = this.gameState.dice.find((die) => die.instanceId === plan.center.instanceId && die.zone === 'board' && !die.isDestroyed && die.gridPosition);
    if (!freshWeakest?.gridPosition) return;
    if (meta) traceHammerSkill(meta, { source: attacker.instanceId, center: freshWeakest.instanceId, damage, radius, chainDepth });
    const centerPoint = this.getTileCenter(freshWeakest);
    if (!centerPoint) return;
    const hammerDuration = Math.max(90, Math.round(250 / (chainDepth + 1)));
    await AnimationManager.animateJudgmentHammer(this, centerPoint.x, centerPoint.y, hammerDuration, this.getCombatPacingMultiplier());
    if (!this.sys.isActive()) return;
    const victims = plan.victims;
    const hammerMarkedName = this.getCombatDieName(freshWeakest);
    const hammerHits = new Map<string, { name: string; damage: number; critical: boolean }>();
    for (const die of victims) {
      const liveVictim = this.gameState.dice.find((candidate) => candidate.instanceId === die.instanceId && candidate.zone === 'board' && !candidate.isDestroyed && candidate.gridPosition);
      if (!liveVictim || hammerHits.has(die.instanceId)) continue;
      const dealt = Math.max(1, Math.floor(damage * this.getCombanityDamageMultiplier(attacker, liveVictim) * this.getDiceCardSkillDamageMultiplier(attacker)));
      const hammerHit = this.applyDamageWithRevive(die.instanceId, dealt, { source: attacker });
      this.gameState = hammerHit.state;
      this.showDamageText(die, hammerHit.dealt, '#ffd36f');
      await this.applyDamageDefeatHooks(attacker, die, hammerHit.defeated || hammerHit.killed, { judgmentHammerDepth: chainDepth + 1 });
      hammerHits.set(die.instanceId, { name: this.getCombatDieName(die), damage: hammerHit.dealt, critical: hammerHit.critical });
    }
    const struckHits = [...hammerHits.entries()].map(([instanceId, hit]) => ({ instanceId, ...hit }));
    const hammerTotalDamage = struckHits.reduce((sum, hit) => sum + hit.damage, 0);
    const struckNames = struckHits
      .filter((hit) => hit.instanceId !== freshWeakest.instanceId)
      .map((hit) => hit.name);
    const anyCritical = struckHits.some((hit) => hit.critical);
    const struckLabel = struckHits.length > 0
      ? `${struckNames.length > 0 ? ` striking ${struckNames.join(', ')}` : ''} for ${formatCombatAmount(hammerTotalDamage, anyCritical, 'total damage')}`
      : ' but strikes nothing';
    this.hud?.log(`⚖️ ${this.getCombatDieName(attacker)}'s Hammer marks ${hammerMarkedName}${struckLabel}!`);
  }

private async executeTranscendenceBeam(attacker: DiceInstanceState, target: DiceInstanceState, pattern: BeamPattern): Promise<{ damage: number; targetDestroyed: boolean }> {
    const definition = this.getConditionedDefinitionForInstance(attacker);
    if (!definition || !attacker.gridPosition || !target.gridPosition) {
      return { damage: 0, targetDestroyed: false };
    }

    const meta = getRuntimeSkillMeta(definition);
    const baseMeta = getRuntimeSkillMeta(this.getBaseDefinitionForInstance(attacker) ?? definition);
    const damage = meta.beamDamage ?? baseMeta.beamDamage ?? Math.max(1, definition.attack);
    const victims = selectBeamVictims(
      target,
      pattern,
      this.gameState.dice,
      (die) => this.getBoardSideForDie(die),
      (die) => this.getFootprintCells(die)
    );

    if (victims.length > 0) traceBeamSkill(isBeamSkill(meta) ? meta : baseMeta, { source: attacker.instanceId, target: target.instanceId, victims: victims.length });
    let primaryDefeated = false;
    let totalDamage = 0;
    for (const die of victims) {
      const dealt = Math.max(1, Math.floor(damage * this.getCombanityDamageMultiplier(attacker, die) * this.getDiceCardSkillDamageMultiplier(attacker)));
      const beamHit = this.applyDamageWithRevive(die.instanceId, dealt, { source: attacker });
      this.gameState = beamHit.state;
      this.showDamageText(die, beamHit.dealt, '#9ff8ff');
      await this.applyDamageDefeatHooks(attacker, die, beamHit.defeated || beamHit.killed);
      this.addCombatActionDetail(`Beam hit ${this.getCombatDieName(die)} for ${this.formatDamageFeedback(beamHit)}`);
      totalDamage += beamHit.dealt;
      if (die.instanceId === target.instanceId) primaryDefeated = beamHit.defeated;
    }

    this.gameState = {
      ...this.gameState,
      dice: this.gameState.dice.map((die) => {
        if (die.instanceId !== attacker.instanceId) return die;
        return {
          ...die,
          attacksRemaining: 0,
          hasFinishedAttacking: true
        };
      })
    };
    this.animateTranscendenceBeam(attacker, target, pattern);
    return { damage: totalDamage, targetDestroyed: primaryDefeated };
  }

private findTranscendenceBeamTarget(attacker: DiceInstanceState, preferredTarget?: DiceInstanceState): TranscendenceBeamLine | undefined {
    const definition = this.getConditionedDefinitionForInstance(attacker);
    const baseDefinition = this.getBaseDefinitionForInstance(attacker) ?? definition;
    if (!definition || !baseDefinition) return undefined;
    const triggerMeta = getRuntimeSkillMeta(baseDefinition);
    const activeMeta = getRuntimeSkillMeta(definition);
    if (!isBeamSkill(triggerMeta) && !isBeamSkill(activeMeta)) return undefined;
    if (!attacker.gridPosition || attacker.attacksRemaining <= 0) return undefined;

    const mode = activeMeta.targetingMode ?? definition.targetingMode ?? 'Nearest';
    return selectBeamTargetLine(
      this.gameState,
      attacker,
      preferredTarget,
      mode,
      (die) => this.getBoardSideForDie(die),
      (from, to) => this.getAttackDistance(from, to)
    );
  }
}