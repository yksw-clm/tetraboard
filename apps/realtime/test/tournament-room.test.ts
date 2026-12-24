import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { fourShogi } from "@tetraboard/four-shogi";
import { ratedCpu } from "@tetraboard/four-shogi/rated-cpu";
import type { CreateTournamentRoomInput, GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, test, vi } from "vitest";
import { START_SWITCH_NAME } from "../src/start-switch.ts";
import * as notifications from "../src/tournament/notifications.ts";
import { readAlarm, runAlarmLikeProduction, runCpuAlarm } from "./alarm.ts";
import { connect, pendingPlayer, snapshot, unwrap } from "./rated-room-fixture.ts";

vi.hoisted(() => vi.resetModules());
vi.mock("../src/tournament/notifications.ts", { spy: true });

const cpu = { kind: "cpu" } as const;
const human = (playerId: string) => ({ kind: "human", playerId }) as const;
const startSwitch = () => exports.StartSwitch.getByName(START_SWITCH_NAME);

afterEach(async () => {
  vi.clearAllMocks();
  vi.useRealTimers();
  await startSwitch().resume();
});

function fixture(label: string, overrides: Partial<CreateTournamentRoomInput> = {}) {
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now);
  const roomId = `tournament-${label}`;
  const input: CreateTournamentRoomInput = {
    roomId,
    tournamentId: "winter",
    gameId: "four-reversi",
    settings: { timeControl: { mainMs: 60_000, byoyomiMs: 10_000 } },
    endsAt: now + 120_000,
    cpuLevel: 1,
    seats: ["a", "b", "c", "d"].map(human),
    ...overrides,
  };
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  return { now, input, room };
}

function failure(code: string) {
  return { ok: false, error: { code } };
}

function nextMessage(socket: WebSocket, predicate: (message: Record<string, unknown>) => boolean) {
  return new Promise<void>((resolve) => {
    function onMessage({ data }: MessageEvent) {
      if (!predicate(JSON.parse(data as string))) return;
      socket.removeEventListener("message", onMessage);
      resolve();
    }
    socket.addEventListener("message", onMessage);
  });
}

async function indexed(roomId: string) {
  return env.DB.prepare("SELECT status, listed, rated FROM open_rooms WHERE room_id = ?")
    .bind(roomId)
    .first();
}

/** 対局を続けたまま終えるテストで、Alarm をあとのテストより先の時刻へ移す。 */
async function parkAlarm(stub: DurableObjectStub) {
  await runInDurableObject(stub, (_, { storage }) => storage.setAlarm(Date.now() + 86_400_000));
}

async function seedPlayingSeats(roomId: string, players: string[], createdAt: number) {
  const insert = env.DB.prepare(
    "INSERT INTO playing_seats (account_id, room_id, match_id, created_at) VALUES (?, ?, '', ?)",
  );
  await env.DB.batch(players.map((id) => insert.bind(id, roomId, createdAt)));
}

async function playingSeats(roomId: string) {
  const { results } = await env.DB.prepare(
    "SELECT account_id, match_id, created_at FROM playing_seats WHERE room_id = ? ORDER BY account_id",
  )
    .bind(roomId)
    .all<{ account_id: string; match_id: string; created_at: number }>();
  return results;
}

