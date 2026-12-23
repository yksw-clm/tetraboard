import { createScheduledController, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import type { TournamentQueueInfo } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, test, vi } from "vitest";
import { GameRoom } from "../src/room/game-room.ts";
import worker from "../src/index.ts";
import { finalizeTournament } from "../src/tournament/finalize.ts";
import { readAlarm, runAlarmLikeProduction } from "./alarm.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function fixture(number: number, gameId = "four-shogi") {
  vi.useFakeTimers({ toFake: ["Date"] });
  const startsAt = Date.now() + 60_000;
  vi.setSystemTime(startsAt);
  const info: TournamentQueueInfo = {
    id: `finalize-${number}`,
    gameId,
    startsAt,
    endsAt: startsAt + 900_000,
    settings: { timeControl: { mainMs: 0, byoyomiMs: 30_000 } },
  };
  const { DB: db } = env;
  await db
    .prepare(`
    INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, created_at)
    VALUES (?, ?, ?, 'special', ?, ?, ?, ?)
  `)
    .bind(info.id, number, gameId, startsAt, info.endsAt, JSON.stringify(info.settings), startsAt)
    .run();
  const queue = exports.TournamentQueue.getByName(info.id);
  const player = (name: string) => `${info.id}-${name}`;
  const account = (name: string) =>
    db
      .prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)")
      .bind(player(name), startsAt)
      .run();
  const point = (match: string, name: string, rank = 1, units = 60, knockouts: number | null = 2) =>
    db
      .prepare("INSERT INTO tournament_points VALUES (?, ?, ?, ?, ?, ?)")
      .bind(`${info.id}-${match}`, player(name), info.id, rank, units, knockouts)
      .run();
  const finalizedAt = () =>
    db
      .prepare("SELECT finalized_at FROM tournaments WHERE id = ?")
      .bind(info.id)
      .first("finalized_at");
  const results = () =>
    db
      .prepare("SELECT * FROM tournament_results WHERE tournament_id = ? ORDER BY rank, account_id")
      .bind(info.id)
      .all()
      .then(({ results: rows }) => rows);
  const notices = () =>
    db
      .prepare(`
      SELECT account_id, rank, tied, units, games, entrants, created_at
      FROM notifications WHERE tournament_id = ? ORDER BY rank, account_id
    `)
      .bind(info.id)
      .all()
      .then(({ results: rows }) => rows);
  const tracked = async (...rooms: [string, string][]) => {
    assert(
      (
        await queue.issueTicket({
          tournament: info,
          accountId: player("ticket"),
          session: "session",
          mu: 25,
          address: "127.0.0.1",
        })
      ).ok,
    );
    await runInDurableObject(queue, (_, { storage }) => {
      for (const [room, state] of rooms)
        storage.sql.exec("INSERT INTO rooms VALUES (?, ?, ?, NULL)", player(room), startsAt, state);
    });
  };
  return { info, queue, player, account, point, finalizedAt, results, notices, tracked };
}

