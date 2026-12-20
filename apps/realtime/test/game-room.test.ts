import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { runAlarmLikeProduction } from "./alarm.ts";
import { env, exports } from "cloudflare:workers";
import {
  fourShogi,
  type FourShogiEvent,
  type FourShogiSettings,
  type FourShogiView,
} from "@tetraboard/four-shogi";
import { replay, type Seat } from "@tetraboard/game-core";
import type { GameRoomRpc, RoomError, RoomResult, RoomSnapshot } from "@tetraboard/realtime-api";
import {
  reversi,
  type ReversiAction,
  type ReversiEvent,
  type ReversiSettings,
  type ReversiView,
} from "@tetraboard/reversi";
import { assert, expect, onTestFinished, test, vi } from "vitest";

test("Worker に HTTP リクエストを送ると 404 が返る", async () => {
  const response = await exports.default.fetch("https://example.com/");
  expect(response.status).toBe(404);
});

type RoomStub = DurableObjectStub & GameRoomRpc;

// RPC の型変換では unknown を含む応答を絞り込むため、契約の型で読む。
function roomByName(name: string): RoomStub {
  return exports.GameRoom.getByName(name);
}

const hostId = "host";
const guestId = "guest";

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

function refusal(code: RoomError["code"]) {
  return { ok: false, error: { code } };
}

test("作成時の設定は待合せの参加者と観戦者に届く", async () => {
  const roomId = "waiting-settings";
  const room = roomByName(roomId);
  const settings = {
    ...fourShogi.defaultSettings,
    mode: "doubles",
    timeControl: { mainMs: 0, byoyomiMs: 10_000 },
  } satisfies FourShogiSettings;
  const created = unwrap(
    await room.create({ name: "ルーム", roomId, gameId: fourShogi.id, hostId, settings }),
  );
  expect(created).toMatchObject({ status: "waiting", game: null, settings });
  expect(unwrap(await room.join({ playerId: hostId })).settings).toEqual(settings);
  expect(unwrap(await room.snapshot({ playerId: null })).settings).toEqual(settings);
});

async function startGame(name: string) {
  const room = roomByName(name);
  unwrap(await room.create({ name: "ルーム", roomId: name, gameId: reversi.id, hostId }));
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  const snapshot = unwrap(await room.start({ playerId: hostId }));
  return { room, snapshot };
}

function turn(snapshot: RoomSnapshot): { seat: Seat; playerId: string } {
  const [seat] = snapshot.pendingSeats;
  assert(seat !== undefined);
  const occupant = snapshot.seats[seat];
  assert(occupant?.kind === "human");
  const { playerId } = occupant;
  return { seat, playerId };
}

function firstMove(snapshot: RoomSnapshot): ReversiAction {
  const [square] = (snapshot.game as ReversiView).legalMoves;
  assert(square !== undefined);
  return { type: "place", ...square };
}

async function playMove(
  room: RoomStub,
  snapshot: RoomSnapshot,
  action?: ReversiAction,
): Promise<RoomSnapshot> {
  const { seat, playerId } = turn(snapshot);
  const own = unwrap(await room.snapshot({ playerId }));
  expect(own.yourSeat).toBe(seat);
  const moved = unwrap(await room.act({ playerId, action: action ?? firstMove(own) }));
  expect(moved.yourSeat).toBe(seat);
  return moved;
}

// 黒が 9 手で白の石をすべて返して終わる、最短の手順（x, y）。
// 60 手まで打つと、ルームへの呼び出しが多く、CI で 5 秒を超えることがあった（ADR 0054）。
const shortestGame = [
  [3, 2],
  [2, 2],
  [1, 2],
  [3, 1],
  [4, 0],
  [3, 5],
  [3, 6],
  [4, 2],
  [5, 3],
] as const;