test("大会を作る入力を検査し、同じ入力で作り直しても期限を延ばさない", async () => {
  const { now, input, room } = fixture("validation");
  const invalid: Partial<CreateTournamentRoomInput>[] = [
    { gameId: "reversi" },
    { gameId: "missing" },
    { settings: { timeControl: { mainMs: -1, byoyomiMs: 0 } } },
    { endsAt: Infinity },
    { endsAt: now + 5000.5 },
    { tournamentId: "" },
    { seats: [human("a"), cpu, cpu] },
    { seats: [cpu, cpu, cpu, cpu] },
    { seats: [human("a"), cpu, human("a"), cpu] },
    { seats: [human(""), cpu, cpu, cpu] },
    { cpuLevel: 0 },
    { cpuLevel: { rated: "missing" } },
  ];
  for (const patch of invalid) {
    expect(await room.createTournament({ ...input, ...patch })).toEqual(
      failure("invalid_tournament_room"),
    );
  }
  expect(await room.createTournament({ ...input, endsAt: now + 5000 })).toEqual(
    failure("tournament_ended"),
  );
  await startSwitch().pause(now + 60_000);
  expect(await room.createTournament(input)).toEqual(failure("match_start_paused"));
  await startSwitch().resume();

  const tier = ratedCpu.tiers[0];
  assert(tier !== undefined);
  const shogi = {
    ...input,
    gameId: fourShogi.id,
    seats: [human("a"), cpu, cpu, cpu],
    cpuLevel: { rated: tier.id },
    settings: { ...input.settings, threePlayerAttackProhibited: false },
  };
  const created = unwrap(await room.createTournament(shogi));
  expect(created).toMatchObject({
    name: "大会",
    hostId: null,
    rated: null,
    settings: {
      mode: "singles",
      threePlayerAttackProhibited: true,
      timeControl: shogi.settings.timeControl,
    },
    tournament: {
      tournamentId: input.tournamentId,
      endsAt: input.endsAt,
      startDeadline: now + 30_000,
      aborted: false,
      saved: false,
    },
    seats: [
      human("a"),
      ...Array.from({ length: 3 }, () => ({ kind: "cpu", level: shogi.cpuLevel })),
    ],
  });
  vi.setSystemTime(now + 1000);
  await startSwitch().pause(now + 60_000);
  expect(unwrap(await room.createTournament(shogi))).toEqual(created);
  for (const patch of [
    { tournamentId: "other" },
    { endsAt: shogi.endsAt + 1 },
    { seats: [cpu, human("a"), cpu, cpu] },
    { cpuLevel: 1 },
    { gameId: input.gameId, cpuLevel: 1 },
    { settings: { timeControl: { mainMs: 120_000, byoyomiMs: 10_000 } } },
  ]) {
    expect(await room.createTournament({ ...shogi, ...patch })).toEqual(failure("room_exists"));
  }
});

test("全員接続で 5 秒の秒読みが始まり、切れると数え直す", async () => {
  const { now, input, room } = fixture("countdown", { seats: [human("a"), human("b"), cpu, cpu] });
  await seedPlayingSeats(input.roomId, ["a", "b"], now);
  const original = await playingSeats(input.roomId);
  unwrap(await room.createTournament(input));
  await connect(room, "a");
  expect((await snapshot(room)).startsAt).toBeNull();
  const guest = await connect(room, "b");
  expect((await snapshot(room)).startsAt).toBe(now + 5000);
  vi.setSystemTime(now + 2000);
  const spectator = await connect(room, null);
  const stopped = nextMessage(
    spectator,
    (message) => (message.snapshot as { startsAt?: number | null } | undefined)?.startsAt === null,
  );
  guest.close(1000);
  await stopped;
  expect((await snapshot(room)).startsAt).toBeNull();
  await connect(room, "b");
  expect((await snapshot(room)).startsAt).toBe(now + 7000);
  vi.setSystemTime(now + 6999);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).status).toBe("waiting");
  vi.setSystemTime(now + 7000);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).status).toBe("playing");
  expect(original).toEqual([
    { account_id: "a", match_id: "", created_at: now },
    { account_id: "b", match_id: "", created_at: now },
  ]);
  expect(await playingSeats(input.roomId)).toEqual(original);
});

