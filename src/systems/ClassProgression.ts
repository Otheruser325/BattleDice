import type { DiceDefinition, DicePoolDefinition, DiceSkillClassBenefits, DiceSkillDefinition, DiceSkillModifier, DiceTalentDefinition, DiceTransformStats } from '../types/game';
import { mergeSkillsByIndex } from './combat/skills/SkillOverlay';
import { formatCompact, formatPercent as formatPercentValue } from '../utils/FormatManager';

export function getTransformStats(definition: DiceDefinition, transformIndex = 0): DiceTransformStats | undefined {
  return definition.transformStats?.[transformIndex];
}

export function getTransformRecoveryRate(definition: DiceDefinition, transformIndex = 0): number | undefined {
  const rate = getTransformStats(definition, transformIndex)?.recoveryRate;
  return typeof rate === 'number' && Number.isFinite(rate) ? Math.max(0, Math.min(1, rate)) : undefined;
}

export function resolveStatMultiplier(multiplier: number | undefined): number {
  return typeof multiplier === 'number' && Number.isFinite(multiplier) ? multiplier : 1;
}

export function resolveStatValue(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function scaleStatValue(base: number | undefined, fallback: number, multiplier: number | undefined): number {
  return Math.max(1, Math.round(resolveStatValue(base, resolveStatValue(fallback, 1)) * resolveStatMultiplier(multiplier)));
}

export function applyStatModifiers(base: number | undefined, fallback: number, delta: number | undefined, multiplier: number | undefined): number {
  const resolvedBase = resolveStatValue(base, resolveStatValue(fallback, 1));
  const resolvedDelta = typeof delta === 'number' && Number.isFinite(delta) ? delta : 0;
  return Math.max(1, Math.round((resolvedBase + resolvedDelta) * resolveStatMultiplier(multiplier)));
}

export const MAX_CLASS_LEVEL = 15;
export const CLASS_UP_STAT_MULTIPLIER = 1.1;
export const BOSS_CLASS_STAT_MULTIPLIER = 1.2;

export const DAMAGE_SCALING_KEYS = [
  'splashDamage',
  'heatwaveDamage',
  'chainDamage',
  'poisonDamage',
  'skillDamage',
  'skillHealing',
  'meteorDamage',
  'nuclearDamage',
  'beamDamage',
  'pierceBehindDamage',
  'hammerDamage',
  'bossDamage',
  'revengeDamage',
  'shield',
  'damageRange'
] as const satisfies ReadonlyArray<keyof DiceSkillModifier>;

const DAMAGE_SCALING_KEY_SET = new Set<string>(DAMAGE_SCALING_KEYS);

type NumericSkillModifierKey = {
  [K in keyof DiceSkillModifier]-?: NonNullable<DiceSkillModifier[K]> extends number ? K : never;
}[keyof DiceSkillModifier];

type ClassBenefitPreviewKey = NumericSkillModifierKey | 'manaNeeded';
type ClassBenefitPreview = { label: string; suffix?: string; unit?: 'turn'; percent?: boolean; invertPercent?: boolean };

const flat = (label: string, suffix?: string): ClassBenefitPreview => ({ label, suffix });
const percent = (label: string, suffix?: string): ClassBenefitPreview => ({ label, suffix, percent: true });
const percentDropOff = (label: string): ClassBenefitPreview => ({ label, percent: true, invertPercent: true });
const turns = (label: string): ClassBenefitPreview => ({ label, unit: 'turn' });
const multiplier = (label: string): ClassBenefitPreview => ({ label, suffix: '×' });

const CLASS_BENEFIT_PREVIEWS = {
  attackDelta: flat('Attack'),
  healthDelta: flat('Health'),
  attackMultiplier: multiplier('Attack multiplier'),
  allyExtraAttacks: flat('Ally attacks'),
  allyExtraAttacksRadius: flat('Ally attack radius'),
  foeExtraAttacks: flat('Foe attacks'),
  grantAttacksToAlly: flat('Granted ally attacks'),
  grantAttacksToAllyRadius: flat('Granted ally attack radius'),
  grantAttacksToFoe: flat('Granted foe attacks'),
  attackCount: flat('Attack count'),
  attackCountIncrease: flat('Attack count buff'),
  projectileCount: flat('Projectile count'),
  projectileCountIncrease: flat('Projectile count buff'),
  scopeMarkCount: flat('Scope marks'),
  scopeChance: percent('Scope chance'),
  scopeDamage: flat('Scope damage'),
  scopeDamageMult: multiplier('Scope damage multiplier'),
  scopeDamageIncreasePerStack: percent('Scope damage', ' / stack'),
  maxScopeStacks: flat('Max scope stacks'),
  unlockAtClass: flat('Unlock class threshold'),
  statusDuration: turns('Status duration'),
  skillDuration: turns('Skill duration'),
  maxStacks: flat('Max status stacks'),
  splashDamage: flat('Splash damage'),
  splashDamageRate: percent('Splash damage rate'),
  heatwaveRadius: flat('Heatwave radius'),
  heatwaveDamage: flat('Heatwave damage'),
  heatwaveDamageRate: percent('Heatwave damage rate'),
  chainDamage: flat('Chain damage'),
  chainDamageRate: percent('Chain damage rate'),
  chainRange: flat('Chain range'),
  chainTargets: flat('Chain targets'),
  poisonDamage: flat('Poison damage'),
  poisonDamageRate: percent('Poison damage'),
  ignitionRate: percent('Ignition'),
  skillDamage: flat('Skill damage'),
  skillDamageRate: percent('Skill damage'),
  skillHealing: flat('Skill healing'),
  rapidFireCount: flat('Rapid fire shots'),
  rapidFireIncrease: flat('Rapid fire shots buff'),
  meteorDamage: flat('Meteor damage'),
  meteorPoolDuration: turns('Meteor pool duration'),
  beamDamage: flat('Beam damage'),
  pierceBehindRange: flat('Pierce range'),
  pierceBehindDamage: flat('Pierce damage'),
  hammerDamage: flat('Hammer damage'),
  hammerRadius: flat('Hammer radius'),
  maxSkillRetriggers: flat('Max skill retriggers'),
  reviveChance: percent('Revive chance'),
  reviveChanceRate: percent('Revive chance'),
  maxRevives: flat('Max revives'),
  reviveHealth: percent('Revive health'),
  reviveAttack: percent('Revive attack'),
  targetMaxHpBonusRate: percent('Max HP damage'),
  targetCurrentHpBonusRate: percent('Current HP damage'),
  lowHpThresholdRate: percent('Low HP threshold'),
  lowHpDamageBonusRate: percent('Low HP damage'),
  berserkThresholdRate: percent('Berserk threshold'),
  berserkDamageMultiplier: multiplier('Berserk damage multiplier'),
  pipMatchAllyAttackDelta: flat('Ally pip attack'),
  pipMatchFoeAttackDelta: flat('Foe pip attack'),
  distanceDamageBonusPerTile: flat('Distance damage', ' / tile'),
  distanceDamageBonusRatePerTile: percent('Distance damage', ' / tile'),
  bonusDamagePerStatus: percent('Status damage', ' / stack'),
  holySwordChance: percent('Holy Sword chance'),
  holySwordProportionalAmount: percent('Holy Sword HP damage'),
  reverseLimit: flat('Reverse limit'),
  reverseCooldown: turns('Reverse cooldown'),
  maxSouls: flat('Max souls'),
  soulBoostPercent: percent('Soul health/damage boost'),
  transformSoulCount: flat('Transform soul count'),
  transformPipCount: flat('Transform pip count'),
  bossDamage: flat('Boss damage'),
  bossDamageRate: multiplier('Boss damage'),
  meteorCount: flat('Meteor count'),
  summonCount: flat('Summon count'),
  combatStartTurnActivation: turns('Combat-start activation'),
  combatEndTurnActivation: turns('Combat-end activation'),
  bubbleCount: flat('Bubble count'),
  maxBubbleStacks: flat('Max bubble stacks'),
  bubbleCriticalChanceIncrease: percent('Bubble critical chance'),
  bubbleCriticalDamageIncrease: percent('Bubble critical damage'),
  shield: flat('Shield gain'),
  armorReduction: percent('Fracture armor reduction'),
  tauntRange: flat('Taunt range'),
  lockRange: flat('Lock range'),
  lockDuration: turns('Lock duration'),
  gridLockDuration: turns('Grid lock duration'),
  numLocks: flat('Lock targets'),
  teleportRange: flat('Teleport range'),
  teleportSkillFireIndex: flat('Teleport fire index'),
  numAttacksBoosted: flat('Boosted attack count'),
  numAttacksDamageMult: multiplier('Boosted attack multiplier'),
  manaGain: flat('Mana gain'),
  allyManaGain: flat('Ally mana gain'),
  manaGainRadius: flat('Mana radius'),
  foeManaGain: flat('Foe mana gain'),
  manaSteal: flat('Mana steal'),
  growthDelta: flat('Growth count'),
  growthChance: percent('Growth chance'),
  cardOrbitCount: flat('Orbital card count'),
  cardOrbitDamageRate: percent('Orbital card damage'),
  plaguedDieHealth: percent('Zombie spawn HP'),
  plaguedDieAttack: percent('Zombie spawn ATK'),
  nuclearDamage: flat('Nuclear damage'),
  nuclearPoolLifespan: turns('Nuclear pool lifespan'),
  skillRangeThreshold: flat('Range threshold'),
  ricochetCount: flat('Ricochet count'),
  ricochetRange: flat('Ricochet range'),
  ricochetDropOff: percentDropOff('Ricochet drop-off'),
  criticalChanceIncrease: percent('Critical chance'),
  criticalDamageIncrease: percent('Critical damage'),
  damageRatePerKill: percent('Damage per kill'),
  avoidAttackChance: percent('Avoid chance'),
  missingHealRate: percent('Missing HP heal'),
  revengeThresholdRate: percent('Revenge threshold'),
  revengeHits: flat('Revenge hits'),
  revengeDamage: flat('Revenge damage'),
  revengeRange: flat('Revenge range'),
  oddPipSiphonRate: percent('Odd pip siphon'),
  evenPipSiphonRate: percent('Even pip siphon'),
  evenPipDamageRate: percent('Even pip damage'),
  oddPipDamageRate: percent('Odd pip damage'),
  slowDuration: turns('Slow duration'),
  poisonDuration: turns('Poison duration'),
  fractureDuration: turns('Fracture duration'),
  tauntDuration: turns('Taunt duration'),
  stunDuration: turns('Stun duration'),
  hibernationDuration: turns('Hibernation duration'),
  berserkDuration: turns('Berserk duration'),
  accelerationDuration: turns('Acceleration duration'),
  dilationDuration: turns('Dilation duration'),
  disorientationDuration: turns('Disorientation duration'),
  ignitionDuration: turns('Ignition duration'),
  manaNeeded: flat('Mana cost')
} satisfies Record<ClassBenefitPreviewKey, ClassBenefitPreview>;

const PERCENT_MODIFIER_KEYS = new Set(
  Object.entries(CLASS_BENEFIT_PREVIEWS)
    .filter(([, preview]) => preview.percent)
    .map(([key]) => key)
);

const DESCRIPTION_PLACEHOLDER_PATTERN = /\{([^{}]+)\}/g;

export interface SkillDescriptionContext {
  diceDefinitions?: Record<string, DiceDefinition>;
  poolDefinitions?: Record<string, DicePoolDefinition>;
  classLevel?: number;
  isBoss?: boolean;
}

function formatPercent(rate: number): string {
  return formatPercentValue(rate, 2);
}

function formatValue(value: number): string {
  return formatCompact(value);
}

function scaleFlatDamage(value: number | null | undefined, multiplier: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.round(value * multiplier)) : undefined;
}

