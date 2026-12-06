import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { Room, type Actor } from '@rivalis/core';
import type { ArenaActorData } from './auth.js';
import {
  applyBoard,
  autoPlaceBoard,
  autoPlaceBothBoards,
  createCombatSetup,
  currentWinner,
  getCombatFootprint,
  getPipMap,
  getReversePipMeta,
  resolveCombat,
  rollPips,
  toClientState,
  type CombatSetup
} from './combat/engine.js';
import { buildBoardSubmission, mirrorBoardColumn } from './combat/board-submission.js';
import { diceCatalog } from './combat/catalog.js';
import { buildCombatPresentation } from './combat/presentation.js';
import {
  applyDiceCardToState,
  canOfferDiceCards,
  getDiceCardActiveKeys,
  getDiceCardRarityRoll,
  rollDiceCards,
  type DiceCard
} from './combat/dice-cards.js';
import { isDiceCardGamemode } from './combat/gamemodes/DiceCard.js';
import type { CombatEvent, LoadoutEntry, MatchRules, OwnerId } from './combat/types.js';
import {
  ARENA_ROOM_ID,
  MATCH_PLACEMENT_MS,
  TOPICS,
  encodeJson,
  generateLobbyCode,
  normalizePlayerName,
  normalizeTypeId,
  parseJoinRequest,
  parseReverseSwap,
  parseTurnSync,
  rulesMatch,
  type MatchSetupPayload,
  type ServerEvent,
  type ServerTopic,
  type TurnEvent
} from './protocol.js';
import { FixedWindowLimiter } from './rate-limit.js';
import {
  createRandomPvpLoadout,
  isPvPTypeIdAllowed,
  normalizePvpLoadout,
  normalizePvpRules,
  pickPvpRandomModifier
} from './pvp-rules.js';

type ArenaActor = Actor<ArenaActorData>;

interface Session {
  playerId: string;
  actorId: string;
  clientAddress: string;
  name: string;
  loadout: LoadoutEntry[];
  trophies: number;
  rules: MatchRules | null;
  lobbyCode: string | null;
  matchId: string | null;
  disconnectTimer: NodeJS.Timeout | null;
}

interface MatchPlayer {
  playerId: string;
  actorId: string;
  name: string;
  loadout: LoadoutEntry[];
  trophies: number;
  rules: MatchRules;
}

interface Lobby {
  code: string;
  hostId: string;
  guestId: string | null;
  createdAt: number;
}

interface Match {
  id: string;
  lobbyCode: string | null;
  players: [MatchPlayer, MatchPlayer];
  rules: MatchRules;
  phase: 'placement' | 'combat' | 'complete';
  deadlineAt: number;
  placementStartedAt: number;
  ready: Set<string>;
  setup: CombatSetup;
  seed: string;
  events: CombatEvent[];
  presentationStartState?: CombatSetup['state'];
  presentationTurn?: number;
  record: string[];
  diceCards: Record<OwnerId, DiceCard[]>;
  diceCardPicksUsed: number;
  diceCardOffer: Record<OwnerId, DiceCard[]> | null;
  diceCardPicks: Partial<Record<OwnerId, string>>;
  reverseUses: Map<string, number>;
  reverseLastTurn: Map<string, number>;
  reverseCooldownUntil: Map<string, number>;
  result?: 'victory' | 'defeat' | 'draw';
  resultDelivered: Set<string>;
  resultReplayUntil?: number;
  winnerPlayerId?: string;
  createdAt: number;
  updatedAt: number;
}

interface QueueEntry {
  profile: MatchPlayer;
  queuedAt: number;
}

export interface ArenaRoomOptions {
  maxActors: number;
  maxActorsPerAddress: number;
  maxQueue: number;
  maxLobbies: number;
  maxMatches: number;
  queueTtlMs: number;
  lobbyTtlMs: number;
  matchTtlMs: number;
  reconnectGraceMs: number;
  actionLimit: number;
  actionWindowMs: number;
  lobbyJoinLimit: number;
  lobbyJoinWindowMs: number;
}

const MAX_MATCH_RECORD_LINES = 200;
const RESULT_REPLAY_MS = 10_000;

const LOCAL_OPPONENT_ID = 'local-opponent';
const LOCAL_OPPONENT_ACTOR_ID = 'local-opponent-actor';
const LOCAL_OPPONENT_DEFAULT_NAME = 'Local Sparring Partner';
const LOCAL_OPPONENT_DEFAULT_DELAY_MS = 700;
const LOCAL_OPPONENT_LOADOUT: LoadoutEntry[] = ['Fire', 'Ice', 'Poison', 'Electric', 'Wind'].map((typeId) => ({
  typeId,
  classLevel: 1,
  talentIndex: null
}));
const LOCAL_OPPONENT_RULES: MatchRules = {
  useLevelling: false,
  turnLimit: 10,
  randomMode: false,
  randomizeLoadout: false
};

export interface LocalOpponentOptions {
  name?: string;
  delayMs?: number;
  loadout?: LoadoutEntry[];
}

interface LocalOpponentState {
  playerId: string;
  actorId: string;
  delayMs: number;
  timer: NodeJS.Timeout | null;
}

const DEFAULT_OPTIONS: ArenaRoomOptions = {
  maxActors: 512,
  maxActorsPerAddress: 4,
  maxQueue: 200,
  maxLobbies: 100,
  maxMatches: 100,
  queueTtlMs: 300_000,
  lobbyTtlMs: 900_000,
  matchTtlMs: 1_800_000,
  reconnectGraceMs: 45_000,
  actionLimit: 12,
  actionWindowMs: 60_000,
  lobbyJoinLimit: 8,
  lobbyJoinWindowMs: 60_000
};

export class ArenaRoom extends Room<ArenaActorData> {
  private options: ArenaRoomOptions = DEFAULT_OPTIONS;
  private actionLimiter = new FixedWindowLimiter(
    DEFAULT_OPTIONS.actionLimit,
    DEFAULT_OPTIONS.actionWindowMs
  );
  private lobbyJoinLimiter = new FixedWindowLimiter(
    DEFAULT_OPTIONS.lobbyJoinLimit,
    DEFAULT_OPTIONS.lobbyJoinWindowMs
  );
  private cleanupTimer: NodeJS.Timeout | null = null;
  private readonly connectedActors = new Map<string, ArenaActor>();
  private readonly actorPlayers = new Map<string, string>();
  private readonly actorsByAddress = new Map<string, number>();
  private readonly sessions = new Map<string, Session>();
  private readonly queue: QueueEntry[] = [];
  private readonly lobbies = new Map<string, Lobby>();
  private readonly matches = new Map<string, Match>();
  private readonly localOpponents = new Map<string, LocalOpponentState>();

  configure(options: ArenaRoomOptions): void {
    this.options = options;
    this.maxActors = options.maxActors;
    this.options.maxActorsPerAddress = options.maxActorsPerAddress ?? DEFAULT_OPTIONS.maxActorsPerAddress;
    this.actionLimiter = new FixedWindowLimiter(options.actionLimit, options.actionWindowMs);
    this.lobbyJoinLimiter = new FixedWindowLimiter(options.lobbyJoinLimit, options.lobbyJoinWindowMs);
  }

