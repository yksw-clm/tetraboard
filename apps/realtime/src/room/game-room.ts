import { DurableObject } from "cloudflare:workers";
import type { DecideContext, Seat } from "@tetraboard/game-core";
import type {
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
import { migrate } from "./schema.ts";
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
  }: {
    readonly playerId: PlayerId;
    readonly action: unknown;
  }): Promise<RoomResult<RoomSnapshot>> {
    const ctx = decideContext();
    return this.#save(actInRoom(this.#room, playerId, action, ctx), ctx.now);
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

  #save(decision: RoomDecision, now: number): RoomResult<RoomSnapshot> {
    if (!decision.ok) return decision;
    const { snapshot, change } = decision.value;
    if (change !== undefined) {
      const { room, write } = change;
      const { storage } = this.ctx;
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
    }
    return { ok: true, value: snapshot };
  }
}
