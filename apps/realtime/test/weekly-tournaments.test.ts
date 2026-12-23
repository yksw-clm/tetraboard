import { createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import worker from "../src/index.ts";
import { GUEST_SESSION_GRACE_MS } from "../src/session-cleanup.ts";
import { createWeeklyTournaments } from "../src/weekly-tournaments.ts";

const now = Date.parse("2026-12-26T11:00:00Z");
const dayMs = 86_400_000;
const hourMs = 3_600_000;

async function seed(...statements: string[]) {
  await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));
}

const notificationTimes = () =>
  env.DB.prepare("SELECT created_at FROM notifications ORDER BY created_at").raw();

afterEach(async () => {
  await seed(
    "DROP TRIGGER IF EXISTS fail_guests",
    "DROP TRIGGER IF EXISTS fail_sessions",
    "DROP TRIGGER IF EXISTS fail_tournaments",
    "DELETE FROM board_topics",
    "DELETE FROM tournaments",
    "DELETE FROM legacy_tournaments",
    "DELETE FROM guest_cleanup",
    "DELETE FROM sessions",
    "DELETE FROM accounts",
  );
});

async function tournaments() {
  const { results } = await env.DB.prepare(
    "SELECT number, game_id, starts_at, ends_at, settings, cancelled_at FROM tournaments WHERE kind = 'weekly' ORDER BY starts_at",
  ).all<{
    number: number;
    game_id: string;
    starts_at: number;
    ends_at: number;
    settings: string;
    cancelled_at: number | null;
  }>();
  return results;
}

test("今からちょうど 14 日後までの毎週の回を開始順に作り、年をまたいでも時計を順に写す", async () => {
  expect(await createWeeklyTournaments(env.DB, now)).toBe(5);
  const rows = await tournaments();
  expect(rows.map((row) => [row.number, row.game_id, row.starts_at, row.ends_at])).toEqual([
    [1, "four-shogi", now, now + 2 * hourMs],
    [2, "four-reversi", now + dayMs, now + dayMs + 2 * hourMs],
    [3, "four-shogi", now + 7 * dayMs, now + 7 * dayMs + 2 * hourMs],
    [4, "four-reversi", now + 8 * dayMs, now + 8 * dayMs + 2 * hourMs],
    [5, "four-shogi", now + 14 * dayMs, now + 14 * dayMs + 2 * hourMs],
  ]);
  expect(rows.map((row) => JSON.parse(row.settings))).toEqual([
    { timeControl: { mainMs: 0, byoyomiMs: 30_000 } },
    { timeControl: { mainMs: 300_000, byoyomiMs: 30_000 } },
    { timeControl: { mainMs: 300_000, byoyomiMs: 0 } },
    { timeControl: { mainMs: 180_000, byoyomiMs: 15_000 } },
    { timeControl: { mainMs: 300_000, byoyomiMs: 30_000 } },
  ]);
  expect(await createWeeklyTournaments(env.DB, now)).toBe(0);
  expect(await tournaments()).toEqual(rows);
});

test("すでに始まった回は作らない", async () => {
  expect(await createWeeklyTournaments(env.DB, now + 1)).toBe(4);
  expect((await tournaments()).map((row) => row.starts_at)).toEqual(
    [1, 7, 8, 14].map((day) => now + day * dayMs),
  );
});

test("同時に 2 回流しても番号は重ならず連続する", async () => {
  const counts = await Promise.all([
    createWeeklyTournaments(env.DB, now),
    createWeeklyTournaments(env.DB, now),
  ]);
  expect(counts.reduce((sum, count) => sum + count)).toBe(5);
  expect((await tournaments()).map((row) => row.number)).toEqual([1, 2, 3, 4, 5]);
});

function special(number: number, gameId: string, start: number, end: number, cancelled = false) {
  return `INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, cancelled_at, created_at)
    VALUES ('special', ${number}, '${gameId}', 'special', ${start}, ${end}, '{}', ${cancelled ? now - 1 : "NULL"}, 0)`;
}

