import { env } from "cloudflare:workers";
import { rebuildTallyStatements, tallyStatements } from "@tetraboard/match-tallies";
import { expect, test } from "vitest";
import { countRankingStatements, readCountRanking } from "./count-ranking.ts";

const now = Date.UTC(2026, 11, 1) - 9 * 60 * 60 * 1000;

async function members(ids: string[]) {
  await env.DB.batch(
    ids.flatMap((id) => [
      env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id),
      env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?1, ?1, 0)").bind(id),
    ]),
  );
}

async function addMatches(prefix: string, count: number) {
  await env.DB.batch([
    env.DB.prepare(`
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail, rated)
      SELECT ?2 || i, ?2 || i, 'four-shogi', 1, '{}', 4, 0, ?3 + i, '{}', 1 FROM n
    `).bind(count, prefix, now),
    env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, account_id, rank, ended_at, knockouts, cpu_level)
      SELECT id, 0, 'human', 'count-other', 1, ended_at, 2, NULL FROM matches WHERE tallied = 0
      UNION ALL
      SELECT id, 1, 'human', 'count-viewer', 2, ended_at, 1, NULL FROM matches WHERE tallied = 0
      UNION ALL
      SELECT id, 2, 'cpu', NULL, 3, ended_at, 0, '1' FROM matches WHERE tallied = 0
      UNION ALL
      SELECT id, 3, 'cpu', NULL, 4, ended_at, 0, '1' FROM matches WHERE tallied = 0
    `),
    ...tallyStatements("all").map((sql) => env.DB.prepare(sql)),
  ]);
}

test("同じ人の対局が 1 局から 501 局に増えても一覧と本人の順位が読む行は増えない", async () => {
  await members(["count-other", "count-viewer"]);
  await addMatches("first-", 1);
  const read = () =>
    env.DB.batch(
      countRankingStatements(env.DB, "four-shogi", "2026-12", "knockouts", "count-viewer", now),
    );
  // 別の期間の局や順位が増えると読む行の意味が変わるため、同じ人と月だけを増やす。
  const before = await read();
  expect(before.map(({ meta }) => meta.rows_read)).toHaveLength(3);
  expect(before.every(({ meta }) => meta.rows_read > 0)).toBe(true);
  await addMatches("more-", 500);
  const after = await read();
  expect(after.map(({ meta }) => meta.rows_read)).toEqual(before.map(({ meta }) => meta.rows_read));
  const ranking = await readCountRanking(
    env.DB,
    "four-shogi",
    "2026-12",
    "knockouts",
    "count-viewer",
    now,
  );
  expect(ranking.top.map(({ accountId, rank, value }) => ({ accountId, rank, value }))).toEqual([
    { accountId: "count-other", rank: 1, value: 1002 },
    { accountId: "count-viewer", rank: 2, value: 501 },
  ]);
  expect(ranking.viewer).toMatchObject({ rank: 2, next: { rank: 1, gap: 501 } });
});

test("同数の時刻順と次の順位を返し、ゲストと利用停止を外す", async () => {
  const db = env.DB;
  await members([
    "count-first",
    "count-late",
    "count-early",
    "count-fourth",
    "count-suspended",
    "count-unplayed",
  ]);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES ('count-guest', 0)"),
    env.DB.prepare(
      "INSERT INTO account_suspensions (account_id, reason, starts_at, ends_at, admin_id) VALUES ('count-suspended', '', 0, NULL, 'admin')",
    ),
    env.DB.prepare(`
      INSERT INTO match_tallies VALUES
        ('count-first', 'reversi', 'all', 9, 9, 0, 1, 1, NULL),
        ('count-late', 'reversi', 'all', 7, 7, 0, 3, 3, NULL),
        ('count-early', 'reversi', 'all', 7, 7, 0, 2, 2, NULL),
        ('count-fourth', 'reversi', 'all', 5, 5, 0, 1, 1, NULL),
        ('count-guest', 'reversi', 'all', 12, 12, 0, 1, 1, NULL),
        ('count-suspended', 'reversi', 'all', 12, 12, 0, 1, 1, NULL)
    `),
  ]);
  const load = (id: string) => readCountRanking(db, "reversi", "all", "wins", id, now);
  const ranking = await load("count-fourth");
  expect(ranking.top.map(({ accountId, rank }) => [accountId, rank])).toEqual([
    ["count-first", 1],
    ["count-early", 2],
    ["count-late", 2],
    ["count-fourth", 4],
  ]);
  expect(ranking.viewer).toMatchObject({ rank: 4, value: 5, next: { rank: 2, gap: 2 } });
  expect((await load("count-unplayed")).viewer).toMatchObject({ rank: null, value: 0 });
  expect((await load("count-guest")).viewer).toBeNull();
  expect((await load("count-suspended")).viewer).toBeNull();
});

test("集計の条件と日本時間の月境目を満たし、作り直しても同じ数になる", async () => {
  const db = env.DB;
  await members(["tally-player"]);
  const matches = [
    {
      id: "human",
      endedAt: now - 1,
      rated: 0,
      tournament: null,
      cpu: false,
      team: null,
      rank: 2,
      knockouts: 3,
    },
    {
      id: "draw",
      endedAt: now,
      rated: 0,
      tournament: null,
      cpu: false,
      team: null,
      rank: 1,
      knockouts: null,
    },
    {
      id: "casual-cpu",
      endedAt: now + 1,
      rated: 0,
      tournament: null,
      cpu: true,
      team: null,
      rank: 2,
      knockouts: 4,
    },
    {
      id: "rated-cpu",
      endedAt: now + 2,
      rated: 1,
      tournament: null,
      cpu: true,
      team: null,
      rank: 2,
      knockouts: null,
    },
    {
      id: "tournament-cpu",
      endedAt: now + 3,
      rated: 0,
      tournament: "cup",
      cpu: true,
      team: null,
      rank: 2,
      knockouts: 2,
    },
    {
      id: "doubles",
      endedAt: now + 4,
      rated: 0,
      tournament: "cup",
      cpu: false,
      team: 1,
      rank: 2,
      knockouts: 4,
    },
  ];
  await env.DB.batch(
    matches.flatMap(({ id, endedAt, rated, tournament, cpu, team, rank, knockouts }) => [
      env.DB.prepare(`INSERT INTO matches (
      id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail, rated, tournament_id
    ) VALUES (?1, ?1, 'four-shogi', 1, '{}', 2, 0, ?2, '{}', ?3, ?4)`).bind(
        id,
        endedAt,
        rated,
        tournament,
      ),
      env.DB.prepare(`INSERT INTO match_players (match_id, seat, kind, account_id, rank, team, ended_at, knockouts, cpu_level)
      VALUES (?1, 0, 'human', 'tally-player', 1, NULL, ?2, ?3, NULL),
        (?1, 1, ?4, ?5, ?6, ?7, ?2, NULL, CASE WHEN ?4 = 'cpu' THEN '1' END)
    `).bind(
        id,
        endedAt,
        knockouts,
        cpu ? "cpu" : "human",
        cpu ? null : "missing-account",
        rank,
        team,
      ),
    ]),
  );
  // 新しい局から先に足しても、最後に増えた時刻は後ろへ戻らない。
  for (const match of matches.toReversed()) {
    await env.DB.batch(tallyStatements("match").map((sql) => env.DB.prepare(sql).bind(match.id)));
  }
  const read = async () =>
    (
      await db
        .prepare(`
    SELECT period, matches, wins, knockouts, matches_at, wins_at, knockouts_at
    FROM match_tallies WHERE game_id = 'four-shogi' AND account_id = 'tally-player' ORDER BY period
  `)
        .all()
    ).results;
  const incremental = await read();
  expect(incremental).toEqual([
    {
      period: "2026-11",
      matches: 1,
      wins: 1,
      knockouts: 3,
      matches_at: now - 1,
      wins_at: now - 1,
      knockouts_at: now - 1,
    },
    {
      period: "2026-12",
      matches: 3,
      wins: 2,
      knockouts: 2,
      matches_at: now + 3,
      wins_at: now + 3,
      knockouts_at: now + 3,
    },
    {
      period: "all",
      matches: 4,
      wins: 3,
      knockouts: 5,
      matches_at: now + 3,
      wins_at: now + 3,
      knockouts_at: now + 3,
    },
  ]);
  await env.DB.batch(rebuildTallyStatements().map((sql) => env.DB.prepare(sql)));
  expect(await read()).toEqual(incremental);
});
