import type Phaser from 'phaser';
import { getDiamonds, setDiamonds } from '../data/dice';
import { readIntegrityChecked, writeIntegrityChecked } from '../utils/SecureStorage';

const PROFILE_KEY = 'player:profile';

export interface PlayerProfile {
  username: string;
  trophies: number;
  nameChangesUsed: number;
  createdAt?: string;
  trophyRoadClaimed?: string[];
  lastTrophyMatchId?: string;
  loginReward?: {
    startDate: string;
    claimedDays: number[];
    lastClaimDate?: string;
    lastClaimAt?: string;
    day7LegendaryTypeId?: string;
    day7LegendaryTitle?: string;
  };
}

const DEFAULT_PROFILE: PlayerProfile = {
  username: '',
  trophies: 0,
  nameChangesUsed: 0
};

export class ProfileStore {
  static get(scene: Phaser.Scene): PlayerProfile {
    const stored = scene.registry.get(PROFILE_KEY) as PlayerProfile | undefined;
    if (stored) return stored;
    const loaded = this.load();
    scene.registry.set(PROFILE_KEY, loaded);
    return loaded;
  }

  static set(scene: Phaser.Scene, next: Partial<PlayerProfile>): PlayerProfile {
    const current = this.get(scene);
    const merged = { ...current, ...next };
    if (!merged.createdAt) merged.createdAt = new Date().toISOString();
    scene.registry.set(PROFILE_KEY, merged);
    writeIntegrityChecked(PROFILE_KEY, merged);
    return merged;
  }

  static canAffordNameChange(scene: Phaser.Scene): boolean {
    const profile = this.get(scene);
    if (profile.nameChangesUsed === 0) return true;
    return getDiamonds(scene) >= 50;
  }

  static applyNameChange(scene: Phaser.Scene, username: string): { ok: boolean; cost: number } {
    const trimmed = username.trim().slice(0, 18);
    if (!trimmed) return { ok: false, cost: 0 };
    const profile = this.get(scene);
    const cost = profile.nameChangesUsed === 0 ? 0 : 50;
    if (cost > 0 && getDiamonds(scene) < cost) return { ok: false, cost };
    if (cost > 0) setDiamonds(scene, getDiamonds(scene) - cost);
    this.set(scene, { username: trimmed, nameChangesUsed: profile.nameChangesUsed + 1 });
    return { ok: true, cost };
  }

  private static load(): PlayerProfile {
    try {
      const parsed = readIntegrityChecked<Partial<PlayerProfile>>(PROFILE_KEY);
      if (!parsed) return { ...DEFAULT_PROFILE };
      return {
        username: typeof parsed.username === 'string' ? parsed.username : '',
        trophies: Math.max(0, Math.floor(Number(parsed.trophies ?? 0) || 0)),
        nameChangesUsed: Math.max(0, Math.floor(Number(parsed.nameChangesUsed ?? 0) || 0)),
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : undefined,
        trophyRoadClaimed: Array.isArray(parsed.trophyRoadClaimed)
          ? parsed.trophyRoadClaimed.filter((id): id is string => typeof id === 'string').slice(0, 100)
          : undefined,
        lastTrophyMatchId: typeof parsed.lastTrophyMatchId === 'string' ? parsed.lastTrophyMatchId : undefined,
        loginReward: parsed.loginReward
      };
    } catch {
      return { ...DEFAULT_PROFILE };
    }
  }
}