test("期限に未接続の人を CPU に替えて開始し、一覧に載せずに索引に書く", async () => {
  const { now, input, room } = fixture("replace", { cpuLevel: 2 });
  await seedPlayingSeats(input.roomId, ["a", "b", "c", "d"], now);
  unwrap(await room.createTournament(input));
  expect(await room.isPlaying({ playerId: "a" })).toBe(true);
  expect(await room.isPlaying({ playerId: "b" })).toBe(true);
  expect(await room.isPlaying({ playerId: "spectator" })).toBe(false);
  const socket = await connect(room, "a");
  unwrap(await room.leave({ playerId: "d" }));
  expect(await room.ratedEntryStatus({ accountId: "b" })).toBe("playing");
  expect(await indexed(input.roomId)).toBeNull();

  vi.setSystemTime(now + 30_000);
  // Alarm が鳴る前でも、期限を過ぎてつながっていない人は CPU に替わる人として答える。
  expect(await room.ratedEntryStatus({ accountId: "b" })).toBe("none");
  expect(await room.ratedEntryStatus({ accountId: "a" })).toBe("playing");
  expect(await room.isPlaying({ playerId: "a" })).toBe(true);
  expect(await room.isPlaying({ playerId: "b" })).toBe(false);
  expect(await playingSeats(input.roomId)).toHaveLength(4);
  await runAlarmLikeProduction(room);
  expect(unwrap(await room.snapshot({ playerId: "b" })).tournament?.youReplaced).toBe(true);
  expect(await snapshot(room)).toMatchObject({
    status: "playing",
    startsAt: null,
    tournament: { startDeadline: null, youReplaced: false },
    seats: [human("a"), ...Array.from({ length: 3 }, () => ({ kind: "cpu", level: 2 }))],
  });
  expect(notifications.tournamentRoomStarted).toHaveBeenCalledExactlyOnceWith(input.tournamentId, {
    roomId: input.roomId,
    replaced: ["d", "b", "c"],
  });
  expect(await room.ratedEntryStatus({ accountId: "a" })).toBe("playing");
  expect(await room.ratedEntryStatus({ accountId: "b" })).toBe("none");
  expect(await indexed(input.roomId)).toEqual({ status: "playing", listed: 0, rated: 0 });
  expect(await playingSeats(input.roomId)).toEqual([
    { account_id: "a", match_id: "", created_at: now },
  ]);
  expect(
    await env.DB.prepare("SELECT account_id FROM open_room_seats WHERE room_id = ?")
      .bind(input.roomId)
      .first(),
  ).toEqual({ account_id: "a" });
  await evictDurableObject(room);
  expect(unwrap(await room.createTournament(input)).status).toBe("playing");
  // 接続を閉じた切断の処理と、それで掛け直す Alarm を、偽の時計のうちに済ませて先へ移す。
  // テストのあとで閉じると、あとのテストの偽の時計で CPU の Alarm が鳴り、`runCpuAlarm` の数えに混ざる。
  socket.close();
  while (!(await snapshot(room)).disconnectedSeats.includes(0)) await scheduler.wait(1);
  await parkAlarm(room);
  // 起き直したルームが Alarm を掛け直し終えるまで、偽の時計のまま待つ。偽の時計を戻したあとに
  // 掛けると、CPU の Alarm が実時間で鳴り、あとのテストの setTimeout の数えに混ざる。
  expect(await readAlarm(room)).not.toBeNull();
});

test.each(["nobody", "ended", "paused"] as const)(
  "開始できない大会のルームを片付ける (%s)",
  async (reason) => {
    const { now, input, room } = fixture(reason, { seats: [human("a"), cpu, cpu, cpu] });
    const endsAt = reason === "ended" ? now + 6000 : input.endsAt;
    await seedPlayingSeats(input.roomId, ["a"], now);
    unwrap(await room.createTournament({ ...input, endsAt }));
    const spectator = await connect(room, null);
    const notice = nextMessage(spectator, (message) => message.type === "tournament_aborted");
    if (reason === "ended") vi.setSystemTime(now + 1000);
    if (reason !== "nobody") await connect(room, "a");
    if (reason === "paused") await startSwitch().pause(now + 60_000);
    vi.setSystemTime(now + (reason === "nobody" ? 30_000 : reason === "ended" ? 6000 : 5000));
    await runAlarmLikeProduction(room);
    await notice;
    expect(notifications.tournamentRoomAborted).toHaveBeenCalledExactlyOnceWith(
      input.tournamentId,
      {
        roomId: input.roomId,
        reason,
        returnees: reason === "nobody" ? [] : ["a"],
      },
    );
    expect(await room.ratedEntryStatus({ accountId: "a" })).toBe("room_not_found");
    expect(await indexed(input.roomId)).toBeNull();
    expect(await playingSeats(input.roomId)).toEqual([]);
  },
);

test("終わりの時刻より前に終わる秒読みなら Alarm が遅れても始まる", async () => {
  const { now, input, room } = fixture("late", { seats: [human("a"), cpu, cpu, cpu] });
  unwrap(await room.createTournament({ ...input, endsAt: now + 6000 }));
  await connect(room, "a");
  vi.setSystemTime(now + 45_000);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).status).toBe("playing");
  expect(notifications.tournamentRoomAborted).not.toHaveBeenCalled();
});