function scaleDamageRange(range: [number, number] | null | undefined, multiplier: number): [number, number] | undefined {
  if (!Array.isArray(range)) return undefined;
  const [min, max] = range;
  if (typeof min !== 'number' || !Number.isFinite(min) || typeof max !== 'number' || !Number.isFinite(max)) return undefined;
  return [
    Math.max(1, Math.round(min * multiplier)),
    Math.max(1, Math.round(max * multiplier))
  ];
}

function scaleDisplayDamage(value: number | null | undefined, multiplier: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.round(value * Math.max(1, multiplier))) : undefined;
}

function omitNullishModifiers(modifiers: DiceSkillModifier): DiceSkillModifier {
  return Object.fromEntries(
    Object.entries(modifiers).filter(([, value]) => value !== undefined && value !== null)
  ) as DiceSkillModifier;
}

function getModifier(skill: DiceSkillDefinition | undefined): DiceSkillModifier {
  return (skill?.modifiers ?? {}) as DiceSkillModifier;
}

function getCombinedModifiers(definition: DiceDefinition): DiceSkillModifier {
  return getDefinitionSkills(definition).reduce((acc, skill) => (
    skill && typeof skill === 'object'
      ? { ...acc, ...(skill.modifiers ?? {}) }
      : acc
  ), {} as DiceSkillModifier);
}

