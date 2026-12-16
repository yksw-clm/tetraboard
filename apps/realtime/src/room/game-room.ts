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
import { findGame } from "../games.ts";
import {
  actInRoom,
  createRoom,
  joinRoom,
  passDeadline,
  readRecord,
  readSnapshot,
  resignFromRoom,
  roomDeadline,
  startRoom,
  type LoadedRoom,
  type RoomDecision,
} from "./room.ts";
import { hasRoomSchema, migrate } from "./schema.ts";
import {
  appendEvents,
  insertMatchPlayers,
  insertRoom,
  insertSeat,
  readEvents,
  readMatchPlayers,
  readRoom,
  readSeats,
} from "./store.ts";
import { parseClientMessage, sendRoomMessage, type RoomAttachment } from "./socket.ts";
import { consumeRoomTicket, issueRoomTicket } from "./ticket.ts";

function decideContext(): DecideContext {
  return {
    now: Date.now(),
    random: () => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) / 2 ** 32,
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
  return { values, game, seats, matchPlayers, events, state };
}

export class GameRoom extends DurableObject implements GameRoomRpc {
  #room: LoadedRoom | null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    if (!hasRoomSchema(ctx.storage)) {
      this.#room = null;
      return;
    }
    migrate(ctx.storage);
    this.#room = loadRoom(ctx.storage.sql);
    this.#setAlarm(roomDeadline(this.#room));
  }

  async ping(): Promise<string> {
    return "pong";
  }

  async create(input: CreateRoomInput): Promise<RoomResult<RoomSnapshot>> {
    return this.#save(createRoom(this.#room, input), decideContext().now);
  }

  async join(input: {
    readonly playerId: PlayerId;
    readonly seat?: Seat;
  }): Promise<RoomResult<RoomSnapshot>> {
    return this.#save(joinRoom(this.#room, input), decideContext().now);
  }

  async start({ playerId }: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>> {
    const ctx = decideContext();
    return this.#save(startRoom(this.#room, playerId, ctx), ctx.now);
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
      this.#setAlarm(null);
      return;
    }
    const ctx = decideContext();
    this.#save(passDeadline(room, ctx), ctx.now);
    const deadline = roomDeadline(this.#room);
    if (deadline !== null && deadline <= ctx.now) {
      // onDeadline の事後条件に反する。同じ期限で起き続けないよう、Alarm を止める。
      console.error("期限の処理後も過ぎた期限が残っています", room.values.gameId, deadline);
      this.#setAlarm(null);
    } else {
      this.#setAlarm(deadline);
    }
  }

  #setAlarm(deadline: number | null): void {
    const { storage } = this.ctx;
    if (deadline === null) void storage.deleteAlarm();
    else void storage.setAlarm(deadline);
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
    sendRoomMessage(server, { type: "snapshot", snapshot: result.value });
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

  webSocketClose(): void {}

  webSocketError(): void {}

  async #handleMessage(
    { playerId }: RoomAttachment,
    input: ClientMessage,
  ): Promise<RoomResult<null>> {
    if (playerId === null) {
      return { ok: false, error: { code: input.type === "start" ? "not_host" : "not_seated" } };
    }

    let result: RoomResult<RoomSnapshot>;
    switch (input.type) {
      case "join":
        result = await this.join({ ...input, playerId });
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
        if (result.ok) sendRoomMessage(ws, { type: "snapshot", snapshot: result.value });
      } catch {
        // 切断された接続に送れなくても、ほかの接続への配信を続ける。
      }
    }
  }

  #save(decision: RoomDecision, now: number): RoomResult<RoomSnapshot> {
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
          case "join":
            insertSeat(storage.sql, write.seat, write.playerId, now);
            break;
          case "start":
          case "events":
            if (write.kind === "start") insertMatchPlayers(storage.sql, room.matchPlayers);
            appendEvents(storage.sql, write.previousCount, write.eventsJson);
            break;
        }
      });
      this.#room = room;
      // Durable Object の Alarm は 1 つで、今はゲームの期限に合わせる（ADR 0006）。
      // 切断の猶予や CPU の待ちを足すときは、ここ、コンストラクタ、alarm() で
      // ゲームとルームの期限のうち最も早いものに合わせ、alarm() で起きた理由を見分ける。
      this.#setAlarm(roomDeadline(room));
      this.#broadcast();
    }
    return { ok: true, value: snapshot };
  }
}
