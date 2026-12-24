import { ACCOUNT_SUSPENDED_CLOSE } from "@tetraboard/realtime-api";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import { ratedCpu } from "@tetraboard/four-shogi/rated-cpu";
import { gomoku } from "@tetraboard/gomoku";
import { publicSkillRating } from "@tetraboard/rating/public";
import type { CreateRatedRoomInput, GameRoomRpc, RatedSeatInput } from "@tetraboard/realtime-api";
import { reversi } from "@tetraboard/reversi";
import { afterEach, assert, expect, test, vi } from "vitest";
import { START_SWITCH_NAME, StartSwitch } from "../src/start-switch.ts";
import { readAlarm, runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { connect, humans, pendingPlayer, snapshot, unwrap } from "./rated-room-fixture.ts";
import { waitWithFrozenDate } from "./wait.ts";

const pausedError = { ok: false, error: { code: "match_start_paused" } };
const ratedError = { ok: false, error: { code: "rated_room" } };
const startSwitch = () => exports.StartSwitch.getByName(START_SWITCH_NAME);

afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await startSwitch().resume();
});

function fixture(
  roomId: string,
  game: { id: string; defaultSettings: unknown; seats: { max: number } } = reversi,
) {
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  const input: CreateRatedRoomInput = {
    roomId,
    gameId: game.id,
    settings: game.defaultSettings,
    seats: humans(game.seats.max, game.id === reversi.id ? null : 4),
  };
  return { room, input };
}

async function entries(roomId: string) {
  const { results } = await env.DB.prepare(
    "SELECT room_id FROM rated_entries WHERE account_id = ? ORDER BY room_id",
  )
    .bind(roomId)
    .all<{ room_id: string }>();
  return results.map(({ room_id }) => room_id);
}

async function markEntries(roomId: string) {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'reversi', ?, 0)").bind(roomId, roomId),
    env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'shogi', 'other', 0)").bind(roomId),
  ]);
}

test("設定、席、控えを検査し、開始停止中は作らない", async () => {
  const { room, input } = fixture("rated-invalid");
  const [human] = humans(1);
  assert(human?.kind === "human");
  const cpu = { kind: "cpu", tierId: "missing" } as const;
  const invalid: Partial<CreateRatedRoomInput>[] = [
    { gameId: gomoku.id, settings: gomoku.defaultSettings },
    { settings: null },
    { seats: [human] },
    { seats: [human, human] },
    { seats: [human, { ...human, playerId: "b", rating: Infinity }] },
    { seats: [human, { ...human, playerId: "b", sigma: 1 }] },
    { seats: [human, { ...human, playerId: "b", games: -1 }] },
    { seats: [human, { ...human, playerId: "b", games: 0.5 }] },
    { seats: [human, cpu] },
  ];
  for (const change of invalid) {
    expect(await room.createRated({ ...input, ...change })).toEqual({
      ok: false,
      error: { code: "invalid_rated_room" },
    });
  }
  await startSwitch().pause(Date.now() + 60_000);
  expect(await room.createRated(input)).toEqual(pausedError);
  expect(await room.ratedEntryStatus({ accountId: "p0" })).toBe("room_not_found");
  await startSwitch().resume();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await runInDurableObject(startSwitch(), () => {
    vi.spyOn(StartSwitch.prototype, "read").mockImplementation(() => {
      throw new Error("読み取りに失敗");
    });
  });
  expect(unwrap(await room.createRated(input)).rated?.seats[0]).toEqual({ rating: 1501, games: 2 });
  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({
      event: "start_switch_unavailable",
      entry: "GameRoom.createRated",
    }),
  );
});