export function getClassBenefitValue(series: number[] | undefined, classLevel: number): number | undefined {
  if (!Array.isArray(series) || series.length === 0) return undefined;
  const boundedClassLevel = Number.isFinite(classLevel)
    ? Math.max(1, Math.min(MAX_CLASS_LEVEL, Math.floor(classLevel)))
    : 1;
  const index = Math.min(series.length - 1, boundedClassLevel - 1);
  const value = series[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// Mana costs are authored on the skill root rather than in modifiers, so a class benefit that
// changes manaNeeded has to be applied to the skill itself during scaling.
function getClassAdjustedManaNeeded(skill: DiceSkillDefinition, classLevel: number): number | undefined {
  const base = skill.manaNeeded;
  if (typeof base !== 'number' || !Number.isFinite(base)) return undefined;
  const benefit = getClassBenefitValue(skill.classBenefits?.manaNeeded, classLevel);
  if (benefit === undefined || benefit === 0) return base;
  return Math.max(1, Math.round(base + benefit));
}

function applyClassBenefits(skill: DiceSkillDefinition, classLevel: number, modifiers: DiceSkillModifier): DiceSkillModifier {
  if (!skill.classBenefits) return modifiers;
  const writable = modifiers as Record<string, unknown>;
  Object.entries(skill.classBenefits).forEach(([key, series]) => {
    if (DAMAGE_SCALING_KEY_SET.has(key) || key === 'manaNeeded') return;
    const benefit = getClassBenefitValue(series, classLevel);
    if (benefit === undefined) return;
    const current = writable[key];
    if (typeof current !== 'number' || !Number.isFinite(current)) return;
    writable[key] = current + benefit;
  });
  return modifiers;
}

function scaleSkillDamageModifiers(source: DiceSkillModifier, multiplier: number): DiceSkillModifier {
  const modifiers: DiceSkillModifier = { ...source };
  DAMAGE_SCALING_KEYS.forEach((key) => {
    if (key === 'damageRange') return;
    const scaled = scaleFlatDamage(source[key] as number | undefined, multiplier);
    if (scaled !== undefined) {
      (modifiers as Record<string, unknown>)[key] = scaled;
    }
  });
  if (source.damageRange) {
    const range = scaleDamageRange(source.damageRange, multiplier);
    if (range) modifiers.damageRange = range;
  }
  return modifiers;
}

function formatModifierValue(key: string, value: unknown, skillDamageMultiplier: number): string {
  if (Array.isArray(value)) {
    if (key === 'damageRange' && value.length >= 2) {
      const min = scaleDisplayDamage(value[0] as number, skillDamageMultiplier);
      const max = scaleDisplayDamage(value[1] as number, skillDamageMultiplier);
      if (min !== undefined && max !== undefined) return `${formatValue(min)}–${formatValue(max)}`;
    }
    return value.map((entry) => (
      typeof entry === 'number' ? formatValue(entry) : String(entry)
    )).join('x');
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value);
  if (DAMAGE_SCALING_KEY_SET.has(key)) {
    return formatValue(scaleDisplayDamage(value, skillDamageMultiplier) ?? value);
  }
  if (PERCENT_MODIFIER_KEYS.has(key)) {
    const preview = CLASS_BENEFIT_PREVIEWS[key as ClassBenefitPreviewKey];
    return formatPercent(preview?.invertPercent ? 1 - value : value);
  }
  return formatValue(value);
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  return (trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ? trimmed.slice(1, -1)
    : trimmed;
}

function getPathValue(value: unknown, path: string): unknown {
  let current = value;
  for (const segment of path.split('.').filter(Boolean)) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current) && /^\d+$/.test(segment)) {
      current = current[Number(segment)];
      continue;
    }
    if (typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function getDefinitionSkills(definition: DiceDefinition): ReadonlyArray<DiceSkillDefinition | null | undefined> {
  return Array.isArray(definition.skills) ? definition.skills : [];
}

function findModifierValue(
  key: string,
  definition: DiceDefinition,
  modifiers: DiceSkillModifier
): unknown {
  const direct = (modifiers as Record<string, unknown>)[key];
  if (direct !== undefined) return direct;
  for (const skill of getDefinitionSkills(definition)) {
    if (!skill || typeof skill !== 'object') continue;
    const modifierValue = skill.modifiers?.[key];
    if (modifierValue !== undefined) return modifierValue;
    const rootValue = (skill as unknown as Record<string, unknown>)[key];
    if (rootValue !== undefined) return rootValue;
  }
  return undefined;
}

function getIndexedModifierValue(skill: DiceSkillDefinition, path: string): unknown {
  const source = skill as unknown as Record<string, unknown>;
  if (path.startsWith('modifiers.')) {
    return getPathValue(source.modifiers, path.slice('modifiers.'.length));
  }
  const direct = getPathValue(source, path);
  if (direct !== undefined) return direct;
  return getPathValue(source.modifiers, path);
}

function resolveCatalogToken(
  token: string,
  definition: DiceDefinition,
  modifiers: DiceSkillModifier
): string {
  const key = stripQuotes(token);
  const modifierValue = (modifiers as Record<string, unknown>)[key];
  if (typeof modifierValue === 'string' && modifierValue.trim()) return modifierValue;
  const rootValue = (definition as unknown as Record<string, unknown>)[key];
  if (typeof rootValue === 'string' && rootValue.trim()) return rootValue;
  return key;
}

function resolveDescriptionPlaceholder(
  expression: string,
  definition: DiceDefinition,
  modifiers: DiceSkillModifier,
  skillDamageMultiplier: number,
  context?: SkillDescriptionContext
): string | undefined {
  const value = expression.trim();
  if (!value) return undefined;

  const indexedModifier = value.match(/^modifiers\s*\.?\s*\[\s*([^\]]+)\s*\]\s*\.(.+)$/);
  if (indexedModifier && /^\d+$/.test(stripQuotes(indexedModifier[1]))) {
    const source = getDefinitionSkills(definition)[Number(stripQuotes(indexedModifier[1]))];
    if (!source) return undefined;
    const path = indexedModifier[2].trim();
    const modifierValue = getIndexedModifierValue(source, path);
    return modifierValue === undefined || modifierValue === null
      ? undefined
      : typeof modifierValue === 'string'
        ? modifierValue
        : formatModifierValue(path.split('.').pop() ?? path, modifierValue, skillDamageMultiplier);
  }

  const modifierBracket = value.match(/^modifiers\s*\.?\s*\[\s*([^\]]+)\s*\]$/);
  const modifierPath = value.match(/^modifiers\.([A-Za-z_][A-Za-z0-9_]*)$/);
  if (modifierBracket || modifierPath) {
    const key = stripQuotes(modifierBracket?.[1] ?? modifierPath?.[1] ?? '');
    const modifierValue = findModifierValue(key, definition, modifiers);
    return modifierValue === undefined || modifierValue === null
      ? undefined
      : formatModifierValue(key, modifierValue, skillDamageMultiplier);
  }

  const catalog = value.match(/^(diceDefinitions|poolDefinitions)\s*\[\s*([^\]]+)\s*\]\s*(?:\.(.+))?$/);
  if (catalog) {
    const scope = catalog[1] as 'diceDefinitions' | 'poolDefinitions';
    const key = resolveCatalogToken(catalog[2], definition, modifiers);
    const path = catalog[3] ?? 'title';
    const source = scope === 'diceDefinitions' ? context?.diceDefinitions?.[key] : context?.poolDefinitions?.[key];
    let catalogValue = getPathValue(source, path);
    if (catalogValue === undefined || catalogValue === null) return undefined;
    if (scope === 'poolDefinitions' && path === 'damage' && typeof catalogValue === 'number') {
      const poolDamage = resolvePoolDamage(catalogValue, context?.classLevel ?? 1, context?.isBoss ?? definition.isBoss === true);
      catalogValue = Math.max(1, Math.floor(poolDamage * Math.max(1, skillDamageMultiplier)));
    }
    return typeof catalogValue === 'string'
      ? catalogValue
      : formatModifierValue(path.split('.').pop() ?? path, catalogValue, skillDamageMultiplier);
  }

  const rootValue = getPathValue(definition, value);
  if (rootValue !== undefined && rootValue !== null) {
    return typeof rootValue === 'string'
      ? rootValue
      : formatModifierValue(value.split('.').pop() ?? value, rootValue, skillDamageMultiplier);
  }
  const modifierValue = findModifierValue(value, definition, modifiers);
  return modifierValue === undefined || modifierValue === null
    ? undefined
    : formatModifierValue(value, modifierValue, skillDamageMultiplier);
}

