import assert from 'node:assert/strict';
import test from 'node:test';
import { runLocalPvpMatch } from '../scripts/local-pvp-match.mjs';
import { PVP_RANDOM_MODIFIERS } from '../dist/pvp-rules.js';

test('local PvP simulator resolves a complete match without Rivalis', async () => {
  const previousModifiers = [...PVP_RANDOM_MODIFIERS];
  const result = await runLocalPvpMatch({ turns: 2, mode: 'Classic' });
  assert.match(result.matchId, /^m_/);
  assert.ok(result.result === 'victory' || result.result === 'defeat' || result.result === 'draw');
  assert.ok(result.turns >= 1);
  assert.ok(result.record.some((line) => line.startsWith('Turn 1')));
  assert.ok(result.record.some((line) => line.startsWith('Result:')));
  assert.ok(result.events.length > 0);
  assert.equal(result.rules.randomMode, true);
  assert.equal(result.rules.randomModifier, 'Classic');
  assert.deepEqual(PVP_RANDOM_MODIFIERS, previousModifiers);
});

test('local PvP simulator drives Dice Card drafts through the server', async () => {
  const result = await runLocalPvpMatch({ turns: 4, mode: 'DiceCard' });
  assert.ok(result.record.some((line) => line.includes('Dice Card draft')));
  assert.ok(result.record.some((line) => line.includes('picked ')));
});
