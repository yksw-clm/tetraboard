import { leaveOtherWaitingRooms } from "../room/playing-seats.ts";
import { DurableObject, exports } from "cloudflare:workers";
import { guard, logError } from "@tetraboard/error-log";
import { ratedQueueSettings } from "@tetraboard/rating/public";
import {
  ratedQueueClose,
  sessionClose,
  type EndSessionInput,
  type RatedTicketInput,
  type RatedQueueMessage,
  type MatchQueueRpc,
} from "@tetraboard/realtime-api";
import { newShortId } from "@tetraboard/short-id";
import { ratedEntryGraceMs } from "@tetraboard/rating-store";
import { findGame } from "../games.ts";
import { readTicket } from "../ticket-request.ts";
import { HEARTBEAT_TIMEOUT_MS } from "../room/presence.ts";
import { blockingEntry, formRoom, matchStartPaused, shuffle } from "./formation.ts";
import { isQueueOpen } from "./open.ts";
import { pairPlayers, type Group } from "./pairing.ts";
import {
  consume,
  deleteTickets,
  issue,
  migrate,
  saveProgress,
  type Player,
  type Progress,
} from "./storage.ts";

const graceMs = 45_000;
const matchedMs = 90_000;
const recentMs = 120_000;

function send(ws: WebSocket, message: RatedQueueMessage) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

function close(ws: WebSocket, reason: keyof typeof ratedQueueClose) {
  ws.close(ratedQueueClose[reason], reason);
}

type PlannedGroup = Group & { gameId: string; settings: unknown };

type Attachment = { accountId: string; acceptedAt: number; session?: string };

export class MatchQueue extends DurableObject implements MatchQueueRpc {
  readonly #sql: SqlStorage;
  readonly #sockets = new Map<string, WebSocket>();