test("すべてのルームが保存か取りやめになったら結果とお知らせを書き、待ち合わせを片付ける", async () => {
  const f = await fixture(701, "four-reversi");
  await f.tracked(["saved", "started"], ["aborted", "created"]);
  await f.account("a");
  await f.account("b");
  await f.point("match", "a", 1, 48, null);
  await f.point("match", "b", 1, 48, null);
  vi.setSystemTime(f.info.endsAt);
  await f.queue.tournamentRoomSaved({ roomId: f.player("saved"), matchId: "match" });
  await f.queue.tournamentRoomAborted({
    roomId: f.player("aborted"),
    returnees: [],
    reason: "ended",
  });
  expect(await readAlarm(f.queue)).toBe(f.info.endsAt + 1);
  const batch = vi.spyOn(env.DB, "batch");
  await runInDurableObject(f.queue, async (queue, { storage }) => {
    await storage.deleteAlarm();
    await Promise.all([queue.alarm(), queue.alarm()]);
  });
  expect(batch).toHaveBeenCalledTimes(2);
  batch.mockRestore();
  expect(await f.finalizedAt()).toBe(f.info.endsAt);
  expect(await f.results()).toEqual(
    ["a", "b"].map((name) => ({
      tournament_id: f.info.id,
      account_id: f.player(name),
      rank: 1,
      units: 48,
      games: 1,
      rank_sum: 1,
      knockouts: null,
      firsts: 1,
      seconds: 0,
      thirds: 0,
      fourths: 0,
    })),
  );
  expect(await f.notices()).toEqual(
    ["a", "b"].map((name) => ({
      account_id: f.player(name),
      rank: 1,
      tied: 1,
      units: 48,
      games: 1,
      entrants: 2,
      created_at: f.info.endsAt,
    })),
  );
  await runInDurableObject(f.queue, (_, { storage }) => {
    expect(storage.kv.get("tournament")).toBeUndefined();
    expect(storage.kv.get("address-secret")).toBeUndefined();
    expect(storage.sql.exec("SELECT * FROM rooms").toArray()).toEqual([]);
  });
  await f.queue.tournamentRoomSaved({ roomId: f.player("saved"), matchId: "match" });
  await f.queue.checkFinalization(f.info);
  assert(await runAlarmLikeProduction(f.queue));
  expect(await f.results()).toHaveLength(2);
  expect(await f.notices()).toHaveLength(2);
});

test("知らせが届かなかったルームを問い合わせ、保存された局を照合する", async () => {
  const f = await fixture(702);
  await f.tracked(["missing", "created"], ["archived", "started"]);
  await f.point("match", "a");
  const archive = env.DB.prepare(`
    INSERT INTO matches (id, room_id, game_id, rules_version, settings, seat_count, started_at,
      ended_at, outcome_detail, tournament_id)
    VALUES ('finalization-match', ?, ?, 1, '{}', 4, ?, ?, '{}', ?)
  `).bind(f.player("archived"), f.info.gameId, f.info.startsAt, f.info.endsAt, f.info.id);
  const status = vi
    .spyOn(GameRoom.prototype, "tournamentRoomStatus")
    .mockImplementationOnce(async () => {
      await archive.run();
      return "playing";
    })
    .mockResolvedValueOnce("playing");
  vi.setSystemTime(f.info.endsAt);
  assert(await runAlarmLikeProduction(f.queue));
  expect(status).toHaveBeenCalledTimes(2);
  expect(await f.finalizedAt()).toBeNull();
  const rooms = await runInDurableObject(f.queue, (_, { storage }) =>
    storage.sql.exec("SELECT room_id, state, match_id FROM rooms ORDER BY room_id").toArray(),
  );
  expect(rooms).toEqual([
    { room_id: f.player("archived"), state: "saved", match_id: "finalization-match" },
    { room_id: f.player("missing"), state: "created", match_id: null },
  ]);
  vi.setSystemTime(f.info.endsAt + 120_000);
  assert(await runAlarmLikeProduction(f.queue));
  expect(status).toHaveBeenCalledTimes(3);
  expect(await f.finalizedAt()).toBe(Date.now());
  expect(await f.results()).toMatchObject([{ account_id: f.player("a"), units: 60 }]);
});

