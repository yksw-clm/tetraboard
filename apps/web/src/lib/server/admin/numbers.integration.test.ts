import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { WEEK_MS } from "#lib/admin/numbers.ts";
import { type AnalyticsSql, readNumbers, weekStart } from "./numbers";

const db = env.DB;
// ほかのテストの対局と混ざらないよう、遠い先の週を使う。水曜の昼（日本時間）。
const now = Date.parse("2031-01-08T03:00:00Z");
const current = weekStart(now);

test("週は日本時間の月曜 0 時で区切る", () => {
  const monday = Date.parse("2026-12-20T15:00:00Z");
  expect(weekStart(monday)).toBe(monday);
  expect(weekStart(monday + WEEK_MS - 1)).toBe(monday);
  expect(weekStart(monday - 1)).toBe(monday - WEEK_MS);
  expect(current).toBe(Date.parse("2031-01-05T15:00:00Z"));
});

function match(id: string, endedAt: number, seats: (string | null)[]) {
  return [
    db
      .prepare(`INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
      VALUES (?, ?, 'reversi', 1, '{}', ?, 0, ?, '{}')`)
      .bind(id, `public-${id}`, seats.length, endedAt),
    ...seats.map((account, seat) =>
      db
        .prepare(`INSERT INTO match_players (match_id, seat, kind, account_id, cpu_level, rank, ended_at)
        VALUES (?, ?, ?, ?, ?, 1, ?)`)
        .bind(id, seat, account ? "human" : "cpu", account, account ? null : "1", endedAt),
    ),
  ];
}

async function seed() {
  const people = ["alice", "guest", "bob", "carol", "dave", "erin"];
  await db.batch([
    ...people.map((name) =>
      db.prepare("INSERT INTO accounts VALUES (?, 0)").bind(`numbers-${name}`),
    ),
    db.prepare("INSERT INTO account_merges VALUES ('numbers-guest', 'numbers-alice', 0)"),
    // 出す週の 1 つ前の週。いちばん古い週の続けて来た割合にだけ使う。
    ...match("numbers-extra", current - 8 * WEEK_MS, ["numbers-dave", null]),
    ...match("numbers-outside", current - 8 * WEEK_MS - 1, ["numbers-erin", null]),
    ...match("numbers-oldest", current - 7 * WEEK_MS + 1, ["numbers-dave", null]),
    // 先週。統合したゲストは統合先の人として数える。
    ...match("numbers-guest-cpu", current - WEEK_MS, ["numbers-guest", null]),
    ...match("numbers-carol-cpu", current - 1, ["numbers-carol", null]),
    // 今週。
    ...match("numbers-pair", current, ["numbers-alice", "numbers-bob"]),
    ...match("numbers-alice-cpu", now, ["numbers-alice", null]),
  ]);
}

type Query = AnalyticsSql["query"];

function fakeSql(rows: () => Promise<Record<string, unknown>[]>) {
  const query = vi.fn<(request: Parameters<Query>[0]) => Promise<{ data: never[] }>>(async () => ({
    data: (await rows()) as never[],
  }));
  return { query } satisfies AnalyticsSql;
}

const DAY = 86_400_000;
const day = (at: number) => Math.floor(at / 1000);

test("対局の記録から週ごとに数え、出来事は数え始めた週から出す", async () => {
  await seed();
  const sql = fakeSql(async () => [
    { day: day(current - 2 * WEEK_MS), event: "room_created", count: 5, first_today: 0 },
    { day: day(current - 2 * WEEK_MS + DAY), event: "login", count: 3, first_today: 0 },
    // 訪問は、読み込みの数ではなく「その日の最初」（double7）の合計で数える。
    { day: day(current - 2 * WEEK_MS + DAY), event: "visit", count: 4, first_today: 3 },
    { day: day(current), event: "login", count: 1, first_today: 0 },
    { day: day(current), event: "visit", count: 5, first_today: 2 },
    { day: day(current + DAY), event: "login", count: 1, first_today: 0 },
  ]);
  const { weeks, usage } = await readNumbers(db, { sql, dataset: "tetraboard_test_events" }, now);

  expect(usage).toBe("ok");
  expect(weeks.map(({ start }) => start)).toEqual(
    Array.from({ length: 8 }, (_, index) => current - (7 - index) * WEEK_MS),
  );
  expect(weeks.map(({ partial }) => partial)).toEqual([...Array(7).fill(false), true]);
  expect(weeks.map(({ players }) => players)).toEqual([1, 0, 0, 0, 0, 0, 2, 2]);
  expect(weeks.map(({ cpuOnly }) => cpuOnly)).toEqual([1, 0, 0, 0, 0, 0, 2, 1]);
  expect(weeks.map(({ humans }) => humans)).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
  // 先週の 2 人（統合先の alice と carol）のうち、今週も遊んだのは alice だけ。
  expect(weeks.map(({ retention }) => retention)).toEqual([
    1,
    0,
    null,
    null,
    null,
    null,
    null,
    0.5,
  ]);
  expect(weeks.map(({ logins }) => logins)).toEqual([null, null, null, null, null, 3, 0, 2]);
  expect(weeks.map(({ visits }) => visits)).toEqual([null, null, null, null, null, 3, 0, 2]);
  // 月曜から数え始めたので、途中からの週はない。
  expect(weeks.some(({ eventsFromMidweek }) => eventsFromMidweek)).toBe(false);

  const [request] = sql.query.mock.calls[0] ?? [];
  expect(request?.query).toContain("FROM events.analyticsEngine.tetraboard_test_events");
  expect(request?.query).toContain("SUM(double7) AS first_today");
  expect(request?.params).toEqual({
    from: new Date(current - 8 * WEEK_MS).toISOString(),
    to: new Date(current + WEEK_MS).toISOString(),
  });
});

test("出来事を読めなくても、対局の記録の数は出す", async () => {
  const failing = fakeSql(async () => {
    throw new Error("unavailable");
  });
  const failed = await readNumbers(db, { sql: failing, dataset: "tetraboard_test_events" }, now);
  expect(failed.usage).toBe("error");
  expect(failed.weeks.every(({ logins }) => logins === null)).toBe(true);

  // 返事が来ないときは、上限の時間で打ち切る。
  const slow = fakeSql(() => new Promise(() => {}));
  const late = await readNumbers(db, { sql: slow, dataset: "tetraboard_test_events" }, now, 10);
  expect(late.usage).toBe("error");
  expect(late.weeks.every(({ visits }) => visits === null)).toBe(true);

  const off = await readNumbers(db, null, now);
  expect(off.usage).toBe("off");
  expect(off.weeks.map(({ players }) => players)).toEqual(
    failed.weeks.map(({ players }) => players),
  );
});

test("週の途中から数え始めた週には、そのことを印す", async () => {
  // 先週の水曜（日本時間）に最初の出来事がある。
  const sql = fakeSql(async () => [
    { day: day(current - WEEK_MS + 2 * DAY), event: "login", count: 1, first_today: 0 },
  ]);
  const { weeks } = await readNumbers(db, { sql, dataset: "tetraboard_test_events" }, now);
  expect(weeks.map(({ logins }) => logins)).toEqual([null, null, null, null, null, null, 1, 0]);
  expect(weeks.map(({ eventsFromMidweek }) => eventsFromMidweek)).toEqual([
    ...Array(6).fill(false),
    true,
    false,
  ]);
});
