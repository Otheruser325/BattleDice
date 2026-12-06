import { skillBoolean, skillNumber } from './Modifiers.js';
import { createSkillModule } from './SkillModule.js';

export const pierceSkill = createSkillModule((modifiers) => {
  const range = skillNumber(modifiers, 'pierceBehindRange');
  return skillBoolean(modifiers, 'hasPierce') && (range === undefined || range > 0);
});
