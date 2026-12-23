import { ACCOUNT_SUSPENDED_CLOSE } from "@tetraboard/realtime-api";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { readAlarm, runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { env, exports } from "cloudflare:workers";
import {
  fourShogi,
  type FourShogiEvent,
  type FourShogiSettings,
  type FourShogiView,
} from "@tetraboard/four-shogi";
import { thirdAttackMoves } from "../../../packages/four-shogi/test/third-attack-moves.ts";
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
import { COUNTDOWN_MS } from "../src/room/room.ts";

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

test("着席の結果がルームだけで決まるときは退会を確かめない", async () => {
  const name = "join-decision";
  const room = roomByName(name);
  unwrap(await room.create({ roomId: name, name: "ルーム", gameId: reversi.id, hostId: "host" }));
  unwrap(await room.join({ playerId: "host" }));
  unwrap(await room.join({ playerId: "guest" }));
  await startReadyMatch(room, "host", async () => {
    const prepare = vi.spyOn(env.DB, "prepare");
    try {
      expect(unwrap(await room.join({ playerId: "host" })).yourSeat).toBe(0);
      expect(await room.join({ playerId: "host", seat: 1 })).toEqual(refusal("already_seated"));
      expect(prepare).not.toHaveBeenCalled();
    } finally {
      prepare.mockRestore();
    }
    unwrap(await room.ready({ playerId: "host", ready: true }));
    unwrap(await room.ready({ playerId: "guest", ready: true }));
  });
  const prepare = vi.spyOn(env.DB, "prepare");
  try {
    expect(await room.join({ playerId: "spectator" })).toEqual(refusal("already_started"));
    expect(prepare).not.toHaveBeenCalled();
  } finally {
    prepare.mockRestore();
  }
});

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
  const snapshot = await startReadyMatch(room, hostId);
  return { room, snapshot };
}

test("対局中の席だけが isPlaying になる", async () => {
  const name = "is-playing";
  const room = roomByName(name);
  const check = (playerId: string) => room.isPlaying({ playerId });
  expect(await check(hostId)).toBe(false);
  unwrap(await room.create({ name: "ルーム", roomId: name, gameId: reversi.id, hostId }));
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  expect(await check(hostId)).toBe(false);
  const playing = await startReadyMatch(room, hostId);
  expect(await check(hostId)).toBe(true);
  expect(await check(guestId)).toBe(true);
  expect(await check("spectator")).toBe(false);
  unwrap(await room.resign({ playerId: turn(playing).playerId }));
  expect(await check(hostId)).toBe(false);
  expect(await check(guestId)).toBe(false);
  await runAlarmLikeProduction(room);
  expect(await playingSeat(hostId)).toBeNull();
  expect(await playingSeat(guestId)).toBeNull();
});

