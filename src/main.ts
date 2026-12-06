import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { SettingsScene } from './scenes/SettingsScene';
import { ShopScene } from './scenes/ShopScene';
import { DiceScene } from './scenes/DiceScene';
import { BattleScene } from './scenes/BattleScene';
import { ArenaScene } from './scenes/ArenaScene';
import { TrophyScene } from './scenes/TrophyScene';
import { CasinoScene } from './scenes/CasinoScene';
import { AchievementsScene } from './scenes/AchievementsScene';
import { AchievementPopupScene } from './scenes/AchievementPopupScene';
import { DevScene } from './scenes/DevScene';
import { DebugManager } from './utils/DebugManager';
import { ENABLE_DEV_MENU } from './utils/BuildFlags';
import { initializeSecureStorage } from './utils/SecureStorage';

DebugManager.installGlobalHooks();

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: 1280,
  height: 720,
  backgroundColor: '#071018',
  scene: [
    BootScene,
    ShopScene,
    DiceScene,
    BattleScene,
    ArenaScene,
    TrophyScene,
    CasinoScene,
    AchievementsScene,
    ...(ENABLE_DEV_MENU ? [DevScene] : []),
    MenuScene,
    SettingsScene,
    AchievementPopupScene
  ],
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  fps: {
    target: 60,
    forceSetTimeOut: true
  }
};

async function startGame() {
  try {
    await initializeSecureStorage();
  } catch (error) {
    console.error('Secure storage initialization failed.', error);
    const container = document.getElementById('game-container');
    if (container) container.textContent = 'Battle Dice could not initialize secure storage.';
    return;
  }
  new Phaser.Game(config);
}

void startGame();