  /**
   * Adds a server-controlled sparring opponent to matchmaking. It joins through
   * the same room handlers as a client, so every move is still validated and
   * resolved by the authoritative server.
   */
  addLocalOpponent(options: LocalOpponentOptions = {}): string | null {
    if (this.localOpponents.size > 0) return [...this.localOpponents.keys()][0] ?? null;
    const name = normalizePlayerName(options.name ?? LOCAL_OPPONENT_DEFAULT_NAME) ?? LOCAL_OPPONENT_DEFAULT_NAME;
    const loadout = options.loadout && this.loadoutIsValid(options.loadout)
      ? options.loadout
      : LOCAL_OPPONENT_LOADOUT;
    const delayMs = Math.max(0, Math.min(30_000, Math.floor(options.delayMs ?? LOCAL_OPPONENT_DEFAULT_DELAY_MS)));
    try {
      this.handleJoin(LOCAL_OPPONENT_ACTOR_ID, {
        playerId: LOCAL_OPPONENT_ID,
        playerName: name,
        ticketId: `local:${LOCAL_OPPONENT_ID}`,
        clientAddress: 'local-opponent'
      });
    } catch {
      return null;
    }
    const session = this.sessions.get(LOCAL_OPPONENT_ID);
    if (!session) return null;
    this.localOpponents.set(LOCAL_OPPONENT_ID, {
      playerId: LOCAL_OPPONENT_ID,
      actorId: LOCAL_OPPONENT_ACTOR_ID,
      delayMs,
      timer: null
    });
    this.applyJoin(session, { loadout, trophies: 0, rules: LOCAL_OPPONENT_RULES });
    this.enqueueLocalOpponent(session);
    return LOCAL_OPPONENT_ID;
  }

  private enqueueLocalOpponent(session: Session): void {
    if (session.matchId || session.lobbyCode) return;
    if (this.queue.some((entry) => entry.profile.playerId === session.playerId)) return;
    const profile = this.profileFor(session);
    if (!profile) return;
    if (this.tryMatchProfile(profile)) return;
    this.queue.push({ profile, queuedAt: Date.now() });
  }

  private tryMatchProfile(profile: MatchPlayer): boolean {
    const opponentIndex = this.queue.findIndex((entry) => (
      entry.profile.playerId !== profile.playerId
      && rulesMatch(entry.profile.rules, profile.rules)
    ));
    if (opponentIndex === -1) return false;
    const opponent = this.queue.splice(opponentIndex, 1)[0];
    if (opponent && this.startMatch(opponent.profile, profile, null, profile.rules)) return true;
    if (opponent) this.queue.unshift(opponent);
    return false;
  }

  private ensureLocalOpponentsQueued(): void {
    for (const local of this.localOpponents.values()) {
      const session = this.sessions.get(local.playerId);
      if (!session) continue;
      // The local sparring partner has no reconnect UI, so release its
      // completed-match link and put it straight back in the queue.
      this.clearCompletedMatchLink(session);
      this.enqueueLocalOpponent(session);
    }
  }

  private scheduleLocalOpponentTurn(match: Match): void {
    if (match.phase !== 'placement') return;
    for (const local of this.localOpponents.values()) {
      if (!match.players.some((player) => player.playerId === local.playerId)) continue;
      if (local.timer) clearTimeout(local.timer);
      const matchId = match.id;
      const turn = match.setup.state.turn;
      const timer = setTimeout(() => {
        local.timer = null;
        const live = this.matches.get(matchId);
        if (!live || live.phase !== 'placement' || live.setup.state.turn !== turn) return;
        if (live.ready.has(local.playerId)) return;
        const session = this.sessions.get(local.playerId);
        if (!session || session.matchId !== matchId) return;
        const actor = this.connectedActors.get(local.actorId);
        if (!actor) return;
        const payload = this.buildLocalOpponentPayload(live, local);
        if (payload) this.onTurnSync(actor, payload);
      }, local.delayMs);
      timer.unref();
      local.timer = timer;
    }
  }

  private buildLocalOpponentPayload(match: Match, local: LocalOpponentState): Uint8Array | null {
    const playerIndex = match.players.findIndex((player) => player.playerId === local.playerId);
    if (playerIndex === -1) return null;
    const owner: OwnerId = playerIndex === 0 ? 'player' : 'enemy';
    const dice = buildBoardSubmission(
      match.setup.state,
      match.setup.definitions,
      owner,
      match.seed,
      match.setup.state.turn
    );
    if (!dice) return null;
    const diceCardKey = match.diceCardOffer?.[owner]?.[0]?.key;
    return encodeJson({
      turn: match.setup.state.turn,
      requestId: `local-${match.id.slice(2, 14)}-${match.setup.state.turn}-${owner}`,
      ...(diceCardKey ? { diceCardKey } : {}),
      dice
    });
  }

  private isLocalOpponentActor(actor: ArenaActor): boolean {
    const playerId = this.actorPlayers.get(actor.id);
    return playerId ? this.localOpponents.has(playerId) : false;
  }

  protected override onCreate(): void {
    this.bind(TOPICS.matchmakingJoin, this.onMatchmakingJoin, this);
    this.bind(TOPICS.matchmakingCancel, this.onMatchmakingCancel, this);
    this.bind(TOPICS.multiplayerCreate, this.onCreateLobby, this);
    this.bind(TOPICS.multiplayerJoin, this.onJoinLobby, this);
    this.bind(TOPICS.multiplayerLeave, this.onMultiplayerLeave, this);
    this.bind(TOPICS.turnSync, this.onTurnSync, this);
    this.bind(TOPICS.turnReverse, this.onReverseSwap, this);
    this.cleanupTimer = setInterval(() => {
      try {
        this.cleanup();
      } catch (error) {
        // A background timer exception would otherwise take down every live
        // match. Keep the process serving and retry on the next tick.
        console.error('[server] arena cleanup failed.', error);
      }
    }, 1_000);
    this.cleanupTimer.unref();
  }

  protected override onJoin(actor: ArenaActor): void {
    const playerId = actor.data?.playerId;
    if (!playerId) {
      this.kick(actor, 'invalid_session');
      return;
    }

    const existing = this.sessions.get(playerId);
    const address = actor.data?.clientAddress ?? 'unknown';
    const existingAddress = existing?.clientAddress ?? 'unknown';
    const liveActor = Boolean(
      existing && existing.actorId !== actor.id && this.connectedActors.has(existing.actorId)
    );
    if (liveActor && existingAddress !== address) {
      this.kick(actor, 'session_address_mismatch');
      return;
    }
    // A live actor already owns its address slot, so replacing it in place is
    // allowed. A disconnected session has released its slot and must pass the
    // cap again, otherwise a client could reconnect many old sessions from one
    // address and bypass the per-address actor limit.
    const replacesLiveActor = liveActor && existingAddress === address;
    if (!replacesLiveActor && (this.actorsByAddress.get(address) ?? 0) >= this.options.maxActorsPerAddress) {
      this.kick(actor, 'address_limit');
      return;
    }
    this.connectedActors.set(actor.id, actor);
    this.actorPlayers.set(actor.id, playerId);
    if (existing?.actorId !== actor.id) {
      this.actorsByAddress.set(address, (this.actorsByAddress.get(address) ?? 0) + 1);
    }

    if (existing) {
      if (existing.disconnectTimer) clearTimeout(existing.disconnectTimer);
      existing.disconnectTimer = null;
      existing.clientAddress = address;
      const previousActorId = existing.actorId;
      if (previousActorId === actor.id) return;
      existing.actorId = actor.id;
      if (actor.data?.playerName) existing.name = actor.data.playerName;
      const match = existing.matchId ? this.matches.get(existing.matchId) : null;
      if (match) {
        const player = match.players.find((candidate) => candidate.playerId === playerId);
        if (player) {
          player.actorId = actor.id;
          if (actor.data?.playerName) player.name = actor.data.playerName;
        }
      }
      const previousActor = this.connectedActors.get(previousActorId);
      if (previousActor) this.kick(previousActor, 'session_replaced');
      for (const entry of this.queue) {
        if (entry.profile.playerId !== playerId) continue;
        entry.profile.actorId = actor.id;
        if (actor.data?.playerName) entry.profile.name = actor.data.playerName;
      }
      this.sendResume(actor, existing);
      return;
    }

    this.sessions.set(playerId, {
      playerId,
      actorId: actor.id,
      clientAddress: actor.data?.clientAddress ?? 'unknown',
      name: actor.data?.playerName ?? '',
      loadout: [],
      trophies: 0,
      rules: null,
      lobbyCode: null,
      matchId: null,
      disconnectTimer: null
    });
  }