  readonly #sent = new WeakMap<WebSocket, { others: number; paused: boolean; cpuFill: boolean }>();
  #pausedGames: Set<string>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    migrate(ctx.storage);
    this.#sql = ctx.storage.sql;
    this.#pausedGames = new Set(ctx.storage.kv.get<string[]>("pausedGames"));
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    for (const ws of ctx.getWebSockets()) {
      if (ws.readyState === WebSocket.OPEN)
        this.#sockets.set((ws.deserializeAttachment() as Attachment).accountId, ws);
    }
    const now = Date.now();
    for (const { account_id } of this.#sql
      .exec<Player>("SELECT account_id FROM players WHERE disconnected_at IS NULL")
      .toArray()) {
      if (!this.#sockets.has(account_id)) this.#disconnect(account_id, now);
    }
    if (this.#pending().length) ctx.waitUntil(this.#wake());
  }

  issueTicket(input: RatedTicketInput): ReturnType<MatchQueueRpc["issueTicket"]> {
    return guard("MatchQueue.issueTicket", () =>
      isQueueOpen(input.gameId)
        ? { ok: true, value: { ticket: issue(this.#sql, input) } }
        : { ok: false, error: { code: "rated_closed" } },
    );
  }

  endSession({
    playerId,
    session,
    exceptSession,
    reason = "session_ended",
  }: EndSessionInput): Promise<void> {
    return guard("MatchQueue.endSession", async () => {
      deleteTickets(this.#sql, playerId, session, exceptSession);
      const ws = this.#sockets.get(playerId);
      if (ws?.readyState !== WebSocket.OPEN) return;
      const attachment = ws.deserializeAttachment() as Attachment;
      if (exceptSession !== undefined && attachment.session === exceptSession) return;
      if (
        session !== undefined &&
        attachment.session !== undefined &&
        attachment.session !== session
      )
        return;
      ws.close(sessionClose[reason].code, reason);
      await this.#closed(ws);
    });
  }

  fetch(request: Request): Promise<Response> {
    return guard("MatchQueue.fetch", () => this.#accept(request));
  }

  async #accept(request: Request) {
    const url = new URL(request.url);
    const gameId = /^\/ws\/rated\/([^/]+)$/.exec(url.pathname)?.[1];
    if (!gameId || !isQueueOpen(gameId)) return new Response(null, { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response(null, { status: 426 });
    const ticket = consume(this.#sql, readTicket(request) ?? "");
    if (!ticket || ticket.gameId !== gameId) return new Response(null, { status: 401 });
    const { accountId, rating, issuedAt, session } = ticket;
    const now = Date.now();
    this.#expire(now);
    const [row] = this.#sql
      .exec<Player>("SELECT * FROM players WHERE account_id = ?", accountId)
      .toArray();
    const { 0: client, 1: server } = new WebSocketPair();
    const response = new Response(null, { status: 101, webSocket: client });
    if (row?.state === "matching") {
      server.accept();
      close(server, "matching");
      return response;
    }
    if (row?.state === "matched" && row.room_id) {
      server.accept();
      send(server, { type: "matched", roomId: row.room_id });
      server.close(1000);
      return response;
    }
    if (
      this.#sql
        .exec("SELECT 1 FROM recent WHERE account_id = ? AND matched_at > ?", accountId, issuedAt)
        .toArray().length
    ) {
      const entry = await blockingEntry(this.env.DB, gameId, accountId);
      server.accept();
      if (entry)
        send(server, { type: "rated_in_progress", roomId: entry.roomId, status: entry.status });
      close(server, "rated_in_progress");
      return response;
    }
    const same = row?.game_id === gameId;
    this.ctx.storage.transactionSync(() => {
      if (same) {
        this.#sql.exec(
          "UPDATE players SET disconnected_at = NULL, rating = ?, sigma = ?, games = ? WHERE account_id = ?",
          rating.rating,
          rating.sigma,
          rating.games,
          accountId,
        );
      } else {
        this.#sql.exec("UPDATE sequence SET value = value + 1");
        this.#sql.exec(
          `INSERT OR REPLACE INTO players (account_id,game_id,seq,joined_at,rating,sigma,games)
          SELECT ?,?,value,?,?,?,? FROM sequence`,
          accountId,
          gameId,
          now,
          rating.rating,
          rating.sigma,
          rating.games,
        );
      }
    });
    const previous = this.#sockets.get(accountId);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      accountId,
      acceptedAt: now,
      ...(session === undefined ? {} : { session }),
    } satisfies Attachment);
    this.#sockets.set(accountId, server);
    if (previous) close(previous, same ? "replaced" : "switched_game");
    await this.#wake();
    return response;
  }

  #notifyWaiting() {
    const waiting = this.#sql
      .exec<Pick<Player, "account_id" | "game_id">>(
        "SELECT account_id, game_id FROM players WHERE state = 'waiting' AND disconnected_at IS NULL",
      )
      .toArray();
    for (const [gameId, rows] of Map.groupBy(waiting, (row) => row.game_id)) {
      const others = rows.length - 1;
      const paused = this.#pausedGames.has(gameId);
      const cpuFill = (findGame(gameId)?.ratedCpu?.tiers.length ?? 0) > 0;
      for (const { account_id } of rows) {
        const ws = this.#sockets.get(account_id);
        if (!ws || ws.readyState !== WebSocket.OPEN) continue;
        const previous = this.#sent.get(ws);
        if (
          previous?.others === others &&
          previous.paused === paused &&
          previous.cpuFill === cpuFill
        )
          continue;
        send(ws, { type: "waiting", others, paused, cpuFill });
        this.#sent.set(ws, { others, paused, cpuFill });
      }
    }
  }

  #disconnect(id: string, now: number) {
    this.#sockets.delete(id);
    this.#sql.exec(
      "UPDATE players SET disconnected_at = ? WHERE account_id = ? AND disconnected_at IS NULL",
      now,
      id,
    );
  }

  webSocketClose(ws: WebSocket) {
    return guard("MatchQueue.webSocketClose", () => this.#closed(ws));
  }

  #closed(ws: WebSocket) {
    const { accountId } = ws.deserializeAttachment() as Attachment;
    if (this.#sockets.get(accountId) !== ws) return;
    this.#disconnect(accountId, Date.now());
    return this.#wake();
  }

  webSocketError(ws: WebSocket) {
    return this.webSocketClose(ws);
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    return guard("MatchQueue.webSocketMessage", () => this.#message(ws, message));
  }

  #message(ws: WebSocket, message: string | ArrayBuffer) {
    if (message !== "cancel") return;
    const { accountId, acceptedAt } = ws.deserializeAttachment() as Attachment;
    const now = Date.now();
    const [matched] = this.#sql
      .exec<{ account_id: string }>(
        `UPDATE players SET leave_at = ?, cancelled = 1
         WHERE account_id = ? AND state = 'matched' AND leave_at IS NULL AND matched_at >= ?
         RETURNING account_id`,
        now,
        accountId,
        acceptedAt,
      )
      .toArray();
    if (matched) return this.#wake();
    if (this.#sockets.get(accountId) !== ws) return;
    this.#sql.exec("DELETE FROM players WHERE account_id = ? AND state = 'waiting'", accountId);
    this.#sql.exec(
      "UPDATE players SET cancelled = 1 WHERE account_id = ? AND state = 'matching'",
      accountId,
    );
    this.#disconnect(accountId, now);
    close(ws, "cancelled");
    return this.#wake();
  }

  #return(row: Player, now: number, retryAt: number | null = null) {
    const ws = this.#sockets.get(row.account_id);
    this.#sql.exec(
      `UPDATE players SET state = 'waiting', room_id = NULL, matched_at = NULL, disconnected_at = ?, retry_at = ? WHERE account_id = ?`,
      ws ? null : row.state === "matched" ? now : (row.disconnected_at ?? now),
      retryAt,
      row.account_id,
    );
  }

