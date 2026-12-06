import { BUILD_ENV } from './BuildEnv';
import { DEBUG_LOGGING_AVAILABLE, ENABLE_DEBUG_LOGS } from './BuildFlags';

type DebugLevel = 'log' | 'warn' | 'error';

interface DebugRecord {
  at: string;
  level: DebugLevel;
  namespace: string;
  message: string;
  details: unknown[];
}

declare global {
  interface Window {
    __battleDiceDebug?: {
      enable: () => void;
      disable: () => void;
      dump: () => DebugRecord[];
      latest: () => DebugRecord | undefined;
    };
  }
}

const MAX_HISTORY = 250;

export class DebugManager {
  private static enabled = DEBUG_LOGGING_AVAILABLE && ENABLE_DEBUG_LOGS;

  private static readonly history: DebugRecord[] = [];
  private static globalHooksInstalled = false;

  static installGlobalHooks() {
    if (typeof window === 'undefined' || !DEBUG_LOGGING_AVAILABLE || this.globalHooksInstalled) {
      return;
    }

    this.globalHooksInstalled = true;

    window.addEventListener('error', (event) => {
      this.error('Window', event.message, event.error);
    });

    window.addEventListener('unhandledrejection', (event) => {
      this.error('Promise', 'Unhandled rejection', event.reason);
    });

    window.__battleDiceDebug = {
      enable: () => this.setEnabled(true),
      disable: () => this.setEnabled(false),
      dump: () => this.snapshot(),
      latest: () => this.history[this.history.length - 1]
    };

    this.log('Debug', 'Global debug hooks installed.', {
      enabled: this.enabled,
      mode: BUILD_ENV.MODE
    });
  }

  static setEnabled(enabled: boolean) {
    const nextEnabled = DEBUG_LOGGING_AVAILABLE && enabled;
    if (this.enabled === nextEnabled) return;
    this.enabled = nextEnabled;
    this.log('Debug', nextEnabled ? 'Debug logging enabled.' : 'Debug logging disabled.');
  }

  static isEnabled(): boolean {
    return this.enabled;
  }

  static scope(namespace: string) {
    return {
      log: (...details: unknown[]) => this.log(namespace, ...details),
      warn: (...details: unknown[]) => this.warn(namespace, ...details),
      error: (...details: unknown[]) => this.error(namespace, ...details),
      event: (message: string, payload?: unknown) => this.log(namespace, message, payload)
    };
  }

  static attachScene(sceneKey: string) {
    return this.scope(`Scene:${sceneKey}`);
  }

  static log(namespace: string, ...details: unknown[]) {
    this.write('log', namespace, details);
  }

  static warn(namespace: string, ...details: unknown[]) {
    this.write('warn', namespace, details);
  }

  static error(namespace: string, ...details: unknown[]) {
    this.write('error', namespace, details);
  }

  static snapshot(): DebugRecord[] {
    return [...this.history];
  }

  private static stringify(value: unknown): string {
    try {
      return JSON.stringify(value ?? '') ?? String(value);
    } catch {
      return String(value);
    }
  }

  private static write(level: DebugLevel, namespace: string, details: unknown[]) {
    if (!DEBUG_LOGGING_AVAILABLE) return;
    const [messageSource, ...rest] = details;
    const record: DebugRecord = {
      at: new Date().toISOString(),
      level,
      namespace,
      message: typeof messageSource === 'string' ? messageSource : this.stringify(messageSource),
      details: typeof messageSource === 'string' ? rest : details
    };

    this.history.push(record);
    if (this.history.length > MAX_HISTORY) {
      this.history.shift();
    }

    if (!this.enabled) {
      return;
    }

    const prefix = `[${record.namespace}]`;
    if (level === 'warn') {
      console.warn(prefix, record.message, ...record.details);
      return;
    }

    if (level === 'error') {
      console.error(prefix, record.message, ...record.details);
      return;
    }

    console.log(prefix, record.message, ...record.details);
  }
}