test("指している局は 2 分おきに調べ、8 時間で打ち切って記録する", async () => {
  const f = await fixture(703);
  await f.tracked(["playing", "started"]);
  const status = vi.spyOn(GameRoom.prototype, "tournamentRoomStatus").mockResolvedValue("playing");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.setSystemTime(f.info.endsAt);
  assert(await runAlarmLikeProduction(f.queue));
  expect(await f.finalizedAt()).toBeNull();
  expect(await readAlarm(f.queue)).toBe(f.info.endsAt + 120_000);
  vi.setSystemTime(f.info.endsAt + 60_000);
  await f.queue.checkFinalization(f.info);
  assert(await runAlarmLikeProduction(f.queue));
  expect(status).toHaveBeenCalledTimes(1);
  vi.setSystemTime(f.info.endsAt + 120_000);
  assert(await runAlarmLikeProduction(f.queue));
  expect(status).toHaveBeenCalledTimes(2);
  expect(await f.finalizedAt()).toBeNull();
  const limit = f.info.endsAt + 8 * 60 * 60_000;
  vi.setSystemTime(limit);
  assert(await runAlarmLikeProduction(f.queue));
  expect(await f.finalizedAt()).toBe(limit);
  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({
      code: "tournament_finalization_deadline",
      count: 1,
    }),
  );
});

test("定期処理が誰も並ばなかった大会を起こして確定する", async () => {
  const f = await fixture(704);
  vi.setSystemTime(f.info.endsAt);
  await worker.scheduled(
    createScheduledController({ scheduledTime: Date.now(), cron: "23 * * * *" }),
    { ...env, WEEKLY_TOURNAMENTS: "closed" },
  );
  assert(await runAlarmLikeProduction(f.queue));
  expect(await f.finalizedAt()).toBe(f.info.endsAt);
  expect(await f.results()).toEqual([]);
  expect(await f.notices()).toEqual([]);
});

test("同時実行と再実行でも同じ結果とお知らせを一度だけ書く", async () => {
  const f = await fixture(705);
  await f.account("a");
  await f.point("match", "a");
  const now = f.info.endsAt;
  await Promise.all([
    finalizeTournament(env.DB, f.info, now),
    finalizeTournament(env.DB, f.info, now),
  ]);
  expect(await finalizeTournament(env.DB, f.info, now)).toBe(true);
  expect(await f.finalizedAt()).toBe(now);
  expect(await f.results()).toHaveLength(1);
  expect(await f.notices()).toHaveLength(1);
});

test("読みと書きの間に点が増えたら、読み直して増えた点も集計する", async () => {
  const f = await fixture(706);
  await f.account("a");
  await f.point("first", "a");
  const { DB: db } = env;
  let batches = 0;
  const firstWrite: unknown[] = [];
  const database = {
    prepare: db.prepare.bind(db),
    async batch<T>(statements: D1PreparedStatement[]) {
      const step = ++batches;
      if (step === 2) await f.point("second", "a", 2, 36, 1);
      const result = await db.batch<T>(statements);
      if (step === 2) {
        firstWrite.push(await f.finalizedAt(), await f.results(), await f.notices());
      }
      return result;
    },
  };
  expect(await finalizeTournament(database, f.info, f.info.endsAt)).toBe(true);
  expect(batches).toBe(4);
  expect(firstWrite).toEqual([null, [], []]);
  expect(await f.results()).toMatchObject([
    {
      account_id: f.player("a"),
      rank: 1,
      units: 96,
      games: 2,
      rank_sum: 3,
      knockouts: 3,
      firsts: 1,
      seconds: 1,
    },
  ]);
  expect(await f.notices()).toMatchObject([{ units: 96, games: 2, entrants: 1, tied: 0 }]);
});

test("お知らせの書き込みに失敗すると batch が戻り、次の Alarm で確定する", async () => {
  const f = await fixture(707);
  await f.tracked();
  await f.account("a");
  await f.point("match", "a");
  await env.DB.prepare(`
    CREATE TRIGGER reject_tournament_notice BEFORE INSERT ON notifications
    BEGIN SELECT RAISE(ABORT, 'test notification failure'); END;
  `).run();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.setSystemTime(f.info.endsAt);
  try {
    assert(await runAlarmLikeProduction(f.queue));
    expect(await f.finalizedAt()).toBeNull();
    expect(await f.results()).toEqual([]);
    expect(await f.notices()).toEqual([]);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ entry: "TournamentQueue.finalize" }),
    );
  } finally {
    await env.DB.exec("DROP TRIGGER reject_tournament_notice");
  }
  vi.setSystemTime(f.info.endsAt + 2000);
  assert(await runAlarmLikeProduction(f.queue));
  expect(await f.finalizedAt()).toBe(Date.now());
  expect(await f.results()).toHaveLength(1);
  expect(await f.notices()).toHaveLength(1);
});