test("控えは公開値だけを出し、席の手動操作を断る", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, input } = fixture("rated-skill", fourShogi);
  const [human] = humans(1, 4);
  const tier = ratedCpu.tiers[0];
  assert(human?.kind === "human" && tier !== undefined);
  const cpu = { kind: "cpu", tierId: tier.id } as const;
  const seats: readonly RatedSeatInput[] = [human, cpu, cpu, cpu];
  for (const invalid of [
    [cpu, cpu, cpu, cpu],
    [{ ...human, sigma: null }, cpu, cpu, cpu],
    [{ ...human, sigma: 0 }, cpu, cpu, cpu],
    [{ ...human, sigma: Infinity }, cpu, cpu, cpu],
  ]) {
    expect(await room.createRated({ ...input, seats: invalid })).toEqual({
      ok: false,
      error: { code: "invalid_rated_room" },
    });
  }
  const now = Date.now();
  const created = unwrap(await room.createRated({ ...input, seats }));
  expect(created).toMatchObject({
    name: "レート戦",
    hostId: null,
    yourSeat: null,
    readySeats: [],
    disconnectedSeats: [0],
  });
  expect(created.rated).toEqual({
    startDeadline: now + 30_000,
    aborted: false,
    saved: false,
    seats: [
      { rating: publicSkillRating(human.rating), games: human.games },
      ...Array.from({ length: 3 }, () => ({ rating: publicSkillRating(tier.rating), games: null })),
    ],
    result: null,
  });
  const playerId = human.playerId;
  expect(await room.join({ playerId })).toEqual(ratedError);
  expect(await room.addCpu({ playerId, level: 0 })).toEqual(ratedError);
  expect(await room.removeCpu({ playerId, seat: 1 })).toEqual(ratedError);
  expect(
    await room.updateSettings({ playerId, name: "新しい部屋", settings: input.settings }),
  ).toEqual(ratedError);
  expect(await room.ready({ playerId, ready: true })).toEqual(ratedError);
  expect(await room.removePlayer({ playerId, seat: 1 })).toEqual(ratedError);
  expect(unwrap(await room.issueTicket({ playerId: null })).ticket).toBeTruthy();
  expect(await room.ratedEntryStatus({ accountId: playerId })).toBe("playing");
  expect(await room.ratedEntryStatus({ accountId: "other" })).toBe("none");
});

test("切断から数え直し、期限内に終わる秒読みなら遅い Alarm でも始める", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, input } = fixture("rated-countdown");
  const now = Date.now();
  unwrap(await room.createRated(input));
  await connect(room, "p0");
  expect((await snapshot(room)).startsAt).toBeNull();
  const guest = await connect(room, "p1");
  expect((await snapshot(room)).startsAt).toBe(now + 5000);
  await runAlarmLikeProduction(room);
  expect(
    await env.DB.prepare("SELECT room_id FROM open_rooms WHERE room_id = ?")
      .bind(input.roomId)
      .first(),
  ).toBeNull();

  vi.setSystemTime(now + 2000);
  const spectator = await connect(room, null);
  const disconnected = new Promise<void>((resolve) => {
    spectator.addEventListener("message", ({ data }) => {
      if (JSON.parse(data as string).snapshot?.disconnectedSeats.includes(1)) resolve();
    });
  });
  guest.close(1000);
  await disconnected;
  expect((await snapshot(room)).startsAt).toBeNull();

  vi.setSystemTime(now + 25_000);
  await connect(room, "p1");
  expect((await snapshot(room)).startsAt).toBe(now + 30_000);
  vi.setSystemTime(now + 50_000);
  await runAlarmLikeProduction(room);
  expect(await snapshot(room)).toMatchObject({
    status: "playing",
    startsAt: null,
    rated: { startDeadline: null },
  });
  expect(
    await env.DB.prepare("SELECT host_id, status FROM open_rooms WHERE room_id = ?")
      .bind(input.roomId)
      .first(),
  ).toEqual({ host_id: "", status: "playing" });
});

test.each(["missing", "late", "paused"] as const)(
  "開始できないルームを片付ける (%s)",
  async (cause) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { room, input } = fixture(`rated-abort-${cause}`);
    const now = Date.now();
    unwrap(await room.createRated(input));
    await markEntries(input.roomId);
    const player = await connect(room, "p0");
    const spectator = await connect(room, null);
    const messages: string[] = [];
    for (const [label, socket] of [
      ["player", player],
      ["spectator", spectator],
    ] as const) {
      socket.addEventListener("message", ({ data }) => {
        if (JSON.parse(data as string).type === "rated_aborted") messages.push(label);
      });
    }
    if (cause === "late") vi.setSystemTime(now + 25_001);
    if (cause !== "missing") await connect(room, "p1");
    if (cause === "paused") await startSwitch().pause(now + 60_000);
    vi.setSystemTime(now + (cause === "paused" ? 5000 : 30_000));
    await runAlarmLikeProduction(room);
    await vi.waitFor(() => expect(messages.toSorted()).toEqual(["player", "spectator"]));
    expect(await entries(input.roomId)).toEqual(["other"]);
    expect(await room.ratedEntryStatus({ accountId: "p0" })).toBe("room_not_found");
    expect(await readAlarm(room)).toBeNull();
  },
);