test("リバーシを最後まで打ち、棋譜から同じ局面を再生できる", async () => {
  const { room, snapshot } = await startGame("complete");
  let current = snapshot;
  for (const [x, y] of shortestGame) {
    expect(current.status).toBe("playing");
    current = await playMove(room, current, { type: "place", x, y });
  }
  expect(current.status).toBe("finished");
  expect(current.outcome?.placements).toHaveLength(2);
  expect(current.pendingSeats).toEqual([]);

  const record = unwrap(await room.record());
  expect(record.players).toEqual(
    [hostId, guestId].map((playerId) => ({ kind: "human", playerId })),
  );
  assert(record.gameId === reversi.id);
  const state = replay(reversi, {
    ...record,
    gameId: record.gameId,
    settings: record.settings as ReversiSettings,
    events: record.events as readonly ReversiEvent[],
  });
  const spectator = unwrap(await room.snapshot({ playerId: null }));
  expect(spectator.game).toEqual(reversi.view(state, { kind: "spectator" }));
});

test("追い出したあとに保存から対局が戻り、続きが打てる", async () => {
  const name = "restore";
  const { room, snapshot } = await startGame(name);
  const first = await playMove(room, snapshot);
  await playMove(room, first);
  const before = unwrap(await room.snapshot({ playerId: guestId }));
  const record = unwrap(await room.record());

  await evictDurableObject(room);
  const reopened = roomByName(name);
  const restored = unwrap(await reopened.snapshot({ playerId: guestId }));
  expect(restored).toEqual(before);
  expect(unwrap(await reopened.record())).toEqual(record);
  const continued = await playMove(reopened, restored);
  expect((continued.game as ReversiView).moveCount).toBe(3);
  expect(unwrap(await reopened.record()).events.length).toBeGreaterThan(record.events.length);
});

test("手番、参加者、形、規則に合わない操作を断り、棋譜を変えない", async () => {
  const { room, snapshot } = await startGame("reject-action");
  const { playerId } = turn(snapshot);
  const other = playerId === hostId ? guestId : hostId;
  const action = firstMove(unwrap(await room.snapshot({ playerId })));
  const before = unwrap(await room.record());

  expect(await room.act({ playerId: other, action })).toEqual({
    ok: false,
    error: { code: "rejected", reason: "not_your_turn" },
  });
  expect(await room.act({ playerId: "spectator", action })).toEqual(refusal("not_seated"));
  expect(await room.act({ playerId, action: { type: "place", x: 3, y: 3 } })).toEqual({
    ok: false,
    error: { code: "rejected", reason: "occupied" },
  });
  expect(await room.act({ playerId: other, action: { type: "place" } })).toEqual(
    refusal("invalid_action"),
  );
  expect(unwrap(await room.record()).events).toHaveLength(before.events.length);
});

