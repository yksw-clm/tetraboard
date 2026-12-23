import { DurableObject, exports } from "cloudflare:workers";
import { guard, logError } from "@tetraboard/error-log";
import {
  sessionClose,
  tournamentQueueClose,
  type EndSessionInput,
  type TournamentQueueInfo,
  type TournamentQueueMessage,
  type TournamentQueueRpc,
  type TournamentTicketInput,
} from "@tetraboard/realtime-api";
import { newShortId } from "@tetraboard/short-id";
import {
  entryClosesAt,
  formTournamentGroups,
  lastDepartureAt,
  nextDepartureAt,
} from "@tetraboard/tournament";
import { createWithin, matchStartPaused, shuffle } from "../queue/formation.ts";
import { expireHeartbeats } from "../queue/heartbeat.ts";
import { consume, deleteTickets, issue } from "../queue/tickets.ts";
import { leaveOtherWaitingRooms } from "../room/playing-seats.ts";
import { readTicket } from "../ticket-request.ts";
import { finalizeTournament } from "./finalize.ts";
import { formTournamentRoom } from "./formation.ts";
import { tournamentGames } from "./games.ts";
import {
  migrateQueue,
  saveProgress,
  type Player,
  type Progress,
  type WaitingMessage,
} from "./queue-storage.ts";

const graceMs = 45_000;
const matchedMs = 90_000;
const recentMs = 120_000;
const retryMs = 2000;
const groupAttempts = 5;
const reconcileMs = 2 * 60_000;
const finalizationLimitMs = 8 * 60 * 60_000;
// 確定の失敗が続くときのやり直しの間隔の上限（ADR 0208 決定 3）。
const finalizeRetryMaxMs = 30 * 60_000;

type Attachment = { accountId: string; session: string; acceptedAt: number };

function send(ws: WebSocket, message: TournamentQueueMessage) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

function close(ws: WebSocket, reason: keyof typeof tournamentQueueClose) {
  ws.close(tournamentQueueClose[reason], reason);
}

