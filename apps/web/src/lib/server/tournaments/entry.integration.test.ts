import { env, withEnv } from "cloudflare:workers";
import { beforeEach, expect, test, vi } from "vitest";
import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";
import { load as loadLobby } from "../../../routes/(app)/+page.server";
import { load as loadGame } from "../../../routes/(app)/games/[gameId]/+page.server";
import { load as loadLayout } from "../../../routes/(app)/+layout.server";
import { entryTournamentsStatement, readEntryTournaments } from "./entry.ts";

// Workers の組は Svelte のルームの部品を読み込まない。
vi.mock("#lib/games/index.ts", () => ({
  gameEntry: lobbyGame,
  gameIds: () => lobbyGames.map(({ id }) => id),
}));

const db = env.DB;
const HOUR = 3_600_000;
const now = Date.now();

beforeEach(async () => {
  await db.prepare("DELETE FROM tournaments").run();
});

function tournament(
  number: number,
  startsAt: number,
  {
    game = "four-shogi",
    hours = 2,
    cancelled = false,
    finalized = false,
  }: { game?: string; hours?: number; cancelled?: boolean; finalized?: boolean } = {},
) {
  return db
    .prepare(`INSERT INTO tournaments
      (id, number, game_id, kind, starts_at, ends_at, settings, cancelled_at, finalized_at, created_at)
      VALUES (?, ?, ?, 'special', ?, ?, '{"timeControl":{"mainMs":0,"byoyomiMs":30000}}', ?, ?, 0)`)
    .bind(
      `entry-${number}`,
      number,
      game,
      startsAt,
      startsAt + hours * HOUR,
      cancelled ? 1 : null,
      finalized ? 1 : null,
    );
}

const numbers = async (gameId: string | null = null) =>
  readEntryTournaments((await entryTournamentsStatement(db, now, gameId).all()).results).map(
    ({ number }) => number,
  );

test("中止・確定した回と、終わりから 8 時間を過ぎた回を除き、開始の早い順に 3 つまで読む", async () => {
  await db.batch([
    tournament(1, now - 11 * HOUR),
    tournament(2, now - 9 * HOUR),
    tournament(3, now - HOUR, { cancelled: true }),
    tournament(4, now - HOUR, { finalized: true }),
    tournament(5, now + HOUR, { game: "four-reversi" }),
    tournament(6, now + 2 * HOUR),
    tournament(7, now + 3 * HOUR),
  ]);
  expect(await numbers()).toEqual([2, 5, 6]);
  expect(await numbers("four-reversi")).toEqual([5]);
  const [first] = readEntryTournaments(
    (await entryTournamentsStatement(db, now, null).all()).results,
  );
  expect(first).toEqual({
    number: 2,
    gameId: "four-shogi",
    title: "第2回 四人将棋大会",
    startsAt: now - 9 * HOUR,
    endsAt: now - 7 * HOUR,
    lastStartAt: now - 7 * HOUR - 5 * 60_000,
    clock: "秒読み30秒",
  });
});

test("ロビーの読み方は、終わった回が増えても読む行が増えない", async () => {
  await db.batch([tournament(1, now + HOUR), tournament(2, now + 25 * HOUR)]);
  const before = await entryTournamentsStatement(db, now, null).all();
  await db
    .prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300)
      INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, finalized_at, created_at)
      SELECT 'old-' || i, 100 + i, 'four-shogi', 'special', ?1 - i * ?2, ?1 - i * ?2 + ?2, '{}', 1, 0 FROM n`)
    .bind(now - 24 * HOUR, HOUR)
    .run();
  const after = await entryTournamentsStatement(db, now, null).all();
  expect(after.results).toEqual(before.results);
  expect(after.meta.rows_read).toBeLessThanOrEqual(before.meta.rows_read);
});

const lobby = () =>
  loadLobby({ locals: { session: null }, depends: () => {} } as unknown as Parameters<
    typeof loadLobby
  >[0]);
const game = (gameId: string) =>
  loadGame({
    params: { gameId },
    locals: { session: null },
    depends: () => {},
  } as unknown as Parameters<typeof loadGame>[0]);
const layout = () =>
  loadLayout({
    locals: { session: null },
    cookies: { get: () => undefined },
    setHeaders: () => {},
  } as unknown as Parameters<typeof loadLayout>[0]);

test("毎週の大会を開いている間だけ、ナビ・ロビー・ゲームのページに大会を渡す", async () => {
  await tournament(1, now + HOUR).run();
  expect(await layout()).toHaveProperty("tournamentsOpen", true);
  expect(await lobby()).toMatchObject({ tournaments: [{ number: 1 }] });
  expect(await game("four-shogi")).toMatchObject({
    tournament: { weekly: "毎週土曜 20:00〜22:00", events: [{ number: 1 }] },
  });
  expect(await game("four-reversi")).toMatchObject({
    tournament: { weekly: "毎週日曜 20:00〜22:00", events: [] },
  });
  expect(await game("shogi")).not.toHaveProperty("tournament");

  await (withEnv({ ...env, WEEKLY_TOURNAMENTS: "closed" }, async () => {
    expect(await layout()).not.toHaveProperty("tournamentsOpen");
    expect(await lobby()).not.toHaveProperty("tournaments");
    expect(await game("four-shogi")).not.toHaveProperty("tournament");
  }) as Promise<void>);
});