test("四人の対局が続いても、投了・退室・切断で脱落した席は対局中と数えない", async () => {
  const name = "is-playing-elimination";
  const room = roomByName(name);
  const players = [hostId, guestId, "third", "fourth"];
  unwrap(await room.create({ name: "ルーム", roomId: name, gameId: fourShogi.id, hostId }));
  for (const playerId of players) unwrap(await room.join({ playerId }));
  const snapshot = await startReadyMatch(room, hostId);
  const resigned = turn(snapshot).playerId;
  const [leaver, disconnected, remaining] = players.filter((playerId) => playerId !== resigned);
  assert(leaver && disconnected && remaining);
  unwrap(await room.resign({ playerId: resigned }));
  expect(await room.isPlaying({ playerId: resigned })).toBe(false);
  expect(await room.isPlaying({ playerId: disconnected })).toBe(true);
  expect(await room.isPlaying({ playerId: remaining })).toBe(true);

  await connect(room, remaining);
  const seat = unwrap(await room.snapshot({ playerId: disconnected })).yourSeat;
  assert(seat !== null);
  await ageDisconnect(room, seat, 60_000);
  await runAlarmLikeProduction(room);
  expect(await room.isPlaying({ playerId: disconnected })).toBe(false);
  expect(await room.isPlaying({ playerId: remaining })).toBe(true);
  expect(await playingSeat(resigned)).toBeNull();
  expect(await playingSeat(disconnected)).toBeNull();
  expect(await playingSeat(remaining)).toMatchObject({ room_id: name });
  unwrap(await room.leave({ playerId: leaver }));
  expect(await room.isPlaying({ playerId: leaver })).toBe(false);
  await runAlarmLikeProduction(room);
  for (const id of [resigned, disconnected, leaver]) expect(await playingSeat(id)).toBeNull();
  const next = roomByName(name + "-next");
  unwrap(
    await next.create({
      roomId: name + "-next",
      name: "次のルーム",
      hostId: leaver,
      gameId: reversi.id,
    }),
  );
  expect(unwrap(await next.join({ playerId: leaver })).yourSeat).toBe(0);
});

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
  expect(await room.ready({ playerId: hostId, ready: true })).toEqual(refusal("room_not_found"));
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
  expect(await room.ready({ playerId: guestId, ready: true })).toEqual(refusal("not_seated"));
  expect(await room.ready({ playerId: hostId, ready: true })).toEqual(refusal("not_seated"));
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

  expect((await startReadyMatch(room, hostId)).status).toBe("playing");
  expect(await room.join({ playerId: guestId })).toEqual(refusal("already_started"));
  expect(await room.ready({ playerId: hostId, ready: true })).toEqual(refusal("already_started"));
  expect(await room.ready({ playerId: guestId, ready: true })).toEqual(refusal("already_started"));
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
  let snapshot = await startReadyMatch(room, hostId);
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

  expect(await runAlarmLikeProduction(room)).toBe(true);
  const { results } = await env.DB.prepare(
    `SELECT p.knockouts, p.tactics FROM matches m JOIN match_players p ON p.match_id = m.id
     WHERE m.room_id = ? ORDER BY p.seat`,
  )
    .bind(roomId)
    .all();
  expect(results).toEqual(Array.from({ length: 4 }, () => ({ knockouts: 0, tactics: 0 })));
});

