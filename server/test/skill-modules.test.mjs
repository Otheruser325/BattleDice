import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SERVER_SKILL_HOOK_FLAGS,
  SERVER_SKILL_MODULES,
  addScopeStack,
  beamPattern,
  executeScopeShotSequence,
  isActiveBubbleEligible,
  isServerSkillActive,
  nuclearDimensions,
  onBeamLine,
  resolveBubbleShape,
  resolveCardSwarmPlan,
  resolveGrowthDelta,
  resolveHolySwordDamage,
  resolveHolySwordPlan,
  resolveMeteorShape,
  resolveRevengePlan,
  resolveRicochetShape,
  resolveScopeShotDamage,
  resolveSummonShape,
  rollScopeShot,
  selectCardSwarmTarget,
  scopeShotChance
} from '../dist/combat/skills/index.js';
import { resolveScopeVolleyDamage } from '../dist/shared/combatContracts.js';
import { hasUnlockedSkillModule } from '../dist/combat/skills/SkillModule.js';

const samples = {
  hasSplash: { hasSplash: true },
  hasHeatwave: { hasHeatwave: true },
  hasChain: { hasChain: true },
  hasRevive: { hasRevive: true },
  hasMeteor: { hasMeteor: true, meteorCount: 1 },
  hasBeam: { hasBeam: true },
  hasPierce: { hasPierce: true },
  hasHammer: { hasHammer: true },
  hasLock: { hasLock: true },
  hasGrowth: { hasGrowth: true },
  hasPlague: { hasPlague: true },
  hasNuclear: { hasNuclear: true },
  hasRicochet: { hasRicochet: true },
  hasRevenge: { hasRevenge: true, revengeThresholdRate: 0.5 },
  hasBubble: { hasBubble: true },
  hasSummon: { summonType: 'Slime' },
  hasCardOrbit: { hasCardOrbit: true, unleashCardOrbit: true, cardOrbitCount: 3 },
  hasScope: { hasScope: true },
  hasHolySword: { hasHolySword: true }
};

test('server skill modules cover every supported hasSkill hook exactly once', () => {
  assert.deepEqual([...SERVER_SKILL_HOOK_FLAGS].sort(), Object.keys(samples).sort());
  for (const [flag, module] of Object.entries(SERVER_SKILL_MODULES)) {
    assert.equal(module.isActive(undefined), false, `${flag} stays inactive without modifiers`);
    assert.equal(isServerSkillActive(samples[flag], flag), true, `${flag} activates from its own modifier`);
    for (const otherFlag of SERVER_SKILL_HOOK_FLAGS) {
      if (otherFlag === flag) continue;
      assert.equal(isServerSkillActive(samples[otherFlag], flag), false, `${flag} must not activate from ${otherFlag}`);
    }
  }
});