function renderSkillDescription(
  description: string,
  definition: DiceDefinition,
  modifiers: DiceSkillModifier,
  skillDamageMultiplier: number,
  context?: SkillDescriptionContext
): string {
  if (!description.includes('{')) return description;
  return description.replace(DESCRIPTION_PLACEHOLDER_PATTERN, (match, expression: string) => (
    resolveDescriptionPlaceholder(expression, definition, modifiers, skillDamageMultiplier, context) ?? match
  ));
}

export function getClassScaledSkillDescription(
  definition: DiceDefinition,
  skill?: DiceSkillDefinition,
  skillDamageMultiplier = 1,
  sourceModifiers?: DiceSkillModifier,
  context?: SkillDescriptionContext
): string {
  const resolvedSkill = skill ?? getDefinitionSkills(definition)[0] ?? undefined;
  const description = resolvedSkill?.description ?? '';
  if (resolvedSkill?.descriptionLocked === true && !description.includes('{')) return description;
  const modifiers = {
    ...(sourceModifiers ?? {}),
    ...getModifier(resolvedSkill)
  } as DiceSkillModifier;
  return renderSkillDescription(description, definition, modifiers, skillDamageMultiplier, context);
}

export function getClassScaledTalentDescription(
  definition: DiceDefinition,
  talent: DiceTalentDefinition,
  skillDamageMultiplier = 1,
  context?: SkillDescriptionContext
): string {
  const description = talent.description ?? '';
  if (!description.includes('{')) return description;
  const modifiers = { ...(talent.modifiers ?? {}) } as DiceSkillModifier;
  return renderSkillDescription(description, definition, modifiers, skillDamageMultiplier, context);
}