  protected override onLeave(actor: ArenaActor): void {
    // Only actors admitted by onJoin consumed an address slot. Rivalis closes
    // actors that onJoin kicks before they are admitted, and those leaves must
    // not decrement another actor's slot.
    const wasConnected = this.connectedActors.delete(actor.id);
    const playerId = this.actorPlayers.get(actor.id);
    this.actorPlayers.delete(actor.id);
    if (wasConnected) {
      const address = actor.data?.clientAddress ?? 'unknown';
      const addressCount = this.actorsByAddress.get(address) ?? 0;
      if (addressCount <= 1) this.actorsByAddress.delete(address);
      else this.actorsByAddress.set(address, addressCount - 1);
    }
    if (!playerId) return;

    const session = this.sessions.get(playerId);
    if (!session || session.actorId !== actor.id) return;
    this.removeFromQueue(playerId);
    if (session.disconnectTimer) clearTimeout(session.disconnectTimer);
    session.disconnectTimer = setTimeout(
      () => this.expireDisconnectedSession(playerId, actor.id),
      this.options.reconnectGraceMs
    );
    session.disconnectTimer.unref();

    if (session.matchId) {
      const match = this.matches.get(session.matchId);
      if (match && match.phase === 'placement') {
        match.updatedAt = Date.now();
        const reconnectDeadline = Date.now() + this.options.reconnectGraceMs + 5_000;
        const maxDeadline = match.placementStartedAt + MATCH_PLACEMENT_MS + this.options.reconnectGraceMs + 5_000;
        match.deadlineAt = Math.min(Math.max(match.deadlineAt, reconnectDeadline), maxDeadline);
      }
    }
  }

  private expireDisconnectedSession(playerId: string, actorId: string): void {
    const session = this.sessions.get(playerId);
    if (!session || session.actorId !== actorId || !session.disconnectTimer) return;
    session.disconnectTimer = null;

    if (session.matchId) {
      const match = this.matches.get(session.matchId);
      if (match && match.phase === 'complete' && !match.resultDelivered.has(playerId)) {
        session.lobbyCode = null;
        this.removeFromQueue(playerId);
        return;
      }
      if (match) {
        this.endMatch(
          match,
          match.phase === 'complete' ? 'Match closed.' : 'Opponent disconnected.',
          match.phase === 'complete' ? undefined : playerId
        );
      }
    }

    if (session.lobbyCode) {
      const lobby = this.lobbies.get(session.lobbyCode);
      if (lobby) {
        const otherPlayerId = lobby.hostId === playerId ? lobby.guestId : lobby.hostId;
        this.lobbies.delete(lobby.code);
        if (otherPlayerId) {
          const other = this.sessions.get(otherPlayerId);
          if (other) other.lobbyCode = null;
          this.sendStateToPlayer(otherPlayerId, TOPICS.multiplayerState, {
            status: 'disconnected',
            message: 'The lobby closed because the other player disconnected.'
          });
        }
      }
    }

    this.removeFromQueue(playerId);
    this.sessions.delete(playerId);
  }