async function connect(room: RoomStub, playerId: string | null) {
  const { ticket } = unwrap(await room.issueTicket({ playerId }));
  const { webSocket } = await room.fetch("https://example.com/", {
    headers: {
      Upgrade: "websocket",
      "Sec-WebSocket-Protocol": `tetraboard.v1, tetraboard.ticket.${ticket}`,
    },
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

test("待機中の設定を検証し、名前だけなら準備完了と秒読みを保つ", async () => {
  const roomId = "edit-settings";
  const room = roomByName(roomId);
  const settings = fourShogi.defaultSettings;
  const update = (name: string, value: unknown = settings, playerId = hostId) =>
    room.updateSettings({ playerId, name, settings: value });
  expect(await update("新しい名前")).toEqual(refusal("room_not_found"));
  unwrap(await room.create({ name: "ルーム", roomId, gameId: fourShogi.id, hostId }));
  unwrap(await room.join({ playerId: hostId, seat: 0 }));
  unwrap(await room.join({ playerId: guestId, seat: 1 }));
  unwrap(await room.addCpu({ playerId: hostId, seat: 2, level: 1 }));
  unwrap(await room.addCpu({ playerId: hostId, seat: 3, level: 3 }));

  expect(await update("新しい名前", settings, guestId)).toEqual(refusal("not_host"));
  expect(await update("https://example.com")).toEqual(refusal("invalid_room_name"));
  expect(await update("新しい名前", { ...settings, mode: "invalid" })).toEqual(
    refusal("invalid_settings"),
  );

  const host = await connect(room, hostId);
  const spectator = await connect(room, null);
  unwrap(await room.ready({ playerId: hostId, ready: true }));
  const before = unwrap(await room.ready({ playerId: guestId, ready: true }));
  expect(before.startsAt).not.toBeNull();
  expect(before.readySeats).toEqual([0, 1, 2, 3]);

  const renamed = unwrap(await update(" 新しい名前 "));
  expect(renamed).toEqual({ ...before, name: "新しい名前", yourSeat: 0 });

  const timeControl = { mainMs: 180_000, byoyomiMs: 10_000 };
  const changed = unwrap(await update(renamed.name, { ...settings, timeControl }));
  expect(changed).toEqual({
    ...renamed,
    settings: { ...settings, timeControl },
    readySeats: [2, 3],
    startsAt: null,
  });

  const doubles = { ...settings, mode: "doubles", timeControl };
  const broadcast = new Promise<string>((resolve) => {
    function receive({ data }: MessageEvent) {
      if (JSON.parse(data as string).snapshot?.settings?.mode !== "doubles") return;
      spectator.removeEventListener("message", receive);
      resolve(data as string);
    }
    spectator.addEventListener("message", receive);
  });
  const result = new Promise<string>((resolve) => {
    function receive({ data }: MessageEvent) {
      if (JSON.parse(data as string).requestId !== "update") return;
      host.removeEventListener("message", receive);
      resolve(data as string);
    }
    host.addEventListener("message", receive);
  });
  host.send(
    JSON.stringify({
      type: "updateSettings",
      requestId: "update",
      name: changed.name,
      settings: doubles,
    }),
  );
  expect(JSON.parse(await result)).toMatchObject({ type: "result", result: { ok: true } });
  expect(JSON.parse(await broadcast)).toMatchObject({
    type: "snapshot",
    snapshot: { ...changed, yourSeat: null, settings: doubles },
  });
  const updatedAt = () =>
    runInDurableObject(
      room,
      (_, { storage }) =>
        storage.sql.exec<{ updated_at: number }>("SELECT updated_at FROM room").one().updated_at,
    );
  const timestamp = await updatedAt();
  expect(
    unwrap(
      await update(changed.name, {
        timeControl,
        mode: "doubles",
        threePlayerAttackProhibited: true,
      }),
    ),
  ).toEqual({ ...changed, settings: doubles });
  expect(await updatedAt()).toBe(timestamp);

  await runAlarmLikeProduction(room);
  const indexed = await env.DB.prepare("SELECT name, settings FROM open_rooms WHERE room_id = ?")
    .bind(roomId)
    .first<{ name: string; settings: string }>();
  assert(indexed);
  expect(indexed.name).toBe(changed.name);
  expect(JSON.parse(indexed.settings)).toEqual(doubles);

  await evictDurableObject(room);
  expect(unwrap(await roomByName(roomId).snapshot({ playerId: hostId }))).toEqual({
    ...changed,
    settings: doubles,
  });
});

test("対局は開始時の設定を使い、待機に戻って変えた設定は次の対局から使う", async () => {
  const roomId = "match-settings";
  let room = roomByName(roomId);
  const name = "ルーム";
  unwrap(await room.create({ name, roomId, gameId: reversi.id, hostId }));
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  await connect(room, hostId);

  const first = { timeControl: { mainMs: 180_000, byoyomiMs: 10_000 } };
  const second = { timeControl: { mainMs: 60_000, byoyomiMs: 30_000 } };
  const update = (settings: ReversiSettings) =>
    room.updateSettings({ playerId: hostId, name, settings });
  unwrap(await update(first));
  const started = await startReadyMatch(room, hostId);
  expect((started.game as ReversiView).clock.timeControl).toEqual(first.timeControl);
  expect((started.game as ReversiView).clock.remainingMs).toEqual([180_000, 180_000]);
  expect(unwrap(await room.record()).settings).toEqual(first);
  await evictDurableObject(room);
  room = roomByName(roomId);
  expect(unwrap(await room.snapshot({ playerId: hostId }))).toEqual(started);
  expect(unwrap(await room.record()).settings).toEqual(first);
  expect(await update(second)).toEqual(refusal("already_started"));
  unwrap(await room.resign({ playerId: turn(started).playerId }));
  expect(await update(second)).toEqual(refusal("already_started"));

  await runAlarmLikeProduction(room);
  expect(unwrap(await room.snapshot({ playerId: hostId })).status).toBe("waiting");
  unwrap(await update(second));
  const rematch = await startReadyMatch(room, hostId);
  expect((rematch.game as ReversiView).clock.timeControl).toEqual(second.timeControl);
  expect(unwrap(await room.record()).settings).toEqual(second);

  const saved = await env.DB.prepare("SELECT settings FROM matches WHERE room_id = ?")
    .bind(roomId)
    .first<{ settings: string }>();
  assert(saved);
  expect(JSON.parse(saved.settings)).toEqual(first);
});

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

test("切断の期限で脱落した人は、対局を保存して待機に戻っても席に残る", async () => {
  const name = "disconnect-drop";
  const { room } = await startGame(name);
  await connect(room, hostId);
  await ageDisconnect(room, 1, 60_000);
  const before = Date.now();
  await runAlarmLikeProduction(room);
  const guest = unwrap(await room.snapshot({ playerId: guestId }));
  expect(guest).toMatchObject({
    status: "waiting",
    yourSeat: 1,
    leftSeats: [],
    disconnectedSeats: [1],
  });
  const events = await env.DB.prepare(
    "SELECT events FROM matches JOIN match_events ON match_id = id WHERE room_id = ?",
  )
    .bind(name)
    .first<string>("events");
  expect(JSON.parse(events!).at(-1)).toMatchObject({
    type: "forfeited",
    reason: "disconnected",
    seat: 1,
  });
  const readDisconnectedAt = () =>
    runInDurableObject(
      room,
      (_, { storage }) =>
        storage.sql
          .exec<{ disconnected_at: number | null }>(
            "SELECT disconnected_at FROM seats WHERE seat = 1",
          )
          .one().disconnected_at,
    );
  expect(await readDisconnectedAt()).toBeGreaterThanOrEqual(before);
  await connect(room, guestId);
  expect(await readDisconnectedAt()).toBeNull();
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
  await startReadyMatch(room, hostId);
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

test("全員が準備完了になってから 3 秒で始まり、準備完了の印を消す", async () => {
  const roomId = "ready-countdown";
  const room = roomByName(roomId);
  const now = Date.now() + 10_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  onTestFinished(() => {
    vi.useRealTimers();
  });
  unwrap(await room.create({ name: "ルーム", roomId, gameId: reversi.id, hostId }));
  unwrap(await room.join({ playerId: hostId }));
  expect(unwrap(await room.ready({ playerId: hostId, ready: true }))).toMatchObject({
    readySeats: [0],
    startsAt: null,
  });
  unwrap(await room.join({ playerId: guestId }));
  const guestReady = () => room.ready({ playerId: guestId, ready: true });
  expect(unwrap(await guestReady())).toMatchObject({
    status: "waiting",
    readySeats: [0, 1],
    startsAt: now + 3000,
  });
  vi.setSystemTime(now + 1000);
  expect(unwrap(await guestReady()).startsAt).toBe(now + 3000);
  expect(unwrap(await room.ready({ playerId: guestId, ready: false }))).toMatchObject({
    readySeats: [0],
    startsAt: null,
  });
  expect(unwrap(await guestReady()).startsAt).toBe(now + 4000);
  vi.setSystemTime(now + 3999);
  await runAlarmLikeProduction(room);
  expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("waiting");
  vi.setSystemTime(now + 4000);
  await runAlarmLikeProduction(room);
  expect(unwrap(await room.snapshot({ playerId: null }))).toMatchObject({
    status: "playing",
    readySeats: [],
    startsAt: null,
  });
  expect(await room.removePlayer({ playerId: hostId, seat: 1 })).toEqual(
    refusal("already_started"),
  );
});

test("切断で準備完了と秒読みを取り消し、ホストが外した人は観戦者になる", async () => {
  const roomId = "ready-disconnected";
  const room = roomByName(roomId);
  unwrap(await room.create({ name: "ルーム", roomId, gameId: reversi.id, hostId }));
  unwrap(await room.join({ playerId: hostId }));
  expect(await room.removePlayer({ playerId: hostId, seat: 1 })).toEqual(
    refusal("not_player_seat"),
  );
  expect(await room.removePlayer({ playerId: hostId, seat: 0 })).toEqual(refusal("invalid_seat"));
  unwrap(await room.join({ playerId: guestId }));
  expect(await room.removePlayer({ playerId: guestId, seat: 0 })).toEqual(refusal("not_host"));
  const host = await connect(room, hostId);
  const guest = await connect(room, guestId);
  unwrap(await room.ready({ playerId: hostId, ready: true }));
  expect(unwrap(await room.ready({ playerId: guestId, ready: true })).startsAt).not.toBeNull();
  const disconnected = new Promise<void>((resolve) => {
    function receive({ data }: MessageEvent) {
      if (JSON.parse(data as string).snapshot?.disconnectedSeats.includes(1)) {
        host.removeEventListener("message", receive);
        resolve();
      }
    }
    host.addEventListener("message", receive);
  });
  guest.close(1000);
  await disconnected;
  await evictDurableObject(room);
  expect(unwrap(await room.snapshot({ playerId: guestId }))).toMatchObject({
    readySeats: [0],
    startsAt: null,
    disconnectedSeats: [1],
  });
  await connect(room, guestId);
  unwrap(await room.ready({ playerId: guestId, ready: true }));
  expect(unwrap(await room.removePlayer({ playerId: hostId, seat: 1 }))).toMatchObject({
    readySeats: [0],
    startsAt: null,
    seats: [{ kind: "human", playerId: hostId }, null],
  });
  expect(unwrap(await room.snapshot({ playerId: guestId })).yourSeat).toBeNull();
  expect(await room.ready({ playerId: guestId, ready: true })).toEqual(refusal("not_seated"));
  expect(unwrap(await room.join({ playerId: guestId })).readySeats).toEqual([0]);
});

test("待機中の利用停止は席を空け、本人の接続だけを閉じる", async () => {
  const name = "suspend-waiting";
  const room = roomByName(name);
  expect(await room.suspendPlayer({ playerId: hostId })).toEqual(refusal("room_not_found"));
  unwrap(await room.create({ name: "ルーム", roomId: name, gameId: reversi.id, hostId }));
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  const host = await connect(room, hostId);
  await connect(room, guestId);
  const visitor = await connect(room, "suspend-visitor");
  const spectator = await connect(room, null);
  const hostClosed = new Promise<CloseEvent>((resolve) => host.addEventListener("close", resolve));
  const visitorClosed = new Promise<CloseEvent>((resolve) =>
    visitor.addEventListener("close", resolve),
  );
  unwrap(await room.suspendPlayer({ playerId: hostId }));
  expect(await hostClosed).toMatchObject(ACCOUNT_SUSPENDED_CLOSE);
  unwrap(await room.suspendPlayer({ playerId: "suspend-visitor" }));
  expect(await visitorClosed).toMatchObject(ACCOUNT_SUSPENDED_CLOSE);
  unwrap(await room.suspendPlayer({ playerId: hostId }));
  expect(unwrap(await room.snapshot({ playerId: null }))).toMatchObject({
    seats: [null, { kind: "human", playerId: guestId }],
    status: "waiting",
  });
  expect(spectator.readyState).toBe(WebSocket.OPEN);
});

test("対局中の利用停止は退室による脱落になる", async () => {
  const { room } = await startGame("suspend-playing");
  const host = await connect(room, hostId);
  await connect(room, guestId);
  const closed = new Promise<CloseEvent>((resolve) => host.addEventListener("close", resolve));
  unwrap(await room.suspendPlayer({ playerId: hostId }));
  expect(await closed).toMatchObject(ACCOUNT_SUSPENDED_CLOSE);
  expect(unwrap(await room.snapshot({ playerId: hostId }))).toMatchObject({
    status: "finished",
    yourSeat: null,
    leftSeats: [0],
    outcome: {
      placements: [
        { seat: 0, rank: 2 },
        { seat: 1, rank: 1 },
      ],
    },
  });
  expect(unwrap(await room.record()).events).toContainEqual(
    expect.objectContaining({ reason: "left" }),
  );
});

test("対局の開始前に席の利用停止を一度読み、止めた人を退室させる", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const prepare = vi.spyOn(env.DB, "prepare");
  const id = "suspend-start-player";
  try {
    const name = "suspend-before-start";
    const room = roomByName(name);
    await env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(id).run();
    unwrap(await room.create({ name: "ルーム", roomId: name, gameId: reversi.id, hostId }));
    unwrap(await room.join({ playerId: hostId }));
    unwrap(await room.join({ playerId: id }));
    await connect(room, hostId);
    const player = await connect(room, id);
    const closed = new Promise<CloseEvent>((resolve) => player.addEventListener("close", resolve));
    prepare.mockClear();

    unwrap(await room.ready({ playerId: hostId, ready: true }));
    const ready = unwrap(await room.ready({ playerId: id, ready: true }));
    expect(prepare.mock.calls.filter(([sql]) => sql.includes("account_suspensions"))).toHaveLength(
      0,
    );
    assert(ready.startsAt !== null);
    await env.DB.prepare("INSERT INTO account_suspensions VALUES (?, 'spam', 0, NULL, 'admin')")
      .bind(id)
      .run();
    prepare.mockClear();
    vi.setSystemTime(ready.startsAt);
    await runAlarmLikeProduction(room);

    expect(prepare.mock.calls.filter(([sql]) => sql.includes("account_suspensions"))).toHaveLength(
      1,
    );
    expect(await closed).toMatchObject(ACCOUNT_SUSPENDED_CLOSE);
    expect(unwrap(await room.snapshot({ playerId: null }))).toMatchObject({
      status: "waiting",
      startsAt: null,
      seats: [{ kind: "human", playerId: hostId }, null],
    });
  } finally {
    prepare.mockRestore();
    vi.useRealTimers();
    await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(id).run();
  }
});

test.each(["failed", "stalled"] as const)(
  "開始前の利用停止を読めなくても記録して対局を始める (%s)",
  async (mode) => {
    const name = "suspend-check-" + mode;
    const room = roomByName(name);
    unwrap(await room.create({ name: "ルーム", roomId: name, gameId: reversi.id, hostId }));
    unwrap(await room.join({ playerId: hostId }));
    unwrap(await room.join({ playerId: guestId }));
    const prepare = env.DB.prepare.bind(env.DB);
    const check = vi.spyOn(env.DB, "prepare").mockImplementation((sql) => {
      if (!sql.includes("SELECT account_id FROM account_suspensions")) return prepare(sql);
      if (mode === "failed") throw new Error("読み取りに失敗");
      const stalled = { all: () => new Promise(() => {}) };
      return { bind: () => stalled } as unknown as D1PreparedStatement;
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await startReadyMatch(room, hostId)).status).toBe("playing");
      expect(log).toHaveBeenCalledExactlyOnceWith({
        event: "room_suspensions_unavailable",
        roomId: name,
      });
    } finally {
      log.mockRestore();
      check.mockRestore();
    }
  },
);

function playingSeat(id: string) {
  return env.DB.prepare("SELECT room_id, match_id FROM playing_seats WHERE account_id = ?")
    .bind(id)
    .first<{ room_id: string; match_id: string }>();
}

async function readyRoom(name: string, gameId: string = reversi.id, players = [hostId, guestId]) {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  const room = roomByName(name);
  unwrap(await room.create({ roomId: name, name: "ルーム", gameId, hostId }));
  for (const playerId of players) {
    unwrap(await room.join({ playerId }));
    unwrap(await room.ready({ playerId, ready: true }));
  }
  const { startsAt } = unwrap(await room.snapshot({ playerId: hostId }));
  assert(startsAt !== null);
  vi.setSystemTime(startsAt);
  return room;
}

test.each(["failed", "stalled"] as const)(
  "開始前の印を書けなくても記録して対局を始める (%s)",
  async (mode) => {
    const roomId = "claim-" + mode;
    const room = await readyRoom(roomId);
    const batch = vi.spyOn(env.DB, "batch");
    if (mode === "failed") batch.mockRejectedValueOnce(new Error("書き込みに失敗"));
    else batch.mockImplementationOnce(() => new Promise(() => {}));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await runAlarmLikeProduction(room);
    expect(unwrap(await room.snapshot({ playerId: hostId })).status).toBe("playing");
    expect(await playingSeat(hostId)).toBeNull();
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        event: "playing_seats_claim_failed",
        roomId,
        error: expect.objectContaining({
          message: mode === "failed" ? "書き込みに失敗" : "playing seats claim timeout",
        }),
      }),
    );
  },
);