export function applyTransformStats(definition: DiceDefinition, transformIndex = 0): DiceDefinition {
  const stats = getTransformStats(definition, transformIndex);
  if (!stats) return definition;
  if (definition.transformIndex !== undefined) return definition;
  const mergedSkills = mergeSkillsByIndex(definition.skills, stats.skills);
  const transformedDefinition: DiceDefinition = {
    ...definition,
    title: stats.title ?? definition.title,
    attack: scaleStatValue(stats.attack, definition.attack, stats.attackMultiplier),
    health: scaleStatValue(stats.health, definition.health, stats.healthMultiplier),
    range: stats.range ?? definition.range,
    footprint: stats.footprint ?? definition.footprint,
    targetingMode: stats.targetingMode ?? definition.targetingMode,
    accent: stats.accent ?? definition.accent,
    rarity: stats.rarity ?? definition.rarity,
    isBoss: stats.isBoss ?? definition.isBoss,
    skills: mergedSkills,
    attackSfx: stats.attackSfx ?? definition.attackSfx,
    transformStats: definition.transformStats,
    transformIndex,
    transformFlags: definition.transformFlags,
    alternateButton: definition.alternateButton,
    baseButton: definition.baseButton
  };
  return transformedDefinition;
}

export interface ClassProgressionOptions {
  uncapped?: boolean;
}