test('server Card Swarm, Scope, and Holy Sword hooks resolve their shapes', () => {
  assert.deepEqual(
    resolveCardSwarmPlan({ hasCardOrbit: true, unleashCardOrbit: true, cardOrbitCount: 3, cardOrbitDamageRate: 1.5 }),
    { hits: 3, damageRate: 1.5 }
  );
  assert.equal(resolveCardSwarmPlan({ hasCardOrbit: true, cardOrbitCount: 3 }), undefined, 'the active unleash is required');
  assert.equal(resolveCardSwarmPlan({ hasCardOrbit: true, unleashCardOrbit: true, cardOrbitCount: 0 }), undefined);
  assert.equal(selectCardSwarmTarget(['left', 'right'], () => 0), 'left');
  assert.equal(selectCardSwarmTarget(['left', 'right'], () => 0.99), 'right');
  assert.equal(selectCardSwarmTarget([], () => 0.5), undefined);

  assert.equal(scopeShotChance({ hasScope: true, scopeChance: 0.35 }), 0.35);
  assert.equal(scopeShotChance({ hasScope: true, scopeChance: 4 }), 1);
  assert.equal(scopeShotChance({}), 0);
  assert.equal(rollScopeShot({ hasScope: true, scopeChance: 0.5 }, () => 0.49), true);
  assert.equal(rollScopeShot({ hasScope: true, scopeChance: 0.5 }, () => 0.5), false);
  assert.equal(rollScopeShot({ hasScope: true, scopeChance: 0 }, () => 0), false);
  assert.equal(addScopeStack(0), 1);
  assert.equal(addScopeStack(2, 3), 3);
  assert.equal(addScopeStack(3, 3), 3);
  assert.equal(addScopeStack(99), 100, 'undefined max stacks are unlimited');
  assert.equal(resolveScopeShotDamage({ basicDamage: 10, modifiers: { hasScope: true }, stacks: 0 }), 100);
  assert.equal(resolveScopeShotDamage({
    basicDamage: 10,
    modifiers: { hasScope: true, scopeDamageMult: 10, scopeDamageIncreasePerStack: 0.5 },
    stacks: 2
  }), 200);
  assert.equal(resolveScopeShotDamage({ basicDamage: 10, modifiers: { hasScope: true, scopeDamage: 25 }, stacks: 9 }), 25);
  assert.equal(resolveScopeShotDamage({ basicDamage: 10, modifiers: {} }), 0);

  assert.equal(resolveHolySwordDamage({
    currentHealth: 1000,
    maxHealth: 1000,
    isBoss: false,
    modifiers: { hasHolySword: true, holySwordProportionalAmount: 0.08 }
  }), 80);
  assert.equal(resolveHolySwordDamage({
    currentHealth: 1000,
    maxHealth: 1000,
    isBoss: true,
    modifiers: { hasHolySword: true, holySwordProportionalAmount: 0.08 }
  }), 20);
  assert.deepEqual(resolveHolySwordPlan(
    { hasHolySword: true, holySwordProportionalAmount: 0.08, healOnAttack: true },
    { currentHealth: 1000, maxHealth: 1000, isBoss: false }
  ), { damage: 80, heal: true });
  assert.equal(resolveHolySwordPlan({}, { currentHealth: 1000, maxHealth: 1000, isBoss: false }), undefined);
});

test('scope volleys own the per-shot multiplier, shot count, and proportional pass', () => {
  assert.deepEqual(
    resolveScopeVolleyDamage({ basicDamage: 7, scopeDamageMult: 1.5, shots: 3 }),
    { damage: 30, proportional: 0 }
  );
  assert.deepEqual(
    resolveScopeVolleyDamage({ basicDamage: 7, scopeDamageMult: 1.5, shots: 3, proportionalDamage: 5 }),
    { damage: 30, proportional: 15 }
  );
  assert.deepEqual(
    resolveScopeVolleyDamage({ basicDamage: 7, scopeDamage: 100, scopeDamageMult: 10, shots: 3 }),
    { damage: 300, proportional: 0 }
  );

  const fired = [];
  const sequence = executeScopeShotSequence({
    firstTarget: 'target',
    projectiles: 3,
    basicDamage: 7,
    proportionalDamage: 5,
    modifiers: { hasScope: true, scopeDamageMult: 1.5 },
    stacks: 0,
    host: {
      fire: (target, damage, proportional) => {
        fired.push({ target, damage, proportional });
        return { dealt: damage, absorbed: 0, critical: false, defeated: false, killed: false };
      }
    }
  });
  assert.deepEqual(fired, [{ target: 'target', damage: 30, proportional: 15 }], 'one locked volley carries both damage components');
  assert.equal(sequence.hits, 3);
  assert.equal(sequence.dealt, 30);
});

