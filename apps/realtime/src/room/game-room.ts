import {
  playingSeatForAccountSql,
  releasePlayingSeatsStatement,
  resolvePlayingSeat,
} from "@tetraboard/playing-seats";
import {
  askPlayingRoom,
  claimRoomSeats,
  hasFixedPlayingSeats,
  hasNewPlayingDeparture,
  isPlayingBeforeStart,
  leaveOtherWaitingRooms,
  releaseRatedRoom,
} from "./playing-seats.ts";
import { ENGINE_BUDGET_MS, EngineFailure } from "../rated/engine.ts";
import { DurableObject, exports } from "cloudflare:workers";
import { guard, logError, sanitizedError } from "@tetraboard/error-log";
import {
  replayMoveCount,
  type DecideContext,
  type Outcome,
  type RatedCpuContext,
  type Seat,
} from "@tetraboard/game-core";
import {
  ACCOUNT_SUSPENDED_CLOSE,
  CPU_FAST_MOVE_GAP_MS,
  sessionClose,
  type EndSessionInput,
  activeSuspensionSql,
  gameVersion,
  type ChatMessage,
  type StoredChatMessage,
  type ClientMessage,
  type CreateRatedRoomInput,
  type CreateTournamentRoomInput,
  type CreateRoomInput,
  type GameRoomRpc,
  type PlayerId,
  type RoomRecord,
  type RoomResult,
  type RoomSnapshot,
} from "@tetraboard/realtime-api";
import {
  prepareRatedArchive,
  releaseRoomEntriesStatement,
  type RoomEntryStatus,
} from "@tetraboard/rating-store";
import { readTicket } from "../ticket-request.ts";
import { calculateRatedResult } from "../rated/result.ts";
import { ratedAborted, ratedStarted } from "../rated/notifications.ts";
import {
  tournamentRoomAborted,
  tournamentRoomSaved,
  tournamentRoomStarted,
} from "../tournament/notifications.ts";
import { hideChatMessage, postChat, readChatMessage, readChatMessages } from "./chat.ts";
import { tournamentPoints } from "../tournament/points.ts";
import { writeOpenRoom } from "./open-rooms.ts";
import { archiveMatch, type RatedArchive } from "./archive.ts";
import { findGame } from "../games.ts";
import { START_SWITCH_NAME } from "../start-switch.ts";
import { countMessage, type MessageLimitState } from "./message-limit.ts";
import {
  actAsCpu,
  actInRoom,
  activeSeatOf,
  hasActiveSeat,
  isStarted,
  addCpuToRoom,
  canStart,
  COUNTDOWN_MS,
  createRoom,
  createRatedRoom,
  createTournamentRoom,
  fixedStartExpired,
  fixedRoomError,
  tournamentStartAt,
  replaceLeavingTournamentPlayer,
  replaceTournamentSeats,
  type FixedRoom,
  ratedEntryStatus,
  type RatedRoom,
  disconnectDeadline,
  joinRoom,
  leaveRoom,
  passDeadline,
  passDisconnect,
  readRecord,
  readSnapshot,
  removeCpuFromRoom,
  removePlayerFromRoom,
  setReady,
  settleHost,
  updateCountdown,
  updateRoomSettings,
  renameRoom,
  resignFromRoom,
  roomDeadline,
  startRoom,
  type LoadedRoom,
  type SavedMatch,
  type RoomDecision,
} from "./room.ts";
import { checkHeartbeats, connectedHumans, HEARTBEAT_TIMEOUT_MS } from "./presence.ts";
import { usageGame, writeUsage, type UsageEvent } from "@tetraboard/usage-events";
import {
  createdKey,
  matchEnded,
  matchStarted,
  roomClosedUnstarted,
  roomCreated,
  roomSeated,
  startedKey,
} from "./usage.ts";
import { roomRandom } from "./random.ts";
import { EVENTS_TABLE_SQL, hasRoomSchema, migrate } from "./schema.ts";
import {
  appendEvents,
  insertMatchPlayers,
  insertRoom,
  fixedTable,
  insertFixedRoom,
  readFixedRoom,
  readTournamentRoom,
  writeTournamentReplacements,
  readRatedRoom,
  writeSeat,
  writeDeparture,
  readEvents,
  readDroppedSeats,
  readMatchPlayers,
  readRoom,
  readSeats,
  readStartsAt,
} from "./store.ts";
import { parseClientMessage, sendRoomMessage, type RoomAttachment } from "./socket.ts";
import { consumeRoomTicket, deleteRoomTickets, issueRoomTicket } from "./ticket.ts";
import {
  admitConnection,
  connectionSource,
  REPLACED_CLOSE,
  ROOM_FULL_CLOSE,
  type LiveConnection,
} from "./connection-limit.ts";

const ROOM_RETENTION_MS = 24 * 60 * 60 * 1000;
const PRESENCE_CHECK_MS = 5 * 60 * 1000;
const ARCHIVE_RETRY_MS = 10_000;
/** 保存の確定のあと、前の手の送信に番を譲る時間。 */
const OUTPUT_FLUSH_YIELD_MS = 20;
const MAX_ARCHIVE_RETRY_MS = 60 * 60 * 1000;
const MAX_SOCKET_MESSAGE_SIZE = 8192;
const MESSAGE_LIMIT_LOG_INTERVAL_MS = 60_000;
const START_SWITCH_TIMEOUT_MS = 2_000;

function readMatch(sql: SqlStorage) {
  return sql
    .exec<{
      id: string;
      started_at: number;
      ended_at: number | null;
      archived_at: number | null;
      archive_retry_at: number | null;
      archive_attempts: number;
    }>("SELECT * FROM match")
    .toArray()[0];
}

function readIndex(sql: SqlStorage) {
  return sql
    .exec<{ index_listed: number; index_retry_at: number | null; index_attempts: number }>(
      "SELECT index_listed, index_retry_at, index_attempts FROM room",
    )
    .one();
}

function retryDelay(attempts: number): number {
  return Math.min(ARCHIVE_RETRY_MS * 2 ** (attempts - 1), MAX_ARCHIVE_RETRY_MS);
}

function finishMatch(
  sql: SqlStorage,
  room: LoadedRoom,
  outcome: Outcome<unknown>,
  now: number,
): LoadedRoom {
  const ended = sql.exec(
    "UPDATE match SET ended_at = ?, archive_retry_at = ? WHERE ended_at IS NULL",
    now,
    now,
  );
  const { rated, tournament } = room;
  // 大会の点は保存待ちと同じ transaction で一度だけ出す（ADR 0172 決定 9）。
  // この列を足す前に終局したルームでは空のままで、保存するときに計算する。
  if (tournament !== null && tournament.points === null && ended.rowsWritten > 0) {
    const points = tournamentPoints(
      readMatch(sql)!.id,
      room.values.gameId,
      room.matchPlayers,
      outcome,
    );
    sql.exec("UPDATE tournament SET points = ? WHERE points IS NULL", JSON.stringify(points));
    return { ...room, tournament: { ...tournament, points } };
  }
  if (rated === null || rated.exclusion !== null || rated.result !== null) return room;

  // 保存待ちと同じ transaction で一度だけ確定する（ADR 0121 決定 8）。
  let result: RatedRoom["result"] = null;
  let exclusion: RatedRoom["exclusion"] = null;
  try {
    result = calculateRatedResult(room.game.rating, rated.seats, outcome.placements);
  } catch {
    exclusion = "rating_error";
    logError("rating_error", { matchId: readMatch(sql)?.id ?? null, gameId: room.values.gameId });
  }
  sql.exec(
    "UPDATE rated SET result = ?, exclusion = ? WHERE result IS NULL AND exclusion IS NULL",
    result === null ? null : JSON.stringify(result),
    exclusion,
  );
  return { ...room, rated: { ...rated, result, exclusion } };
}

function decideContext(): DecideContext {
  return {
    now: Date.now(),
    random: roomRandom,
  };
}

const savedMatchKey = "lastMatch";

function loadRoom(storage: DurableObjectStorage): LoadedRoom | null {
  const { sql } = storage;
  const values = readRoom(sql);
  if (values === null) return null;
  const game = findGame(values.gameId);
  if (game === null) throw new Error(`保存したゲームが登録されていない: ${values.gameId}`);
  if (values.rulesVersion !== game.rulesVersion) {
    throw new Error(`規則の版が違う（保存: ${values.rulesVersion}、規則: ${game.rulesVersion}）`);
  }
  const events = readEvents(sql);
  const state = events.reduce(
    (current, event) => game.apply(current, event),
    game.initialState(values.settings, values.seatCount),
  );
  const seats = readSeats(sql, values.seatCount);
  const matchPlayers = readMatchPlayers(sql);
  const droppedSeats = readDroppedSeats(sql);
  const rated = readRatedRoom(sql);
  const tournament = rated === null ? readTournamentRoom(sql) : null;
  const table = fixedTable({ rated, tournament });
  const match = readMatch(sql);
  return {
    values,
    game,
    ...seats,
    rated,
    tournament,
    fixed: table === null ? null : readFixedRoom(sql, table),
    matchId: match?.id ?? null,
    savedMatch: storage.kv.get<SavedMatch>(savedMatchKey) ?? null,
    fixedSaved: table !== null && match?.archived_at != null,
    startsAt: readStartsAt(sql),
    droppedSeats,
    matchPlayers,
    events,
    state,
  };
}

export const SUBSTITUTE_RESERVE_MS = 2500;

function ratedCpuTierId(level: unknown): string | null {
  return typeof level === "object" &&
    level !== null &&
    "rated" in level &&
    typeof level.rated === "string"
    ? level.rated
    : null;
}

async function chooseCpuAction(
  game: LoadedRoom["game"],
  view: unknown,
  seat: Seat,
  level: unknown,
  random: DecideContext["random"],
  tierId: string | null,
  context: RatedCpuContext,
): Promise<unknown> {
  let action: unknown;
  if (tierId !== null) {
    if (game.ratedCpu === undefined) throw new Error("レート戦の CPU がありません");
    action = await game.ratedCpu.choose(view, seat, tierId, random, context);
  } else {
    action = game.cpu?.choose(view, seat, level, random) ?? null;
  }
  // Workers の時計は同期処理中に進まないため、着手時刻を読む前に実行を譲る。
  await scheduler.wait(0);
  return action;
}