  ratedStarted({ roomId }: { roomId: string }) {
    return guard("MatchQueue.ratedStarted", () => {
      this.#sql.exec("DELETE FROM players WHERE state = 'matched' AND room_id = ?", roomId);
    });
  }

  ratedAborted(input: { roomId: string; returnees: readonly string[] }) {
    return guard("MatchQueue.ratedAborted", () => this.#aborted(input));
  }

  async #aborted({ roomId, returnees }: { roomId: string; returnees: readonly string[] }) {
    const rows = this.#sql
      .exec<Player>("SELECT * FROM players WHERE state = 'matched' AND room_id = ?", roomId)
      .toArray();
    if (!rows.length) return;
    this.ctx.storage.transactionSync(() => {
      for (const row of rows) {
        if (!row.cancelled && returnees.includes(row.account_id)) this.#return(row, Date.now());
      }
      this.#sql.exec("DELETE FROM players WHERE state = 'matched' AND room_id = ?", roomId);
    });
    await this.#wake();
  }

  #expire(now: number) {
    this.#sql.exec(
      "DELETE FROM players WHERE state = 'waiting' AND disconnected_at <= ?",
      now - graceMs,
    );
    this.#sql.exec(
      "DELETE FROM players WHERE state = 'matched' AND matched_at <= ?",
      now - matchedMs,
    );
    this.#sql.exec("DELETE FROM recent WHERE matched_at <= ?", now - recentMs);
  }

  #heartbeats(now: number) {
    let next = Infinity;
    for (const [id, ws] of this.#sockets) {
      const { acceptedAt } = ws.deserializeAttachment() as Attachment;
      const last = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      const at = Math.max(acceptedAt, last) + HEARTBEAT_TIMEOUT_MS;
      if (at <= now || ws.readyState !== WebSocket.OPEN) {
        this.#disconnect(id, now);
        close(ws, "heartbeat_timeout");
      } else next = Math.min(next, at);
    }
    return next;
  }

  #pending() {
    return this.#sql
      .exec<{ room_id: string; progress: string }>("SELECT * FROM groups_pending")
      .toArray();
  }

  #plan(now: number) {
    const groups: PlannedGroup[] = [];
    let next = Infinity;
    const waiting = this.#sql
      .exec<Player>(
        "SELECT * FROM players WHERE state = 'waiting' AND disconnected_at IS NULL AND (retry_at IS NULL OR retry_at <= ?) ORDER BY seq",
        now,
      )
      .toArray();
    for (const [gameId, rows] of Map.groupBy(waiting, (p) => p.game_id)) {
      if (!isQueueOpen(gameId)) continue;
      const { seats, settings, fillAfterMs } = ratedQueueSettings[gameId];
      const tiers = findGame(gameId)?.ratedCpu?.tiers ?? [];
      const plan = pairPlayers(rows, seats, now, tiers, fillAfterMs);
      next = Math.min(next, plan.widenAt ?? Infinity, plan.fillAt ?? Infinity);
      for (const group of plan.groups) groups.push({ ...group, gameId, settings });
    }
    return { groups, next };
  }

  #reserve({ gameId, settings, accountIds, cpuCount, tierId }: PlannedGroup) {
    const roomId = newShortId();
    const progress: Progress =
      tierId === undefined
        ? { step: "entries", gameId, settings, accountIds: shuffle(accountIds) }
        : {
            step: "entries",
            gameId,
            settings,
            accountIds,
            order: shuffle([...accountIds, ...Array<null>(cpuCount).fill(null)]),
            tierId,
          };
    this.ctx.storage.transactionSync(() => {
      for (const id of accountIds) {
        this.#sql.exec(
          "UPDATE players SET state = 'matching', retry_at = NULL, room_id = ? WHERE account_id = ?",
          roomId,
          id,
        );
      }
      saveProgress(this.#sql, roomId, progress);
    });
    return { roomId, progress };
  }

  async #finish(roomId: string, progress: Progress, recover: boolean) {
    const outcome = await formRoom(this.env.DB, this.#sql, roomId, progress, recover);
    const now = Date.now();
    const rows = this.#sql
      .exec<Player>("SELECT * FROM players WHERE room_id = ?", roomId)
      .toArray();
    if (outcome.kind === "matched") {
      this.ctx.waitUntil(
        leaveOtherWaitingRooms(
          this.env.DB,
          roomId,
          rows.map((row) => row.account_id),
        ),
      );
    }
    const notices: (() => void)[] = [];
    this.ctx.storage.transactionSync(() => {
      for (const row of rows) {
        const id = row.account_id;
        const ws = this.#sockets.get(id);
        const blocked = outcome.kind === "blocked" ? outcome.blocked.get(id) : null;
        if (outcome.kind === "matched") {
          this.#sql.exec(
            "UPDATE players SET state = 'matched', matched_at = ?, disconnected_at = ?, leave_at = ? WHERE account_id = ?",
            now,
            now,
            row.cancelled ? now : null,
            id,
          );
          this.#sql.exec("INSERT OR REPLACE INTO recent VALUES (?, ?)", id, now);
          if (ws)
            notices.push(() => {
              send(ws, { type: "matched", roomId });
              ws.close(1000);
            });
        } else if (blocked) {
          if (ws)
            notices.push(() => {
              send(ws, {
                type: "rated_in_progress",
                roomId: blocked.roomId,
                status: blocked.status,
              });
              close(ws, "rated_in_progress");
            });
        } else if (outcome.kind === "release" && outcome.deleted.includes(id)) {
          if (ws) notices.push(() => close(ws, "account_deleted"));
        } else if (outcome.kind === "release" && outcome.discard) {
          if (ws) notices.push(() => close(ws, "create_failed"));
        } else if (!row.cancelled) {
          // ルームを作れなかった組だけ少し待ってから組み直す。
          const retry = outcome.kind === "release" && !outcome.deleted.length;
          // 印を残したときは、印の猶予が過ぎてルームに尋ねられるようになってから組み直す。
          const retryAt =
            outcome.kind === "release" && outcome.keepEntries
              ? now + ratedEntryGraceMs
              : retry
                ? now + 2000
                : null;
          this.#return(row, now, retryAt);
          continue;
        }
        this.#sockets.delete(id);
      }
      this.#sql.exec("DELETE FROM players WHERE room_id = ? AND state = 'matching'", roomId);
      this.#sql.exec("DELETE FROM groups_pending WHERE room_id = ?", roomId);
    });
    for (const notify of notices) notify();
  }

  async #leaveCancelled() {
    for (const { room_id, account_id } of this.#sql
      .exec<Player>("SELECT room_id, account_id FROM players WHERE leave_at <= ?", Date.now())
      .toArray()) {
      if (!room_id) continue;
      let retryAt = null;
      try {
        await exports.GameRoom.getByName(room_id).leave({ playerId: account_id });
      } catch (error) {
        logError("background_failed", { entry: "MatchQueue.leave", roomId: room_id }, error);
        retryAt = Date.now() + 2000;
      }
      this.#sql.exec(
        "UPDATE players SET leave_at = ? WHERE room_id = ? AND account_id = ?",
        retryAt,
        room_id,
        account_id,
      );
    }
  }

  // 同じ時刻の Alarm を入れ直さない（GameRoom と同じ）。
  #wake() {
    this.#notifyWaiting();
    return this.ctx.storage.setAlarm(Date.now() + 1);
  }

  alarm() {
    return guard("MatchQueue.alarm", () => this.#alarm());
  }

  async #alarm() {
    const { storage } = this.ctx;
    const now = Date.now();
    this.#expire(now);
    this.#heartbeats(now);
    const pending = this.#pending();
    let retry = storage.kv.get<number>("retry") ?? 0;
    try {
      for (const { room_id, progress } of pending) {
        await this.#finish(room_id, JSON.parse(progress) as Progress, true);
      }
      if (retry <= Date.now() && this.#plan(Date.now()).groups.length) {
        if (await matchStartPaused()) {
          retry = Date.now() + 30_000;
          this.#pausedGames = new Set(this.#plan(Date.now()).groups.map(({ gameId }) => gameId));
        } else {
          this.#pausedGames.clear();
          // スイッチを待つ間の接続の変化を反映してから、待たずに組を記録する。
          this.#heartbeats(Date.now());
          const groups = this.#plan(Date.now()).groups.map((group) => this.#reserve(group));
          this.#notifyWaiting();
          for (const { roomId, progress } of groups) {
            await this.#finish(roomId, progress, false);
          }
        }
      }
    } catch (error) {
      logError("background_failed", { entry: "MatchQueue.alarm" }, error);
      retry = Date.now() + 2000;
    }
    await this.#leaveCancelled();
    if (retry > Date.now()) storage.kv.put("retry", retry);
    else storage.kv.delete("retry");
    const end = Date.now();
    const heartbeat = this.#heartbeats(end);
    const plan = this.#plan(end);
    const pairable = new Set(plan.groups.map(({ gameId }) => gameId));
    for (const gameId of this.#pausedGames) {
      if (!pairable.has(gameId)) this.#pausedGames.delete(gameId);
    }
    if (this.#pausedGames.size) storage.kv.put("pausedGames", [...this.#pausedGames]);
    else storage.kv.delete("pausedGames");
    this.#notifyWaiting();
    const deadlines = this.#sql
      .exec<{ at: number | null }>(
        `SELECT MIN(at) AS at FROM (
      SELECT MIN(disconnected_at) + ? AS at FROM players WHERE state = 'waiting'
      UNION ALL SELECT MIN(matched_at) + ? FROM players WHERE state = 'matched'
      UNION ALL SELECT MIN(retry_at) FROM players WHERE retry_at > ?
      UNION ALL SELECT MIN(leave_at) FROM players
      UNION ALL SELECT MIN(matched_at) + ? FROM recent)`,
        graceMs,
        matchedMs,
        end,
        recentMs,
      )
      .one();
    const work = plan.groups.length || this.#pending().length;
    const at = Math.min(
      heartbeat,
      deadlines.at ?? Infinity,
      plan.next,
      work ? Math.max(end, retry) : Infinity,
    );
    if (at === Infinity) await storage.deleteAlarm();
    else await storage.setAlarm(Math.max(now + 1, at));
  }
}
