const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();
const EMPTY_PAYLOAD = new Uint8Array();
const TERMINAL_CLOSE_CODES = new Set([4001, 4003, 4004]);

export interface RivalisSocketReconnectOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export interface RivalisSocketOptions {
  reconnect?: boolean | RivalisSocketReconnectOptions;
  ticketSource?: 'query' | 'protocol';
  getTicket?: () => string | Promise<string>;
}

export interface RivalisKickedInfo {
  code: number;
  reason: string;
}

type SocketListener = (...args: any[]) => void;

interface ListenerEntry {
  listener: SocketListener;
  once: boolean;
  context?: unknown;
}

function pushVarint(out: number[], value: number): void {
  let remaining = value >>> 0;
  while (remaining >= 0x80) {
    out.push((remaining & 0x7f) | 0x80);
    remaining >>>= 7;
  }
  out.push(remaining);
}

function readVarint(bytes: Uint8Array, offset: number): { value: number; offset: number } {
  let value = 0;
  let shift = 0;
  let cursor = offset;
  while (cursor < bytes.length) {
    const byte = bytes[cursor++]!;
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: value >>> 0, offset: cursor };
    shift += 7;
    if (shift > 35) break;
  }
  throw new Error('Invalid Rivalis frame varint.');
}

/**
 * Encodes the Rivalis envelope without protobufjs. The browser build of
 * @rivalis/browser compiles its serializer with `Function`, which strict CSP
 * configurations reject; this is the same wire format, built by hand.
 */
export function encodeRivalisFrame(topic: string, payload: Uint8Array): Uint8Array {
  const topicBytes = TEXT_ENCODER.encode(topic);
  const out: number[] = [0x0a];
  pushVarint(out, topicBytes.byteLength);
  for (const byte of topicBytes) out.push(byte);
  out.push(0x12);
  pushVarint(out, payload.byteLength);
  for (const byte of payload) out.push(byte);
  return new Uint8Array(out);
}

export function decodeRivalisFrame(data: ArrayBuffer | Uint8Array): { topic: string; payload: Uint8Array } {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let topic = '';
  let payload: Uint8Array = EMPTY_PAYLOAD;
  let offset = 0;
  while (offset < bytes.length) {
    const tag = readVarint(bytes, offset);
    offset = tag.offset;
    const field = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (wireType === 0) {
      offset = readVarint(bytes, offset).offset;
      continue;
    }
    if (wireType === 1) {
      offset += 8;
      continue;
    }
    if (wireType === 5) {
      offset += 4;
      continue;
    }
    if (wireType !== 2) throw new Error('Invalid Rivalis frame field.');
    const length = readVarint(bytes, offset);
    offset = length.offset;
    const end = offset + length.value;
    if (end > bytes.length) throw new Error('Truncated Rivalis frame.');
    const slice = bytes.subarray(offset, end);
    if (field === 1) topic = TEXT_DECODER.decode(slice);
    else if (field === 2) payload = slice.slice();
    offset = end;
  }
  if (!topic) throw new Error('Rivalis frame has no topic.');
  return { topic, payload };
}

function resolveReconnect(
  options: RivalisSocketOptions['reconnect']
): Required<RivalisSocketReconnectOptions> | null {
  if (!options) return null;
  if (options === true) return { maxAttempts: Number.POSITIVE_INFINITY, baseDelayMs: 500, maxDelayMs: 10_000 };
  return {
    maxAttempts: options.maxAttempts ?? Number.POSITIVE_INFINITY,
    baseDelayMs: Math.max(0, options.baseDelayMs ?? 500),
    maxDelayMs: Math.max(0, options.maxDelayMs ?? 10_000)
  };
}

/** Browser WebSocket client for Rivalis rooms, safe under `script-src 'self'`. */
export class RivalisBrowserSocket<TTopics extends string = string> {
  private ws: WebSocket | null = null;
  private readonly reconnectConfig: Required<RivalisSocketReconnectOptions> | null;
  private lastTicket: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private userDisconnected = false;
  private readonly ticketSource: 'query' | 'protocol';
  private readonly getTicket: (() => string | Promise<string>) | null;
  private readonly listeners = new Map<string, ListenerEntry[]>();

  constructor(
    private readonly baseURL: string,
    options: RivalisSocketOptions = {}
  ) {
    this.reconnectConfig = resolveReconnect(options.reconnect);
    this.ticketSource = options.ticketSource ?? 'query';
    this.getTicket = options.getTicket ?? null;
  }

  get connected(): boolean {
    return this.ws !== null;
  }

  connect(ticket = ''): void {
    if (this.connected) return;
    if (this.ticketSource === 'protocol' && ticket.length === 0) {
      throw new Error('A Rivalis ticket is required for the protocol ticket source.');
    }
    this.cancelReconnect();
    this.userDisconnected = false;
    this.reconnectAttempts = 0;
    this.lastTicket = ticket;
    this.openSocket(ticket);
  }

  disconnect(): void {
    this.userDisconnected = true;
    this.cancelReconnect();
    this.lastTicket = null;
    const socket = this.ws;
    if (!socket) return;
    this.ws = null;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    socket.close();
    this.emit('client:disconnect', TEXT_ENCODER.encode('terminated'));
  }