function holdSeatClaim() {
  const batch = env.DB.batch.bind(env.DB);
  const resume = Promise.withResolvers<void>();
  let entered = false;
  vi.spyOn(env.DB, "batch").mockImplementationOnce(async (statements) => {
    entered = true;
    await resume.promise;
    return batch(statements);
  });
  return { entered: () => entered, resume: resume.resolve };
}

test("印を書いている間に準備を取り消したら、印を消して開始を取りやめる", async () => {
  const room = await readyRoom("claim-cancel-ready");
  const claim = holdSeatClaim();
  const alarm = runAlarmLikeProduction(room);
  try {
    await expect.poll(claim.entered).toBe(true);
    unwrap(await room.ready({ playerId: guestId, ready: false }));
  } finally {
    claim.resume();
    await alarm;
  }
  expect(unwrap(await room.snapshot({ playerId: hostId }))).toMatchObject({
    status: "waiting",
    startsAt: null,
  });
  expect(await playingSeat(hostId)).toBeNull();
  expect(await playingSeat(guestId)).toBeNull();
});

test("上限を過ぎて書けた印は同じ局の ID で終局の保存時に消える", async () => {
  const roomId = "claim-late-archive";
  const room = await readyRoom(roomId);
  const claim = holdSeatClaim();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await runAlarmLikeProduction(room);
    expect(await playingSeat(hostId)).toBeNull();
    const playing = unwrap(await room.snapshot({ playerId: hostId }));
    expect(playing.status).toBe("playing");
    claim.resume();
    const matchId = await runInDurableObject(
      room,
      (_, { storage }) => storage.sql.exec<{ id: string }>("SELECT id FROM match").one().id,
    );
    await expect.poll(() => playingSeat(hostId)).toEqual({ room_id: roomId, match_id: matchId });
    unwrap(await room.resign({ playerId: turn(playing).playerId }));
    await runAlarmLikeProduction(room);
    expect(await playingSeat(hostId)).toBeNull();
    expect(await playingSeat(guestId)).toBeNull();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ event: "playing_seats_claim_failed" }),
    );
  } finally {
    claim.resume();
  }
});