export class TournamentQueue extends DurableObject implements TournamentQueueRpc {
  readonly #sql: SqlStorage;
  readonly #sockets = new Map<string, WebSocket>();
  readonly #sent = new WeakMap<WebSocket, WaitingMessage>();
  #tournament: TournamentQueueInfo | undefined;
  #paused: boolean;
  #runningAlarm: Promise<void> | undefined;
  #wakeCount = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    migrateQueue(ctx.storage);
    this.#sql = ctx.storage.sql;
    this.#tournament = ctx.storage.kv.get<TournamentQueueInfo>("tournament");
    this.#paused = ctx.storage.kv.get<boolean>("paused") ?? false;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    for (const ws of ctx.getWebSockets()) {
      if (ws.readyState === WebSocket.OPEN)
        this.#sockets.set((ws.deserializeAttachment() as Attachment).accountId, ws);
    }
    const now = Date.now();
    for (const { account_id } of this.#sql.exec<Player>(
      "SELECT account_id FROM players WHERE disconnected_at IS NULL",
    )) {
      if (!this.#sockets.has(account_id)) this.#disconnect(account_id, now);
    }
    if (this.#pending().length) ctx.waitUntil(this.#wake());
  }

  issueTicket({
    tournament,
    address,
    ...player
  }: TournamentTicketInput): ReturnType<TournamentQueueRpc["issueTicket"]> {
    return guard("TournamentQueue.issueTicket", async () => {
      const current = this.#tournament;
      if (
        current &&
        (current.id !== tournament.id ||
          current.gameId !== tournament.gameId ||
          current.startsAt !== tournament.startsAt ||
          current.endsAt !== tournament.endsAt ||
          current.settings.timeControl.mainMs !== tournament.settings.timeControl.mainMs ||
          current.settings.timeControl.byoyomiMs !== tournament.settings.timeControl.byoyomiMs)
      )
        logError("unexpected_error", {
          entry: "TournamentQueue.issueTicket",
          code: "tournament_metadata_changed",
        });
      const info = current ?? tournament;
      const now = Date.now();
      if (
        !tournamentGames.has(info.gameId) ||
        now < info.startsAt ||
        now >= entryClosesAt(info.startsAt, info.endsAt)
      )
        return { ok: false, error: { code: "tournament_closed" } };
      if (!current) {
        this.ctx.storage.transactionSync(() => {
          this.ctx.storage.kv.put("tournament", info);
          this.ctx.storage.kv.put("departure", nextDepartureAt(info.startsAt, info.endsAt, now));
        });
        this.#tournament = info;
        await this.ctx.storage.setAlarm(info.endsAt);
      }
      const addressKey = address === null ? null : await this.#addressKey(address);
      return {
        ok: true,
        value: {
          ticket: issue(this.#sql, {
            ...player,
            addressKey,
            kind: "tournament",
            tournamentId: info.id,
          }),
        },
      };
    });
  }

  /** 大会ごとの乱数の鍵で接続元を HMAC にする。元の値は持たない（ADR 0199 決定 2）。 */
  async #addressKey(address: string) {
    let secret = this.ctx.storage.kv.get<ArrayBuffer>("address-secret");
    if (!secret) {
      secret = crypto.getRandomValues(new Uint8Array(32)).buffer;
      this.ctx.storage.kv.put("address-secret", secret);
    }
    const key = await crypto.subtle.importKey(
      "raw",
      secret,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(address));
    return Array.from(new Uint8Array(signature, 0, 16), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  }

  endSession({ playerId, session, exceptSession, reason = "session_ended" }: EndSessionInput) {
    return guard("TournamentQueue.endSession", async () => {
      deleteTickets(this.#sql, playerId, session, exceptSession);
      const ws = this.#sockets.get(playerId);
      if (ws?.readyState !== WebSocket.OPEN) return;
      const attachment = ws.deserializeAttachment() as Attachment;
      if (
        attachment.session === exceptSession ||
        (session !== undefined && attachment.session !== session)
      )
        return;
      ws.close(sessionClose[reason].code, reason);
      await this.#closed(ws);
    });
  }

  fetch(request: Request) {
    return guard("TournamentQueue.fetch", () => this.#accept(request));
  }

  async #accept(request: Request) {
    const info = this.#tournament;
    if (!info || new URL(request.url).pathname !== `/ws/tournaments/${info.id}`)
      return new Response(null, { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response(null, { status: 426 });
    const ticket = consume(this.#sql, readTicket(request) ?? "", "tournament");
    if (!ticket || ticket.tournamentId !== info.id) return new Response(null, { status: 401 });
    const now = Date.now();
    if (now >= entryClosesAt(info.startsAt, info.endsAt))
      return new Response(null, { status: 404 });
    const { accountId, session, mu, addressKey, issuedAt } = ticket;
    this.#expire(now);
    const [row] = this.#sql
      .exec<Player & { matched_at: number | null }>(
        "SELECT * FROM players WHERE account_id = ?",
        accountId,
      )
      .toArray();
    const { 0: client, 1: server } = new WebSocketPair();
    const response = new Response(null, { status: 101, webSocket: client });
    if (row?.state === "matching") {
      server.accept();
      close(server, "matching");
      return response;
    }
    if (
      this.#sql
        .exec("SELECT 1 FROM recent WHERE account_id = ? AND matched_at > ?", accountId, issuedAt)
        .toArray().length
    ) {
      server.accept();
      close(server, "playing_elsewhere");
      return response;
    }
    if (row?.state === "matched" && row.room_id && issuedAt === row.matched_at) {
      server.accept();
      send(server, { type: "matched", roomId: row.room_id });
      server.close(1000);
      return response;
    }
    this.ctx.storage.transactionSync(() => {
      if (row?.state === "waiting") {
        this.#sql.exec(
          "UPDATE players SET disconnected_at = NULL, mu = ?, address_key = ? WHERE account_id = ?",
          mu,
          addressKey,
          accountId,
        );
      } else {
        const [returning] = this.#sql
          .exec<{ seq: number }>(
            "DELETE FROM [returning] WHERE account_id = ? RETURNING seq",
            accountId,
          )
          .toArray();
        if (!returning) this.#sql.exec("UPDATE sequence SET value = value + 1");
        this.#sql.exec(
          `INSERT OR REPLACE INTO players (account_id, seq, mu, address_key, joined_at)
           SELECT ?, COALESCE(?, value), ?, ?, ? FROM sequence`,
          accountId,
          returning?.seq ?? null,
          mu,
          addressKey,
          now,
        );
      }
    });
    const previous = this.#sockets.get(accountId);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ accountId, session, acceptedAt: now } satisfies Attachment);
    this.#sockets.set(accountId, server);
    if (previous) close(previous, "replaced");
    await this.#wake();
    return response;
  }

  #notifyWaiting() {
    const info = this.#tournament;
    if (!info) return;
    const rows = this.#sql
      .exec<Player>(
        "SELECT account_id FROM players WHERE state = 'waiting' AND disconnected_at IS NULL",
      )
      .toArray();
    const serverNow = Date.now();
    const message: WaitingMessage = {
      type: "waiting",
      people: rows.length,
      nextDepartureAt: nextDepartureAt(info.startsAt, info.endsAt, serverNow),
      lastDepartureAt: lastDepartureAt(info.startsAt, info.endsAt),
      paused: this.#paused,
      serverNow,
    };
    for (const { account_id } of rows) {
      const ws = this.#sockets.get(account_id);
      if (!ws || ws.readyState !== WebSocket.OPEN) continue;
      const previous = this.#sent.get(ws);
      if (
        previous?.people === message.people &&
        previous.nextDepartureAt === message.nextDepartureAt &&
        previous.paused === message.paused
      )
        continue;
      send(ws, message);
      this.#sent.set(ws, message);
    }
  }

  #disconnect(accountId: string, now: number) {
    this.#sockets.delete(accountId);
    this.#sql.exec(
      "UPDATE players SET disconnected_at = ? WHERE account_id = ? AND disconnected_at IS NULL",
      now,
      accountId,
    );
  }

  #closed(ws: WebSocket) {
    const { accountId } = ws.deserializeAttachment() as Attachment;
    if (this.#sockets.get(accountId) !== ws) return;
    this.#disconnect(accountId, Date.now());
    return this.#wake();
  }

  webSocketClose(ws: WebSocket) {
    return guard("TournamentQueue.webSocketClose", () => this.#closed(ws));
  }

  webSocketError(ws: WebSocket) {
    return this.webSocketClose(ws);
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    return guard("TournamentQueue.webSocketMessage", () => {
      if (message !== "cancel") return;
      const { accountId, acceptedAt } = ws.deserializeAttachment() as Attachment;
      const now = Date.now();
      const matched = this.#sql
        .exec(
          `UPDATE players SET leave_at = ?, cancelled = 1
         WHERE account_id = ? AND state = 'matched' AND leave_at IS NULL AND matched_at >= ?
         RETURNING account_id`,
          now,
          accountId,
          acceptedAt,
        )
        .toArray();
      if (matched.length) return this.#wake();
      if (this.#sockets.get(accountId) !== ws) return;
      this.#sql.exec("DELETE FROM players WHERE account_id = ? AND state = 'waiting'", accountId);
      this.#sql.exec(
        "UPDATE players SET cancelled = 1 WHERE account_id = ? AND state = 'matching'",
        accountId,
      );
      this.#disconnect(accountId, now);
      close(ws, "cancelled");
      return this.#wake();
    });
  }

  checkFinalization(info: TournamentQueueInfo) {
    return guard("TournamentQueue.checkFinalization", () => {
      if (!this.#tournament) {
        this.ctx.storage.kv.put("tournament", info);
        this.#tournament = info;
      }
      return this.#wake();
    });
  }

  tournamentRoomStarted({ roomId }: Parameters<TournamentQueueRpc["tournamentRoomStarted"]>[0]) {
    return guard("TournamentQueue.tournamentRoomStarted", () => {
      this.#recordRoom(roomId, "started");
      this.#sql.exec("DELETE FROM players WHERE room_id = ? AND state = 'matched'", roomId);
    });
  }

  tournamentRoomAborted({
    roomId,
    returnees,
  }: Parameters<TournamentQueueRpc["tournamentRoomAborted"]>[0]) {
    return guard("TournamentQueue.tournamentRoomAborted", async () => {
      this.ctx.storage.transactionSync(() => {
        this.#recordRoom(roomId, "aborted");
        const rows = this.#sql
          .exec<Player>(
            "SELECT * FROM players WHERE room_id = ? AND state = 'matched' AND cancelled = 0",
            roomId,
          )
          .toArray();
        const until = Date.now() + graceMs;
        for (const row of rows) {
          if (returnees.includes(row.account_id))
            this.#sql.exec(
              "INSERT OR REPLACE INTO [returning] VALUES (?, ?, ?)",
              row.account_id,
              row.seq,
              until,
            );
        }
        this.#sql.exec("DELETE FROM players WHERE room_id = ? AND state = 'matched'", roomId);
      });
      await this.#wake();
    });
  }

  tournamentRoomSaved({
    roomId,
    matchId,
  }: Parameters<TournamentQueueRpc["tournamentRoomSaved"]>[0]) {
    return guard("TournamentQueue.tournamentRoomSaved", () => {
      this.#recordRoom(roomId, "saved", matchId);
      this.#sql.exec("DELETE FROM players WHERE room_id = ? AND state = 'matched'", roomId);
      if (this.#tournament && Date.now() >= this.#tournament.endsAt) return this.#wake();
    });
  }

  #recordRoom(
    roomId: string,
    state: "started" | "aborted" | "saved",
    matchId: string | null = null,
  ) {
    this.#sql.exec(
      `INSERT INTO rooms SELECT room_id, json_extract(progress, '$.createdAt'), ?, ?
       FROM groups_pending WHERE room_id = ? ON CONFLICT(room_id) DO NOTHING`,
      state,
      matchId,
      roomId,
    );
    this.#sql.exec(
      `UPDATE rooms SET state = ?, match_id = ?
       WHERE room_id = ? AND (state = 'created' OR (state = 'started' AND ? = 'saved'))`,
      state,
      matchId,
      roomId,
      state,
    );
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
    this.#sql.exec("DELETE FROM [returning] WHERE until <= ?", now);
    this.#sql.exec("DELETE FROM recent WHERE matched_at <= ?", now - recentMs);
  }

  #heartbeats(now: number) {
    return expireHeartbeats(this.ctx, this.#sockets, now, (id, ws) => {
      this.#disconnect(id, now);
      close(ws, "heartbeat_timeout");
    });
  }

  #pending(now = Number.MAX_SAFE_INTEGER) {
    return this.#sql
      .exec<{ progress: string }>(
        "SELECT progress FROM groups_pending WHERE retry_at IS NULL OR retry_at <= ?",
        now,
      )
      .toArray();
  }

  #pendingCount() {
    return this.#sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM groups_pending").one().n;
  }

  /** `redo` は、出発の組から戻され、同じ出発をやり直す人だけ（ADR 0199 決定 7）。 */
  #candidates(now: number, joinedBy: number = now, redo = false) {
    return this.#sql
      .exec<Player & { group_key: string | null; had_cpu: number | null }>(
        `SELECT p.*, g.group_key, g.had_cpu FROM players p LEFT JOIN last_groups g USING (account_id)
       WHERE p.state = 'waiting' AND p.disconnected_at IS NULL AND p.joined_at <= ?
         AND (p.retry_at IS NULL OR p.retry_at <= ?) AND (? = 0 OR p.departure_due IS NOT NULL)
       ORDER BY p.seq`,
        joinedBy,
        now,
        Number(redo),
      )
      .toArray();
  }

  #reserve(
    info: TournamentQueueInfo,
    now: number,
    departure: boolean,
    joinedBy?: number,
    redo = false,
  ) {
    const candidates = this.#candidates(now, joinedBy, redo).map((row) => ({
      accountId: row.account_id,
      seq: row.seq,
      mu: row.mu,
      addressKey: row.address_key,
      previousGroup: row.group_key,
      previousHadCpu: row.had_cpu === 1,
    }));
    const mus = new Map(candidates.map(({ accountId, mu }) => [accountId, mu]));
    const { groups } = formTournamentGroups(candidates, { departure });
    return groups.map(({ accountIds, cpuCount }) => {
      const roomId = newShortId();
      const progress: Progress = {
        step: "claim",
        accountIds,
        createdAt: now,
        input: {
          roomId,
          tournamentId: info.id,
          gameId: info.gameId,
          settings: info.settings,
          endsAt: info.endsAt,
          cpuLevel: tournamentGames
            .get(info.gameId)!
            .cpuLevel(accountIds.map((id) => mus.get(id)!)),
          seats: shuffle([
            ...accountIds.map((playerId) => ({ kind: "human" as const, playerId })),
            ...Array.from({ length: cpuCount }, () => ({ kind: "cpu" as const })),
          ]),
        },
      };
      for (const id of accountIds) {
        this.#sql.exec(
          `UPDATE players SET state = 'matching', room_id = ?, retry_at = NULL,
             departure_due = CASE WHEN ? THEN 1 ELSE departure_due END
           WHERE account_id = ?`,
          roomId,
          Number(departure),
          id,
        );
      }
      saveProgress(this.#sql, progress);
      return progress;
    });
  }

  async #finish(progress: Progress, recover: boolean) {
    const { roomId } = progress.input;
    const outcome = await formTournamentRoom(this.env.DB, this.#sql, progress, recover);
    const now = Date.now();
    // ルームが開始を止めているあいだは、例外のときと同じく間隔を延ばしてやり直す（最長 30 秒）。
    let releaseAt = outcome.kind === "release" ? outcome.retryAt : undefined;
    if (outcome.kind === "release" && outcome.startPaused) {
      const streak = (this.ctx.storage.kv.get<number>("start_paused") ?? 0) + 1;
      this.ctx.storage.kv.put("start_paused", streak);
      releaseAt = now + Math.min(retryMs * 2 ** (streak - 1), 30_000);
    } else if (outcome.kind === "matched") this.ctx.storage.kv.delete("start_paused");
    const rows = this.#sql
      .exec<Player>("SELECT * FROM players WHERE room_id = ?", roomId)
      .toArray();
    const notices: (() => void)[] = [];
    let aborted = false;
    this.ctx.storage.transactionSync(() => {
      if (outcome.kind === "matched" || outcome.uncertain)
        this.#sql.exec(
          "INSERT OR IGNORE INTO rooms VALUES (?, ?, 'created', NULL)",
          roomId,
          progress.createdAt,
        );
      const [room] = this.#sql
        .exec<{ state: string }>("SELECT state FROM rooms WHERE room_id = ?", roomId)
        .toArray();
      aborted = room?.state === "aborted";
      for (const row of rows) {
        const id = row.account_id;
        const ws = this.#sockets.get(id);
        const failure =
          outcome.kind === "release" && Object.hasOwn(outcome.failures, id)
            ? outcome.failures[id]
            : undefined;
        if (outcome.kind === "matched" && room?.state !== "aborted") {
          this.#sql.exec("INSERT OR REPLACE INTO recent VALUES (?, ?)", id, now);
          this.#sql.exec(
            "INSERT OR REPLACE INTO last_groups VALUES (?, ?, ?)",
            id,
            roomId,
            Number(progress.input.seats.some(({ kind }) => kind === "cpu")),
          );
          if (room?.state === "created")
            this.#sql.exec(
              "UPDATE players SET state = 'matched', matched_at = ?, disconnected_at = ?, leave_at = ? WHERE account_id = ?",
              now,
              now,
              row.cancelled ? now : null,
              id,
            );
          if (ws && !row.cancelled)
            notices.push(() => {
              send(ws, { type: "matched", roomId });
              ws.close(1000);
            });
        } else if (failure) {
          if (ws) notices.push(() => close(ws, failure));
        } else if (!row.cancelled) {
          this.#sql.exec(
            `UPDATE players SET state = 'waiting', room_id = NULL, disconnected_at = ?, retry_at = ?
             WHERE account_id = ?`,
            ws ? null : (row.disconnected_at ?? now),
            outcome.kind === "release" ? (releaseAt ?? null) : now + retryMs,
            id,
          );
          continue;
        }
        this.#sockets.delete(id);
      }
      this.#sql.exec("DELETE FROM players WHERE room_id = ? AND state = 'matching'", roomId);
      this.#sql.exec("DELETE FROM groups_pending WHERE room_id = ?", roomId);
    });
    for (const notify of notices) notify();
    if (outcome.kind === "matched" && !aborted)
      this.ctx.waitUntil(leaveOtherWaitingRooms(this.env.DB, roomId, progress.accountIds));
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
        logError("background_failed", { entry: "TournamentQueue.leave", roomId: room_id }, error);
        retryAt = Date.now() + retryMs;
      }
      this.#sql.exec(
        "UPDATE players SET leave_at = ? WHERE room_id = ? AND account_id = ?",
        retryAt,
        room_id,
        account_id,
      );
    }
  }

  #closeWaiting() {
    for (const { account_id } of this.#sql
      .exec<Player>("SELECT account_id FROM players WHERE state = 'waiting'")
      .toArray()) {
      const ws = this.#sockets.get(account_id);
      if (ws) close(ws, "closed");
      this.#sockets.delete(account_id);
    }
    this.#sql.exec("DELETE FROM players WHERE state = 'waiting'");
  }

  #wake() {
    this.#wakeCount++;
    this.#notifyWaiting();
    return this.ctx.storage.setAlarm(Date.now() + 1);
  }

  alarm() {
    return guard(
      "TournamentQueue.alarm",
      () =>
        (this.#runningAlarm ??= this.#alarm().finally(() => {
          this.#runningAlarm = undefined;
        })),
    );
  }

  /** 1 つの組の続きの例外を受け止め、ほかの組と出発を止めない。続かない組はあきらめる（ADR 0199 決定 7）。 */
  async #finishSafely(info: TournamentQueueInfo, progress: Progress, recover: boolean) {
    const { roomId } = progress.input;
    try {
      await this.#finish(progress, recover);
    } catch (error) {
      logError("background_failed", { entry: "TournamentQueue.finish", roomId }, error);
      const now = Date.now();
      const [row] = this.#sql
        .exec<{ errors: number }>(
          "UPDATE groups_pending SET errors = errors + 1 WHERE room_id = ? RETURNING errors",
          roomId,
        )
        .toArray();
      const errors = row?.errors ?? groupAttempts;
      if (errors >= groupAttempts || now >= info.endsAt) this.#abandon(roomId);
      else
        this.#sql.exec(
          "UPDATE groups_pending SET retry_at = ? WHERE room_id = ?",
          now + Math.min(retryMs * 2 ** (errors - 1), 30_000),
          roomId,
        );
    }
  }

  #abandon(roomId: string) {
    const [pending] = this.#sql
      .exec<{ progress: string }>("SELECT progress FROM groups_pending WHERE room_id = ?", roomId)
      .toArray();
    if (!pending) return;
    const progress = JSON.parse(pending.progress) as Progress;
    const notices: (() => void)[] = [];
    this.ctx.storage.transactionSync(() => {
      // ルームを作ったかもしれない組は、一覧に残して結果の確定で突き合わせる（ADR 0199 決定 9）。
      if (progress.step !== "claim")
        this.#sql.exec(
          "INSERT OR IGNORE INTO rooms VALUES (?, ?, 'created', NULL)",
          roomId,
          progress.createdAt,
        );
      for (const { account_id } of this.#sql
        .exec<Player>(
          "DELETE FROM players WHERE room_id = ? AND state = 'matching' RETURNING account_id",
          roomId,
        )
        .toArray()) {
        const ws = this.#sockets.get(account_id);
        this.#sockets.delete(account_id);
        if (ws) notices.push(() => close(ws, "create_failed"));
      }
      this.#sql.exec("DELETE FROM groups_pending WHERE room_id = ?", roomId);
    });
    for (const notify of notices) notify();
  }

  #unfinishedRooms() {
    return this.#sql
      .exec<{ room_id: string }>("SELECT room_id FROM rooms WHERE state IN ('created', 'started')")
      .toArray()
      .map(({ room_id }) => room_id);
  }

  async #reconcileRooms(info: TournamentQueueInfo, roomIds: string[]) {
    const statuses = await Promise.all(
      roomIds.map(async (roomId) => {
        try {
          // 答えないルームは「待つ」に入れ、次の突き合わせで尋ね直す（ADR 0208 決定 2）。
          return await createWithin(
            () =>
              exports.GameRoom.getByName(roomId).tournamentRoomStatus({ tournamentId: info.id }),
            "tournamentRoomStatus",
          );
        } catch (error) {
          logError(
            "background_failed",
            { entry: "TournamentQueue.tournamentRoomStatus", roomId },
            error,
          );
        }
      }),
    );
    const { results } = await this.env.DB.prepare(`
      SELECT id, room_id FROM matches
      WHERE tournament_id = ?1 AND room_id IN (SELECT value FROM json_each(?2))
    `)
      .bind(info.id, JSON.stringify(roomIds))
      .all<{ id: string; room_id: string }>();
    const matches = new Map(results.map(({ id, room_id }) => [room_id, id]));
    this.ctx.storage.transactionSync(() => {
      roomIds.forEach((roomId, index) => {
        const matchId = matches.get(roomId);
        if (matchId !== undefined) {
          this.#sql.exec(
            "UPDATE rooms SET state = 'saved', match_id = ? WHERE room_id = ?",
            matchId,
            roomId,
          );
        } else if (statuses[index] === "none" || statuses[index] === "aborted") {
          this.#sql.exec(
            "UPDATE rooms SET state = 'aborted' WHERE room_id = ? AND state IN ('created', 'started')",
            roomId,
          );
        }
      });
    });
  }

  // 確定できなければ次に調べる時刻を返す。組が途中ならその組の Alarm を使う。
  // 失敗が続くときは、続けて失敗した回数で間隔を倍にし、上限で止める（ADR 0208 決定 3）。
  async #finalize(info: TournamentQueueInfo): Promise<number | null> {
    const next = await this.#tryFinalize(info);
    const { kv } = this.ctx.storage;
    if (next !== "failed") {
      if (next !== null) kv.delete("finalize-failures");
      return next;
    }
    const failures = (kv.get<number>("finalize-failures") ?? 0) + 1;
    kv.put("finalize-failures", failures);
    return Date.now() + Math.min(retryMs * 2 ** (failures - 1), finalizeRetryMaxMs);
  }

  async #tryFinalize(info: TournamentQueueInfo): Promise<number | null | "failed"> {
    const now = Date.now();
    if (now < info.endsAt) return info.endsAt;
    if (this.#pendingCount()) return Infinity;
    const { storage } = this.ctx;
    const deadline = info.endsAt + finalizationLimitMs;
    let roomIds = this.#unfinishedRooms();
    try {
      if (roomIds.length && now < deadline) {
        const previous = storage.kv.get<number>("reconciled-at");
        if (previous !== undefined && now < previous + reconcileMs)
          return Math.min(previous + reconcileMs, deadline);
        storage.kv.put("reconciled-at", now);
        await this.#reconcileRooms(info, roomIds);
        roomIds = this.#unfinishedRooms();
        if (roomIds.length && Date.now() < deadline) return Math.min(now + reconcileMs, deadline);
      }
      if (roomIds.length)
        logError("background_failed", {
          entry: "TournamentQueue.finalize",
          code: "tournament_finalization_deadline",
          count: roomIds.length,
        });
      if (await finalizeTournament(this.env.DB, info, Date.now())) {
        await storage.deleteAll();
        migrateQueue(storage);
        this.#tournament = undefined;
        this.#paused = false;
        return null;
      }
    } catch (error) {
      logError("background_failed", { entry: "TournamentQueue.finalize" }, error);
    }
    return "failed";
  }

  async #alarm() {
    const info = this.#tournament;
    if (!info) return;
    const { storage } = this.ctx;
    const wakes = this.#wakeCount;
    const closes = entryClosesAt(info.startsAt, info.endsAt);
    let departureAt = storage.kv.get<number | null>("departure") ?? null;
    let retryAt = storage.kv.get<number>("retry") ?? 0;
    const now = Date.now();
    this.#expire(now);
    this.#heartbeats(now);
    for (const { progress } of this.#pending(now))
      await this.#finishSafely(info, JSON.parse(progress) as Progress, true);
    try {
      const beforeSwitch = Date.now();
      const due = departureAt !== null && departureAt <= beforeSwitch;
      const redo =
        beforeSwitch < info.endsAt && this.#candidates(beforeSwitch, beforeSwitch, true).length > 0;
      const pairs = beforeSwitch < closes && this.#candidates(beforeSwitch).length >= 4;
      if (
        due ||
        (retryAt <= beforeSwitch && (redo || pairs || (this.#paused && beforeSwitch < closes)))
      ) {
        this.#paused = await matchStartPaused("TournamentQueue.alarm");
        storage.kv.put("paused", this.#paused);
        retryAt = this.#paused ? Date.now() + 30_000 : 0;
      }
      const at = Date.now();
      this.#heartbeats(at);
      const departure = departureAt !== null && departureAt <= at;
      const groups = storage.transactionSync(() => {
        const reserved: Progress[] = [];
        if (!this.#paused && retryAt <= at && at < info.endsAt) {
          if (departure)
            reserved.push(
              ...this.#reserve(
                info,
                at,
                true,
                lastDepartureAt(info.startsAt, Math.min(info.endsAt, at + 1))!,
              ),
            );
          else {
            // 出発の組が組めなかった残りの人で、同じ出発をやり直す（ADR 0199 決定 7）。
            reserved.push(...this.#reserve(info, at, true, at, true));
            if (at < closes) reserved.push(...this.#reserve(info, at, false));
          }
        }
        // 開始を止めている間は出発を持ち越し、解けたら組む（ADR 0125 決定 9）。
        if (departure && (!this.#paused || at >= info.endsAt)) {
          departureAt = nextDepartureAt(info.startsAt, info.endsAt, at);
          storage.kv.put("departure", departureAt);
        }
        return reserved;
      });
      this.#notifyWaiting();
      for (const progress of groups) await this.#finishSafely(info, progress, false);
    } catch (error) {
      logError("background_failed", { entry: "TournamentQueue.alarm" }, error);
      retryAt = Date.now() + retryMs;
    }
    await this.#leaveCancelled();
    const end = Date.now();
    const redoing =
      end < info.endsAt &&
      this.#sql
        .exec(
          "SELECT 1 FROM players WHERE state = 'waiting' AND disconnected_at IS NULL AND departure_due IS NOT NULL",
        )
        .toArray().length > 0;
    // 受け付けを閉じるのは、最後の出発とそのやり直しが済んでから（ADR 0199 決定 3）。
    if (
      end >= closes &&
      (end >= info.endsAt ||
        ((departureAt === null || departureAt > closes) && !redoing && !this.#pendingCount()))
    )
      this.#closeWaiting();
    if (retryAt > end) storage.kv.put("retry", retryAt);
    else storage.kv.delete("retry");
    const heartbeat = this.#heartbeats(end);
    this.#notifyWaiting();
    const { at, returningAt, pendingAt } = this.#sql
      .exec<{ at: number | null; returningAt: number | null; pendingAt: number | null }>(
        `SELECT MIN(at) AS at FROM (
        SELECT MIN(disconnected_at) + ? AS at FROM players WHERE state = 'waiting'
        UNION ALL SELECT MIN(matched_at) + ? FROM players WHERE state = 'matched'
        UNION ALL SELECT MIN(retry_at) FROM players WHERE retry_at > ?
        UNION ALL SELECT MIN(leave_at) FROM players
        UNION ALL SELECT MIN(matched_at) + ? FROM recent)
        CROSS JOIN (SELECT MIN(until) AS returningAt FROM [returning])
        CROSS JOIN (SELECT MIN(COALESCE(retry_at, 0)) AS pendingAt FROM groups_pending)`,
        graceMs,
        matchedMs,
        end,
        recentMs,
      )
      .one();
    const work =
      end < info.endsAt &&
      (this.#candidates(end, end, true).length > 0 ||
        (end < closes && (this.#paused || this.#candidates(end).length >= 4)));
    const finalizationAt = await this.#finalize(info);
    if (finalizationAt === null) return;
    const alarm = Math.min(
      finalizationAt,
      this.#wakeCount === wakes ? Infinity : Date.now() + 1,
      heartbeat,
      at ?? Infinity,
      returningAt ?? Infinity,
      pendingAt ?? Infinity,
      departureAt === null ? Infinity : Math.max(departureAt, retryAt),
      end < closes ? closes : Infinity,
      work ? Math.max(retryAt, end) : Infinity,
    );
    if (alarm === Infinity) await storage.deleteAlarm();
    else await storage.setAlarm(Math.max(end + 1, alarm));
  }
}