test("退会と停止中の人を外し、統合元の点は統合先に足す", async () => {
  const f = await fixture(708);
  const { DB: db } = env;
  for (const name of ["target", "stopped", "expired", "free", "deleted-target"])
    await f.account(name);
  for (const [source, target] of [
    ["source", "target"],
    ["deleted-source", "target"],
    ["deleted-target-source", "deleted-target"],
    ["stopped-source", "stopped"],
  ] as const) {
    await db
      .prepare("INSERT INTO account_merges VALUES (?, ?, ?)")
      .bind(f.player(source), f.player(target), f.info.startsAt)
      .run();
  }
  const end = f.info.endsAt;
  for (const name of ["deleted-source", "deleted-target", "deleted"]) {
    await db.prepare("INSERT INTO deleted_accounts VALUES (?, ?)").bind(f.player(name), end).run();
  }
  for (const [name, start, stop] of [
    ["stopped", end, null],
    ["expired", end - 1, end],
  ] as const) {
    await db
      .prepare("INSERT INTO account_suspensions VALUES (?, 'test', ?, ?, 'admin')")
      .bind(f.player(name), start, stop)
      .run();
  }
  for (const name of [
    "target",
    "source",
    "deleted",
    "deleted-source",
    "deleted-target-source",
    "stopped-source",
    "expired",
    "free",
  ]) {
    await f.point("match", name);
  }
  expect(await finalizeTournament(db, f.info, end)).toBe(true);
  expect(await f.results()).toMatchObject([
    { account_id: f.player("target"), rank: 1, units: 120, games: 2, knockouts: 4 },
    { account_id: f.player("expired"), rank: 2, units: 60 },
    { account_id: f.player("free"), rank: 2, units: 60 },
  ]);
  expect(await f.notices()).toMatchObject([
    { account_id: f.player("target"), rank: 1, entrants: 3, tied: 0 },
    { account_id: f.player("expired"), rank: 2, entrants: 3, tied: 1 },
    { account_id: f.player("free"), rank: 2, entrants: 3, tied: 1 },
  ]);
});

test("確定の失敗が続くと、間隔を倍にして上限で止め、確定したら回数を残さない", async () => {
  const f = await fixture(709);
  await f.tracked();
  await f.account("a");
  await f.point("match", "a");
  await env.DB.prepare(`
    CREATE TRIGGER reject_tournament_result BEFORE INSERT ON notifications
    BEGIN SELECT RAISE(ABORT, 'test notification failure'); END;
  `).run();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.setSystemTime(f.info.endsAt);
  const failures = () =>
    runInDurableObject(f.queue, (_, { storage }) => storage.kv.get<number>("finalize-failures"));
  try {
    const delays: number[] = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      assert(await runAlarmLikeProduction(f.queue));
      const at = (await readAlarm(f.queue))!;
      delays.push(at - Date.now());
      vi.setSystemTime(at);
    }
    expect(delays).toEqual([2000, 4000, 8000, 16_000]);
    expect(await failures()).toBe(4);
    await runInDurableObject(f.queue, (_, { storage }) => storage.kv.put("finalize-failures", 20));
    assert(await runAlarmLikeProduction(f.queue));
    expect((await readAlarm(f.queue))! - Date.now()).toBe(30 * 60_000);
  } finally {
    await env.DB.exec("DROP TRIGGER reject_tournament_result");
  }
  vi.setSystemTime((await readAlarm(f.queue))!);
  assert(await runAlarmLikeProduction(f.queue));
  expect(await f.finalizedAt()).toBe(Date.now());
  expect(await failures()).toBeUndefined();
});