test("退室で取りやめ、印の削除は追い出し後も再試行する", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, input } = fixture("rated-release-retry");
  const now = Date.now();
  unwrap(await room.createRated(input));
  await markEntries(input.roomId);
  await connect(room, "p0");
  await connect(room, "p1");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await env.DB.exec("ALTER TABLE rated_entries RENAME TO unavailable_entries");
  try {
    unwrap(await room.leave({ playerId: "p0" }));
    unwrap(await room.leave({ playerId: "p0" }));
    expect(await room.ratedEntryStatus({ accountId: "p1" })).toBe("none");
    expect(await room.act({ playerId: "p1", action: {} })).toEqual(ratedError);
    await runAlarmLikeProduction(room);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ event: "rated_release_failed", attempts: 1 }),
    );
    expect(await readAlarm(room)).toBe(now + 10_000);
    await evictDurableObject(room);
    expect(await snapshot(room)).toMatchObject({
      startsAt: null,
      rated: { startDeadline: null, aborted: true, saved: false },
    });
    vi.setSystemTime(now + 10_000);
    await runAlarmLikeProduction(room);
    expect(await readAlarm(room)).toBe(now + 30_000);
    const aborted = await runInDurableObject(room, (_, { storage }) =>
      storage.sql
        .exec("SELECT abort_reason, returnees, release_attempts, released_at FROM rated")
        .one(),
    );
    expect(aborted).toEqual({
      abort_reason: "left",
      returnees: '["p1"]',
      release_attempts: 2,
      released_at: null,
    });
  } finally {
    await env.DB.exec("ALTER TABLE unavailable_entries RENAME TO rated_entries");
  }
  vi.setSystemTime(now + 30_000);
  await runAlarmLikeProduction(room);
  expect(await entries(input.roomId)).toEqual(["other"]);
  expect(await room.ratedEntryStatus({ accountId: "p1" })).toBe("room_not_found");
});

test("抜けた人の印の状態を対局中に照会できる", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, input } = fixture("rated-status-four", fourReversi);
  unwrap(await room.createRated(input));
  expect(await room.isPlaying({ playerId: "p0" })).toBe(true);
  for (const id of ["p0", "p1", "p2", "p3"]) await connect(room, id);
  const { startsAt } = await snapshot(room);
  assert(startsAt !== null);
  vi.setSystemTime(startsAt);
  await runAlarmLikeProduction(room);
  const actor = pendingPlayer(await snapshot(room));
  const [leaver, staying] = ["p0", "p1", "p2", "p3"].filter((id) => id !== actor);
  assert(leaver !== undefined && staying !== undefined);
  expect(await room.ratedEntryStatus({ accountId: actor })).toBe("playing");
  expect(await room.isPlaying({ playerId: actor })).toBe(true);
  expect(unwrap(await room.resign({ playerId: actor })).status).toBe("playing");
  expect(await room.ratedEntryStatus({ accountId: actor })).toBe("finished");
  expect(await room.isPlaying({ playerId: actor })).toBe(false);
  expect(unwrap(await room.leave({ playerId: leaver })).status).toBe("playing");
  expect(await room.ratedEntryStatus({ accountId: leaver })).toBe("finished");
  expect(await room.ratedEntryStatus({ accountId: staying })).toBe("playing");
});

test("レート戦の四人将棋だけ引分の操作を断る", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, input } = fixture("rated-draw", fourShogi);
  unwrap(await room.createRated(input));
  for (const id of ["p0", "p1", "p2", "p3"]) await connect(room, id);
  const { startsAt } = await snapshot(room);
  assert(startsAt !== null);
  vi.setSystemTime(startsAt);
  await runAlarmLikeProduction(room);
  const action = { type: "draw", proposed: true };
  expect(await room.act({ playerId: "p0", action })).toEqual(ratedError);
  expect(await room.act({ playerId: "p0", action: { ...action, proposed: false } })).toEqual(
    ratedError,
  );

  const roomId = "unrated-draw";
  const casual = exports.GameRoom.getByName(roomId);
  unwrap(await casual.create({ roomId, gameId: fourShogi.id, name: "ルーム", hostId: "p0" }));
  for (const id of ["p0", "p1", "p2", "p3"]) unwrap(await casual.join({ playerId: id }));
  const playerId = pendingPlayer(await startReadyMatch(casual, "p0"));
  unwrap(await casual.act({ playerId, action }));
  expect(await casual.ratedEntryStatus({ accountId: "p0" })).toBe("none");
});

