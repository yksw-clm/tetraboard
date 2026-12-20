import { DurableObject } from "cloudflare:workers";
import type { DecideContext, Seat } from "@tetraboard/game-core";
import type {
  ClientMessage,
  CreateRoomInput,
  GameRoomRpc,
  PlayerId,
  RoomRecord,
  RoomResult,
  RoomSnapshot,
} from "@tetraboard/realtime-api";
import { writeOpenRoom } from "./open-rooms.ts";
import { archiveMatch } from "./archive.ts";
import { findGame } from "../games.ts";
import {
  actAsCpu,
  actInRoom,
  addCpuToRoom,
  createRoom,
  joinRoom,
  leaveRoom,
  passDeadline,
  readRecord,
  readSnapshot,
  removeCpuFromRoom,
  resignFromRoom,
  roomDeadline,
  startRoom,
  type LoadedRoom,
  type RoomDecision,
} from "./room.ts";
import { connectedHumans } from "./presence.ts";
import { roomRandom } from "./random.ts";
import { hasRoomSchema, migrate } from "./schema.ts";
import {
  appendEvents,
  insertMatchPlayers,
  insertRoom,
  writeSeat,
  writeDeparture,
  readEvents,
  readMatchPlayers,
  readRoom,
  readSeats,
} from "./store.ts";
import { parseClientMessage, sendRoomMessage, type RoomAttachment } from "./socket.ts";
import { gameVersion } from "./version.ts";
import { consumeRoomTicket, issueRoomTicket } from "./ticket.ts";

const ROOM_RETENTION_MS = 24 * 60 * 60 * 1000;
const PRESENCE_CHECK_MS = 5 * 60 * 1000;
const ARCHIVE_RETRY_MS = 10_000;
const MAX_ARCHIVE_RETRY_MS = 60 * 60 * 1000;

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

function finishMatch(sql: SqlStorage, now: number): void {
  sql.exec("UPDATE match SET ended_at = ?, archive_retry_at = ? WHERE ended_at IS NULL", now, now);
}

function decideContext(): DecideContext {
  return {
    now: Date.now(),
    random: roomRandom,
  };
}

function loadRoom(sql: SqlStorage): LoadedRoom | null {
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
  return { values, game, ...seats, matchPlayers, events, state };
}

async function chooseCpuAction(
  cpu: NonNullable<LoadedRoom["game"]["cpu"]>,
  view: unknown,
  seat: Seat,
  level: unknown,
  random: DecideContext["random"],
): Promise<unknown> {
  const action = cpu.choose(view, seat, level, random);
  // Workers の時計は同期処理中に進まないため、着手時刻を読む前に実行を譲る。
  await scheduler.wait(0);
  return action;
}