  send(topic: string, payload: Uint8Array | string = EMPTY_PAYLOAD): void {
    const socket = this.ws;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const bytes = typeof payload === 'string' ? TEXT_ENCODER.encode(payload) : payload;
    socket.send(encodeRivalisFrame(topic, bytes));
  }

  on(event: 'client:connect', listener: () => void, context?: unknown): this;
  on(event: 'client:disconnect', listener: (payload: Uint8Array) => void, context?: unknown): this;
  on(event: 'client:kicked', listener: (info: RivalisKickedInfo) => void, context?: unknown): this;
  on(event: 'client:reconnecting', listener: (payload: Uint8Array) => void, context?: unknown): this;
  on(event: 'client:reconnect_failed', listener: () => void, context?: unknown): this;
  on<K extends TTopics>(event: K, listener: (payload: Uint8Array, topic: K) => void, context?: unknown): this;
  on(event: string, listener: SocketListener, context?: unknown): this {
    const entries = this.listeners.get(event) ?? [];
    entries.push({ listener, once: false, context });
    this.listeners.set(event, entries);
    return this;
  }

  once(event: 'client:connect', listener: () => void, context?: unknown): this;
  once(event: 'client:disconnect', listener: (payload: Uint8Array) => void, context?: unknown): this;
  once(event: 'client:kicked', listener: (info: RivalisKickedInfo) => void, context?: unknown): this;
  once(event: 'client:reconnecting', listener: (payload: Uint8Array) => void, context?: unknown): this;
  once(event: 'client:reconnect_failed', listener: () => void, context?: unknown): this;
  once<K extends TTopics>(event: K, listener: (payload: Uint8Array, topic: K) => void, context?: unknown): this;
  once(event: string, listener: SocketListener, context?: unknown): this {
    const entries = this.listeners.get(event) ?? [];
    entries.push({ listener, once: true, context });
    this.listeners.set(event, entries);
    return this;
  }

  off(event: string, listener: SocketListener, context?: unknown): this {
    const entries = this.listeners.get(event);
    if (!entries) return this;
    const next = entries.filter((entry) => entry.listener !== listener || entry.context !== context);
    if (next.length > 0) this.listeners.set(event, next);
    else this.listeners.delete(event);
    return this;
  }

  private emit(event: string, ...args: unknown[]): void {
    const entries = this.listeners.get(event);
    if (!entries || entries.length === 0) return;
    for (const entry of [...entries]) {
      if (entry.once) this.off(event, entry.listener, entry.context);
      entry.listener.apply(entry.context, args);
    }
  }

  private openSocket(ticket: string): void {
    const socket = this.ticketSource === 'protocol'
      ? new WebSocket(this.baseURL, [ticket])
      : (() => {
          const url = new URL(this.baseURL);
          url.searchParams.append('ticket', ticket);
          return new WebSocket(url.toString());
        })();
    socket.binaryType = 'arraybuffer';
    this.ws = socket;
    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.reconnectAttempts = 0;
      this.emit('client:connect');
    };
    socket.onmessage = (message) => {
      if (this.ws !== socket) return;
      try {
        const { topic, payload } = decodeRivalisFrame(message.data);
        this.emit(topic, payload);
      } catch {
        // Ignore malformed frames; the server closes the socket for its own invalid frames.
      }
    };
    socket.onclose = (event) => {
      if (this.ws !== socket) return;
      this.ws = null;
      if (event.code >= 4000 && event.code < 5000) {
        this.emit('client:kicked', { code: event.code, reason: event.reason ?? '' });
      }
      this.emit('client:disconnect', TEXT_ENCODER.encode(event.reason ?? ''));
      if (this.shouldReconnect(event.code)) this.scheduleReconnect();
      else if (this.reconnectExhausted()) this.emit('client:reconnect_failed');
    };
    socket.onerror = () => {};
  }

  private shouldReconnect(code: number): boolean {
    if (this.userDisconnected || !this.reconnectConfig) return false;
    if (TERMINAL_CLOSE_CODES.has(code)) return false;
    if (this.reconnectAttempts >= this.reconnectConfig.maxAttempts) return false;
    return true;
  }

  private reconnectExhausted(): boolean {
    if (this.userDisconnected || !this.reconnectConfig) return false;
    return this.reconnectAttempts > 0 && this.reconnectAttempts >= this.reconnectConfig.maxAttempts;
  }

  private scheduleReconnect(): void {
    if (!this.reconnectConfig || this.reconnectTimer) return;
    const delay = Math.min(
      this.reconnectConfig.maxDelayMs,
      this.reconnectConfig.baseDelayMs * 2 ** Math.min(this.reconnectAttempts, 5)
    ) * (0.5 + Math.random());
    this.reconnectAttempts += 1;
    this.emit('client:reconnecting', TEXT_ENCODER.encode(String(this.reconnectAttempts)));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.performReconnect();
    }, delay);
  }

  private async performReconnect(): Promise<void> {
    if (this.userDisconnected) return;
    let ticket = this.lastTicket;
    if (this.getTicket) {
      try {
        ticket = await this.getTicket();
      } catch {
        this.emit('client:reconnect_failed');
        return;
      }
    }
    if (this.userDisconnected) return;
    if (!ticket) {
      this.emit('client:reconnect_failed');
      return;
    }
    this.lastTicket = ticket;
    this.openSocket(ticket);
  }

  private cancelReconnect(): void {
    if (!this.reconnectTimer) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }
}