test("保存後は終局の盤を残し、Alarm をすぐには掛け直さない", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, input } = fixture("rated-retention");
  unwrap(await room.createRated(input));
  const first = await connect(room, "p0");
  const second = await connect(room, "p1");
  const { startsAt } = await snapshot(room);
  assert(startsAt !== null);
  vi.setSystemTime(startsAt);
  await runAlarmLikeProduction(room);
  expect(await room.ratedEntryStatus({ accountId: "p1" })).toBe("playing");
  const playerId = pendingPlayer(await snapshot(room));
  expect(unwrap(await room.resign({ playerId })).status).toBe("finished");
  expect(await room.ratedEntryStatus({ accountId: "p1" })).toBe("finished");
  await runAlarmLikeProduction(room);
  expect(await room.ratedEntryStatus({ accountId: "p1" })).toBe("none");
  const saved = await snapshot(room);
  expect(saved.status).toBe("finished");
  const publicId = await env.DB.prepare("SELECT public_id FROM matches WHERE room_id = ?")
    .bind(input.roomId)
    .first<string>("public_id");
  assert(publicId);
  expect(saved.lastMatch?.publicId).toBe(publicId);
  expect(await readAlarm(room)).toBeGreaterThan(Date.now());
  first.close(1000);
  second.close(1000);
  await waitWithFrozenDate(async () => expect(await readAlarm(room)).toBe(Date.now()));
  await runAlarmLikeProduction(room);
  expect(await room.ratedEntryStatus({ accountId: "p1" })).toBe("room_not_found");
});

test("同じ入力の呼び直しは作ったルームを返し、違う入力は断る", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, input } = fixture("rated-recreate");
  const now = Date.now();
  const created = unwrap(await room.createRated(input));
  vi.setSystemTime(now + 1000);
  await startSwitch().pause(now + 60_000);
  expect(unwrap(await room.createRated(input))).toEqual(created);
  expect(await snapshot(room)).toMatchObject({ rated: { startDeadline: now + 30_000 } });
  const [first, second] = input.seats;
  assert(second?.kind === "human" && first !== undefined);
  for (const change of [
    { seats: [second, first] },
    { seats: [first, { ...second, rating: 1600 }] },
    { settings: { ...reversi.defaultSettings, timeControl: { mainMs: 60_000, byoyomiMs: 0 } } },
  ]) {
    expect(await room.createRated({ ...input, ...change })).toEqual({
      ok: false,
      error: { code: "room_exists" },
    });
  }
  const casual = exports.GameRoom.getByName("rated-recreate-casual");
  unwrap(
    await casual.create({
      name: "ルーム",
      roomId: "rated-recreate-casual",
      gameId: reversi.id,
      hostId: "host",
    }),
  );
  expect(await casual.createRated({ ...input, roomId: "rated-recreate-casual" })).toEqual({
    ok: false,
    error: { code: "room_exists" },
  });
});

test("期限を過ぎた始まる前の印は、取りやめの Alarm を待たずに片付けてよい", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, input } = fixture("rated-expired-entry");
  const now = Date.now();
  unwrap(await room.createRated(input));
  vi.setSystemTime(now + 29_999);
  expect(await room.ratedEntryStatus({ accountId: "p0" })).toBe("playing");
  vi.setSystemTime(now + 30_000);
  expect(await room.ratedEntryStatus({ accountId: "p0" })).toBe("none");
});

test("レート戦の秒読みが終わる時点で利用停止中の席があれば取りやめる", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, input } = fixture("rated-suspend-before-start");
  const id = "rated-suspended";
  unwrap(
    await room.createRated({
      ...input,
      seats: input.seats.map((seat, i) =>
        seat.kind === "human" && i === 0 ? { ...seat, playerId: id } : seat,
      ),
    }),
  );
  await markEntries(input.roomId);
  const player = await connect(room, id);
  const other = await connect(room, "p1");
  const closed = new Promise<CloseEvent>((resolve) => player.addEventListener("close", resolve));
  const aborted = new Promise<unknown>((resolve) => {
    other.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data as string);
      if (message.type === "rated_aborted") resolve(message);
    });
  });
  const { startsAt } = await snapshot(room);
  assert(startsAt !== null);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(id),
    env.DB.prepare("INSERT INTO account_suspensions VALUES (?, 'spam', 0, NULL, 'admin')").bind(id),
  ]);
  try {
    vi.setSystemTime(startsAt);
    await runAlarmLikeProduction(room);
    expect(await closed).toMatchObject(ACCOUNT_SUSPENDED_CLOSE);
    expect(await aborted).toMatchObject({ type: "rated_aborted" });
    expect(await entries(input.roomId)).toEqual(["other"]);
    expect(await room.ratedEntryStatus({ accountId: "p1" })).toBe("room_not_found");
  } finally {
    await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(id).run();
  }
});