export class GameRoom extends DurableObject implements GameRoomRpc {
  #room: LoadedRoom | null;
  #indexGeneration = 0;
  #indexWriting = false;
  #lastPresenceCheck = 0;
  readonly #closedSockets = new WeakSet<WebSocket>();
  readonly #cpuTurns = new Map<Seat, { at: number; failedVersion?: string }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    if (!hasRoomSchema(ctx.storage)) {
      this.#room = null;
      return;
    }
    migrate(ctx.storage);
    this.#room = loadRoom(ctx.storage.sql);
    const room = this.#room;
    if (room !== null && room.matchPlayers.length > 0 && room.game.outcome(room.state) !== null) {
      finishMatch(ctx.storage.sql, Date.now());
    }
    const now = Date.now();
    this.#updateCpuTurns(now, 0);
    this.#syncPresence(now);
    void this.#scheduleAlarm();
  }

  async create(input: CreateRoomInput): Promise<RoomResult<RoomSnapshot>> {
    const name = this.ctx.id.name;
    if (input.roomId.length === 0 || (name !== undefined && name !== input.roomId)) {
      throw new Error("create に渡されたルームの ID が正しくありません");
    }
    return this.#save(createRoom(this.#room, input), decideContext().now);
  }

  async join(input: {
    readonly playerId: PlayerId;
    readonly seat?: Seat;
  }): Promise<RoomResult<RoomSnapshot>> {
    const now = Date.now();
    return this.#save(joinRoom(this.#room, input, now), now);
  }

  async leave({
    playerId,
  }: Parameters<GameRoomRpc["leave"]>[0]): Promise<RoomResult<RoomSnapshot>> {
    const ctx = decideContext();
    return this.#save(leaveRoom(this.#room, playerId, ctx), ctx.now);
  }

  async addCpu(input: Parameters<GameRoomRpc["addCpu"]>[0]): Promise<RoomResult<RoomSnapshot>> {
    const now = Date.now();
    return this.#save(addCpuToRoom(this.#room, input, now), now);
  }

  async removeCpu(
    input: Parameters<GameRoomRpc["removeCpu"]>[0],
  ): Promise<RoomResult<RoomSnapshot>> {
    return this.#save(removeCpuFromRoom(this.#room, input), Date.now());
  }

  async start({ playerId }: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>> {
    const ctx = decideContext();
    return this.#save(startRoom(this.#room, playerId, ctx, crypto.randomUUID()), ctx.now);
  }

  async act({
    playerId,
    action,
    version,
  }: {
    readonly playerId: PlayerId;
    readonly action: unknown;
    readonly version?: string;
  }): Promise<RoomResult<RoomSnapshot>> {
    const ctx = decideContext();
    return this.#save(actInRoom(this.#room, playerId, action, ctx, version), ctx.now);
  }

  async resign({ playerId }: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>> {
    const ctx = decideContext();
    return this.#save(resignFromRoom(this.#room, playerId, ctx), ctx.now);
  }

  async snapshot({
    playerId,
  }: {
    readonly playerId: PlayerId | null;
  }): Promise<RoomResult<RoomSnapshot>> {
    return readSnapshot(this.#room, playerId);
  }

  async record(): Promise<RoomResult<RoomRecord>> {
    return readRecord(this.#room);
  }

  async alarm(): Promise<void> {
    const room = this.#room;
    if (room === null) {
      await this.#scheduleAlarm();
      return;
    }

    if (!(await this.#processDeadline())) return;
    await this.#playCpuTurn();
    await this.#archiveDueMatch();
    const now = Date.now();
    const presenceAt = this.#presenceCheckAt(readIndex(this.ctx.storage.sql).index_listed);
    if (presenceAt !== null && presenceAt <= now) this.#syncPresence(now);
    if (await this.#writeDueIndex()) return;
    await this.#scheduleAlarm();
  }

  #presenceCheckAt(listed: number): number | null {
    return this.#room?.matchPlayers.length === 0 && listed === 1
      ? this.#lastPresenceCheck + PRESENCE_CHECK_MS
      : null;
  }

  #listed(room: LoadedRoom, now: number): number {
    if (room.matchPlayers.length > 0) return 1;
    this.#lastPresenceCheck = now;
    return Number(this.#connectedHumans(room).size > 0);
  }

  #connectedHumans(room: LoadedRoom): ReadonlySet<PlayerId> {
    const playerIds = this.ctx
      .getWebSockets()
      .filter((ws) => ws.readyState === WebSocket.OPEN && !this.#closedSockets.has(ws))
      .map((ws) => (ws.deserializeAttachment() as RoomAttachment).playerId);
    return connectedHumans(room, playerIds);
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

  async #writeDueIndex(): Promise<boolean> {
    const room = this.#room;
    if (room === null || this.#indexWriting) return false;
    const { sql } = this.ctx.storage;
    const index = readIndex(sql);
    const now = Date.now();
    const cleanupAt = this.#cleanupAt();
    const cleanup = cleanupAt !== null && cleanupAt <= now;
    if (index.index_retry_at === null ? !cleanup : index.index_retry_at > now) return false;

    this.#indexWriting = true;
    const generation = this.#indexGeneration;
    try {
      try {
        await writeOpenRoom(
          this.env.DB,
          room,
          index.index_listed,
          cleanup || readMatch(sql)?.ended_at != null,
          now,
        );
      } catch (error) {
        const attempts = index.index_attempts + 1;
        sql.exec(
          "UPDATE room SET index_attempts = ?, index_retry_at = ?",
          attempts,
          Date.now() + retryDelay(attempts),
        );
        console.error("公開ルームの索引を更新できませんでした", room.values.roomId, error);
        return false;
      }

      if (cleanup) {
        // D1 を待つ間にルームが更新されていれば、削除した行を次の Alarm で書き直す。
        const currentCleanupAt = this.#cleanupAt();
        if (currentCleanupAt !== null && currentCleanupAt <= Date.now()) {
          await this.ctx.blockConcurrencyWhile(async () => {
            this.#room = null;
            for (const ws of this.ctx.getWebSockets()) ws.close(1000, "room_closed");
            await this.ctx.storage.deleteAll();
            await this.ctx.storage.deleteAlarm();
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

  async #processDeadline(): Promise<boolean> {
    const room = this.#room;
    if (room === null) return true;
    const ctx = decideContext();
    const before = roomDeadline(room);
    if (before === null || before > ctx.now) return true;
    this.#save(passDeadline(room, ctx), ctx.now, false);
    const deadline = roomDeadline(this.#room);
    if (deadline === null || deadline > ctx.now) return true;
    // onDeadline の事後条件に反する。同じ期限で起き続けないよう、Alarm を止める。
    console.error("期限の処理後も過ぎた期限が残っています", room.values.gameId, deadline);
    await this.ctx.storage.deleteAlarm();
    return false;
  }

  #updateCpuTurns(now: number, delay: number): void {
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
    for (const seat of pending) {
      if (!this.#cpuTurns.has(seat)) this.#cpuTurns.set(seat, { at: now + delay });
    }
  }

  #cpuTurnReady(room: LoadedRoom, seat: Seat, failedVersion: string | undefined): boolean {
    return (
      failedVersion === undefined ||
      gameVersion(room.game.view(room.state, { kind: "seat", seat })) !== failedVersion
    );
  }

  async #playCpuTurn(): Promise<void> {
    const room = this.#room;
    const cpu = room?.game.cpu;
    if (room === null || cpu === undefined) return;
    const ctx = decideContext();
    const due = [...this.#cpuTurns]
      .toSorted(([left], [right]) => left - right)
      .find(
        ([seat, turn]) => turn.at <= ctx.now && this.#cpuTurnReady(room, seat, turn.failedVersion),
      );
    if (due === undefined) return;
    const [seat, turn] = due;
    const occupant = room.matchPlayers[seat];
    if (occupant?.kind !== "cpu") return;
    const view = room.game.view(room.state, { kind: "seat", seat });
    const version = gameVersion(view);
    const action = await chooseCpuAction(cpu, view, seat, occupant.level, ctx.random);

    // 別の Worker で考える場合も、思考後の期限・手番・版で確かめる。
    const moveCtx = decideContext();
    const deadline = roomDeadline(this.#room);
    if (deadline !== null && deadline <= moveCtx.now) {
      // 次の Alarm で、着手より先にこの期限を処理する。
      return;
    }
    if (this.#room === null || this.#cpuTurns.get(seat) !== turn) return;
    const result = action === null ? null : actAsCpu(this.#room, seat, action, moveCtx, version);
    if (result?.ok && result.value.change !== undefined) {
      this.#save(result, moveCtx.now, false);
    } else if (result === null || result.ok || result.error.code !== "stale") {
      console.error("CPU の着手を保存できませんでした", room.values.gameId, seat, version, result);
      turn.failedVersion = version;
    }
  }

  async #archiveDueMatch(): Promise<void> {
    const room = this.#room;
    if (room === null) return;
    const { sql } = this.ctx.storage;
    const match = readMatch(sql);
    const now = Date.now();
    if (
      match === undefined ||
      match.ended_at === null ||
      match.archived_at !== null ||
      match.archive_retry_at === null ||
      match.archive_retry_at > now
    )
      return;

    try {
      const outcome = room.game.outcome(room.state);
      if (outcome === null) throw new Error("保存待ちの対局が終局していない");
      // 終局後の RPC は対局を変更せず、保存済みになるまで片付けも行わない。
      const { roomId, gameId, rulesVersion, seatCount } = room.values;
      const { settings } = sql.exec<{ settings: string }>("SELECT settings FROM room").one();
      const events = sql.exec<{ event: string }>("SELECT event FROM events ORDER BY seq").toArray();
      await archiveMatch(this.env.DB, {
        id: match.id,
        roomId,
        gameId,
        rulesVersion,
        seatCount,
        startedAt: match.started_at,
        endedAt: match.ended_at,
        settingsJson: settings,
        eventsJson: "[" + events.map(({ event }) => event).join(",") + "]",
        players: room.matchPlayers,
        outcome,
      });
    } catch (error) {
      const attempts = match.archive_attempts + 1;
      const delay = retryDelay(attempts);
      sql.exec(
        "UPDATE match SET archive_attempts = ?, archive_retry_at = ? WHERE id = ?",
        attempts,
        Date.now() + delay,
        match.id,
      );
      console.error("対局を D1 に保存できませんでした", match.id, error);
      return;
    }
    const archivedAt = Date.now();
    sql.exec("UPDATE match SET archived_at = ? WHERE id = ?", archivedAt, match.id);
    this.#markVacatedIfEmpty(archivedAt);
  }

  #cleanupAt(): number | null {
    const room = this.#room;
    if (room === null) return null;
    const { sql } = this.ctx.storage;
    if (room.matchPlayers.length > 0 && readMatch(sql)?.archived_at == null) return null;
    const { updated_at, vacated_at } = sql
      .exec<{ updated_at: number; vacated_at: number | null }>(
        "SELECT updated_at, vacated_at FROM room",
      )
      .one();
    if (vacated_at !== null && this.#connectedHumans(room).size === 0) return vacated_at;
    return updated_at + ROOM_RETENTION_MS;
  }

  #scheduleAlarm(): Promise<void> {
    const { storage } = this.ctx;
    if (this.#room === null) return storage.deleteAlarm();
    const match = readMatch(storage.sql);
    const retryAt =
      match?.ended_at != null && match.archived_at === null ? match.archive_retry_at : null;
    const room = this.#room;
    const cpuTimes = [...this.#cpuTurns].flatMap(([seat, turn]) =>
      this.#cpuTurnReady(room, seat, turn.failedVersion) ? [turn.at] : [],
    );
    const index = readIndex(storage.sql);
    const indexAt = index.index_retry_at;
    const cleanupAt = this.#cleanupAt();
    const cleanup = cleanupAt === null ? null : Math.max(cleanupAt, indexAt ?? 0);
    const times = [
      roomDeadline(room),
      ...cpuTimes,
      retryAt,
      indexAt,
      cleanup,
      this.#presenceCheckAt(index.index_listed),
    ].filter((time): time is number => time !== null);
    return times.length === 0 ? storage.deleteAlarm() : storage.setAlarm(Math.min(...times));
  }

  async issueTicket({
    playerId,
  }: {
    readonly playerId: PlayerId | null;
  }): Promise<RoomResult<{ readonly ticket: string }>> {
    if (this.#room === null) return { ok: false, error: { code: "room_not_found" } };
    return { ok: true, value: { ticket: issueRoomTicket(this.ctx.storage.kv, playerId) } };
  }

  fetch(request: Request): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response(null, { status: 426 });
    }
    if (this.#room === null) return new Response(null, { status: 401 });
    const token = new URL(request.url).searchParams.get("ticket");
    const ticket = token ? consumeRoomTicket(this.ctx.storage.kv, token) : null;
    if (ticket === null) return new Response(null, { status: 401 });

    const { playerId } = ticket;
    const result = readSnapshot(this.#room, playerId);
    if (!result.ok) return new Response(null, { status: 404 });

    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId } satisfies RoomAttachment);
    sendRoomMessage(server, { type: "snapshot", serverNow: Date.now(), snapshot: result.value });
    const seated = playerId !== null && connectedHumans(this.#room, [playerId]).has(playerId);
    if (seated) {
      this.ctx.storage.sql.exec("UPDATE room SET vacated_at = NULL WHERE vacated_at IS NOT NULL");
    }
    if (this.#syncPresence(Date.now()) || seated) void this.#scheduleAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const { requestId, input } = parseClientMessage(message);
    const result: RoomResult<null> =
      input === undefined
        ? { ok: false, error: { code: "invalid_message" } }
        : await this.#handleMessage(ws.deserializeAttachment() as RoomAttachment, input);
    sendRoomMessage(ws, { type: "result", requestId, result });
  }

  webSocketClose(ws: WebSocket): void {
    this.#closedSockets.add(ws);
    if (this.#syncPresence(Date.now())) void this.#scheduleAlarm();
  }

  webSocketError(ws: WebSocket): void {
    this.webSocketClose(ws);
  }

  async #handleMessage(
    { playerId }: RoomAttachment,
    input: ClientMessage,
  ): Promise<RoomResult<null>> {
    if (playerId === null) {
      const hostOnly =
        input.type === "start" || input.type === "addCpu" || input.type === "removeCpu";
      return { ok: false, error: { code: hostOnly ? "not_host" : "not_seated" } };
    }

    let result: RoomResult<RoomSnapshot>;
    switch (input.type) {
      case "join":
        result = await this.join({ ...input, playerId });
        break;
      case "addCpu":
        result = await this.addCpu({ ...input, playerId });
        break;
      case "removeCpu":
        result = await this.removeCpu({ ...input, playerId });
        break;
      case "start":
        result = await this.start({ playerId });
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

  #broadcast(): void {
    for (const ws of this.ctx.getWebSockets()) {
      try {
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
      storage.transactionSync(() => {
        switch (write.kind) {
          case "create":
            insertRoom(storage.sql, room.values, write.settingsJson, now);
            break;
          case "seat":
            writeSeat(storage.sql, write.seat, write.occupant, now);
            if (write.occupant?.kind === "human") {
              storage.sql.exec("UPDATE room SET vacated_at = NULL WHERE id = 1");
            }
            break;
          case "leave":
            writeDeparture(storage.sql, write.seat, write.removeSeat, write.hostId, now);
            appendEvents(storage.sql, write.previousCount, write.eventsJson);
            if (snapshot.outcome !== null) finishMatch(storage.sql, now);
            break;
          case "start":
          case "events":
            if (write.kind === "start") {
              insertMatchPlayers(storage.sql, room.matchPlayers);
              storage.sql.exec(
                "INSERT INTO match (id, started_at) VALUES (?, ?)",
                write.matchId,
                now,
              );
            }
            appendEvents(storage.sql, write.previousCount, write.eventsJson);
            if (snapshot.outcome !== null) finishMatch(storage.sql, now);
            break;
        }
        if (write.kind !== "events" || snapshot.status === "finished")
          this.#markIndex(this.#listed(room, now), now);
        storage.sql.exec("UPDATE room SET updated_at = ? WHERE id = 1", now);
      });
      this.#room = room;
      if (write.kind === "leave") this.#markVacatedIfEmpty(now);
      this.#updateCpuTurns(now, room.values.cpuMoveDelayMs);
      if (scheduleAlarm) void this.#scheduleAlarm();
      this.#broadcast();
    }
    return { ok: true, value: snapshot };
  }
}