test("途中で抜けた人の遅れて書けた印は、60 秒を過ぎたあとの着席で消える", async () => {
  const roomId = "claim-late-departure";
  const room = await readyRoom(roomId, fourShogi.id, [hostId, guestId, "third", "fourth"]);
  const claim = holdSeatClaim();
  vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await runAlarmLikeProduction(room);
    expect(await playingSeat(guestId)).toBeNull();
    expect(unwrap(await room.leave({ playerId: guestId })).status).toBe("playing");
    claim.resume();
    await expect.poll(() => playingSeat(guestId)).toMatchObject({ room_id: roomId });
    const other = roomByName("claim-late-departure-other");
    unwrap(
      await other.create({
        roomId: "claim-late-departure-other",
        name: "ルーム",
        gameId: reversi.id,
        hostId,
      }),
    );
    vi.setSystemTime(Date.now() + 60_001);
    expect(unwrap(await other.join({ playerId: guestId })).yourSeat).toBe(0);
    expect(await playingSeat(guestId)).toBeNull();
  } finally {
    claim.resume();
  }
});

test("衝突が 2 回続いたら秒読みをやり直し、そのあとに印を書いて始める", async () => {
  const roomId = "claim-retry";
  const room = await readyRoom(roomId);
  const conflict = new Error("UNIQUE constraint failed: playing_seats.account_id");
  vi.spyOn(env.DB, "batch").mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await runAlarmLikeProduction(room);
  const startsAt = Date.now() + COUNTDOWN_MS;
  expect(unwrap(await room.snapshot({ playerId: hostId }))).toMatchObject({
    status: "waiting",
    startsAt,
  });
  expect(log).toHaveBeenCalledExactlyOnceWith({ event: "playing_seats_claim_retry", roomId });
  expect(await readAlarm(room)).toBe(startsAt);
  vi.setSystemTime(startsAt);
  await runAlarmLikeProduction(room);
  expect(unwrap(await room.snapshot({ playerId: hostId })).status).toBe("playing");
  expect(await playingSeat(hostId)).toMatchObject({ room_id: roomId });
});