export class GameRoom extends DurableObject implements GameRoomRpc {
  #room: LoadedRoom | null;
  #indexGeneration = 0;
  #indexWriting = false;
  #lastPresenceCheck = 0;
  /** onDeadline の事後条件に反した期限。この期限では Alarm を掛け直さない。 */
  #brokenDeadline: number | null = null;
  #alarmAt: number | null | undefined;
  #alarmStartedAt: number | null = null;
  #cpuThoughtInAlarm = false;
  #ratedCpuWarmRequested = false;
  readonly #closedSockets = new WeakSet<WebSocket>();
  readonly #messageLimits = new WeakMap<WebSocket, MessageLimitState>();
  #lastMessageLimitLog: number | null = null;
  #pendingMessageLimitCloses = 0;
  /** レート戦の CPU が手を返せず、代わりの CPU で指し始めた（ADR 0221 決定 3）。 */
  #substituted = false;
  readonly #cpuTurns = new Map<
    Seat,
    { since: number | null; version: string; failedVersion?: string }
  >();
  readonly #readyChecks = new Map<PlayerId, symbol>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    try {
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
      if (!hasRoomSchema(ctx.storage)) {
        this.#room = null;
        return;
      }
      migrate(ctx.storage);
      this.#room = loadRoom(ctx.storage);
      const room = this.#room;
      if (room !== null && room.matchPlayers.length > 0) {
        const outcome = room.game.outcome(room.state);
        if (outcome !== null) {
          this.#room = ctx.storage.transactionSync(() =>
            finishMatch(ctx.storage.sql, room, outcome, Date.now()),
          );
        }
      }
      const now = Date.now();
      // 移行前から残っている接続にも、受け付け時刻の代わりになる印を持たせる。
      for (const ws of ctx.getWebSockets()) {
        const attachment = ws.deserializeAttachment() as RoomAttachment;
        if (attachment.acceptedAt === undefined) {
          ws.serializeAttachment({ ...attachment, acceptedAt: now } satisfies RoomAttachment);
        }
      }
      this.#updateCpuTurns(null);
      if (this.#syncConnections(now)) this.#broadcast();
      this.#syncPresence(now);
      if (this.#room !== null) {
        void ctx
          .blockConcurrencyWhile(async () => {
            try {
              this.#alarmAt = await ctx.storage.getAlarm();
              await this.#scheduleAlarm();
            } catch (error) {
              logError("background_failed", { entry: "GameRoom.scheduleAlarm" }, error);
            }
          })
          .catch((error: unknown) => {
            logError("background_failed", { entry: "GameRoom.scheduleAlarm" }, error);
          });
      }
    } catch (error) {
      logError("uncaught_error", { entry: "GameRoom.constructor" }, error);
      throw sanitizedError(error);
    }
  }

  create(input: CreateRoomInput): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.create", () => {
      const name = this.ctx.id.name;
      if (input.roomId.length === 0 || (name !== undefined && name !== input.roomId)) {
        throw new Error("create に渡されたルームの ID が正しくありません");
      }
      return this.#save(createRoom(this.#room, input), decideContext().now);
    });
  }

  createRated(input: CreateRatedRoomInput): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.createRated", async () => {
      const name = this.ctx.id.name;
      if (input.roomId.length === 0 || (name !== undefined && name !== input.roomId)) {
        throw new Error("createRated に渡されたルームの ID が正しくありません");
      }
      // 呼び直しには、止めている間も作ったルームを返す（ADR 0121 決定 1）。
      if (this.#room === null && (await this.#matchStartPaused("GameRoom.createRated"))) {
        return { ok: false, error: { code: "match_start_paused" } };
      }
      const now = Date.now();
      return this.#save(createRatedRoom(this.#room, input, now), now);
    });
  }

  createTournament(input: CreateTournamentRoomInput): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.createTournament", async () => {
      const name = this.ctx.id.name;
      if (input.roomId.length === 0 || (name !== undefined && name !== input.roomId)) {
        throw new Error("createTournament に渡されたルームの ID が正しくありません");
      }
      if (this.#room === null && (await this.#matchStartPaused("GameRoom.createTournament"))) {
        return { ok: false, error: { code: "match_start_paused" } };
      }
      const now = Date.now();
      return this.#save(createTournamentRoom(this.#room, input, now), now);
    });
  }

  tournamentRoomStatus({
    tournamentId,
  }: Parameters<GameRoomRpc["tournamentRoomStatus"]>[0]): ReturnType<
    GameRoomRpc["tournamentRoomStatus"]
  > {
    return guard("GameRoom.tournamentRoomStatus", () => {
      const room = this.#room;
      if (!room || room.tournament?.tournamentId !== tournamentId || !room.fixed) return "none";
      if (room.fixed.abortedAt !== null) return "aborted";
      if (room.fixed.startedAt === null) return "pending";
      const match = readMatch(this.ctx.storage.sql);
      if (match?.archived_at != null) return "saved";
      if (match?.ended_at != null) return "finishing";
      return "playing";
    });
  }

  isPlaying({ playerId }: Parameters<GameRoomRpc["isPlaying"]>[0]): Promise<boolean> {
    return guard("GameRoom.isPlaying", () => {
      const room = this.#room;
      if (!room) return false;
      if (!isStarted(room)) return isPlayingBeforeStart(room, playerId, decideContext());
      if (room.game.outcome(room.state) !== null) return false;
      const seat = activeSeatOf(room, playerId);
      return seat !== null && hasActiveSeat(room, seat, decideContext());
    });
  }

  ratedEntryStatus({ accountId }: { readonly accountId: PlayerId }): Promise<RoomEntryStatus> {
    return guard("GameRoom.ratedEntryStatus", () => {
      const room = this.#room;
      const archived = room?.fixed != null && readMatch(this.ctx.storage.sql)?.archived_at != null;
      return ratedEntryStatus(room, accountId, archived, decideContext());
    });
  }

  join(input: Parameters<GameRoomRpc["join"]>[0]): Promise<RoomResult<RoomSnapshot>> {
    return this.#join(input);
  }

  #join(
    input: Parameters<GameRoomRpc["join"]>[0],
    session?: string,
  ): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.join", async () => {
      const now = Date.now();
      const decision = joinRoom(this.#room, input, now);
      if (session === undefined && (!decision.ok || decision.value.change === undefined)) {
        return this.#save(decision, now);
      }

      const access = await this.env.DB.prepare(`
        SELECT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1) AS deleted,
          EXISTS (SELECT 1 FROM account_suspensions WHERE account_id = ?1 AND ${activeSuspensionSql("ends_at", "?")}) AS suspended,
          (SELECT expires_at FROM sessions WHERE token_hash = ?3 AND account_id = ?1) AS session_expires_at,
          playing.room_id, playing.created_at
        FROM (SELECT 1) LEFT JOIN (${playingSeatForAccountSql}) playing ON TRUE
      `)
        .bind(input.playerId, now, session ?? null)
        .first<{
          deleted: number;
          suspended: number;
          session_expires_at: number | null;
          room_id: string | null;
          created_at: number | null;
        }>();
      const checkedAt = Date.now();
      if (session !== undefined && (access?.session_expires_at ?? 0) <= checkedAt) {
        return { ok: false, error: { code: "unauthenticated" } };
      }
      const checked = joinRoom(this.#room, input, checkedAt);
      if (checked.ok && checked.value.change !== undefined) {
        if (access?.deleted) return { ok: false, error: { code: "account_deleted" } };
        if (access?.suspended) return { ok: false, error: { code: "account_suspended" } };
        if (
          access?.room_id != null &&
          access.created_at !== null &&
          access.room_id !== this.#room?.values.roomId
        ) {
          const seat = await resolvePlayingSeat(
            this.env.DB,
            {
              account_id: input.playerId,
              room_id: access.room_id,
              created_at: access.created_at,
            },
            { now: checkedAt, askRoom: askPlayingRoom },
          );
          if (seat !== null)
            return { ok: false, error: { code: "playing_elsewhere", roomId: seat.roomId } };
          const settledAt = Date.now();
          if (session !== undefined && (access.session_expires_at ?? 0) <= settledAt)
            return { ok: false, error: { code: "unauthenticated" } };
          return this.#save(joinRoom(this.#room, input, settledAt), settledAt);
        }
      }
      return this.#save(checked, checkedAt);
    });
  }

  leave(input: Parameters<GameRoomRpc["leave"]>[0]): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.leave", () => this.#leave(input.playerId, decideContext()));
  }

  leaveWaiting({ playerId }: Parameters<GameRoomRpc["leaveWaiting"]>[0]): Promise<void> {
    return guard("GameRoom.leaveWaiting", () => {
      const room = this.#room;
      if (room && !hasFixedPlayingSeats(room) && !isStarted(room))
        this.#leave(playerId, decideContext());
    });
  }

  #leave(playerId: PlayerId, ctx: DecideContext): RoomResult<RoomSnapshot> {
    const room = this.#room;
    if (room?.fixed != null && room.fixed.startedAt === null) {
      if (room.fixed.abortedAt !== null || activeSeatOf(room, playerId) === null) {
        return readSnapshot(room, playerId);
      }
      if (room.tournament === null) {
        this.#abortFixed(room, "left", ctx.now, playerId);
      } else {
        const decision = replaceLeavingTournamentPlayer(room, playerId, ctx.now);
        if (!decision.ok || decision.value.change === undefined)
          return this.#save(decision, ctx.now);
        const next = decision.value.change.room;
        if (next.seats.some((occupant) => occupant?.kind === "human")) {
          return this.#save(decision, ctx.now);
        }
        this.#abortFixed(next, "left", ctx.now);
      }
      return readSnapshot(this.#room, playerId);
    }
    return this.#save(leaveRoom(room, playerId, ctx), ctx.now);
  }

  suspendPlayer({
    playerId,
  }: Parameters<GameRoomRpc["suspendPlayer"]>[0]): Promise<RoomResult<null>> {
    return guard("GameRoom.suspendPlayer", () => {
      if (this.#room === null) return { ok: false, error: { code: "room_not_found" } };
      this.#suspendPlayers(new Set([playerId]), decideContext());
      return { ok: true, value: null };
    });
  }

  #suspendPlayers(players: ReadonlySet<PlayerId>, ctx: DecideContext): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN || this.#closedSockets.has(ws)) continue;
      const { playerId } = ws.deserializeAttachment() as RoomAttachment;
      if (playerId === null || !players.has(playerId)) continue;
      this.#closedSockets.add(ws);
      ws.close(ACCOUNT_SUSPENDED_CLOSE.code, ACCOUNT_SUSPENDED_CLOSE.reason);
    }
    for (const playerId of players) {
      this.#readyChecks.delete(playerId);
      this.#leave(playerId, ctx);
    }
  }

  updateSettings(
    input: Parameters<GameRoomRpc["updateSettings"]>[0],
  ): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.updateSettings", () => {
      const now = Date.now();
      return this.#save(updateRoomSettings(this.#room, input, now), now);
    });
  }

  addCpu(input: Parameters<GameRoomRpc["addCpu"]>[0]): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.addCpu", () => {
      const now = Date.now();
      return this.#save(addCpuToRoom(this.#room, input, now), now);
    });
  }

  removeCpu(input: Parameters<GameRoomRpc["removeCpu"]>[0]): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.removeCpu", () => {
      const now = Date.now();
      return this.#save(removeCpuFromRoom(this.#room, input, now), now);
    });
  }

  ready(input: Parameters<GameRoomRpc["ready"]>[0]): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.ready", async () => {
      const now = Date.now();
      const decision = setReady(this.#room, input, now);
      if (!decision.ok) return decision;
      const { playerId } = input;
      if (!input.ready) {
        this.#readyChecks.delete(playerId);
        return this.#save(decision, now);
      }

      const check = Symbol();
      this.#readyChecks.set(playerId, check);
      const paused = await this.#matchStartPaused("GameRoom.ready");
      // 読み取りを待つ間に届いた、新しい準備の操作を優先する。
      if (this.#readyChecks.get(playerId) !== check) return readSnapshot(this.#room, playerId);
      this.#readyChecks.delete(playerId);
      if (paused) {
        return { ok: false, error: { code: "match_start_paused" } };
      }
      // スイッチを待つ間にも、ルームの状態は変わりうる。
      const checkedAt = Date.now();
      return this.#save(setReady(this.#room, input, checkedAt), checkedAt);
    });
  }

  removePlayer(
    input: Parameters<GameRoomRpc["removePlayer"]>[0],
  ): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.removePlayer", () => {
      const now = Date.now();
      return this.#save(removePlayerFromRoom(this.#room, input, now), now);
    });
  }

  act(input: {
    readonly playerId: PlayerId;
    readonly action: unknown;
    readonly version?: string;
  }): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.act", () => {
      const { playerId, action, version } = input;
      const ctx = decideContext();
      return this.#save(actInRoom(this.#room, playerId, action, ctx, version), ctx.now);
    });
  }

  resign(input: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.resign", () => {
      const { playerId } = input;
      const ctx = decideContext();
      return this.#save(resignFromRoom(this.#room, playerId, ctx), ctx.now);
    });
  }

  rename(input: Parameters<GameRoomRpc["rename"]>[0]): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.rename", () => {
      const { name } = input;
      return this.#save(renameRoom(this.#room, name), Date.now());
    });
  }

  chatMessage(input: { readonly messageId: string }): Promise<RoomResult<StoredChatMessage>> {
    return guard("GameRoom.chatMessage", () => {
      const { messageId } = input;
      if (this.#room === null) return { ok: false, error: { code: "room_not_found" } };
      const message = readChatMessage(this.ctx.storage.sql, messageId);
      return message === null
        ? { ok: false, error: { code: "chat_message_not_found" } }
        : { ok: true, value: message };
    });
  }

  hideChatMessage(input: {
    readonly messageId: string;
    readonly hidden: boolean;
  }): Promise<RoomResult<{ readonly hiddenAt: number | null }>> {
    return guard("GameRoom.hideChatMessage", () => {
      if (this.#room === null) return { ok: false, error: { code: "room_not_found" } };
      const sql = this.ctx.storage.sql;
      const value = hideChatMessage(sql, input.messageId, input.hidden, Date.now());
      if (value === null) return { ok: false, error: { code: "chat_message_not_found" } };
      this.#broadcast(readChatMessages(sql), true);
      return { ok: true, value };
    });
  }

  snapshot(input: { readonly playerId: PlayerId | null }): Promise<RoomResult<RoomSnapshot>> {
    return guard("GameRoom.snapshot", () => {
      const { playerId } = input;
      return readSnapshot(this.#room, playerId);
    });
  }

  record(): Promise<RoomResult<RoomRecord>> {
    return guard("GameRoom.record", () => {
      return readRecord(this.#room);
    });
  }

  alarm(): Promise<void> {
    return guard("GameRoom.alarm", async () => {
      this.#alarmAt = null;
      this.#alarmStartedAt = Date.now();
      try {
        if (this.#room === null) {
          await this.#scheduleAlarm();
          return;
        }

        const { fixed, startsAt, tournament } = this.#room;
        const now = Date.now();
        // 期限内の秒読みを、Alarm の遅れで切れた心拍より先に処理する（ADR 0121 決定 3）。
        if (
          fixed === null ||
          startsAt === null ||
          startsAt > fixed.deadlineAt ||
          now < Math.min(fixed.deadlineAt, tournament?.endsAt ?? Infinity)
        ) {
          this.#closeStaleConnections(now);
        }
        this.#processDeadline();
        this.#processDisconnects();
        const movedAt = await this.#playCpuTurn();
        this.#processDisconnects();
        await this.#startDueMatch();
        if (this.#room.fixed?.abortedAt != null) {
          await this.#releaseFixedEntries();
          if (await this.#writeDueIndex()) return;
          await this.#scheduleAlarm();
          return;
        }
        await this.#archiveDueMatch(movedAt);
        const checkedAt = Date.now();
        const presenceAt = this.#presenceCheckAt(readIndex(this.ctx.storage.sql).index_listed);
        if (presenceAt !== null && presenceAt <= checkedAt) this.#syncPresence(checkedAt);
        if (await this.#writeDueIndex(movedAt)) return;
        await this.#scheduleAlarm();
      } catch (error) {
        this.#alarmAt = undefined;
        throw error;
      } finally {
        this.#alarmStartedAt = null;
        this.#cpuThoughtInAlarm = false;
      }
    });
  }

  async #matchStartPaused(
    entry:
      | "GameRoom.ready"
      | "GameRoom.alarm"
      | "GameRoom.createRated"
      | "GameRoom.createTournament",
  ): Promise<boolean> {
    const roomId = this.#room?.values.roomId ?? null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("StartSwitch timeout")), START_SWITCH_TIMEOUT_MS);
      });
      const { pausedUntil } = await Promise.race([
        exports.StartSwitch.getByName(START_SWITCH_NAME).read(),
        timeout,
      ]);
      return pausedUntil !== null && pausedUntil > Date.now();
    } catch {
      logError("start_switch_unavailable", { roomId, entry });
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async #startDueMatch(): Promise<void> {
    const current = this.#room;
    if (current === null) return;
    const { startsAt, fixed, tournament } = current;
    const now = Date.now();
    if (fixed !== null && (fixed.startedAt !== null || fixed.abortedAt !== null)) return;
    // 期限内に終わった秒読みは、Alarm が遅れても有効（ADR 0121 決定 3）。
    const expired = fixedStartExpired(current, now);
    if (tournament === null && expired) {
      this.#abortFixed(current, "deadline", now);
      return;
    }
    const dueAt =
      tournament === null || fixed === null ? startsAt : tournamentStartAt(fixed, startsAt);
    if (dueAt === null) return;
    if (tournament !== null && now >= tournament.endsAt && dueAt >= tournament.endsAt) {
      this.#abortFixed(current, "ended", now);
      return;
    }
    if (dueAt > now) return;

    // 席の表はルームが後から書くので、開始の前にも確かめる。スイッチと並べて読む。
    const [paused, suspended] = await Promise.all([
      this.#matchStartPaused("GameRoom.alarm"),
      expired || canStart(current) ? this.#readSeatSuspensions(current) : new Set<PlayerId>(),
    ]);
    const room = this.#room;
    if (
      room === null ||
      room.startsAt !== startsAt ||
      (fixed !== null && (room.fixed !== fixed || room.seats !== current.seats))
    )
      return;
    const ctx = decideContext();
    const connected = tournament !== null && expired ? this.#connectedHumans(room) : null;
    if (connected?.size === 0) {
      this.#abortFixed(room, "nobody", ctx.now);
      return;
    }
    if (!paused && suspended.size) {
      if (room.seats === current.seats) this.#suspendPlayers(suspended, ctx);
      return;
    }

    if (paused) {
      if (fixed !== null) {
        this.#abortFixed(room, "paused", ctx.now);
        return;
      }
      const { storage } = this.ctx;
      storage.transactionSync(() => {
        storage.sql.exec("UPDATE seats SET ready_at = NULL WHERE ready_at IS NOT NULL");
        storage.sql.exec("UPDATE room SET starts_at = NULL WHERE id = 1");
      });
      this.#room = { ...room, readySeats: new Set(), startsAt: null };
    } else {
      const matchId = crypto.randomUUID();
      const roomId = room.values.roomId;
      let claimed: string[] | null = null;
      let starting = room;
      let startCtx = ctx;
      if (connected !== null) {
        const missing = room.seats.flatMap((occupant) =>
          occupant?.kind === "human" && !connected.has(occupant.playerId)
            ? [occupant.playerId]
            : [],
        );
        starting = { ...replaceTournamentSeats(room, new Set(missing), ctx.now), startsAt: dueAt };
      } else if (!hasFixedPlayingSeats(room) && roomId !== null && canStart(room)) {
        const accountIds = room.seats.flatMap((seat) =>
          seat?.kind === "human" ? [seat.playerId] : [],
        );
        const claim = await claimRoomSeats(
          this.env.DB,
          roomId,
          matchId,
          accountIds,
          START_SWITCH_TIMEOUT_MS,
        );
        const latest = this.#room;
        if (latest?.startsAt !== startsAt || latest.seats !== room.seats) {
          if (claim && claim.claimed !== null)
            await releasePlayingSeatsStatement(this.env.DB, { roomId, matchId }).run();
          return;
        }
        if (claim === null) {
          logError("playing_seats_claim_retry", { roomId });
          const retryAt = Date.now() + COUNTDOWN_MS;
          this.ctx.storage.sql.exec("UPDATE room SET starts_at = ? WHERE id = 1", retryAt);
          this.#room = { ...latest, startsAt: retryAt };
          this.#broadcast();
          return;
        }
        if (claim.blocked.length) {
          for (const id of claim.blocked) this.#leave(id, decideContext());
          return;
        }
        claimed = claim.claimed;
        starting = latest;
        startCtx = decideContext();
      }
      const decision = startRoom(starting, startCtx, matchId);
      if (decision !== null) {
        this.#save(decision, startCtx.now, false);
        if (claimed?.length && roomId !== null) {
          this.ctx.waitUntil(leaveOtherWaitingRooms(this.env.DB, roomId, claimed));
        }
        if (roomId !== null) {
          if (room.rated !== null) await ratedStarted(roomId);
          if (starting.tournament !== null) {
            const { tournamentId, replaced } = starting.tournament;
            await tournamentRoomStarted(tournamentId, { roomId, replaced });
          }
        }
        return;
      }
      if (claimed !== null && roomId !== null) {
        await releasePlayingSeatsStatement(this.env.DB, { roomId, matchId }).run();
        if (starting !== this.#room) return;
      }
      const next = updateCountdown(starting, startCtx.now);
      this.ctx.storage.sql.exec("UPDATE room SET starts_at = ? WHERE id = 1", next.startsAt);
      this.#room = next;
      this.#warmOnCountdown(room, next);
    }
    this.#broadcast();
  }

  async #readSeatSuspensions(room: LoadedRoom): Promise<ReadonlySet<PlayerId>> {
    const players = room.seats.flatMap((seat, index) =>
      seat?.kind === "human" && !room.leftSeats.has(index) ? [seat.playerId] : [],
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("suspensions timeout")), START_SWITCH_TIMEOUT_MS);
      });
      const { results } = await Promise.race([
        this.env.DB.prepare(`
          SELECT account_id FROM account_suspensions
          WHERE account_id IN (SELECT value FROM json_each(?)) AND ${activeSuspensionSql("ends_at", "?")}
        `)
          .bind(JSON.stringify(players), Date.now())
          .all<{ account_id: PlayerId }>(),
        timeout,
      ]);
      return new Set(results.map(({ account_id }) => account_id));
    } catch {
      logError("room_suspensions_unavailable", { roomId: room.values.roomId });
      return new Set();
    } finally {
      clearTimeout(timer);
    }
  }

  #abortFixed(
    room: LoadedRoom,
    reason: NonNullable<FixedRoom["abortReason"]>,
    now: number,
    leaving?: PlayerId,
  ): void {
    const { fixed } = room;
    const table = fixedTable(room);
    if (fixed === null || table === null || fixed.abortedAt !== null) return;
    const returnees = [...this.#connectedHumans(room)].filter((id) => id !== leaving);
    const { storage } = this.ctx;
    storage.transactionSync(() => {
      if (this.#room !== null) writeTournamentReplacements(storage.sql, this.#room, room, now);
      storage.sql.exec(
        `UPDATE ${table} SET aborted_at = ?, abort_reason = ?, returnees = ?, release_retry_at = ?`,
        now,
        reason,
        JSON.stringify(returnees),
        now,
      );
      storage.sql.exec("UPDATE room SET starts_at = NULL WHERE id = 1");
    });
    this.#room = {
      ...room,
      startsAt: null,
      fixed: { ...fixed, abortedAt: now, abortReason: reason, returnees, releaseRetryAt: now },
    };
    if (table === "rated" && (reason === "deadline" || reason === "paused" || reason === "left"))
      this.#recordUsage({
        name: "rated_aborted",
        gameId: usageGame(room.values.gameId),
        reason,
        returnees: returnees.length,
      });
    this.#broadcast();
    this.#scheduleAlarmInBackground();
  }

  async #releaseFixedEntries(): Promise<void> {
    const room = this.#room;
    if (room === null) return;
    const { fixed, tournament } = room;
    const table = fixedTable(room);
    const roomId = room.values.roomId;
    if (
      table === null ||
      fixed === null ||
      roomId === null ||
      fixed.releaseRetryAt === null ||
      fixed.releaseRetryAt > Date.now() ||
      fixed.releasedAt !== null
    )
      return;
    const { sql } = this.ctx.storage;
    try {
      if (table === "rated") await releaseRatedRoom(this.env.DB, roomId);
      else await releasePlayingSeatsStatement(this.env.DB, { roomId }).run();
    } catch (error) {
      const attempts = fixed.releaseAttempts + 1;
      const retryAt = Date.now() + retryDelay(attempts);
      sql.exec(`UPDATE ${table} SET release_attempts = ?, release_retry_at = ?`, attempts, retryAt);
      if (this.#room !== null) {
        this.#room = {
          ...this.#room,
          fixed: { ...fixed, releaseAttempts: attempts, releaseRetryAt: retryAt },
        };
      }
      logError("rated_release_failed", { roomId, attempts }, error);
      return;
    }
    const releasedAt = Date.now();
    sql.exec(`UPDATE ${table} SET released_at = ?, release_retry_at = NULL`, releasedAt);
    if (this.#room !== null) {
      this.#room = {
        ...this.#room,
        fixed: { ...fixed, releasedAt, releaseRetryAt: null },
      };
    }
    if (tournament === null) {
      await ratedAborted(roomId, fixed.returnees);
    } else {
      const { abortReason, returnees } = fixed;
      if (abortReason !== null && abortReason !== "deadline") {
        await tournamentRoomAborted(tournament.tournamentId, {
          roomId,
          reason: abortReason,
          returnees,
        });
      }
    }
    for (const ws of this.ctx.getWebSockets()) {
      try {
        sendRoomMessage(ws, { type: tournament === null ? "rated_aborted" : "tournament_aborted" });
      } catch {
        // 接続が閉じていても、ほかの接続への通知と片付けを続ける（ADR 0121 決定 3）。
      }
    }
  }

  #presenceCheckAt(listed: number): number | null {
    return this.#room?.matchPlayers.length === 0 && listed === 1
      ? this.#lastPresenceCheck + PRESENCE_CHECK_MS
      : null;
  }

  #listed(room: LoadedRoom, now: number): number {
    if (room.tournament !== null) return 0;
    if (room.matchPlayers.length > 0) return 1;
    if (room.fixed !== null) return 0;
    this.#lastPresenceCheck = now;
    return Number(this.#connectedHumans(room).size > 0);
  }

  #connectedHumans(room: LoadedRoom): ReadonlySet<PlayerId> {
    return connectedHumans(room, this.ctx.getWebSockets(), this.#closedSockets);
  }

  #syncConnections(now: number, lastSeen?: ReadonlyMap<PlayerId, number>): boolean {
    const room = this.#room;
    if (room === null) return false;
    const connected = this.#connectedHumans(room);
    const disconnectedAt = room.seats.map((occupant, seat) =>
      occupant?.kind !== "human" || room.leftSeats.has(seat) || connected.has(occupant.playerId)
        ? null
        : (room.disconnectedAt[seat] ?? lastSeen?.get(occupant.playerId) ?? now),
    );
    if (disconnectedAt.every((at, seat) => at === room.disconnectedAt[seat])) return false;
    const readySeats = new Set(room.readySeats);
    const { storage } = this.ctx;
    this.#room = storage.transactionSync(() => {
      for (const [seat, at] of disconnectedAt.entries()) {
        if (at !== room.disconnectedAt[seat]) {
          if (at !== null) readySeats.delete(seat);
          storage.sql.exec(
            "UPDATE seats SET disconnected_at = ?, ready_at = CASE WHEN ? IS NULL THEN ready_at ELSE NULL END WHERE seat = ?",
            at,
            at,
            seat,
          );
        }
      }
      const next = updateCountdown({ ...room, disconnectedAt, readySeats }, now);
      if (next.startsAt !== room.startsAt) {
        storage.sql.exec("UPDATE room SET starts_at = ? WHERE id = 1", next.startsAt);
      }
      return next;
    });
    this.#warmOnCountdown(room, this.#room);
    return true;
  }

  #warmOnCountdown(previous: LoadedRoom | null, room: LoadedRoom): void {
    const { ratedCpu } = room.game;
    if (
      this.#ratedCpuWarmRequested ||
      previous?.startsAt != null ||
      room.startsAt === null ||
      ratedCpu?.warm === undefined
    )
      return;
    const tierIds = room.seats.flatMap((seat) => {
      const tierId = seat?.kind === "cpu" ? ratedCpuTierId(seat.level) : null;
      return tierId === null ? [] : [tierId];
    });
    if (tierIds.length === 0) return;
    this.#ratedCpuWarmRequested = true;
    this.ctx.waitUntil(
      Promise.resolve()
        .then(() => ratedCpu.warm?.(tierIds))
        .catch(() => {}),
    );
  }

  #liveConnections(room: LoadedRoom, now: number): LiveConnection<WebSocket>[] {
    const live: LiveConnection<WebSocket>[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN || this.#closedSockets.has(ws)) continue;
      const { playerId, acceptedAt, source } = ws.deserializeAttachment() as RoomAttachment;
      const lastSeen = Math.max(
        acceptedAt,
        this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0,
      );
      live.push({
        socket: ws,
        playerId,
        acceptedAt,
        ...(source === undefined ? {} : { source }),
        stale: lastSeen + HEARTBEAT_TIMEOUT_MS <= now,
        seated: playerId !== null && activeSeatOf(room, playerId) !== null,
      });
    }
    return live;
  }

  #heartbeats(room: LoadedRoom, now: number) {
    return checkHeartbeats(
      room,
      this.ctx.getWebSockets(),
      this.#closedSockets,
      (ws) => this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime(),
      now,
    );
  }

  #closeStaleConnections(now: number): void {
    const room = this.#room;
    if (room === null) return;
    const { stale } = this.#heartbeats(room, now);
    const lastSeen = new Map<PlayerId, number>();
    for (const { ws, playerId, lastSeen: at } of stale) {
      this.#closedSockets.add(ws);
      ws.close(4000, "heartbeat_timeout");
      lastSeen.set(playerId, Math.max(lastSeen.get(playerId) ?? at, at));
    }
    const changed = this.#syncConnections(now, lastSeen);
    if (changed) this.#broadcast();
    if (changed || stale.length > 0) this.#syncPresence(now);
    if (
      stale.length > 0 &&
      room.fixed != null &&
      readMatch(this.ctx.storage.sql)?.archived_at != null
    ) {
      this.#markVacatedIfEmpty(now);
    }
  }

  #processDisconnects(): void {
    while (this.#room !== null) {
      const ctx = decideContext();
      const decision = passDisconnect(this.#room, ctx);
      if (decision === null) return;
      this.#save(decision, ctx.now, false);
    }
  }

  #markVacatedIfEmpty(now: number): void {
    const room = this.#room;
    if (room === null || (room.matchPlayers.length > 0 && room.game.outcome(room.state) === null)) {
      return;
    }
    if (this.#connectedHumans(room).size === 0) {
      this.ctx.storage.sql.exec("UPDATE room SET vacated_at = ? WHERE id = 1", now);
    }
  }

  #markIndex(listed: number, now: number): void {
    this.ctx.storage.sql.exec(
      "UPDATE room SET index_listed = ?, index_retry_at = COALESCE(index_retry_at, ?) WHERE id = 1",
      listed,
      now,
    );
    this.#indexGeneration++;
  }

  #syncPresence(now: number): boolean {
    const room = this.#room;
    if (room === null) return false;
    const listed = this.#listed(room, now);
    if (listed === readIndex(this.ctx.storage.sql).index_listed) return false;
    this.#markIndex(listed, now);
    return true;
  }

  async #writeDueIndex(movedAt?: number): Promise<boolean> {
    const room = this.#room;
    if (room === null || this.#indexWriting) return false;
    const { sql } = this.ctx.storage;
    const index = readIndex(sql);
    const now = Math.max(Date.now(), movedAt ?? 0);
    const cleanupAt = this.#cleanupAt();
    const cleanup = cleanupAt !== null && cleanupAt <= now;
    if (index.index_retry_at === null ? !cleanup : index.index_retry_at > now) return false;

    this.#indexWriting = true;
    const generation = this.#indexGeneration;
    try {
      try {
        const match = readMatch(sql);
        await writeOpenRoom(
          this.env.DB,
          room,
          index.index_listed,
          cleanup || match?.ended_at != null,
          now,
          cleanup ? null : match?.id,
          decideContext(),
        );
      } catch (error) {
        const attempts = index.index_attempts + 1;
        sql.exec(
          "UPDATE room SET index_attempts = ?, index_retry_at = ?",
          attempts,
          Date.now() + retryDelay(attempts),
        );
        logError("open_room_index_failed", { roomId: room.values.roomId, attempts }, error);
        return false;
      }

      if (cleanup) {
        // D1 を待つ間にルームが更新されていれば、削除した行を次の Alarm で書き直す。
        const currentCleanupAt = this.#cleanupAt();
        if (currentCleanupAt !== null && currentCleanupAt <= Math.max(Date.now(), now)) {
          await this.ctx.blockConcurrencyWhile(async () => {
            this.#recordClosedUnstarted(room);
            this.#room = null;
            for (const ws of this.ctx.getWebSockets()) ws.close(1000, "room_closed");
            await this.ctx.storage.deleteAll();
            await this.#writeAlarm(null);
          });
          return true;
        }
      }

      sql.exec(
        "UPDATE room SET index_attempts = 0, index_retry_at = ?",
        !cleanup && generation === this.#indexGeneration ? null : Date.now(),
      );
      return false;
    } finally {
      this.#indexWriting = false;
    }
  }

  #processDeadline(): void {
    const room = this.#room;
    if (room === null) return;
    const ctx = decideContext();
    const before = roomDeadline(room);
    if (before === null || before > ctx.now || before === this.#brokenDeadline) return;
    this.#save(passDeadline(room, ctx), ctx.now, false);
    const deadline = roomDeadline(this.#room);
    if (deadline === null || deadline > ctx.now) return;
    // onDeadline の事後条件に反する。同じ期限で起き続けないよう、この期限だけ Alarm の時刻から外す。
    // 心拍の見回り、切断の期限、在室の見直しなど、ほかの用途の Alarm は続ける（ADR 0044）。
    logError("deadline_left_over", { gameId: room.values.gameId, deadline });
    this.#brokenDeadline = deadline;
    this.#excludeRated("rules_error");
  }

  /** 事後条件に反した期限を除いた、ゲームの次の期限。 */
  #gameDeadline(room: LoadedRoom): number | null {
    const deadline = roomDeadline(room);
    return deadline === this.#brokenDeadline ? null : deadline;
  }

  #excludeRated(reason: "cpu_error" | "rules_error"): void {
    const room = this.#room;
    if (room?.rated == null || room.rated.exclusion !== null || room.rated.result !== null) return;
    this.ctx.storage.sql.exec(
      "UPDATE rated SET exclusion = ? WHERE exclusion IS NULL AND result IS NULL",
      reason,
    );
    this.#room = { ...room, rated: { ...room.rated, exclusion: reason } };
  }

  #updateCpuTurns(since: number | null, moved = false): void {
    const room = this.#room;
    const pending =
      room !== null && room.matchPlayers.length > 0 && room.game.outcome(room.state) === null
        ? room.game
            .pendingSeats(room.state)
            .filter((seat) => room.matchPlayers[seat]?.kind === "cpu")
        : [];
    for (const seat of this.#cpuTurns.keys()) {
      if (!pending.includes(seat)) this.#cpuTurns.delete(seat);
    }
    if (room === null) return;
    for (const seat of pending) {
      const version = gameVersion(room.game.view(room.state, { kind: "seat", seat }));
      const turn = this.#cpuTurns.get(seat);
      if (turn?.version !== version) {
        this.#cpuTurns.set(seat, { since, version });
      } else if (moved) {
        this.#cpuTurns.set(seat, { ...turn, since });
      }
    }
  }

  #hasDueCpuTurn(): boolean {
    const room = this.#room;
    if (room === null || (room.fixed === null && room.game.cpu === undefined)) return false;
    const now = Date.now();
    return [...this.#cpuTurns].some(
      ([seat, turn]) =>
        (turn.since ?? now) <= now && this.#cpuTurnReady(room, seat, turn.failedVersion),
    );
  }

  #cpuTurnReady(room: LoadedRoom, seat: Seat, failedVersion: string | undefined): boolean {
    return (
      failedVersion === undefined ||
      gameVersion(room.game.view(room.state, { kind: "seat", seat })) !== failedVersion
    );
  }

  async #playCpuTurn(): Promise<number | undefined> {
    if (!this.#hasDueCpuTurn()) return;
    // 前の手（人間の手も）の配信は、保存が確定するまで output gate で止まる。確定の知らせも送信も、
    // isolate の同じ 1 本の処理で進むので、すぐ同期の計算を始めると、計算が終わるまで配信が出ない。
    // そこで、確定を待ってから考える。sync() の続きが送信より先に走るおそれがあるため、短く譲って
    // 送信の番を先に回す（手元の workerd では起きず確かめられないので、本番の測りで確かめる）。
    await this.ctx.storage.sync();
    await scheduler.wait(OUTPUT_FLUSH_YIELD_MS);
    // I/O のあとなので、ここで読む時刻は本番でも新しい。
    const flushedAt = Date.now();
    const room = this.#room;
    if (room === null || (room.fixed === null && room.game.cpu === undefined)) return;
    const ctx = decideContext();
    const due = [...this.#cpuTurns]
      .toSorted(([left], [right]) => left - right)
      .find(
        ([seat, turn]) =>
          (turn.since ?? ctx.now) <= ctx.now && this.#cpuTurnReady(room, seat, turn.failedVersion),
      );
    if (due === undefined) return;
    const [seat, turn] = due;
    const occupant = room.matchPlayers[seat];
    if (occupant?.kind !== "cpu") return;
    const view = room.game.view(room.state, { kind: "seat", seat });
    const version = gameVersion(view);
    // 間は、前の手の配信が外へ出た時刻に近い値から数える。人間の操作などで手番になったときは、
    // その時刻（保存と同時）を使う。CPU が続くときと起き直したときは、配信を外へ出した後の時刻を使う。
    const base = turn.since ?? flushedAt;
    // 思考後の Workers の時計は、次の手の間隔の基準に使えない。
    this.#cpuThoughtInAlarm = true;
    const turnDeadline = this.#gameDeadline(room);
    const timeLimitMs =
      turnDeadline === null
        ? ENGINE_BUDGET_MS
        : Math.max(0, Math.min(ENGINE_BUDGET_MS, turnDeadline - ctx.now - SUBSTITUTE_RESERVE_MS));
    const substitute = room.game.cpu;
    let tierId = ratedCpuTierId(occupant.level);
    let level = occupant.level;
    if (
      tierId !== null &&
      substitute !== undefined &&
      (room.rated?.exclusion === "cpu_error" || this.#substituted)
    ) {
      tierId = null;
      level = substitute.levels.at(-1);
    }

    let waitedUntil = ctx.now;
    while (true) {
      let action: unknown = null;
      let failure: { code: string; attempts?: number } = { code: "null" };
      try {
        action = await chooseCpuAction(room.game, view, seat, level, ctx.random, tierId, {
          timeLimitMs,
        });
      } catch (error) {
        if (room.fixed === null) throw error;
        failure =
          error instanceof EngineFailure
            ? { code: error.code, attempts: error.attempts }
            : { code: "error" };
      }

      const current = this.#room;
      if (current === null || this.#cpuTurns.get(seat) !== turn) return;

      const canSubstitute = tierId !== null && substitute !== undefined;
      let rejection: string | undefined;
      if (action !== null || !canSubstitute) {
        const afterThinking = decideContext();
        const allHumansOut =
          current.fixed !== null &&
          current.matchPlayers.every(
            (player, index) =>
              player.kind === "cpu" || !hasActiveSeat(current, index, afterThinking),
          );
        const delay = current.values.cpuMoveDelayMs;
        const target = base + (allHumansOut ? Math.min(delay, CPU_FAST_MOVE_GAP_MS) : delay);
        const wait =
          Math.min(target, this.#gameDeadline(current) ?? target) -
          Math.max(afterThinking.now, waitedUntil);
        if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));

        const ready = this.#room;
        if (ready === null || this.#cpuTurns.get(seat) !== turn) return;

        // 待ったあとも時計が進まない場合は、持ち時間から待った分を引く。
        const ctxAfterWait = decideContext();
        const moveCtx = { ...ctxAfterWait, now: Math.max(ctxAfterWait.now, target, waitedUntil) };
        waitedUntil = moveCtx.now;
        const deadline = this.#gameDeadline(ready);
        if (
          deadline !== null &&
          deadline <= moveCtx.now &&
          (action !== null || room.fixed === null)
        ) {
          // 次の Alarm で、着手より先にこの期限を処理する。
          return;
        }
        if (action !== null) {
          const result = actAsCpu(ready, seat, action, moveCtx, version);
          if (result.ok && result.value.change !== undefined) {
            this.#save(result, moveCtx.now, false);
            return moveCtx.now;
          }
          if (!result.ok) {
            if (result.error.code === "stale") return;
            rejection = result.error.code;
            failure = { code: `rejected:${rejection}` };
          } else {
            failure = { code: "rejected:no_change" };
          }
        }
      }

      this.#excludeRated("cpu_error");
      if (tierId === null || substitute === undefined) {
        logError("cpu_move_save_failed", {
          gameId: room.values.gameId,
          seat,
          version,
          ...(rejection === undefined ? {} : { code: rejection }),
        });
        turn.failedVersion = version;
        return;
      }

      this.#substituted = true;
      logError("rated_cpu_substituted", { gameId: room.values.gameId, seat, ...failure });
      const nextDeadline = this.#gameDeadline(current);
      if (nextDeadline !== null && nextDeadline <= Date.now()) return;
      tierId = null;
      level = substitute.levels.at(-1);
    }
  }

  async #prepareRatedMatch(
    rated: RatedRoom,
    roomId: string,
    matchId: string,
    gameId: string,
    now: number,
  ): Promise<RatedArchive> {
    const db = this.env.DB;
    if (rated.exclusion !== null || rated.result === null) {
      return {
        exclusion: rated.exclusion ?? "rating_error",
        statements: [releaseRoomEntriesStatement(db, roomId)],
      };
    }
    // 保存の応答が失われても、先に確定した除外は変えない（ADR 0121 決定 8）。
    const archivedExclusion = await db
      .prepare("SELECT rating_exclusion FROM matches WHERE id = ?")
      .bind(matchId)
      .first<string>("rating_exclusion");
    if (archivedExclusion !== null) {
      return {
        exclusion: archivedExclusion,
        statements: [releaseRoomEntriesStatement(db, roomId)],
      };
    }
    const { exclusion, conflicts, statements } = await prepareRatedArchive(db, {
      roomId,
      matchId,
      gameId,
      changes: rated.result.filter((change) => change !== null),
      now,
    });
    if (exclusion === "rating_conflict")
      logError("rating_conflict", { matchId, conflicts: conflicts.length });
    return { exclusion, statements };
  }

  async #archiveDueMatch(movedAt?: number): Promise<void> {
    const room = this.#room;
    if (room === null) return;
    const { sql } = this.ctx.storage;
    const match = readMatch(sql);
    // 時計が止まっていても、この Alarm で終わった対局はそのまま保存する。
    const now = Math.max(Date.now(), movedAt ?? 0);
    if (match === undefined || match.ended_at === null) return;
    if (match.archived_at !== null) {
      if (room.fixed === null) this.#returnToWaiting(now);
      return;
    }
    if (match.archive_retry_at === null || match.archive_retry_at > now) return;

    let rated: RatedArchive | undefined;
    let savedMatch: SavedMatch;
    try {
      const outcome = room.game.outcome(room.state);
      if (outcome === null) throw new Error("保存待ちの対局が終局していない");
      // 終局後の RPC は対局を変更せず、保存済みになるまで片付けも行わない。
      const { roomId, gameId, rulesVersion, seatCount } = room.values;
      const { settings } = sql.exec<{ settings: string }>("SELECT settings FROM room").one();
      const events = sql.exec<{ event: string }>("SELECT event FROM events ORDER BY seq").toArray();
      if (room.rated !== null) {
        if (roomId === null) throw new Error("レート戦のルーム ID がありません");
        rated = await this.#prepareRatedMatch(room.rated, roomId, match.id, gameId, now);
      }
      const eventsJson = "[" + events.map(({ event }) => event).join(",") + "]";
      const archivedEvents = JSON.parse(eventsJson);
      const publicId = await archiveMatch(this.env.DB, {
        ...(rated === undefined ? {} : { rated }),
        id: match.id,
        roomId,
        tournamentId: room.tournament?.tournamentId ?? null,
        tournamentPoints:
          room.tournament === null
            ? []
            : (room.tournament.points ??
              tournamentPoints(match.id, gameId, room.matchPlayers, outcome)),
        gameId,
        rulesVersion,
        seatCount,
        startedAt: match.started_at,
        endedAt: match.ended_at,
        settingsJson: settings,
        eventsJson,
        moves: replayMoveCount(room.game, archivedEvents),
        players: room.matchPlayers,
        turnOrder: room.game.turnOrder?.(room.state) ?? null,
        knockouts: room.game.knockouts?.(room.state, archivedEvents) ?? null,
        tactics:
          room.game.tactics?.({ settings: JSON.parse(settings), events: archivedEvents }) ?? null,
        outcome,
      });
      savedMatch = { matchId: match.id, publicId, outcome, players: room.matchPlayers };
    } catch (error) {
      const attempts = match.archive_attempts + 1;
      const delay = retryDelay(attempts);
      sql.exec(
        "UPDATE match SET archive_attempts = ?, archive_retry_at = ? WHERE id = ?",
        attempts,
        Math.max(Date.now(), now) + delay,
        match.id,
      );
      logError(
        "match_archive_failed",
        { matchId: match.id, roomId: room.values.roomId, attempts },
        error,
      );
      return;
    }
    const archivedAt = Math.max(Date.now(), now);
    if (readMatch(sql)?.id !== match.id) return;
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.kv.put(savedMatchKey, savedMatch);
      sql.exec("UPDATE match SET archived_at = ? WHERE id = ?", archivedAt, match.id);
      if (rated?.exclusion === "rating_conflict") {
        sql.exec("UPDATE rated SET exclusion = ? WHERE exclusion IS NULL", rated.exclusion);
      }
      if (room.fixed !== null) this.#markVacatedIfEmpty(archivedAt);
    });
    this.#recordUsage(matchEnded(room, match.started_at, match.ended_at));
    if (room.fixed === null) this.#returnToWaiting(archivedAt);
    else {
      const current = this.#room;
      if (current?.fixed == null) return;
      this.#room = {
        ...current,
        savedMatch,
        fixedSaved: true,
        rated:
          rated?.exclusion === "rating_conflict" && current.rated !== null
            ? { ...current.rated, exclusion: rated.exclusion }
            : current.rated,
      };
      const roomId = room.values.roomId;
      if (room.tournament !== null && roomId !== null) {
        const { tournamentId } = room.tournament;
        await tournamentRoomSaved(tournamentId, { roomId, matchId: match.id });
      }
      this.#broadcast();
    }
  }

  #returnToWaiting(now: number): void {
    const { storage } = this.ctx;
    const { sql } = storage;
    this.#room = storage.transactionSync(() => {
      sql.exec("DROP TABLE events");
      sql.exec(EVENTS_TABLE_SQL);
      sql.exec("DELETE FROM match_players");
      sql.exec("DELETE FROM match");
      sql.exec("DELETE FROM seats WHERE left_at IS NOT NULL");
      sql.exec("UPDATE seats SET ready_at = NULL WHERE ready_at IS NOT NULL");
      sql.exec(
        "UPDATE seats SET disconnected_at = ? WHERE kind = 'human' AND disconnected_at IS NOT NULL",
        now,
      );
      sql.exec("UPDATE room SET starts_at = NULL, updated_at = ? WHERE id = 1", now);
      const loaded = loadRoom(storage);
      if (loaded === null) throw new Error("待機に戻すルームが見つからない");
      const room = updateCountdown(settleHost(loaded), now);
      sql.exec(
        "UPDATE room SET host_id = ?, host_left = ? WHERE id = 1",
        room.values.hostId,
        Number(room.values.hostLeft),
      );
      this.#markIndex(this.#listed(room, now), now);
      return room;
    });
    this.#brokenDeadline = null;
    this.#syncConnections(now);
    this.#markVacatedIfEmpty(now);
    this.#updateCpuTurns(this.#cpuThoughtInAlarm ? null : now);
    this.#scheduleAlarmInBackground();
    this.#broadcast();
  }

  /** 計測の失敗で対局や入室を止めない（writeUsage が失敗を飲み込む）。 */
  #recordUsage(event: UsageEvent | null): void {
    if (event !== null) writeUsage(this.env.USAGE_EVENTS, event);
  }

  /** 計測を入れたあとに作られ、対局を一度も始めなかったルームを、片付けるときに数える。 */
  #recordClosedUnstarted(room: LoadedRoom): void {
    if (room.fixed !== null) return;
    try {
      const { kv, sql } = this.ctx.storage;
      if (kv.get(createdKey) !== true || kv.get(startedKey) === true) return;
      const { created_at } = sql.exec<{ created_at: number }>("SELECT created_at FROM room").one();
      this.#recordUsage(roomClosedUnstarted(room, created_at, Date.now()));
    } catch (error) {
      logError("usage_event_failed", { entry: "room_closed_unstarted" }, error);
    }
  }

  #cleanupAt(): number | null {
    const room = this.#room;
    if (room === null) return null;
    const { sql } = this.ctx.storage;
    if (room.fixed?.abortedAt != null) return room.fixed.releasedAt;
    if (room.fixed !== null && room.fixed.startedAt === null) return null;
    if (room.matchPlayers.length > 0 && readMatch(sql)?.archived_at == null) return null;
    const { updated_at, vacated_at } = sql
      .exec<{ updated_at: number; vacated_at: number | null }>(
        "SELECT updated_at, vacated_at FROM room",
      )
      .one();
    if (vacated_at !== null && this.#connectedHumans(room).size === 0) return vacated_at;
    return updated_at + ROOM_RETENTION_MS;
  }

  #scheduleAlarmInBackground(): void {
    void this.#scheduleAlarm().catch((error: unknown) => {
      logError("background_failed", { entry: "GameRoom.scheduleAlarm" }, error);
    });
  }

  #scheduleAlarm(): Promise<void> {
    const { storage } = this.ctx;
    if (this.#room === null) return this.#writeAlarm(null);
    const match = readMatch(storage.sql);
    const retryAt =
      match?.ended_at != null && match.archived_at === null ? match.archive_retry_at : null;
    const room = this.#room;
    const now = Date.now();
    const cpuTimes = [...this.#cpuTurns].flatMap(([seat, turn]) =>
      this.#cpuTurnReady(room, seat, turn.failedVersion) ? [turn.since ?? now] : [],
    );
    const index = readIndex(storage.sql);
    const indexAt = index.index_retry_at;
    const cleanupAt = this.#cleanupAt();
    const cleanup = cleanupAt === null ? null : Math.max(cleanupAt, indexAt ?? 0);
    const heartbeat = this.#heartbeats(room, now);
    const times = [
      this.#gameDeadline(room),
      disconnectDeadline(room),
      heartbeat.stale.length > 0 ? now : heartbeat.nextAt,
      ...cpuTimes,
      retryAt,
      room.startsAt,
      room.fixed?.startedAt === null && room.fixed.abortedAt === null
        ? Math.min(room.fixed.deadlineAt, room.tournament?.endsAt ?? Infinity)
        : null,
      room.fixed?.releaseRetryAt ?? null,
      room.fixed === null && match?.archived_at != null && match.ended_at !== null ? now : null,
      indexAt,
      cleanup,
      this.#presenceCheckAt(index.index_listed),
    ].filter((time): time is number => time !== null);
    if (times.length === 0) {
      if (this.#alarmAt === null) return Promise.resolve();
      return this.#writeAlarm(null);
    }
    const at = Math.min(...times);
    const startedAt = this.#alarmStartedAt;
    if (
      startedAt === null &&
      typeof this.#alarmAt === "number" &&
      now < this.#alarmAt &&
      this.#alarmAt <= at
    ) {
      return Promise.resolve();
    }
    // 本番では同じ時刻を入れると次の Alarm が鳴らない。過ぎた時刻は 1 ms 後にずらす。
    const nextAt = startedAt !== null && at <= startedAt ? startedAt + 1 : at;
    return this.#writeAlarm(nextAt);
  }

  /**
   * Alarm を掛ける（null なら消す）。掛けた時刻をメモリに持ち、要らない掛け直しを省く（ADR 0144）。
   * 失敗したら時刻を「分からない」に戻し、次の機会に必ず掛け直す。
   */
  #writeAlarm(at: number | null): Promise<void> {
    const { storage } = this.ctx;
    this.#alarmAt = at;
    try {
      const written = at === null ? storage.deleteAlarm() : storage.setAlarm(at);
      return written.catch((error: unknown) => {
        this.#alarmAt = undefined;
        throw error;
      });
    } catch (error) {
      this.#alarmAt = undefined;
      throw error;
    }
  }

  endSession({
    playerId,
    session,
    exceptSession,
    reason = "session_ended",
  }: EndSessionInput): Promise<void> {
    return guard("GameRoom.endSession", () => {
      if (this.#room === null) return;
      deleteRoomTickets(this.ctx.storage.kv, playerId, session, exceptSession);
      for (const ws of this.ctx.getWebSockets()) {
        if (ws.readyState !== WebSocket.OPEN || this.#closedSockets.has(ws)) continue;
        const attachment = ws.deserializeAttachment() as RoomAttachment;
        if (attachment.playerId !== playerId) continue;
        if (exceptSession !== undefined && attachment.session === exceptSession) continue;
        if (
          session !== undefined &&
          attachment.session !== undefined &&
          attachment.session !== session
        )
          continue;
        ws.close(sessionClose[reason].code, reason);
        this.#closeSocket(ws);
      }
    });
  }

  issueTicket(
    input: Parameters<GameRoomRpc["issueTicket"]>[0],
  ): Promise<RoomResult<{ readonly ticket: string }>> {
    return guard("GameRoom.issueTicket", () => {
      const { playerId, session } = input;
      if (this.#room === null) return { ok: false, error: { code: "room_not_found" } };
      return {
        ok: true,
        value: { ticket: issueRoomTicket(this.ctx.storage.kv, playerId, session) },
      };
    });
  }

  fetch(request: Request): Promise<Response> {
    return guard("GameRoom.fetch", async () => {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response(null, { status: 426 });
      }
      if (this.#room === null) return new Response(null, { status: 401 });
      const source = await connectionSource(this.ctx.storage.kv, request);
      // ここから先は待たずに進める。数えて、受けて、古い接続を閉じるまでを 1 つの処理にする。
      if (this.#room === null) return new Response(null, { status: 401 });
      const token = readTicket(request);
      const ticket = token ? consumeRoomTicket(this.ctx.storage.kv, token) : null;
      if (ticket === null) return new Response(null, { status: 401 });

      const { playerId, session } = ticket;
      const now = Date.now();
      const admission = admitConnection(this.#liveConnections(this.#room, now), {
        playerId,
        source,
        seated: playerId !== null && activeSeatOf(this.#room, playerId) !== null,
      });
      const { 0: client, 1: server } = new WebSocketPair();
      if (!admission.ok) {
        server.accept();
        server.close(ROOM_FULL_CLOSE.code, ROOM_FULL_CLOSE.reason);
        return new Response(null, { status: 101, webSocket: client });
      }
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({
        playerId,
        acceptedAt: now,
        ...(session === undefined ? {} : { session }),
        ...(playerId === null ? { source } : {}),
      } satisfies RoomAttachment);
      // 新しい接続を受けたあとで古い接続を閉じるので、席の人の生きた接続は 0 本にならない。
      for (const ws of admission.replaced) {
        this.#closedSockets.add(ws);
        ws.close(REPLACED_CLOSE.code, REPLACED_CLOSE.reason);
      }
      // 心拍の途絶えた観戦者の接続は、場所が要るときにだけ閉じる。席の人の分は見回りが閉じる。
      for (const ws of admission.stale) {
        this.#closedSockets.add(ws);
        ws.close(4000, "heartbeat_timeout");
      }
      const changed = this.#syncConnections(now);
      const result = readSnapshot(this.#room, playerId);
      if (!result.ok) return new Response(null, { status: 404 });
      if (changed) this.#broadcast();
      else sendRoomMessage(server, { type: "snapshot", serverNow: now, snapshot: result.value });
      sendRoomMessage(server, {
        type: "chat",
        replace: true,
        messages: readChatMessages(this.ctx.storage.sql),
      });
      // 退室していない席の人間が戻れば、片付けの予定を取り消す（ADR 0039 決定 5）。
      const seated = result.value.yourSeat !== null;
      if (seated) {
        this.ctx.storage.sql.exec("UPDATE room SET vacated_at = NULL WHERE vacated_at IS NOT NULL");
      }
      if (this.#syncPresence(now) || seated || changed) this.#scheduleAlarmInBackground();
      return new Response(null, { status: 101, webSocket: client });
    });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    return guard("GameRoom.webSocketMessage", async () => {
      if (this.#closedSockets.has(ws)) return;
      const now = Date.now();
      const { state, decision } = countMessage(this.#messageLimits.get(ws), now);
      this.#messageLimits.set(ws, state);
      if (decision === "close") {
        ws.close(1008, "rate_limited");
        this.#logMessageLimitClose(now);
        this.#closeSocket(ws);
        return;
      }
      const size = typeof message === "string" ? message.length : message.byteLength;
      if (size > MAX_SOCKET_MESSAGE_SIZE) {
        sendRoomMessage(ws, {
          type: "result",
          requestId: null,
          result: { ok: false, error: { code: "message_too_large" } },
        });
        return;
      }
      const { requestId, input } = parseClientMessage(message);
      const result: RoomResult<null> =
        decision === "reject"
          ? { ok: false, error: { code: "rate_limited" } }
          : input === undefined
            ? { ok: false, error: { code: "invalid_message" } }
            : await this.#handleMessage(ws.deserializeAttachment() as RoomAttachment, input);
      sendRoomMessage(ws, { type: "result", requestId, result });
    });
  }

  #logMessageLimitClose(now: number): void {
    this.#pendingMessageLimitCloses++;
    if (
      this.#lastMessageLimitLog !== null &&
      now - this.#lastMessageLimitLog < MESSAGE_LIMIT_LOG_INTERVAL_MS
    )
      return;
    logError("ws_message_limited", {
      roomId: this.#room?.values.roomId ?? null,
      count: this.#pendingMessageLimitCloses,
    });
    this.#lastMessageLimitLog = now;
    this.#pendingMessageLimitCloses = 0;
  }

  webSocketClose(ws: WebSocket): Promise<void> {
    return guard("GameRoom.webSocketClose", () => this.#closeSocket(ws));
  }

  webSocketError(ws: WebSocket): Promise<void> {
    return guard("GameRoom.webSocketError", () => this.#closeSocket(ws));
  }

  #closeSocket(ws: WebSocket): void {
    if (this.#closedSockets.has(ws)) return;
    this.#closedSockets.add(ws);
    const now = Date.now();
    const changed = this.#syncConnections(now);
    if (changed) this.#broadcast();
    const room = this.#room;
    const { playerId } = ws.deserializeAttachment() as RoomAttachment;
    const seated = room !== null && activeSeatOf(room, playerId) !== null;
    if (seated && room?.fixed != null && readMatch(this.ctx.storage.sql)?.archived_at != null) {
      this.#markVacatedIfEmpty(now);
    }
    if (this.#syncPresence(now) || changed || seated) this.#scheduleAlarmInBackground();
  }

  async #handleMessage(
    { playerId, session }: RoomAttachment,
    input: ClientMessage,
  ): Promise<RoomResult<null>> {
    if (playerId === null) {
      const hostOnly =
        input.type === "removePlayer" ||
        input.type === "addCpu" ||
        input.type === "removeCpu" ||
        input.type === "updateSettings";
      return { ok: false, error: { code: hostOnly ? "not_host" : "not_seated" } };
    }

    if (input.type === "chat" || input.type === "stamp") {
      if (this.#room?.fixed?.abortedAt != null) {
        return { ok: false, error: { code: fixedRoomError(this.#room) } };
      }
      const { storage } = this.ctx;
      const message =
        input.type === "chat"
          ? { kind: "text" as const, text: input.text }
          : { kind: "stamp" as const, stamp: input.stamp };
      const posted = storage.transactionSync(() =>
        postChat(storage.sql, this.#room, playerId, message, Date.now(), () => crypto.randomUUID()),
      );
      if (!posted.ok) return posted;
      this.#broadcast([posted.value]);
      return { ok: true, value: null };
    }

    let result: RoomResult<RoomSnapshot>;
    switch (input.type) {
      case "join":
        result = await this.#join({ ...input, playerId }, session);
        break;
      case "updateSettings":
        result = await this.updateSettings({ ...input, playerId });
        break;
      case "addCpu":
        result = await this.addCpu({ ...input, playerId });
        break;
      case "removeCpu":
        result = await this.removeCpu({ ...input, playerId });
        break;
      case "ready":
        result = await this.ready({ playerId, ready: input.ready });
        break;
      case "removePlayer":
        result = await this.removePlayer({ playerId, seat: input.seat });
        break;
      case "act":
        result = await this.act({ playerId, action: input.action, version: input.version });
        break;
      case "resign":
        result = await this.resign({ playerId });
        break;
    }
    return result.ok ? { ok: true, value: null } : result;
  }

  #broadcast(messages?: readonly ChatMessage[], replace = false): void {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        if (messages !== undefined) {
          sendRoomMessage(ws, { type: "chat", replace, messages });
          continue;
        }
        const { playerId } = ws.deserializeAttachment() as RoomAttachment;
        const result = readSnapshot(this.#room, playerId);
        if (result.ok)
          sendRoomMessage(ws, { type: "snapshot", serverNow: Date.now(), snapshot: result.value });
      } catch {
        // 切断された接続に送れなくても、ほかの接続への配信を続ける。
      }
    }
  }

  #save(decision: RoomDecision, now: number, scheduleAlarm = true): RoomResult<RoomSnapshot> {
    if (!decision.ok) return decision;
    const { snapshot, change } = decision.value;
    if (change !== undefined) {
      const { room, write } = change;
      const { storage } = this.ctx;
      if (write.kind === "create") migrate(storage);
      let firstMatch = false;
      let savedRoom = room;
      const previous = this.#room;
      const departed =
        (write.kind === "events" || write.kind === "drop") &&
        snapshot.status !== "finished" &&
        hasNewPlayingDeparture(previous, room, decideContext());
      storage.transactionSync(() => {
        switch (write.kind) {
          case "create":
            insertRoom(storage.sql, room.values, write.settingsJson, now);
            if (room.fixed === null) {
              storage.kv.put(createdKey, true);
            } else {
              insertFixedRoom(storage.sql, room);
              for (const [seat, occupant] of room.seats.entries()) {
                writeSeat(storage.sql, seat, occupant, now);
              }
            }
            break;
          case "replaceTournamentSeats":
            if (this.#room !== null)
              writeTournamentReplacements(storage.sql, this.#room, room, now);
            break;
          case "settings":
            storage.sql.exec(
              "UPDATE room SET name = ?, settings = ? WHERE id = 1",
              room.values.name,
              write.settingsJson,
            );
            if (room.readySeats !== previous?.readySeats)
              storage.sql.exec("UPDATE seats SET ready_at = NULL WHERE ready_at IS NOT NULL");
            break;
          case "rename":
            storage.sql.exec("UPDATE room SET name = ? WHERE id = 1", room.values.name);
            break;
          case "seat":
            writeSeat(storage.sql, write.seat, write.occupant, now);
            if (write.occupant?.kind === "human") {
              storage.sql.exec("UPDATE room SET vacated_at = NULL WHERE id = 1");
            }
            break;
          case "ready":
            storage.sql.exec(
              "UPDATE seats SET ready_at = ? WHERE seat = ?",
              write.ready ? now : null,
              write.seat,
            );
            break;
          case "removePlayer":
            writeSeat(storage.sql, write.seat, null, now);
            break;
          case "leave":
            writeDeparture(storage.sql, write.seat, write.removeSeat, now);
            appendEvents(storage.sql, write.previousCount, write.eventsJson);
            break;
          case "start":
          case "events":
          case "drop":
            if (write.kind === "drop") {
              storage.sql.exec(
                "UPDATE match_players SET dropped_at = ? WHERE seat = ?",
                now,
                write.seat,
              );
            }
            if (write.kind === "start") {
              if (storage.kv.get(savedMatchKey) !== undefined) storage.kv.delete(savedMatchKey);
              if (storage.kv.get(startedKey) !== true) {
                firstMatch = storage.kv.get(createdKey) === true;
                storage.kv.put(startedKey, true);
              }
              const table = fixedTable(room);
              if (table !== null) storage.sql.exec(`UPDATE ${table} SET started_at = ?`, now);
              if (this.#room !== null)
                writeTournamentReplacements(storage.sql, this.#room, room, now);
              insertMatchPlayers(storage.sql, room.matchPlayers);
              storage.sql.exec("UPDATE seats SET ready_at = NULL WHERE ready_at IS NOT NULL");
              // 開始で付け直した切断の時刻（startRoom が決める）を、そのまま書く。
              for (const [seat, at] of room.disconnectedAt.entries()) {
                if (room.seats[seat]?.kind === "human") {
                  storage.sql.exec("UPDATE seats SET disconnected_at = ? WHERE seat = ?", at, seat);
                }
              }
              storage.sql.exec(
                "INSERT INTO match (id, started_at) VALUES (?, ?)",
                write.matchId,
                now,
              );
            }
            appendEvents(storage.sql, write.previousCount, write.eventsJson);
            break;
        }
        if (
          snapshot.outcome !== null &&
          (write.kind === "leave" ||
            write.kind === "events" ||
            write.kind === "drop" ||
            write.kind === "start")
        ) {
          savedRoom = finishMatch(storage.sql, room, snapshot.outcome, now);
        }
        if (room.startsAt !== (this.#room?.startsAt ?? null)) {
          storage.sql.exec("UPDATE room SET starts_at = ? WHERE id = 1", room.startsAt);
        }
        if (
          (room.fixed === null || room.fixed.startedAt !== null) &&
          ((write.kind !== "events" && write.kind !== "drop" && write.kind !== "ready") ||
            snapshot.status === "finished" ||
            departed)
        )
          this.#markIndex(this.#listed(room, now), now);
        // 運営が名前を戻しても、ルームを片付ける時刻（updated_at から数える）は延ばさない。
        // 対局中の手では片付けの時刻を使わない。終局時には更新する。
        const unchangedHost =
          room.values.hostId === this.#room?.values.hostId &&
          room.values.hostLeft === this.#room?.values.hostLeft;
        if (
          write.kind !== "rename" &&
          (write.kind !== "events" || snapshot.status === "finished" || !unchangedHost)
        ) {
          storage.sql.exec(
            "UPDATE room SET host_id = ?, host_left = ?, updated_at = ? WHERE id = 1",
            room.values.hostId ?? "",
            Number(room.values.hostLeft),
            now,
          );
        }
      });
      this.#room = savedRoom;
      if (write.kind === "create") this.#ratedCpuWarmRequested = false;
      this.#warmOnCountdown(previous, savedRoom);
      if (write.kind === "create" && room.fixed === null) this.#recordUsage(roomCreated(room));
      if (write.kind === "seat" && room.fixed === null)
        this.#recordUsage(roomSeated(previous, room, write.occupant));
      if (write.kind === "start") this.#recordUsage(matchStarted(room, firstMatch));
      const connectionsChanged = this.#syncConnections(now);
      if (write.kind === "leave") this.#markVacatedIfEmpty(now);
      this.#updateCpuTurns(
        this.#cpuThoughtInAlarm ? null : now,
        room.events.length !== previous?.events.length,
      );
      if (scheduleAlarm) this.#scheduleAlarmInBackground();
      this.#broadcast();
      if (connectionsChanged || savedRoom.rated !== room.rated) {
        const occupant = snapshot.yourSeat === null ? null : room.seats[snapshot.yourSeat];
        return readSnapshot(this.#room, occupant?.kind === "human" ? occupant.playerId : null);
      }
    }
    return { ok: true, value: snapshot };
  }
}
