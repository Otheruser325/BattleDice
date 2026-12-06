import { BattleScene } from '../../src/scenes/BattleScene';
import { applyTransformStats } from '../../src/systems/ClassProgression';
import { createDungeonCard, createDungeonCardState, pickDungeonCard } from '../../src/systems/dungeon/DungeonCards';
import type { DiceDefinition, DiceInstanceState } from '../../src/types/game';

export interface TransformedDeathPopupHarness {
  textObjects: Array<{ text?: string }>;
  render(): void;
}

export function createTransformedDeathPopupHarness(): TransformedDeathPopupHarness {
  const death: DiceDefinition = {
    typeId: 'Death',
    title: 'Death Dice',
    attack: 24,
    health: 640,
    range: 4,
    rarity: 'Epic',
    accent: '#000000',
    targetingMode: 'Nearest',
    skills: [{ type: 'Active', title: "Reaper's Touch", description: '', manaNeeded: 12, modifiers: { instakill: true } }],
    transformStats: [{
      title: 'Death Dice — Instakill Form',
      healthMultiplier: 2,
      skills: []
    }],
    transformFlags: ['instakillForm']
  };
  const cardState = pickDungeonCard(
    pickDungeonCard(
      pickDungeonCard(
        pickDungeonCard(createDungeonCardState(), createDungeonCard('Dice Range', 'Epic', 'Death')),
        createDungeonCard('Dice Health', 'Common', 'Death')
      ),
      createDungeonCard("Reaper's Grace", 'Rare', 'Death')
    ),
    createDungeonCard('Dice Range', 'Common', 'Death')
  );
  const die: DiceInstanceState = {
    instanceId: 'death',
    typeId: 'Death',
    ownerId: 'player',
    zone: 'board',
    maxHealth: 1920,
    currentHealth: 1920,
    isDestroyed: false,
    hasFinishedAttacking: false,
    attacksRemaining: 1,
    gridPosition: { row: 0, col: 0 }
  };
  const textObjects: Array<{ text?: string }> = [];
  const scene = new BattleScene();
  Object.assign(scene, {
    gameState: { turn: 1, combatPhase: 'idle', reviveCounts: {}, dice: [die] },
    definitions: new Map([['Death', death]]),
    instanceDefinitionOverrides: new Map([['death', applyTransformStats(death, 0)]]),
    instanceClassLevels: new Map([['death', 1]]),
    instanceTalentIndices: new Map([['death', null]]),
    activeChallenge: 'dungeon',
    scale: { width: 1280, height: 720 },
    cache: {
      json: {
        get: (key: string) => {
          if (key === 'dice:flags') return { fetchableTypeIds: ['Death'], exclusiveTypeIds: [] };
          if (key === 'dice:Death') return death;
          return undefined;
        }
      }
    },
    registry: { get: () => undefined },
    areDungeonCardsEnabled: () => true,
    getActiveBuffSummaryForDie: () => [],
    getAttackCountBuffLines: () => [],
    getStatusEffectSummaryForDie: () => [],
    getDungeonDebuffLinesForDie: () => [],
    activeManaByInstance: new Map([['death', new Map([["Reaper's Touch:0", 12]])]]),
    manaByInstance: new Map([['death', 12]]),
    getOffenseMultiplier: () => 1,
    getDiceCardSkillDamageMultiplier: () => 1,
    getBasicAttackDamageBonus: () => 0,
    getDungeonCardAttackMultiplier: () => 1,
    getScopeStacksForDie: () => 0,
    getFootprintForDefinition: () => 1,
    getFootprintForDie: () => 1,
    add: {
      text: (_x: number, _y: number, value: string) => {
        const object = {
          text: value,
          height: 12,
          width: 100,
          setOrigin() { return this; },
          setText(next: string) { this.text = next; return this; },
          setVisible() { return this; }
        };
        textObjects.push(object);
        return object;
      },
      rectangle: () => ({ setStrokeStyle() { return this; } }),
      container: () => ({
        list: [] as unknown[],
        add(children: unknown[]) { this.list.push(...children); return this; },
        setDepth() { return this; },
        setScale() { return this; },
        setAlpha() { return this; },
        destroy() {}
      })
    },
    tweens: { add: () => undefined },
    time: { delayedCall: () => ({ remove() {} }) }
  });
  scene.dungeon.setCardState(cardState);
  scene.dungeon.hydrateRun({ modifier: 'Classic', runActive: true, wave: 5 });
  (scene as unknown as { transforms: { setIndex: (instanceId: string, index: number) => void } }).transforms.setIndex('death', 0);
  return {
    textObjects,
    render: () => (scene as unknown as { showDieInfoPopup: (candidate: DiceInstanceState) => void }).showDieInfoPopup(die)
  };
}