test("同じ人のいる 2 ルームが同時に開始しても片方だけが始まる", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const ids = ["claim-race-a", "claim-race-b"];
  const rooms = await Promise.all(
    ids.map(async (roomId) => {
      const room = roomByName(roomId);
      unwrap(await room.create({ roomId, name: "ルーム", gameId: reversi.id, hostId }));
      for (const playerId of [hostId, roomId]) {
        unwrap(await room.join({ playerId }));
        unwrap(await room.ready({ playerId, ready: true }));
      }
      await connect(room, roomId);
      return room;
    }),
  );
  vi.setSystemTime(Date.now() + 3_000);
  await Promise.all(rooms.map(runAlarmLikeProduction));
  const snapshots = await Promise.all(
    rooms.map(async (room) => unwrap(await room.snapshot({ playerId: hostId }))),
  );
  expect(snapshots.map((item) => item.status).toSorted()).toEqual(["playing", "waiting"]);
  const winner = snapshots.findIndex((item) => item.status === "playing");
  const loser = 1 - winner;
  expect(await playingSeat(hostId)).toMatchObject({
    room_id: ids[winner],
    match_id: expect.any(String),
  });
  expect(snapshots[loser]).toMatchObject({
    yourSeat: null,
    hostId: ids[loser],
    startsAt: null,
    readySeats: [1],
  });
  expect(await rooms[loser]!.join({ playerId: hostId })).toEqual({
    ok: false,
    error: { code: "playing_elsewhere", roomId: ids[winner] },
  });
  expect((await rooms[loser]!.issueTicket({ playerId: null })).ok).toBe(true);
  await rooms[winner]!.leaveWaiting({ playerId: hostId });
  expect(await rooms[winner]!.isPlaying({ playerId: hostId })).toBe(true);
});