  protected override onDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    this.cleanupTimer = null;
    for (const session of this.sessions.values()) {
      if (session.disconnectTimer) clearTimeout(session.disconnectTimer);
    }
    for (const local of this.localOpponents.values()) {
      if (local.timer) clearTimeout(local.timer);
    }
    this.localOpponents.clear();
    this.connectedActors.clear();
    this.actorPlayers.clear();
    this.actorsByAddress.clear();
    this.sessions.clear();
    this.queue.length = 0;
    this.lobbies.clear();
    this.matches.clear();
  }

  private onMatchmakingJoin(actor: ArenaActor, payload: Uint8Array): void {
    const session = this.sessionFor(actor);
    if (!session || !this.allowAction(session, TOPICS.matchmakingState)) return;
    const parsed = parseJoinRequest(payload, 'matchmaking');
    if (!parsed.ok) {
      this.sendFailure(actor, TOPICS.matchmakingState, parsed.error);
      return;
    }
    if (this.hasActiveSession(session)) {
      this.sendResume(actor, session);
      return;
    }
    if (!this.loadoutIsValid(parsed.value.loadout)) {
      this.sendFailure(actor, TOPICS.matchmakingState, 'Loadout contains an unknown die.');
      return;
    }

    this.removeFromQueue(session.playerId);
    if (this.queue.length >= this.options.maxQueue) {
      this.sendFailure(actor, TOPICS.matchmakingState, 'Matchmaking is currently full.');
      return;
    }

    this.applyJoin(session, parsed.value);
    const profile = this.profileFor(session);
    if (!profile) {
      this.sendFailure(actor, TOPICS.matchmakingState, 'Invalid player profile.');
      return;
    }

    if (this.tryMatchProfile(profile)) return;

    this.clearCompletedMatchLink(session);
    this.queue.push({ profile, queuedAt: Date.now() });
    this.sendState(actor, TOPICS.matchmakingState, {
      status: 'queued',
      message: 'Waiting in Rivalis matchmaking queue...'
    });
  }

  private onCreateLobby(actor: ArenaActor, payload: Uint8Array): void {
    const session = this.sessionFor(actor);
    if (!session || !this.allowAction(session, TOPICS.multiplayerState)) return;
    const parsed = parseJoinRequest(payload, 'multiplayer', 'create');
    if (!parsed.ok) {
      this.sendFailure(actor, TOPICS.multiplayerState, parsed.error);
      return;
    }
    if (this.hasActiveSession(session)) {
      this.sendResume(actor, session);
      return;
    }
    if (this.lobbies.size >= this.options.maxLobbies) {
      this.sendFailure(actor, TOPICS.multiplayerState, 'Lobby capacity is currently full.');
      return;
    }
    if (!this.loadoutIsValid(parsed.value.loadout)) {
      this.sendFailure(actor, TOPICS.multiplayerState, 'Loadout contains an unknown die.');
      return;
    }

    let code = '';
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candidate = generateLobbyCode();
      if (!this.lobbies.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      this.sendFailure(actor, TOPICS.multiplayerState, 'Unable to allocate a lobby code.');
      return;
    }

    this.clearCompletedMatchLink(session);
    this.removeFromQueue(session.playerId);
    this.applyJoin(session, parsed.value);
    session.lobbyCode = code;
    this.lobbies.set(code, {
      code,
      hostId: session.playerId,
      guestId: null,
      createdAt: Date.now()
    });
    this.sendState(actor, TOPICS.multiplayerState, {
      status: 'lobby',
      lobbyCode: code,
      roomId: ARENA_ROOM_ID,
      message: `Rivalis lobby ${code} created.`
    });
  }

  private onMatchmakingCancel(actor: ArenaActor): void {
    const session = this.sessionFor(actor);
    if (!session) return;
    if (session.matchId !== null || session.lobbyCode !== null) {
      // Cancelling a live match/lobby only resumes it, but it still builds a
      // full setup, so keep that path rate-limited.
      if (!this.allowAction(session, TOPICS.matchmakingState)) return;
      this.sendResume(actor, session);
      return;
    }
    // Leaving a queue entry is cheap and must always succeed. If it were rate
    // limited, the client could clear its pending join and still be matched.
    this.removeFromQueue(session.playerId);
    this.sendState(actor, TOPICS.matchmakingState, {
      status: 'idle',
      message: 'Left the Rivalis matchmaking queue.'
    });
  }

  private onMultiplayerLeave(actor: ArenaActor): void {
    const session = this.sessionFor(actor);
    if (!session) return;

    const match = session.matchId ? this.matches.get(session.matchId) : null;
    if (match && match.phase !== 'complete') {
      const remaining = match.players.find((player) => player.playerId !== session.playerId);
      const result = remaining && match.players[0]?.playerId !== session.playerId ? 'victory' : 'defeat';
      this.setCompletedMatchResult(match, result, remaining?.playerId);
      this.appendRecord(match, [`${session.name || 'Opponent'} forfeited.`]);
      match.resultDelivered.add(session.playerId);
      this.deliverMatchResult(match, 'Your opponent forfeited; the match has ended.', {
        skipPlayerId: session.playerId
      });
    }

    if (session.lobbyCode) {
      const lobby = this.lobbies.get(session.lobbyCode);
      if (lobby) {
        const otherPlayerId = lobby.hostId === session.playerId ? lobby.guestId : lobby.hostId;
        this.lobbies.delete(lobby.code);
        if (otherPlayerId) {
          const other = this.sessions.get(otherPlayerId);
          if (other) other.lobbyCode = null;
          this.sendStateToPlayer(otherPlayerId, TOPICS.multiplayerState, {
            status: 'idle',
            message: 'The lobby closed because the other player left.'
          });
        }
      }
    }

    this.removeFromQueue(session.playerId);
    this.releaseSessionAfterMatch(session.playerId, 'Left the multiplayer session.', true, 'idle');
  }

  private onJoinLobby(actor: ArenaActor, payload: Uint8Array): void {
    const session = this.sessionFor(actor);
    if (!session || !this.allowAction(session, TOPICS.multiplayerState)) return;
    if (!this.lobbyJoinLimiter.take(session.clientAddress)) {
      this.sendFailure(actor, TOPICS.multiplayerState, 'Lobby is unavailable.');
      return;
    }
    const parsed = parseJoinRequest(payload, 'multiplayer', 'join');
    if (!parsed.ok) {
      this.sendFailure(actor, TOPICS.multiplayerState, parsed.ok ? 'Invalid lobby.' : parsed.error);
      return;
    }
    if (this.hasActiveSession(session)) {
      this.sendResume(actor, session);
      return;
    }
    if (!this.loadoutIsValid(parsed.value.loadout)) {
      this.sendFailure(actor, TOPICS.multiplayerState, 'Loadout contains an unknown die.');
      return;
    }

    const code = parsed.value.lobbyCode;
    const lobby = code ? this.lobbies.get(code) : null;
    if (!lobby || lobby.hostId === session.playerId || lobby.guestId) {
      this.sendFailure(actor, TOPICS.multiplayerState, 'Lobby is unavailable.');
      return;
    }
    if (this.activeMatchCount() >= this.options.maxMatches) {
      this.sendFailure(actor, TOPICS.multiplayerState, 'Match capacity is currently full.');
      return;
    }

    this.removeFromQueue(session.playerId);
    this.applyJoin(session, parsed.value);
    const guest = this.profileFor(session);
    const host = this.sessions.get(lobby.hostId);
    const hostProfile = host ? this.profileFor(host) : null;
    if (!host || !this.connectedActors.has(host.actorId)) {
      this.sendFailure(actor, TOPICS.multiplayerState, 'Lobby host is reconnecting.');
      return;
    }
    if (!guest || !hostProfile) {
      this.lobbies.delete(lobby.code);
      this.sendFailure(actor, TOPICS.multiplayerState, 'Lobby is unavailable.');
      return;
    }

    lobby.guestId = session.playerId;
    if (!this.startMatch(hostProfile, guest, lobby.code, hostProfile.rules)) {
      // Keep any completed-result link if the join itself fails.
      lobby.guestId = null;
    }
  }

  private onTurnSync(actor: ArenaActor, payload: Uint8Array): void {
    const session = this.sessionFor(actor);
    if (!session) return;
    if (!this.localOpponents.has(session.playerId) && !this.actionLimiter.take(`${session.playerId}:turn`)) {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        message: 'Too many turn submissions.'
      });
      return;
    }
    const match = session.matchId ? this.matches.get(session.matchId) : null;
    if (!match) {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        message: 'No active match.'
      });
      return;
    }
    const parsed = parseTurnSync(payload);
    if (!parsed.ok) {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        message: parsed.error
      });
      return;
    }
    if (match.phase !== 'placement') {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        requestId: parsed.value.requestId,
        turn: parsed.value.turn,
        message: 'The match is not accepting placements.'
      });
      return;
    }
    if (Date.now() >= match.deadlineAt) {
      this.resolveMatch(match, true, parsed.value.requestId ? { [session.playerId]: parsed.value.requestId } : {});
      return;
    }
    if (match.ready.has(session.playerId)) {
      this.sendTurn(actor, this.buildTurnEvent(match, session.playerId, {
        accepted: true,
        status: 'waiting',
        requestId: parsed.value.requestId,
        message: 'Waiting for the other player.',
        deadlineAt: match.deadlineAt
      }));
      return;
    }
    if (parsed.value.turn !== match.setup.state.turn) {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        requestId: parsed.value.requestId,
        message: 'Turn is out of sequence.'
      });
      return;
    }

    const playerIndex = match.players.findIndex((candidate) => candidate.playerId === session.playerId);
    if (playerIndex === -1) {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        requestId: parsed.value.requestId,
        message: 'Player is not part of this match.'
      });
      return;
    }
    const owner: OwnerId = playerIndex === 0 ? 'player' : 'enemy';
    const diceCardKey = parsed.value.diceCardKey;
    if (diceCardKey !== undefined) {
      const offer = match.diceCardOffer?.[owner] ?? [];
      if (!match.diceCardOffer) {
        this.sendTurn(actor, {
          accepted: false,
          status: 'rejected',
          requestId: parsed.value.requestId,
          message: 'No Dice Card draft is active.'
        });
        return;
      }
      if (!offer.some((card) => card.key === diceCardKey)) {
        this.sendTurn(actor, {
          accepted: false,
          status: 'rejected',
          requestId: parsed.value.requestId,
          message: 'That Dice Card is not in this draft.'
        });
        return;
      }
    }
    const submissions = parsed.value.dice.map((die) => {
      const canonicalDie = match.setup.state.dice.find((candidate) => candidate.instanceId === die.instanceId);
      const canonicalCol = canonicalDie
        ? mirrorBoardColumn(
          owner,
          getCombatFootprint(match.setup.state, match.setup.definitions, canonicalDie),
          die.gridPosition.col
        )
        : die.gridPosition.col;
      return {
        instanceId: die.instanceId,
        typeId: die.typeId,
        row: die.gridPosition.row,
        col: canonicalCol
      };
    });
    const error = applyBoard(match.setup.state, match.setup.definitions, owner, submissions);
    if (error) {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        requestId: parsed.value.requestId,
        message: error
      });
      return;
    }
    if (diceCardKey !== undefined) match.diceCardPicks[owner] = diceCardKey;
    else if (match.diceCardOffer) delete match.diceCardPicks[owner];
    match.ready.add(session.playerId);
    match.updatedAt = Date.now();
    if (match.ready.size === match.players.length) {
      this.resolveMatch(match, false, parsed.value.requestId ? { [session.playerId]: parsed.value.requestId } : {});
      return;
    }

    this.sendTurn(actor, this.buildTurnEvent(match, session.playerId, {
      accepted: true,
      status: 'waiting',
      requestId: parsed.value.requestId,
      message: 'Board locked. Waiting for the other player.',
      deadlineAt: match.deadlineAt
    }));
    const opponent = match.players.find((player) => player.playerId !== session.playerId);
    if (opponent) {
      this.sendTurnToPlayer(opponent.playerId, this.buildTurnEvent(match, opponent.playerId, {
        accepted: true,
        status: 'waiting',
        message: `${session.name} is ready.`,
        deadlineAt: match.deadlineAt
      }));
    }
  }

  private onReverseSwap(actor: ArenaActor, payload: Uint8Array): void {
    const session = this.sessionFor(actor);
    if (!session) return;
    if (!this.actionLimiter.take(`${session.playerId}:reverse`)) {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        message: 'Too many pip swap requests.'
      });
      return;
    }
    const match = session.matchId ? this.matches.get(session.matchId) : null;
    if (!match) {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        message: 'No active match.'
      });
      return;
    }
    const parsed = parseReverseSwap(payload);
    if (!parsed.ok) {
      this.sendTurn(actor, {
        accepted: false,
        status: 'rejected',
        message: parsed.error
      });
      return;
    }
    const requestId = parsed.value.requestId;
    const reject = (message: string) => this.sendTurn(actor, {
      accepted: false,
      status: 'rejected',
      requestId,
      turn: match.setup.state.turn,
      message
    });

    if (match.phase !== 'placement') return reject('The match is not accepting placements.');
    if (Date.now() >= match.deadlineAt) {
      this.resolveMatch(match, true, requestId ? { [session.playerId]: requestId } : {});
      return;
    }
    if (match.ready.has(session.playerId)) return reject('Your board is locked.');
    if (parsed.value.turn !== match.setup.state.turn) return reject('Turn is out of sequence.');
    const playerIndex = match.players.findIndex((candidate) => candidate.playerId === session.playerId);
    if (playerIndex === -1) return reject('Player is not part of this match.');
    const owner: OwnerId = playerIndex === 0 ? 'player' : 'enemy';
    const dice = match.setup.state.dice;
    const source = dice.find((die) => (
      die.instanceId === parsed.value.instanceId
      && die.ownerId === owner
      && !die.isDestroyed
      && (die.zone === 'hand' || die.zone === 'board')
    ));
    const target = dice.find((die) => (
      die.instanceId === parsed.value.targetInstanceId
      && die.ownerId === owner
      && !die.isDestroyed
      && (die.zone === 'hand' || die.zone === 'board')
    ));
    if (!source || !target) return reject('Pip swap dice are not on your side.');
    const meta = getReversePipMeta(match.setup.state, match.setup.definitions, source);
    if (!meta.canReversePips) return reject('That die cannot reverse pips.');

    const currentTurn = match.setup.state.turn;
    const unlimited = meta.reverseLimit === -1;
    let uses = match.reverseUses.get(source.instanceId) ?? 0;
    if (!unlimited) {
      const cooldownUntil = match.reverseCooldownUntil.get(source.instanceId);
      if (cooldownUntil !== undefined && currentTurn < cooldownUntil) {
        return reject('That die is recovering and cannot reverse pips this turn.');
      }
      if (cooldownUntil !== undefined) {
        match.reverseCooldownUntil.delete(source.instanceId);
        match.reverseUses.delete(source.instanceId);
        uses = 0;
      }
      if (match.reverseLastTurn.get(source.instanceId) === currentTurn) {
        return reject('That die can only reverse pips once per turn.');
      }
      if (meta.reverseLimit !== undefined && uses >= meta.reverseLimit) {
        return reject('That die has exhausted its reverse exchanges.');
      }
    }
    if (source.pips === target.pips) return reject('Both dice already have the same pip count.');

    const sourcePips = source.pips;
    const targetPips = target.pips;
    source.pips = targetPips;
    target.pips = sourcePips;
    if (!unlimited) {
      match.reverseLastTurn.set(source.instanceId, currentTurn);
      const nextUses = uses + 1;
      if (meta.reverseLimit !== undefined) {
        match.reverseUses.set(source.instanceId, nextUses);
        if (nextUses >= meta.reverseLimit) {
          const cooldownTurns = Math.max(0, Math.floor(meta.reverseCooldown ?? 1));
          if (cooldownTurns > 0) {
            match.reverseCooldownUntil.set(source.instanceId, currentTurn + cooldownTurns);
          } else {
            match.reverseCooldownUntil.delete(source.instanceId);
            match.reverseUses.delete(source.instanceId);
          }
        }
      }
    }

    match.updatedAt = Date.now();
    // The shared match record is restored on reconnect, so it must not reveal
    // the swapped die types or pip values during a hidden placement phase.
    this.appendRecord(match, [`↔️ ${session.name || 'A player'} performed a pip swap.`]);
    this.sendTurn(actor, this.buildTurnEvent(match, session.playerId, {
      accepted: true,
      status: 'accepted',
      requestId,
      message: 'Pips reversed.'
    }));
  }

  private startMatch(
    first: MatchPlayer,
    second: MatchPlayer,
    lobbyCode: string | null,
    rules: MatchRules
  ): boolean {
    const firstSession = this.sessions.get(first.playerId);
    const secondSession = this.sessions.get(second.playerId);
    if (
      !firstSession
      || !secondSession
      || firstSession.actorId !== first.actorId
      || secondSession.actorId !== second.actorId
      || this.activeMatchCount() >= this.options.maxMatches
    ) {
      const message = 'Unable to start the match.';
      const topic = lobbyCode ? TOPICS.multiplayerState : TOPICS.matchmakingState;
      this.sendStateToPlayer(first.playerId, topic, { status: 'failed', message });
      this.sendStateToPlayer(second.playerId, topic, { status: 'failed', message });
      return false;
    }

    const normalizedRules = normalizePvpRules(rules);
    const randomModifier = normalizedRules.randomMode ? pickPvpRandomModifier() : undefined;
    const matchRules: MatchRules = randomModifier
      ? { ...normalizedRules, randomModifier }
      : normalizedRules;
    const seed = randomBytes(24).toString('base64url');
    const firstLoadout = matchRules.randomizeLoadout
      ? createRandomPvpLoadout(matchRules.useLevelling)
      : first.loadout;
    const secondLoadout = matchRules.randomizeLoadout
      ? createRandomPvpLoadout(matchRules.useLevelling)
      : second.loadout;
    const firstMatchPlayer: MatchPlayer = { ...first, loadout: firstLoadout, rules: matchRules };
    const secondMatchPlayer: MatchPlayer = { ...second, loadout: secondLoadout, rules: matchRules };

    const setup = createCombatSetup(firstLoadout, secondLoadout, diceCatalog, matchRules);
    if (setup.state.dice.length < 10) {
      const message = 'The selected loadout could not be loaded.';
      const topic = lobbyCode ? TOPICS.multiplayerState : TOPICS.matchmakingState;
      this.sendStateToPlayer(first.playerId, topic, { status: 'failed', message });
      this.sendStateToPlayer(second.playerId, topic, { status: 'failed', message });
      return false;
    }

    if (lobbyCode) this.lobbies.delete(lobbyCode);
    const now = Date.now();
    rollPips(setup.state, seed, 1);
    const match: Match = {
      id: `m_${randomUUID()}`,
      lobbyCode,
      players: [firstMatchPlayer, secondMatchPlayer],
      rules: matchRules,
      phase: 'placement',
      deadlineAt: now + MATCH_PLACEMENT_MS,
      placementStartedAt: now,
      ready: new Set(),
      setup,
      seed,
      events: [],
      record: [],
      diceCards: setup.state.diceCards ?? { player: [], enemy: [] },
      diceCardPicksUsed: 0,
      diceCardOffer: null,
      diceCardPicks: {},
      reverseUses: new Map(),
      reverseLastTurn: new Map(),
      reverseCooldownUntil: new Map(),
      resultDelivered: new Set(),
      createdAt: now,
      updatedAt: now
    };
    this.matches.set(match.id, match);
    firstSession.matchId = match.id;
    firstSession.lobbyCode = lobbyCode;
    secondSession.matchId = match.id;
    secondSession.lobbyCode = lobbyCode;

    this.sendMatched(match, firstMatchPlayer, secondMatchPlayer);
    this.sendMatched(match, secondMatchPlayer, firstMatchPlayer);
    this.scheduleLocalOpponentTurn(match);
    return true;
  }

  private sendMatched(match: Match, player: MatchPlayer, opponent: MatchPlayer, message = `Matched with ${opponent.name}.`): void {
    const event: ServerEvent = {
      status: 'matched',
      message,
      roomId: match.id,
      opponentName: opponent.name,
      match: this.buildMatchSetup(match, player.playerId)
    };
    if (match.lobbyCode) event.lobbyCode = match.lobbyCode;
    this.sendStateToPlayer(player.playerId, TOPICS.multiplayerState, event);
  }

  private buildDiceCardPayload(
    match: Match,
    selfOwner: OwnerId
  ): Pick<MatchSetupPayload, 'diceCards' | 'diceCardPicksUsed' | 'diceCardOffer'> {
    const cards = match.diceCards;
    const normalized = selfOwner === 'player'
      ? { player: [...cards.player], enemy: [...cards.enemy] }
      : { player: [...cards.enemy], enemy: [...cards.player] };
    const offer = match.diceCardOffer?.[selfOwner];
    return {
      diceCards: normalized,
      diceCardPicksUsed: match.diceCardPicksUsed,
      ...(offer && offer.length > 0 ? { diceCardOffer: offer.map((card) => ({ ...card })) } : {})
    };
  }

  private buildMatchSetup(match: Match, playerId: string): MatchSetupPayload {
    const selfIndex = match.players.findIndex((player) => player.playerId === playerId);
    const selfOwner: OwnerId = selfIndex === 0 ? 'player' : 'enemy';
    const player = match.players[selfIndex];
    const opponent = match.players[selfIndex === 0 ? 1 : 0];
    const revealOpponent = match.phase !== 'placement';
    const { classLevels, talentIndices } = this.buildClassMaps(match, playerId, revealOpponent);
    const canonicalResult = match.result;
    const result = canonicalResult === 'draw'
      ? 'draw'
      : canonicalResult === undefined
      ? undefined
      : selfOwner === 'player'
      ? canonicalResult
      : canonicalResult === 'victory'
      ? 'defeat'
      : 'victory';
    return {
      matchId: match.id,
      selfOwner,
      opponentName: opponent?.name ?? 'Opponent',
      opponentTrophies: opponent?.trophies ?? 0,
      playerName: player?.name ?? 'Player',
      rules: match.rules,
      phase: match.phase,
      turn: match.setup.state.turn,
      deadlineAt: match.deadlineAt,
      selfReady: match.ready.has(playerId),
      state: toClientState(match.setup.state, match.setup.definitions, selfOwner, revealOpponent),
      pips: getPipMap(match.setup.state, selfOwner, revealOpponent),
      record: [...match.record],
      ...(result ? { result } : {}),
      classLevels,
      talentIndices,
      ...this.buildDiceCardPayload(match, selfOwner)
    };
  }

  private buildTurnEvent(
    match: Match,
    playerId: string,
    base: Omit<TurnEvent, 'matchId' | 'phase' | 'turn' | 'state' | 'pips' | 'result' | 'selfReady'>
  ): TurnEvent {
    const selfIndex = match.players.findIndex((player) => player.playerId === playerId);
    const selfOwner: OwnerId = selfIndex === 0 ? 'player' : 'enemy';
    const canonicalResult = match.result;
    const result = canonicalResult === 'draw'
      ? 'draw'
      : canonicalResult === undefined
      ? undefined
      : selfOwner === 'player'
      ? canonicalResult
      : canonicalResult === 'victory'
      ? 'defeat'
      : 'victory';
    const revealOpponent = match.phase !== 'placement';
    const classMaps = revealOpponent ? this.buildClassMaps(match, playerId, true) : null;
    return {
      ...base,
      matchId: match.id,
      phase: match.phase,
      turn: match.setup.state.turn,
      deadlineAt: match.deadlineAt,
      selfReady: match.ready.has(playerId),
      state: toClientState(match.setup.state, match.setup.definitions, selfOwner, revealOpponent),
      pips: getPipMap(match.setup.state, selfOwner, revealOpponent),
      ...(classMaps ?? {}),
      ...(base.status === 'resolved' && match.events.length > 0
        ? {
            events: match.events.map((event) => event.text),
            presentation: buildCombatPresentation(
              match.id,
              match.presentationTurn ?? match.setup.state.turn,
              selfOwner,
              match.events,
              match.presentationStartState ?? match.setup.state,
              match.setup.state,
              match.setup.definitions,
              diceCatalog
            )
          }
        : {}),
      ...(result ? { result } : {}),
      ...this.buildDiceCardPayload(match, selfOwner)
    };
  }

  private maybeOfferDiceCards(match: Match): void {
    if (!match.rules.randomMode || !isDiceCardGamemode(match.rules.randomModifier)) return;
    if (!canOfferDiceCards(match.setup.state.turn, match.diceCardPicksUsed)) return;
    const rng = () => randomInt(0, 1_000_000) / 1_000_000;
    const rarity = getDiceCardRarityRoll(rng);
    const activeKeys = getDiceCardActiveKeys(match.setup.state);
    const getDefinition = (typeId: string) => diceCatalog.get(typeId);
    const offers = {
      player: rollDiceCards(3, rarity, 'player', match.setup.state.dice, getDefinition, activeKeys, rng),
      enemy: rollDiceCards(3, rarity, 'enemy', match.setup.state.dice, getDefinition, activeKeys, rng)
    };
    if (offers.player.length === 0 && offers.enemy.length === 0) return;
    match.diceCardOffer = offers;
    match.diceCardPicks = {};
    this.appendRecord(match, [`Turn ${match.setup.state.turn} Dice Card draft: choose one card.`]);
  }

  private applyDiceCardPicks(match: Match): void {
    if (!match.diceCardOffer) return;
    const picks: string[] = [];
    (['player', 'enemy'] as OwnerId[]).forEach((owner) => {
      const offer = match.diceCardOffer?.[owner] ?? [];
      if (offer.length === 0) return;
      const selectedKey = match.diceCardPicks[owner];
      const card = offer.find((candidate) => candidate.key === selectedKey)
        ?? offer[randomInt(0, offer.length)];
      if (!card) return;
      applyDiceCardToState(match.setup.state, match.setup.definitions, owner, card);
      const playerIndex = owner === 'player' ? 0 : 1;
      picks.push(`${match.players[playerIndex]?.name ?? `Player ${playerIndex + 1}`} picked ${card.title} (${card.rarity}).`);
    });
    if (picks.length > 0) this.appendRecord(match, picks);
    match.diceCardPicksUsed += 1;
    match.diceCardOffer = null;
    match.diceCardPicks = {};
  }

  private resolveMatch(match: Match, autoPlaced: boolean, requestIds: Record<string, string> = {}): void {
    try {
      this.resolveMatchInternal(match, autoPlaced, requestIds);
    } catch (error) {
      console.error('[server] match resolution failed.', error);
      this.failMatch(match, 'Match resolution failed; the match ended in a draw.');
    }
  }

  private failMatch(match: Match, message: string): void {
    if (!this.matches.has(match.id)) return;
    this.setCompletedMatchResult(match, 'draw', undefined);
    this.appendRecord(match, [message]);
    try {
      this.deliverMatchResult(match, message);
    } catch (error) {
      console.error('[server] failed to deliver a failed match result.', error);
      this.forgetMatch(match);
      for (const player of match.players) {
        this.releaseSessionAfterMatch(player.playerId, message, true);
      }
    }
  }

  private resolveMatchInternal(match: Match, autoPlaced: boolean, requestIds: Record<string, string> = {}): void {
    if (!this.matches.has(match.id)) return;
    match.updatedAt = Date.now();
    if (match.phase !== 'placement') return;
    if (autoPlaced) {
      const handCount = match.setup.state.dice.filter((die) => !die.isDestroyed && die.zone === 'hand').length;
      const placed = autoPlaceBothBoards(match.setup.state, match.setup.definitions, match.seed, match.setup.state.turn);
      if (placed.player + placed.enemy < handCount) {
        this.appendRecord(match, ['Some dice could not be auto-placed and remain in hand.']);
      }
    } else {
      for (const [index, player] of match.players.entries()) {
        const owner: OwnerId = index === 0 ? 'player' : 'enemy';
        const hasBoard = match.setup.state.dice.some((die) => (
          die.ownerId === owner && die.zone === 'board' && !die.isDestroyed
        ));
        if (!hasBoard) {
          autoPlaceBoard(match.setup.state, match.setup.definitions, owner, match.seed, match.setup.state.turn);
        }
      }
    }

    this.applyDiceCardPicks(match);
    const resolvedTurn = match.setup.state.turn;
    match.presentationStartState = JSON.parse(JSON.stringify(match.setup.state)) as CombatSetup['state'];
    match.presentationTurn = resolvedTurn;
    match.phase = 'combat';
    const resolution = resolveCombat(
      match.setup.state,
      match.setup.definitions,
      match.rules,
      match.seed,
      diceCatalog
    );
    match.events = resolution.events;
    this.appendRecord(match, [
      `Turn ${resolvedTurn}`,
      ...resolution.events.map((event) => event.text)
    ]);
    const limitReached = match.rules.turnLimit !== -1 && match.setup.state.turn > match.rules.turnLimit;
    const winner = currentWinner(match.setup.state);
    const finished = Boolean(resolution.result) || limitReached || winner !== undefined;

    if (finished) {
      const finalWinner = winner ?? resolution.winnerId ?? (limitReached ? currentWinner(match.setup.state) : undefined);
      const resolvedResult = finalWinner === 'draw' || finalWinner === undefined
        ? 'draw'
        : finalWinner === 'player'
        ? 'victory'
        : 'defeat';
      const winnerIndex = finalWinner === 'player' ? 0 : finalWinner === 'enemy' ? 1 : undefined;
      const winnerPlayerId = winnerIndex === undefined ? undefined : match.players[winnerIndex]?.playerId;
      this.setCompletedMatchResult(match, resolvedResult, winnerPlayerId, { clearPresentation: false });
      this.appendRecord(match, [match.result === 'draw'
        ? 'Result: draw.'
        : `Result: Player ${finalWinner === 'player' ? 'one' : 'two'} wins.`]);
      this.deliverMatchResult(match, match.result === 'draw' ? 'The match ended in a draw.' : 'The match is complete.', { autoPlaced, requestIds });
      return;
    }

    match.phase = 'placement';
    match.ready.clear();
    match.placementStartedAt = Date.now();
    match.deadlineAt = match.placementStartedAt + MATCH_PLACEMENT_MS;
    rollPips(match.setup.state, match.seed, match.setup.state.turn);
    this.maybeOfferDiceCards(match);
    for (const player of match.players) {
      this.sendTurnToPlayer(player.playerId, this.buildTurnEvent(match, player.playerId, {
        accepted: true,
        status: 'resolved',
        requestId: requestIds[player.playerId],
        message: autoPlaced ? 'Placement timed out; remaining dice were auto-placed.' : 'Combat resolved.',
        autoPlaced
      }));
    }
    this.scheduleLocalOpponentTurn(match);
  }

  private setCompletedMatchResult(
    match: Match,
    result: NonNullable<Match['result']>,
    winnerPlayerId: string | undefined,
    options: { clearPresentation?: boolean } = {}
  ): void {
    match.phase = 'complete';
    match.result = result;
    match.winnerPlayerId = winnerPlayerId;
    match.updatedAt = Date.now();
    if (options.clearPresentation === false) return;
    match.events = [];
    match.presentationStartState = undefined;
    match.presentationTurn = undefined;
  }

  private extendResultReplayLease(match: Match): void {
    match.resultReplayUntil = Date.now() + RESULT_REPLAY_MS;
  }

  private endMatch(
    match: Match,
    message: string,
    disconnectedPlayerId?: string,
    remainingResult?: 'draw'
  ): void {
    const retainResult = Boolean(disconnectedPlayerId || remainingResult);
    if (!this.matches.has(match.id)) return;
    if (!retainResult) this.forgetMatch(match);
    if (disconnectedPlayerId) {
      const remaining = match.players.find((player) => player.playerId !== disconnectedPlayerId);
      if (remaining) {
        this.setCompletedMatchResult(match, match.players[0]?.playerId === disconnectedPlayerId ? 'defeat' : 'victory', remaining.playerId);
        match.resultDelivered.add(remaining.playerId);
        this.extendResultReplayLease(match);
        this.appendRecord(match, [`${match.players.find((player) => player.playerId === disconnectedPlayerId)?.name ?? 'Opponent'} disconnected.`]);
        this.sendTurnToPlayer(remaining.playerId, this.buildTurnEvent(match, remaining.playerId, {
          accepted: true,
          status: 'resolved',
          message: 'Your opponent disconnected; the match has ended.'
        }));
      }
    } else if (remainingResult) {
      this.setCompletedMatchResult(match, remainingResult, undefined);
      this.extendResultReplayLease(match);
      for (const player of match.players) {
        match.resultDelivered.add(player.playerId);
        this.sendTurnToPlayer(player.playerId, this.buildTurnEvent(match, player.playerId, {
          accepted: true,
          status: 'resolved',
          message
        }));
      }
    }
    for (const player of match.players) {
      this.releaseSessionAfterMatch(player.playerId, message, !retainResult);
    }
  }

  private deliverMatchResult(
    match: Match,
    message: string,
    options: { autoPlaced?: boolean; skipPlayerId?: string; requestIds?: Record<string, string> } = {}
  ): void {
    let undelivered = false;
    match.updatedAt = Date.now();
    for (const player of match.players) {
      if (player.playerId === options.skipPlayerId || match.resultDelivered.has(player.playerId)) continue;
      const session = this.sessions.get(player.playerId);
      const actor = session ? this.connectedActors.get(session.actorId) : undefined;
      if (!actor) {
        undelivered = true;
        if (session) session.lobbyCode = null;
        continue;
      }
      this.sendTurn(actor, this.buildTurnEvent(match, player.playerId, {
        accepted: true,
        status: 'resolved',
        requestId: options.requestIds?.[player.playerId],
        message,
        autoPlaced: options.autoPlaced
      }));
      match.resultDelivered.add(player.playerId);
      if (session) {
        this.sendState(actor, TOPICS.multiplayerState, { status: 'disconnected', message });
      }
    }
    if (!undelivered) {
      // Keep the completed match briefly so a result frame lost to a socket
      // drop can be replayed on reconnect instead of turning into idle.
      this.extendResultReplayLease(match);
    }
  }

  private resumeCompletedMatch(actor: ArenaActor, session: Session, match: Match): void {
    const player = match.players.find((candidate) => candidate.playerId === session.playerId);
    const opponent = match.players.find((candidate) => candidate.playerId !== session.playerId);
    if (!player || !opponent) return;
    this.sendMatched(match, player, opponent, 'Match result restored.');
    match.resultDelivered.add(player.playerId);
    if (match.players.every((candidate) => match.resultDelivered.has(candidate.playerId))) {
      this.extendResultReplayLease(match);
    }
    // Keep the session linked until an explicit new match/lobby action or the
    // replay window closes, so another reconnect can replay the result.
    this.sendState(actor, TOPICS.multiplayerState, {
      status: 'disconnected',
      message: 'The match is complete.'
    });
  }

  private buildClassMaps(
    match: Match,
    playerId: string,
    revealOpponent: boolean
  ): { classLevels: Record<string, number>; talentIndices: Record<string, number | null> } {
    const classLevels: Record<string, number> = {};
    const talentIndices: Record<string, number | null> = {};
    match.players.forEach((candidate, index) => {
      if (!revealOpponent && candidate.playerId !== playerId) return;
      const prefix = index === 0 ? 'a' : 'b';
      candidate.loadout.forEach((entry, slot) => {
        const instanceId = `${prefix}-${slot + 1}`;
        classLevels[instanceId] = entry.classLevel;
        talentIndices[instanceId] = entry.talentIndex;
      });
      const owner: OwnerId = index === 0 ? 'player' : 'enemy';
      match.setup.state.dice.forEach((die) => {
        if (die.ownerId !== owner || classLevels[die.instanceId] !== undefined) return;
        classLevels[die.instanceId] = die.classLevel;
        talentIndices[die.instanceId] = null;
      });
    });
    return { classLevels, talentIndices };
  }

  private appendRecord(match: Match, lines: string[]): void {
    match.record.push(...lines);
    if (match.record.length <= MAX_MATCH_RECORD_LINES) return;
    const dropped = match.record.splice(0, match.record.length - MAX_MATCH_RECORD_LINES);
    const turnLine = dropped.find((line) => /^Turn \d+/.test(line));
    if (turnLine) {
      match.record.unshift(turnLine);
      match.record.splice(1, 1);
    }
  }

  private forgetMatch(match: Match): void {
    this.matches.delete(match.id);
    for (const player of match.players) {
      const session = this.sessions.get(player.playerId);
      if (session?.matchId === match.id) session.matchId = null;
    }
  }

  private releaseSessionAfterMatch(
    playerId: string,
    message: string,
    clearMatch: boolean,
    status: 'idle' | 'disconnected' = 'disconnected'
  ): void {
    const session = this.sessions.get(playerId);
    if (!session) return;
    if (clearMatch) session.matchId = null;
    session.lobbyCode = null;
    this.sendStateToPlayer(playerId, TOPICS.multiplayerState, { status, message });
  }

  private hasActiveSession(session: Session): boolean {
    if (session.lobbyCode !== null && this.lobbies.has(session.lobbyCode)) return true;
    if (session.matchId === null) return false;
    const match = this.matches.get(session.matchId);
    return Boolean(match && match.phase !== 'complete');
  }

  private activeMatchCount(): number {
    let count = 0;
    for (const match of this.matches.values()) {
      if (match.phase !== 'complete') count += 1;
    }
    return count;
  }

  private clearCompletedMatchLink(session: Session): void {
    if (session.lobbyCode !== null && !this.lobbies.has(session.lobbyCode)) session.lobbyCode = null;
    if (!session.matchId) return;
    const match = this.matches.get(session.matchId);
    if (match && match.phase !== 'complete') return;
    session.matchId = null;
    session.lobbyCode = null;
  }

  private sendResume(actor: ArenaActor, session: Session): void {
    if (session.matchId) {
      const match = this.matches.get(session.matchId);
      if (match) {
        if (match.phase === 'complete' && match.result) {
          this.resumeCompletedMatch(actor, session, match);
          return;
        }
        const player = match.players.find((candidate) => candidate.playerId === session.playerId);
        const opponent = match.players.find((candidate) => candidate.playerId !== session.playerId);
        if (player && opponent) this.sendMatched(match, player, opponent);
        return;
      }
      session.matchId = null;
    }
    if (session.lobbyCode && this.lobbies.has(session.lobbyCode)) {
      this.sendState(actor, TOPICS.multiplayerState, {
        status: 'lobby',
        lobbyCode: session.lobbyCode,
        roomId: ARENA_ROOM_ID,
        message: `Rivalis lobby ${session.lobbyCode} is ready.`
      });
      return;
    }
    session.lobbyCode = null;
    if (this.queue.some((entry) => entry.profile.playerId === session.playerId)) {
      this.sendState(actor, TOPICS.matchmakingState, {
        status: 'queued',
        message: 'Rejoined the Rivalis matchmaking queue.'
      });
      return;
    }
    this.sendState(actor, TOPICS.multiplayerState, {
      status: 'idle',
      message: 'No active Rivalis session.'
    });
  }

  private sessionFor(actor: ArenaActor): Session | null {
    const playerId = this.actorPlayers.get(actor.id);
    if (!playerId) return null;
    const session = this.sessions.get(playerId);
    return session?.actorId === actor.id ? session : null;
  }

  private loadoutIsValid(loadout: LoadoutEntry[]): boolean {
    return loadout.length === 5 && loadout.every((entry) => {
      const definition = diceCatalog.get(normalizeTypeId(entry.typeId) ?? '');
      if (!definition || !isPvPTypeIdAllowed(definition.typeId)) return false;
      if (entry.talentIndex === null) return true;
      const talent = definition.talents?.[entry.talentIndex];
      const requiredClass = typeof talent?.classNeeded === 'number' ? talent.classNeeded : 9;
      return Boolean(talent && !talent.comingSoon && requiredClass <= entry.classLevel);
    });
  }

  private applyJoin(session: Session, request: {
    loadout: LoadoutEntry[];
    trophies: number;
    rules: MatchRules;
  }): void {
    session.loadout = normalizePvpLoadout(request.loadout);
    session.trophies = Math.max(0, Math.min(1_000_000, Math.floor(request.trophies)));
    session.rules = normalizePvpRules(request.rules);
  }

  private profileFor(session: Session): MatchPlayer | null {
    if (!session.rules || !normalizePlayerName(session.name) || session.loadout.length !== 5) return null;
    return {
      playerId: session.playerId,
      actorId: session.actorId,
      name: session.name,
      loadout: session.loadout.map((entry) => ({ ...entry })),
      trophies: session.trophies,
      rules: { ...session.rules }
    };
  }

  private allowAction(session: Session, topic: ServerTopic): boolean {
    if (this.actionLimiter.take(`${session.playerId}:lobby`)) return true;
    const actor = this.connectedActors.get(session.actorId);
    if (actor) this.sendFailure(actor, topic, 'Too many multiplayer requests.');
    return false;
  }

  private removeFromQueue(playerId: string): void {
    for (let index = this.queue.length - 1; index >= 0; index -= 1) {
      if (this.queue[index]?.profile.playerId === playerId) this.queue.splice(index, 1);
    }
  }

  private cleanup(): void {
    const now = Date.now();

    for (const match of [...this.matches.values()]) {
      if (match.phase === 'placement' && now >= match.deadlineAt) {
        this.resolveMatch(match, true);
        continue;
      }
      if (match.resultReplayUntil !== undefined && now >= match.resultReplayUntil) {
        this.forgetMatch(match);
        continue;
      }
      if (now - match.updatedAt > this.options.matchTtlMs) {
        this.endMatch(match, 'Match expired.', undefined, match.phase === 'complete' ? undefined : 'draw');
      }
    }

    for (let index = this.queue.length - 1; index >= 0; index -= 1) {
      const entry = this.queue[index];
      if (!entry || this.localOpponents.has(entry.profile.playerId)) continue;
      if (now - entry.queuedAt <= this.options.queueTtlMs) continue;
      this.queue.splice(index, 1);
      this.sendStateToPlayer(entry.profile.playerId, TOPICS.matchmakingState, {
        status: 'disconnected',
        message: 'Matchmaking queue timed out.'
      });
    }

    for (const [code, lobby] of [...this.lobbies]) {
      if (now - lobby.createdAt <= this.options.lobbyTtlMs) continue;
      this.lobbies.delete(code);
      const session = this.sessions.get(lobby.hostId);
      if (session) session.lobbyCode = null;
      this.sendStateToPlayer(lobby.hostId, TOPICS.multiplayerState, {
        status: 'disconnected',
        message: 'Lobby expired.'
      });
    }

    this.ensureLocalOpponentsQueued();
    this.pruneDetachedSessions();
  }

  private pruneDetachedSessions(): void {
    for (const [playerId, session] of this.sessions) {
      if (this.connectedActors.has(session.actorId)) continue;
      if (session.disconnectTimer) continue;
      if (session.matchId !== null || session.lobbyCode !== null) continue;
      if (this.queue.some((entry) => entry.profile.playerId === playerId)) continue;
      this.sessions.delete(playerId);
    }
  }

  private sendState(actor: ArenaActor, topic: ServerTopic, event: ServerEvent): void {
    if (this.isLocalOpponentActor(actor)) return;
    actor.send(topic, encodeJson(event));
  }

  private sendStateToPlayer(playerId: string, topic: ServerTopic, event: ServerEvent): void {
    const session = this.sessions.get(playerId);
    if (!session) return;
    const actor = this.connectedActors.get(session.actorId);
    if (actor) this.sendState(actor, topic, event);
  }

  private sendFailure(actor: ArenaActor, topic: ServerTopic, message: string): void {
    if (this.isLocalOpponentActor(actor)) return;
    actor.send(topic, encodeJson({ status: 'failed', message }));
  }

  private sendTurn(actor: ArenaActor, event: TurnEvent): void {
    if (this.isLocalOpponentActor(actor)) return;
    actor.send(TOPICS.turnState, encodeJson(event));
  }

  private sendTurnToPlayer(playerId: string, event: TurnEvent): void {
    const session = this.sessions.get(playerId);
    if (!session) return;
    const actor = this.connectedActors.get(session.actorId);
    if (actor) this.sendTurn(actor, event);
  }
}

