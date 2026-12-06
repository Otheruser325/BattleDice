export interface HandoffOverlay {
  readonly active: boolean;
  destroy(fromScene?: boolean): void;
}

/** Scene-side operations the handoff needs; keeping them injected makes the lifecycle testable without Phaser. */
export interface BattleHandoffHost {
  now(): number;
  raiseScene(): void;
  createOverlay(): HandoffOverlay;
  schedule(ms: number, callback: () => void): void;
  fadeOverlay(overlay: HandoffOverlay, durationMs: number, onComplete: () => void): void;
  sleepMenu(): void;
  stopArena(): void;
}

export const HANDOFF_MIN_VISIBLE_MS = 250;
export const HANDOFF_FADE_MS = 260;

/** Owns the loading stage and lobby teardown for an Arena → Battle handoff. */
export class BattleHandoff {
  private overlay: HandoffOverlay | null = null;
  private startedAt = 0;
  private active = false;
  private sequence = 0;

  constructor(private readonly host: BattleHandoffHost) {}

  get isActive(): boolean {
    return this.active;
  }

  reset(): void {
    this.sequence += 1;
    this.overlay = null;
    this.startedAt = 0;
    this.active = false;
  }

  begin(): void {
    if (this.active) return;
    this.active = true;
    this.startedAt = this.host.now();
    this.host.raiseScene();
    this.overlay = this.host.createOverlay();
  }

  complete(): void {
    if (!this.active) return;
    this.host.sleepMenu();
    this.host.stopArena();
    this.active = false;
  }

  abort(): void {
    this.active = false;
    this.dismiss();
  }

  dismiss(onDismissed?: () => void): void {
    const overlay = this.overlay;
    if (!overlay) {
      onDismissed?.();
      return;
    }
    const sequence = this.sequence;
    this.overlay = null;
    const remaining = Math.max(0, HANDOFF_MIN_VISIBLE_MS - (this.host.now() - this.startedAt));
    this.host.schedule(remaining, () => {
      if (sequence !== this.sequence || !overlay.active) return;
      this.host.fadeOverlay(overlay, HANDOFF_FADE_MS, () => {
        overlay.destroy(true);
        onDismissed?.();
      });
    });
  }
}