export function applyClassProgression(definition: DiceDefinition, classLevel: number, options: ClassProgressionOptions = {}): DiceDefinition {
  const classUps = Math.max(1, Number.isFinite(classLevel) ? Math.floor(classLevel) : 1);
  const boundedClassLevel = definition.isBoss === true || options.uncapped === true
    ? classUps
    : Math.min(MAX_CLASS_LEVEL, classUps);
  const multiplier = definition.isBoss === true
    ? BOSS_CLASS_STAT_MULTIPLIER ** (boundedClassLevel - 1)
    : CLASS_UP_STAT_MULTIPLIER ** (boundedClassLevel - 1);
  const scaleSkill = (skill: DiceSkillDefinition): DiceSkillDefinition => {
    if (!skill || typeof skill !== 'object') return skill;
    if (!skill.modifiers) return skill;
    const modifiers = scaleSkillDamageModifiers(skill.modifiers, multiplier);
    applyClassBenefits(skill, boundedClassLevel, modifiers);
    const manaNeeded = getClassAdjustedManaNeeded(skill, boundedClassLevel);
    return {
      ...skill,
      modifiers: omitNullishModifiers(modifiers),
      ...(manaNeeded !== undefined ? { manaNeeded } : {})
    };
  };

  const skills = getDefinitionSkills(definition)
    .map((skill) => (skill && typeof skill === 'object' ? scaleSkill(skill) : skill))
    .filter((skill): skill is DiceSkillDefinition => Boolean(skill && typeof skill === 'object'));

  return {
    ...definition,
    attack: scaleStatValue(definition.attack, 1, multiplier),
    health: scaleStatValue(definition.health, 1, multiplier),
    transformStats: definition.transformStats?.map((stats) => {
      if (!stats || typeof stats !== 'object') return stats;
      return {
        ...stats,
        attack: typeof stats.attack === 'number' && Number.isFinite(stats.attack) ? scaleStatValue(stats.attack, 1, multiplier) : undefined,
        health: typeof stats.health === 'number' && Number.isFinite(stats.health) ? scaleStatValue(stats.health, 1, multiplier) : undefined,
        skills: stats.skills?.map((skill) => (
          skill && typeof skill === 'object' ? scaleSkill(skill) : skill
        ))
      };
    }),
    skills
  };
}