test("ルームの作成、参加、開始の条件を確かめる", async () => {
  const roomId = "lifecycle";
  const room = roomByName(roomId);
  const createInput = { name: "ルーム", roomId, gameId: reversi.id, hostId };
  expect(await room.snapshot({ playerId: null })).toEqual(refusal("room_not_found"));
  expect(await room.record()).toEqual(refusal("room_not_found"));
  expect(await room.join({ playerId: hostId })).toEqual(refusal("room_not_found"));
  expect(await room.start({ playerId: hostId })).toEqual(refusal("room_not_found"));
  expect(await room.act({ playerId: hostId, action: null })).toEqual(refusal("room_not_found"));
  expect(await room.resign({ playerId: hostId })).toEqual(refusal("room_not_found"));
  expect(await room.create({ ...createInput, gameId: "missing" })).toEqual(refusal("unknown_game"));
  expect(await room.create({ ...createInput, settings: {} })).toEqual(refusal("invalid_settings"));
  for (const seatCount of [1, 2.5, 3]) {
    expect(await room.create({ ...createInput, seatCount })).toEqual(refusal("invalid_seat_count"));
  }

  expect(unwrap(await room.create(createInput))).toMatchObject({
    hostId,
    seatCount: 2,
    seats: [null, null],
    status: "waiting",
    yourSeat: null,
    pendingSeats: [],
    game: null,
    outcome: null,
  });
  expect(await room.create({ ...createInput, gameId: "missing" })).toEqual(refusal("room_exists"));
  expect(await room.start({ playerId: guestId })).toEqual(refusal("not_host"));
  expect(await room.start({ playerId: hostId })).toEqual(refusal("seats_not_filled"));
  expect(await room.act({ playerId: hostId, action: null })).toEqual(refusal("not_started"));
  expect(await room.resign({ playerId: hostId })).toEqual(refusal("not_started"));
  expect(await room.record()).toEqual(refusal("not_started"));

  for (const seat of [-1, 0.5, 2]) {
    expect(await room.join({ playerId: hostId, seat })).toEqual(refusal("invalid_seat"));
  }
  const joined = unwrap(await room.join({ playerId: guestId, seat: 1 }));
  expect(joined.seats).toEqual([null, { kind: "human", playerId: guestId }]);
  expect(joined.yourSeat).toBe(1);
  expect(unwrap(await room.join({ playerId: guestId }))).toEqual(joined);
  expect(unwrap(await room.join({ playerId: guestId, seat: 1 }))).toEqual(joined);
  expect(await room.join({ playerId: guestId, seat: 0 })).toEqual(refusal("already_seated"));
  expect(await room.join({ playerId: hostId, seat: 1 })).toEqual(refusal("seat_taken"));
  expect(unwrap(await room.join({ playerId: hostId })).seats).toEqual(
    [hostId, guestId].map((playerId) => ({ kind: "human", playerId })),
  );
  expect(await room.join({ playerId: "spectator" })).toEqual(refusal("room_full"));

  expect(unwrap(await room.start({ playerId: hostId })).status).toBe("playing");
  expect(await room.join({ playerId: guestId })).toEqual(refusal("already_started"));
  expect(await room.start({ playerId: hostId })).toEqual(refusal("already_started"));
  expect(await room.start({ playerId: guestId })).toEqual(refusal("not_host"));
});

test("手番の人が投了するとその席が 2 位になり、終局後の操作を断る", async () => {
  const { room, snapshot } = await startGame("resign");
  const { seat, playerId } = turn(snapshot);
  const other = playerId === hostId ? guestId : hostId;
  expect(await room.resign({ playerId: "spectator" })).toEqual(refusal("not_seated"));
  expect(await room.resign({ playerId: other })).toEqual(refusal("cannot_resign"));
  const finished = unwrap(await room.resign({ playerId }));
  expect(finished.status).toBe("finished");
  expect(finished.yourSeat).toBe(seat);
  expect(finished.outcome?.placements).toContainEqual({ seat, rank: 2 });
  expect(await room.act({ playerId: other, action: null })).toEqual(refusal("game_finished"));
  expect(await room.resign({ playerId: other })).toEqual(refusal("game_finished"));
});

test("席の参加者に自分の席を返し、観戦者には null を返す", async () => {
  const { room, snapshot } = await startGame("viewer");
  expect(snapshot.yourSeat).toBe(0);
  expect(unwrap(await room.snapshot({ playerId: hostId })).yourSeat).toBe(0);
  expect(unwrap(await room.snapshot({ playerId: guestId })).yourSeat).toBe(1);
  expect(unwrap(await room.snapshot({ playerId: "spectator" })).yourSeat).toBeNull();
  expect(unwrap(await room.snapshot({ playerId: null })).yourSeat).toBeNull();
});

test("名前と異なるルーム ID では作成せず、ストレージにも書かない", async () => {
  const room = roomByName("expected-name");
  await expect(async () => {
    await room.create({ name: "ルーム", roomId: "other-name", gameId: reversi.id, hostId });
  }).rejects.toThrow("create に渡されたルームの ID が正しくありません");
  expect(await room.snapshot({ playerId: null })).toEqual(refusal("room_not_found"));
  expect(
    await runInDurableObject(room, async (_, { storage }) => ({
      tables: storage.sql
        .exec("SELECT name FROM sqlite_schema WHERE type = 'table' AND name <> '_cf_METADATA'")
        .toArray(),
      keys: [...storage.kv.list()],
      alarm: await storage.getAlarm(),
    })),
  ).toEqual({ tables: [], keys: [], alarm: null });
});