test.each([
  [35, 70, 71],
  [70, 35, 71],
  [35, null, 36],
])("新版 %s と旧版 %s の最大を使い、旧版の NULL は無視する", async (current, legacy, next) => {
  await seed(
    special(current, "four-shogi", now - dayMs, now),
    `INSERT INTO legacy_tournaments (id, name, game_id, finalized_at, number)
      VALUES ('legacy', '旧版', 'four-shogi', 1, ${legacy ?? "NULL"}),
             ('without-number', '番号なし', 'four-shogi', 1, NULL)`,
  );
  expect(await createWeeklyTournaments(env.DB, now)).toBe(5);
  expect((await tournaments()).map((row) => row.number)).toEqual(
    Array.from({ length: 5 }, (_, index) => next + index),
  );
});

test("中止した毎週の回を作り直さない", async () => {
  await createWeeklyTournaments(env.DB, now);
  await seed(`UPDATE tournaments SET cancelled_at = ${now - 1} WHERE number = 1`);
  const rows = await tournaments();
  expect(rows[0]?.cancelled_at).toBe(now - 1);
  expect(await createWeeklyTournaments(env.DB, now)).toBe(0);
  expect(await tournaments()).toEqual(rows);
});

test.each([
  ["four-shogi", false, 4],
  ["four-shogi", true, 5],
  ["four-reversi", false, 5],
] as const)(
  "特別な回が %s、中止が %s なら毎週の回を %i 回作る",
  async (gameId, cancelled, count) => {
    await seed(special(1, gameId, now + hourMs, now + 3 * hourMs, cancelled));
    expect(await createWeeklyTournaments(env.DB, now)).toBe(count);
    expect((await tournaments()).some((row) => row.starts_at === now)).toBe(count === 5);
  },
);

function scheduled(weeklyTournaments: "open" | "closed" = "open") {
  return worker.scheduled(createScheduledController({ scheduledTime: now, cron: "23 * * * *" }), {
    ...env,
    WEEKLY_TOURNAMENTS: weeklyTournaments,
  });
}

const enableGuests = "INSERT INTO guest_cleanup VALUES (1, 'on', 0, '', 0)";
const guest = "INSERT INTO accounts VALUES ('guest', 1)";
const failGuests =
  "CREATE TRIGGER fail_guests BEFORE UPDATE ON guest_cleanup BEGIN SELECT RAISE(ABORT, 'ゲスト失敗'); END";
const failSessions =
  "CREATE TRIGGER fail_sessions BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'セッション失敗'); END";
const failTournaments =
  "CREATE TRIGGER fail_tournaments BEFORE INSERT ON tournaments BEGIN SELECT RAISE(ABORT, '大会失敗'); END";
const expiredSession = `INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device) VALUES ('expired', 'with-session', 0, ${now - GUEST_SESSION_GRACE_MS - 1}, 0, lower(hex(randomblob(16))), NULL)`;
const withSession = "INSERT INTO accounts VALUES ('with-session', 1)";

test("本番のスイッチが閉じていれば作らない", async () => {
  using log = vi.spyOn(console, "log");
  await scheduled("closed");
  expect(await tournaments()).toEqual([]);
  expect(log).toHaveBeenCalledWith("weekly tournaments: closed");
});