test('server skill modules preserve their zero and fallback guards', () => {
  assert.equal(isServerSkillActive({ hasMeteor: true, meteorCount: 0 }, 'hasMeteor'), false);
  assert.equal(isServerSkillActive({ hasPierce: true, pierceBehindRange: 0 }, 'hasPierce'), false);
  assert.equal(isServerSkillActive({ hasRicochet: true, ricochetCount: 0 }, 'hasRicochet'), false);
  assert.equal(resolveMeteorShape({ hasMeteor: true }, 17)?.damage, 17);
  assert.equal(resolveMeteorShape({ hasMeteor: true, meteorCount: 0 }, 17), undefined);
  assert.equal(resolveRicochetShape({ hasRicochet: true, ricochetCount: 0 }), undefined);
  assert.equal(resolveRicochetShape({ hasRicochet: true, healOnAttack: false }, true), undefined);
  assert.deepEqual(
    resolveRicochetShape({ hasRicochet: true, ricochetCount: 1, ricochetRange: 3, ricochetDropOff: 2 }),
    { count: 1, range: 3, dropOff: 1 }
  );
  assert.equal(resolveBubbleShape({ hasBubble: true, bubbleCount: 0 }), undefined);
  assert.equal(resolveBubbleShape({ hasBubble: true, maxBubbleStacks: 0 }), undefined);
  assert.deepEqual(
    resolveBubbleShape({
      hasBubble: true,
      bubbleCount: 2,
      maxBubbleStacks: 3,
      bubbleCriticalChanceIncrease: 0.1,
      bubbleCriticalDamageIncrease: 0.25
    }),
    { count: 2, maxStacks: 3, criticalChanceIncrease: 0.1, criticalDamageIncrease: 0.25, castOnSelf: false, oncePerMatch: false }
  );
  assert.equal(isActiveBubbleEligible({ hasBubble: true, bubbleCount: 0 }), false);
  assert.equal(isActiveBubbleEligible({}), true);
});

test('server revenge and summon shapes live in their skill modules', () => {
  const definition = {
    typeId: 'TestDie',
    title: 'Test Die',
    attack: 13,
    health: 100,
    range: 2,
    targetingMode: 'Nearest',
    rarity: 'Common',
    accent: '#ffffff',
    skills: [{
      type: 'OnDamaged',
      title: 'Revenge',
      description: '',
      modifiers: { hasRevenge: true, revengeThresholdRate: 0.5, revengeHits: 2, revengeDamage: 9 }
    }]
  };
  const plan = resolveRevengePlan(definition, 1, 100, 60, 40);
  assert.deepEqual(plan, { hits: 2, damage: 9, range: 2, mode: 'Nearest' });
  assert.equal(resolveRevengePlan(definition, 1, 100, 60, 60), undefined);
  assert.equal(resolveRevengePlan(definition, 1, 100, 60, 50), undefined);
  assert.equal(resolveRevengePlan({
    ...definition,
    skills: [{ ...definition.skills[0], modifiers: { ...definition.skills[0].modifiers, revengeHits: 0 } }]
  }, 1, 100, 60, 40), undefined);

  assert.deepEqual(resolveSummonShape({ summonType: 'Slime', summonCount: 2 }), {
    type: 'Slime',
    count: 2,
    pattern: undefined,
    allowRoll: false,
    selfTransform: false
  });
  assert.equal(resolveSummonShape({}), undefined);
  assert.equal(resolveGrowthDelta({ hasGrowth: true, growthDelta: 2, growthChance: 1 }, () => 0.5), 2);
  assert.equal(resolveGrowthDelta({ hasGrowth: true, growthDelta: 2, growthChance: 0 }, () => 0.5), -2);
  assert.equal(resolveGrowthDelta({}, () => 0.5), undefined);
});

test('server beam and nuclear helpers retain their geometry', () => {
  const attacker = { gridPosition: { row: 2, col: 0 } };
  const target = { gridPosition: { row: 2, col: 2 } };
  const pattern = beamPattern(attacker, target);
  assert.deepEqual(pattern, { rowStep: -1, colStep: 0 });
  assert.equal(onBeamLine(target.gridPosition, { row: 3, col: 2 }, pattern), true);
  assert.equal(onBeamLine(target.gridPosition, { row: 2, col: 4 }, pattern), false);
  assert.deepEqual(nuclearDimensions('2x4'), { rows: 2, cols: 4 });
  assert.deepEqual(nuclearDimensions(undefined), { rows: 3, cols: 3 });
});

test('hasUnlockedSkillModule only reads unlocked skills', () => {
  const definition = {
    typeId: 'TestDie',
    title: 'Test Die',
    attack: 1,
    health: 1,
    range: 1,
    targetingMode: 'Nearest',
    rarity: 'Common',
    accent: '#ffffff',
    skills: [{
      type: 'Passive',
      title: 'Locked Beam',
      description: '',
      modifiers: { hasBeam: true, unlockAtClass: 3 }
    }]
  };
  assert.equal(hasUnlockedSkillModule(definition, 2, SERVER_SKILL_MODULES.hasBeam), false);
  assert.equal(hasUnlockedSkillModule(definition, 3, SERVER_SKILL_MODULES.hasBeam), true);
});
