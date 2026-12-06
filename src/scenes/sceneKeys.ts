export const SCENE_KEYS = {
  Boot: 'BootScene',
  Shop: 'ShopScene',
  Dice: 'DiceScene',
  Battle: 'BattleScene',
  Arena: 'ArenaScene',
  Trophy: 'TrophyScene',
  Casino: 'CasinoScene',
  Achievements: 'AchievementsScene',
  AchievementPopup: 'AchievementPopupScene',
  Dev: 'DevScene',
  Menu: 'MenuScene',
  Settings: 'SettingsScene'
} as const;

export type SceneKey = (typeof SCENE_KEYS)[keyof typeof SCENE_KEYS];