test("四人将棋を4人で始めて着手し、投了後の棋譜から同じ結果を再生できる", async () => {
  const roomId = "four-shogi-complete";
  const room = roomByName(roomId);
  const players = [hostId, guestId, "third", "fourth"];
  unwrap(await room.create({ name: "ルーム", roomId, gameId: fourShogi.id, hostId }));
  for (const playerId of players) unwrap(await room.join({ playerId }));
  let snapshot = unwrap(await room.start({ playerId: hostId }));
  const [action] = (snapshot.game as FourShogiView).legalActions;
  assert(action !== undefined);
  snapshot = unwrap(await room.act({ playerId: turn(snapshot).playerId, action }));
  expect((snapshot.game as FourShogiView).moveNumber).toBe(1);
  for (let count = 0; count < 3; count++) {
    snapshot = unwrap(await room.resign({ playerId: turn(snapshot).playerId }));
  }
  expect(snapshot.status).toBe("finished");
  expect(snapshot.pendingSeats).toEqual([]);

  const record = unwrap(await room.record());
  expect(record.players).toEqual(players.map((playerId) => ({ kind: "human", playerId })));
  assert(record.gameId === fourShogi.id);
  const state = replay(fourShogi, {
    ...record,
    gameId: record.gameId,
    settings: record.settings as FourShogiSettings,
    events: record.events as readonly FourShogiEvent[],
  });
  const spectator = unwrap(await room.snapshot({ playerId: null }));
  expect(spectator.game).toEqual(fourShogi.view(state, { kind: "spectator" }));
  expect(spectator.outcome).toEqual(fourShogi.outcome(state));
});

async function connect(room: RoomStub, playerId: string) {
  const { ticket } = unwrap(await room.issueTicket({ playerId }));
  const { webSocket } = await room.fetch(`https://example.com/?ticket=${ticket}`, {
    headers: { Upgrade: "websocket" },
  });
  assert(webSocket);
  const first = new Promise<void>((resolve) => {
    function history({ data }: MessageEvent) {
      if (JSON.parse(data as string).type === "chat") {
        webSocket!.removeEventListener("message", history);
        resolve();
      }
    }
    webSocket.addEventListener("message", history);
  });
  webSocket.accept();
  onTestFinished(() => webSocket.close());
  await first;
  return webSocket;
}

function nextMessage(socket: WebSocket) {
  return new Promise<string>((resolve) =>
    socket.addEventListener("message", ({ data }) => resolve(data as string), { once: true }),
  );
}

async function ageDisconnect(room: RoomStub, seat: Seat, duration: number) {
  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec(
      "UPDATE seats SET disconnected_at = ? WHERE seat = ?",
      Date.now() - duration,
      seat,
    );
  });
  await evictDurableObject(room);
}

test("ping に pong を返し、最後の接続が切れると配信し、つなぎ直すと印が消える", async () => {
  const name = "disconnect-reconnect";
  const room = roomByName(name);
  unwrap(await room.create({ name: "ルーム", roomId: name, gameId: reversi.id, hostId }));
  unwrap(await room.join({ playerId: hostId }));
  const host = await connect(room, hostId);
  const visitor = await connect(room, "visitor");
  const pong = nextMessage(host);
  host.send("ping");
  expect(await pong).toBe("pong");
  const disconnected = nextMessage(visitor);
  host.close(1000);
  expect(JSON.parse(await disconnected)).toMatchObject({ snapshot: { disconnectedSeats: [0] } });

  const reconnected = nextMessage(visitor);
  await connect(room, hostId);
  expect(JSON.parse(await reconnected)).toMatchObject({ snapshot: { disconnectedSeats: [] } });
});