export interface ClassProgressionPreview {
  attackDelta: number;
  healthDelta: number;
  skillDeltas: string[];
}

export function getClassMultiplier(classLevel: number): number {
  const boundedClassLevel = Number.isFinite(classLevel)
    ? Math.max(1, Math.min(MAX_CLASS_LEVEL, Math.floor(classLevel)))
    : 1;
  return CLASS_UP_STAT_MULTIPLIER ** (boundedClassLevel - 1);
}

export function getBossClassMultiplier(classLevel: number): number {
  const boundedClassLevel = Number.isFinite(classLevel)
    ? Math.max(1, Math.floor(classLevel))
    : 1;
  return BOSS_CLASS_STAT_MULTIPLIER ** (boundedClassLevel - 1);
}

export function resolvePoolDamage(baseDamage: number | undefined, classLevel: number, isBoss: boolean): number {
  const base = resolveStatValue(baseDamage, 0);
  if (base <= 0) return 0;
  const safeClassLevel = Number.isFinite(classLevel) ? Math.max(1, Math.floor(classLevel)) : 1;
  const multiplier = isBoss ? getBossClassMultiplier(safeClassLevel) : getClassMultiplier(safeClassLevel);
  return Math.max(1, Math.round(base * resolveStatMultiplier(multiplier)));
}