test("始まる前の退室と停止で席を CPU に替え、人間がいなくなったら取りやめる", async () => {
  const { now, input, room } = fixture("left", { seats: [human("a"), human("b"), cpu, cpu] });
  unwrap(await room.createTournament(input));
  await connect(room, "a");
  unwrap(await room.suspendPlayer({ playerId: "b" }));
  expect(await snapshot(room)).toMatchObject({
    startsAt: now + 5000,
    seats: [human("a"), ...Array.from({ length: 3 }, () => ({ kind: "cpu", level: 1 }))],
  });
  expect(await room.ratedEntryStatus({ accountId: "b" })).toBe("none");
  expect(unwrap(await room.leave({ playerId: "a" }))).toMatchObject({
    startsAt: null,
    tournament: { aborted: true, startDeadline: null },
    seats: Array.from({ length: 4 }, () => ({ kind: "cpu", level: 1 })),
  });
  await runAlarmLikeProduction(room);
  expect(notifications.tournamentRoomAborted).toHaveBeenCalledExactlyOnceWith(input.tournamentId, {
    roomId: input.roomId,
    reason: "left",
    returnees: [],
  });
  expect(await room.ratedEntryStatus({ accountId: "a" })).toBe("room_not_found");
});

test("席の操作と四人将棋の引分を断り、保存した終局の盤を残す", async () => {
  const { now, input, room } = fixture("save", { gameId: fourShogi.id });
  unwrap(await room.createTournament({ ...input, endsAt: now + 6000 }));
  const playerId = "a";
  const forbidden: Promise<RoomResult<unknown>>[] = [
    room.join({ playerId }),
    room.addCpu({ playerId, level: 1 }),
    room.removeCpu({ playerId, seat: 1 }),
    room.updateSettings({ playerId, name: "新しい部屋", settings: input.settings }),
    room.ready({ playerId, ready: true }),
    room.removePlayer({ playerId, seat: 1 }),
  ];
  for (const result of await Promise.all(forbidden))
    expect(result).toEqual(failure("tournament_room"));
  for (const id of ["a", "b", "c", "d"]) await connect(room, id);
  vi.setSystemTime(now + 5000);
  await runAlarmLikeProduction(room);
  for (const proposed of [true, false]) {
    expect(await room.act({ playerId, action: { type: "draw", proposed } })).toEqual(
      failure("tournament_room"),
    );
  }
  vi.setSystemTime(now + 7000);
  const first = pendingPlayer(await snapshot(room));
  const others = ["a", "b", "c", "d"].filter((id) => id !== first);
  expect(await room.ratedEntryStatus({ accountId: first })).toBe("playing");
  unwrap(await room.resign({ playerId: first }));
  // 抜けた人は保存を待たずに次の待ち合わせへ入れる（ADR 0179 決定 5）。
  expect(await room.ratedEntryStatus({ accountId: first })).toBe("none");
  expect(await room.ratedEntryStatus({ accountId: others[0] ?? "" })).toBe("playing");
  for (let i = 0; i < 2; i++) {
    const current = await snapshot(room);
    if (current.status === "finished") break;
    unwrap(await room.resign({ playerId: pendingPlayer(current) }));
  }
  for (const id of others) expect(await room.ratedEntryStatus({ accountId: id })).toBe("none");
  expect((await snapshot(room)).tournament?.saved).toBe(false);
  await runAlarmLikeProduction(room);
  const match = await env.DB.prepare(
    "SELECT id, rated, tournament_id FROM matches WHERE room_id = ?",
  )
    .bind(input.roomId)
    .first<{ id: string; rated: number; tournament_id: string | null }>();
  expect(match).toMatchObject({ rated: 0, tournament_id: input.tournamentId });
  expect(notifications.tournamentRoomSaved).toHaveBeenCalledExactlyOnceWith(input.tournamentId, {
    roomId: input.roomId,
    matchId: match?.id,
  });
  expect(await room.ratedEntryStatus({ accountId: "d" })).toBe("none");
  expect(await snapshot(room)).toMatchObject({ status: "finished", tournament: { saved: true } });
  expect(await room.ready({ playerId: "d", ready: true })).toEqual(failure("tournament_room"));
});

test("人間が全員抜けたあとは CPU の手の間隔を 500 ms にする", async () => {
  const { now, input, room } = fixture("cpu-gap", { seats: [human("a"), cpu, cpu, cpu] });
  unwrap(await room.createTournament(input));
  await connect(room, "a");
  vi.setSystemTime(now + 5000);
  await runAlarmLikeProduction(room);
  expect(unwrap(await room.leave({ playerId: "a" })).status).toBe("playing");
  vi.setSystemTime(now + 5001);
  await runCpuAlarm(room, 499);
});