test("切断の期限で脱落しても席と脱落の印が残る", async () => {
  const { room } = await startGame("disconnect-drop");
  await connect(room, hostId);
  await ageDisconnect(room, 1, 60_000);
  await runAlarmLikeProduction(room);
  const guest = unwrap(await room.snapshot({ playerId: guestId }));
  expect(guest).toMatchObject({ yourSeat: 1, leftSeats: [], disconnectedSeats: [1] });
  expect(unwrap(await room.record()).events.at(-1)).toMatchObject({
    type: "forfeited",
    reason: "disconnected",
    seat: 1,
  });
  await connect(room, guestId);
  expect(
    await runInDurableObject(room, (_, { storage }) =>
      storage.sql
        .exec(
          "SELECT disconnected_at, dropped_at FROM seats JOIN match_players USING (seat) WHERE seat = 1",
        )
        .one(),
    ),
  ).toEqual({ disconnected_at: null, dropped_at: expect.any(Number) });
});

test("待機中から続く切断は、開始の時刻から猶予を数え直して保存する", async () => {
  const name = "disconnect-start";
  const room = roomByName(name);
  unwrap(await room.create({ name: "ルーム", roomId: name, gameId: reversi.id, hostId }));
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  await connect(room, hostId);
  await ageDisconnect(room, 1, 120_000);
  const before = Date.now();
  unwrap(await room.start({ playerId: hostId }));
  await runAlarmLikeProduction(room);
  const guest = unwrap(await room.snapshot({ playerId: guestId }));
  expect(guest).toMatchObject({ status: "playing", disconnectedSeats: [1] });
  expect(
    unwrap(await room.record()).events.some(
      (event) => (event as { type?: string }).type === "forfeited",
    ),
  ).toBe(false);
  const { disconnected_at } = await runInDurableObject(room, (_, { storage }) =>
    storage.sql
      .exec<{ disconnected_at: number }>("SELECT disconnected_at FROM seats WHERE seat = 1")
      .one(),
  );
  expect(disconnected_at).toBeGreaterThanOrEqual(before);
});

test("待機中の切断の期限で席が空き、索引から席が外れる", async () => {
  const name = "disconnect-leave";
  const room = roomByName(name);
  unwrap(await room.create({ name: "ルーム", roomId: name, gameId: reversi.id, hostId }));
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  await connect(room, guestId);
  await runAlarmLikeProduction(room);
  await ageDisconnect(room, 0, 180_000);
  await runAlarmLikeProduction(room);

  expect(unwrap(await room.snapshot({ playerId: hostId }))).toMatchObject({
    hostId: guestId,
    seats: [null, { kind: "human", playerId: guestId }],
    disconnectedSeats: [],
  });
  const { results } = await env.DB.prepare(
    "SELECT account_id FROM open_room_seats WHERE room_id = ?",
  )
    .bind(name)
    .all();
  expect(results).toEqual([{ account_id: guestId }]);
});

test("心拍の切れた接続を閉じ、最後の印から切断の期限を数える", async () => {
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(now);
    const name = "disconnect-heartbeat-timeout";
    const room = roomByName(name);
    unwrap(await room.create({ name: "ルーム", roomId: name, gameId: reversi.id, hostId }));
    unwrap(await room.join({ playerId: hostId }));
    const host = await connect(room, hostId);
    const closed = new Promise<CloseEvent>((resolve) => host.addEventListener("close", resolve));
    await runAlarmLikeProduction(room);
    vi.setSystemTime(now + 45_000);
    await runAlarmLikeProduction(room);
    expect(await closed).toMatchObject({ code: 4000, reason: "heartbeat_timeout" });
    expect(unwrap(await room.snapshot({ playerId: hostId })).disconnectedSeats).toEqual([0]);
    expect(
      await runInDurableObject(room, (_, { storage }) =>
        storage.sql.exec("SELECT disconnected_at FROM seats WHERE seat = 0").one(),
      ),
    ).toEqual({ disconnected_at: now });
    expect(await runInDurableObject(room, (_, { storage }) => storage.getAlarm())).toBe(
      now + 180_000,
    );
  } finally {
    vi.useRealTimers();
  }
});