export function getClassProgressionPreview(definition: DiceDefinition, classLevel: number): ClassProgressionPreview {
  const current = applyClassProgression(definition, classLevel);
  const next = applyClassProgression(definition, Math.min(MAX_CLASS_LEVEL, classLevel + 1));
  const currentModifiers = getCombinedModifiers(current);
  const nextModifiers = getCombinedModifiers(next);
  const skillDeltas: string[] = [];

  const pushNumericDelta = (label: string, currentValue: number | undefined, nextValue: number | undefined, suffix = '') => {
    if (currentValue === undefined || nextValue === undefined) return;
    const delta = nextValue - currentValue;
    if (delta > 0) {
      const displayDelta = Number.isInteger(delta) ? formatValue(delta) : formatValue(Number(delta.toFixed(1)));
      skillDeltas.push(`${label} +${displayDelta}${suffix}`);
    }
  };

  DAMAGE_SCALING_KEYS.forEach((key) => {
    if (key === 'damageRange') return;
    const label = CLASS_BENEFIT_PREVIEWS[key as ClassBenefitPreviewKey].label;
    pushNumericDelta(label, currentModifiers[key] as number | undefined, nextModifiers[key] as number | undefined);
  });

  if (currentModifiers.damageRange && nextModifiers.damageRange) {
    const minDelta = nextModifiers.damageRange[0] - currentModifiers.damageRange[0];
    const maxDelta = nextModifiers.damageRange[1] - currentModifiers.damageRange[1];
    if (minDelta > 0 || maxDelta > 0) skillDeltas.push(`Random damage +${formatValue(minDelta)}/+${formatValue(maxDelta)}`);
  }

  const seenBenefits = new Set<string>();
  current.skills.forEach((skill, index) => {
    if (!skill.classBenefits) return;
    const nextSkill = next.skills[index];
    Object.entries(skill.classBenefits).forEach(([key]) => {
      if (seenBenefits.has(key) || DAMAGE_SCALING_KEY_SET.has(key)) return;
      const preview = CLASS_BENEFIT_PREVIEWS[key as ClassBenefitPreviewKey] as ClassBenefitPreview | undefined;
      if (!preview) return;
      seenBenefits.add(key);
      const currentValue = key === 'manaNeeded'
        ? skill.manaNeeded
        : (skill.modifiers as Record<string, unknown> | undefined)?.[key];
      const nextValue = key === 'manaNeeded'
        ? nextSkill?.manaNeeded
        : (nextSkill?.modifiers as Record<string, unknown> | undefined)?.[key];
      if (typeof currentValue !== 'number' || typeof nextValue !== 'number') return;
      const delta = nextValue - currentValue;
      if (delta === 0) return;
      const signedDelta = preview.invertPercent ? -delta : delta;
      const absoluteDelta = Math.abs(signedDelta);
      const displayDelta = PERCENT_MODIFIER_KEYS.has(key)
        ? formatPercent(absoluteDelta)
        : formatValue(Number(absoluteDelta.toFixed(2)));
      const unit = preview.unit ? ` ${absoluteDelta === 1 ? preview.unit : `${preview.unit}s`}` : '';
      skillDeltas.push(`${preview.label} ${signedDelta > 0 ? '+' : '-'}${displayDelta}${preview.suffix ?? ''}${unit}`);
    });
  });

  return {
    attackDelta: next.attack - current.attack,
    healthDelta: next.health - current.health,
    skillDeltas
  };
}