test("定期処理は 90 日より古い通知を 1,000 件まで消す", async () => {
  const cutoff = now - 90 * dayMs;
  await seed(
    "INSERT INTO accounts VALUES ('notification-owner', 0)",
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1002)
      INSERT INTO notifications (account_id, kind, tournament_id, created_at, rank, tied, units, games, entrants)
      SELECT 'notification-owner', 'tournament', CAST(i AS TEXT),
        CASE WHEN i = 1002 THEN ${cutoff} ELSE ${cutoff} - 1 END, 1, 0, 12, 1, 2 FROM n`,
  );
  await scheduled("closed");
  expect(await notificationTimes()).toEqual([[cutoff - 1], [cutoff]]);
  await scheduled("closed");
  expect(await notificationTimes()).toEqual([[cutoff]]);
});

test("ゲストの片付けが失敗しても大会を作る", async () => {
  await seed(enableGuests, guest, failGuests);
  using log = vi.spyOn(console, "log");
  await expect(scheduled()).rejects.toThrow(/ゲスト失敗/u);
  expect(await tournaments()).toHaveLength(5);
  expect(log).toHaveBeenCalledWith("weekly tournaments created: 5");
});

test("大会の作成が失敗してもゲストとセッションの片付けは流れる", async () => {
  await seed(enableGuests, guest, withSession, expiredSession, failTournaments);
  await expect(scheduled()).rejects.toThrow(/大会失敗/u);
  expect(await env.DB.prepare("SELECT id FROM accounts ORDER BY id").raw()).toEqual([
    ["with-session"],
  ]);
  expect(await env.DB.prepare("SELECT * FROM sessions").first()).toBeNull();
  expect(await tournaments()).toEqual([]);
});

test("複数の処理が失敗したら前の誤りも名前を付けて記録する", async () => {
  await seed(
    enableGuests,
    guest,
    withSession,
    expiredSession,
    failGuests,
    failSessions,
    failTournaments,
  );
  using log = vi.spyOn(console, "error");
  await expect(scheduled()).rejects.toThrow(/大会失敗/u);
  expect(log.mock.calls.map(([record]) => record)).toEqual([
    expect.objectContaining({
      event: "guest_cleanup_failed",
      error: expect.objectContaining({ message: expect.stringContaining("ゲスト失敗") }),
    }),
    expect.objectContaining({
      event: "session_cleanup_failed",
      error: expect.objectContaining({ message: expect.stringContaining("セッション失敗") }),
    }),
    expect.objectContaining({
      event: "uncaught_error",
      entry: "realtime.scheduled",
      error: expect.objectContaining({ message: expect.stringContaining("大会失敗") }),
    }),
  ]);
});

test("同じ batch で大会の話題を作り、前からある話題のない回にも作る", async () => {
  await seed(
    `INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, created_at)
     VALUES ('old-special', 90, 'four-shogi', 'special', ${now + 2 * dayMs}, ${now + 2 * dayMs + hourMs}, '{}', ${now}),
       ('old-cancelled', 91, 'four-shogi', 'special', ${now + 3 * dayMs}, ${now + 3 * dayMs + hourMs}, '{}', ${now}),
       ('old-ended', 92, 'four-shogi', 'special', ${now - 2 * dayMs}, ${now - 2 * dayMs + hourMs}, '{}', ${now - 3 * dayMs})`,
    `UPDATE tournaments SET cancelled_at = ${now} WHERE id = 'old-cancelled'`,
  );
  expect(await createWeeklyTournaments(env.DB, now)).toBe(5);
  const { results } = await env.DB.prepare(`
    SELECT t.number, b.game_id, b.listed_at, b.sort_at, b.empty_until, b.live_posts, b.title
    FROM board_topics b JOIN tournaments t ON t.id = b.tournament_id
    WHERE b.kind = 'tournament' ORDER BY t.starts_at
  `).all<{ number: number; listed_at: number; sort_at: number; empty_until: number }>();
  expect(results.map(({ number }) => number)).toEqual([93, 94, 90, 95, 96, 97]);
  const topic = results.find(({ number }) => number === 90)!;
  expect(topic).toMatchObject({
    game_id: "four-shogi",
    listed_at: now + 2 * dayMs,
    sort_at: now + 2 * dayMs,
    empty_until: now + 2 * dayMs + hourMs + dayMs,
    live_posts: 0,
    title: null,
  });

  expect(await createWeeklyTournaments(env.DB, now + hourMs)).toBe(0);
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM board_topics").first<{
    n: number;
  }>();
  expect(count?.n).toBe(6);
});