test("60 秒を過ぎて所在のない印は着席時に片付ける", async () => {
  const roomId = "stale-playing-seat";
  const room = roomByName(roomId);
  unwrap(await room.create({ roomId, name: "ルーム", gameId: reversi.id, hostId }));
  const playerId = "stale-player";
  const mark = env.DB.prepare("INSERT INTO playing_seats VALUES (?, 'missing-room', 'match', ?)");
  await mark.bind(playerId, Date.now()).run();
  expect(await room.join({ playerId })).toEqual({
    ok: false,
    error: { code: "playing_elsewhere", roomId: "missing-room" },
  });
  await env.DB.prepare("UPDATE playing_seats SET created_at = 0 WHERE account_id = ?")
    .bind(playerId)
    .run();
  expect(unwrap(await room.join({ playerId })).yourSeat).toBe(0);
  expect(await playingSeat(playerId)).toBeNull();
});

test("三人攻撃ありの四人将棋は、その設定で再起動前の着手を復元し続けられる", async () => {
  const roomId = "four-shogi-allow-third-attack";
  let room = roomByName(roomId);
  const settings = { ...fourShogi.defaultSettings, threePlayerAttackProhibited: false };
  unwrap(await room.create({ roomId, name: "ルーム", gameId: fourShogi.id, hostId, settings }));
  for (const playerId of [hostId, guestId, "third", "fourth"]) {
    unwrap(await room.join({ playerId }));
  }
  let snapshot = await startReadyMatch(room, hostId);
  for (const action of thirdAttackMoves) {
    snapshot = unwrap(await room.act({ playerId: turn(snapshot).playerId, action }));
  }
  const before = unwrap(await room.snapshot({ playerId: null }));
  expect(before.game).toMatchObject({
    threePlayerAttackProhibited: false,
    moveNumber: thirdAttackMoves.length,
    lastMove: { action: thirdAttackMoves.at(-1) },
  });
  await evictDurableObject(room);
  room = roomByName(roomId);
  expect(unwrap(await room.snapshot({ playerId: null }))).toEqual(before);
  const { playerId } = turn(before);
  const own = unwrap(await room.snapshot({ playerId }));
  const [action] = (own.game as FourShogiView).legalActions;
  assert(action);
  const continued = unwrap(await room.act({ playerId, action }));
  expect(continued.game).toMatchObject({
    threePlayerAttackProhibited: false,
    moveNumber: thirdAttackMoves.length + 1,
  });
});
