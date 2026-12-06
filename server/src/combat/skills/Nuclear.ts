import { createFlagSkill } from './SkillModule.js';

export const nuclearSkill = createFlagSkill('hasNuclear');

export function nuclearDimensions(value: unknown): { rows: number; cols: number } {
  if (Array.isArray(value) && value.length >= 1) {
    const rows = typeof value[0] === 'number' && Number.isFinite(value[0]) ? Math.max(1, Math.floor(value[0])) : 3;
    const cols = typeof value[1] === 'number' && Number.isFinite(value[1]) ? Math.max(1, Math.floor(value[1])) : rows;
    return { rows, cols };
  }
  if (typeof value === 'string') {
    const match = value.match(/(\d+)\s*[xX×]\s*(\d+)/);
    if (match) return { rows: Math.max(1, Number(match[1])), cols: Math.max(1, Number(match[2])) };
    const single = Number(value);
    if (Number.isFinite(single)) return { rows: Math.max(1, Math.floor(single)), cols: Math.max(1, Math.floor(single)) };
  }
  return { rows: 3, cols: 3 };
}
