import type { MatchKind } from "#lib/records/match-kind.ts";
import { readGameMatches } from "#lib/server/records/game-matches.ts";
import { GET as getGameMatches } from "../../../routes/api/games/[gameId]/matches/+server";
import { readTactics } from "./tactics.ts";
import { autoAvatar } from "#lib/profile/avatars.ts";
import { env, withEnv } from "cloudflare:workers";
import { expect, onTestFinished, test, vi } from "vitest";
import { countD1Trips } from "../../../../test/d1-trips.ts";
import type { MatchPage } from "#lib/mypage/records.ts";
import { GET } from "../../../routes/api/account/matches/+server";
import { GET as getAccountTactics } from "../../../routes/api/account/tactics/+server";
import { GET as getPublicMatches } from "../../../routes/api/users/[id]/matches/+server";
import type { Session } from "./session";
import { readMypage, readRecentMatches } from "./mypage";
import { badgeCounts } from "#lib/badges/catalog.ts";
import { allSameRank } from "#lib/mypage/records.ts";
import {
  countedMatch,
  countedMatchAggregate,
  countedKind,
  drawnMatch,
  drawnMatchAggregate,
} from "./own-matches.ts";

vi.mock("@tetraboard/rating/public", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tetraboard/rating/public")>();
  const open = ["four-shogi", "shogi"];
  return { ...actual, ratedOpenGames: open, isRatedOpen: (id: string) => open.includes(id) };
});

type Player = { rank: number; team?: number } & (
  | { account: string }
  | { level: number | { legacy: string } | { rated: string } }
);

function saveMatch(
  id: string,
  endedAt: number,
  players: Player[],
  game = "four-shogi",
  rated = 0,
  tournamentId: string | null = null,
) {
  return [
    env.DB.prepare(
      `
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count,
        started_at, ended_at, outcome_detail, rated, tournament_id) VALUES (?, ?, ?, 1, '{}', ?, 0, ?, '{}', ?, ?)
    `,
    ).bind(id, `public-${id}`, game, players.length, endedAt, rated, tournamentId),
    ...players.map((player, seat) =>
      env.DB.prepare(
        `
      INSERT INTO match_players (match_id, seat, kind, account_id, rank, team, cpu_level, ended_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
      ).bind(
        id,
        seat,
        "account" in player ? "human" : "cpu",
        "account" in player ? player.account : null,
        player.rank,
        player.team ?? null,
        "level" in player ? JSON.stringify(player.level) : null,
        endedAt,
      ),
    ),
  ];
}

const person = (account: string, rank: number, team?: number): Player => ({ account, rank, team });
const cpu = (rank: number): Player => ({ level: 2, rank });
const ratedCpu = (tier: number, rank: number): Player => ({
  level: { rated: `four-shogi-rated-${tier}-v1` },
  rank,
});

test("本人と統合元の対人戦とレート戦をモード別に集計し、撃破のある局だけで撃破率を集計する", async () => {
  const own = "stats-self";
  const source = "stats-merged";
  const rivals = [person("rival1", 1), person("rival2", 2), person("rival3", 4)];
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 100)").bind(own),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, own),
    ...saveMatch("stats-tie", 1, [person(source, 2), ...rivals]),
    ...saveMatch("stats-unrated-cpu", 2, [person(own, 1), cpu(2), cpu(3), cpu(4)]),
    ...saveMatch("stats-rated-cpu", 3, [person(own, 1), cpu(2), cpu(3), cpu(4)], "four-shogi", 1),
    ...saveMatch("stats-rated-human", 3, [person(own, 3), ...rivals], "four-shogi", 1),
    ...saveMatch("stats-team", 4, [
      person(own, 1, 0),
      person("rival2", 2, 1),
      person("rival1", 1, 0),
      person("rival3", 2, 1),
    ]),
    ...saveMatch("stats-draw", 5, [person(own, 1), person("rival1", 1)], "reversi"),
    ...saveMatch("stats-loss", 6, [person(own, 2), person("rival1", 1)], "reversi"),
    ...saveMatch("stats-spectating", 7, [person("rival2", 2), person("rival1", 1)], "reversi"),
    env.DB.prepare(
      "UPDATE matches SET rating_exclusion = 'cpu_error' WHERE id = 'stats-rated-cpu'",
    ),
    env.DB.prepare(`
      UPDATE match_players SET knockouts = CASE match_id
        WHEN 'stats-tie' THEN 1
        WHEN 'stats-rated-cpu' THEN 3
        WHEN 'stats-unrated-cpu' THEN 2
      END WHERE seat = 0
    `),
  ]);

  const page = await readMypage(env.DB, own);
  expect(page.createdAt).toBe(100);
  expect(page.total).toBe(7);
  expect(page.standings).toHaveLength(6);
  expect(page.knockouts).toEqual([{ gameId: "four-shogi", games: 2, knockouts: 4, perfect: 1 }]);
  expect(page.standings).toEqual(
    expect.arrayContaining([
      { gameId: "four-shogi", mode: "singles", result: 1, count: 1 },
      { gameId: "four-shogi", mode: "singles", result: 2, count: 1 },
      { gameId: "four-shogi", mode: "singles", result: 3, count: 1 },
      { gameId: "four-shogi", mode: "doubles", result: "win", count: 1 },
      { gameId: "reversi", mode: "singles", result: "draw", count: 1 },
      { gameId: "reversi", mode: "singles", result: "loss", count: 1 },
    ]),
  );
  expect(page.recent.matches.map(({ result }) => result)).toEqual([
    "loss",
    "draw",
    "win",
    3,
    1,
    1,
    2,
  ]);
  expect(
    page.recent.matches
      .find(({ publicId }) => publicId === "public-stats-team")
      ?.opponents.map(({ seat, mate }) => ({ seat, mate })),
  ).toEqual([{ seat: 2, mate: true }, { seat: 1 }, { seat: 3 }]);
});

function get(session: Session | null, before?: string, query = "") {
  const url = new URL(`https://example.com/api/account/matches${query}`);
  if (before !== undefined) url.searchParams.set("before", before);
  const headers = new Headers();
  return GET({
    url,
    locals: { session },
    setHeaders: (values) => {
      for (const [name, value] of Object.entries(values)) headers.set(name, value);
    },
  } as Parameters<typeof GET>[0]);
}

test("API は同じ終局時刻でも 20 件ずつ続き、相手は統合先の名前と CPU の強さで出す", async () => {
  const own = "history-own";
  const other = "history-other-abcd";
  const mergedOwn = "history-own-merged";
  const source = "history-merged-wxyz";
  const ids = Array.from({ length: 22 }, (_, index) => `history.${String(index).padStart(2, "0")}`);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0), (?, 0)").bind(other, own),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(mergedOwn, own),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, other),
    ...ids.flatMap((id, index) =>
      saveMatch(id, index === 0 ? 49 : 50, [cpu(3), person(own, 1), person(source, 2), cpu(4)]),
    ),
    ...saveMatch("history-spectating", 51, [person(other, 1), cpu(2)], "shogi"),
  ]);
  await expect(get(null)).rejects.toMatchObject({ status: 401 });
  await expect(
    get({ accountId: own, tokenHash: "test-session", suspension: null }, "invalid"),
  ).rejects.toMatchObject({
    status: 400,
  });

  const first = (await (
    await get({ accountId: own, tokenHash: "test-session", suspension: null })
  ).json()) as MatchPage;
  expect(first.matches.map(({ publicId }) => publicId)).toEqual(
    ids
      .slice(2)
      .toReversed()
      .map((id) => `public-${id}`),
  );
  expect(first.matches[0]?.opponents).toEqual([
    { seat: 0, kind: "cpu", name: "CPU（ふつう）" },
    {
      seat: 2,
      kind: "human",
      name: "ゲストabcd",
      avatar: { kind: "preset", id: autoAvatar(other) },
      accountId: other,
    },
    { seat: 3, kind: "cpu", name: "CPU（ふつう）" },
  ]);
  expect(first.before).toBe("50.history.02");
  const second = (await (
    await get({ accountId: own, tokenHash: "test-session", suspension: null }, first.before!)
  ).json()) as MatchPage;
  expect(second.matches.map(({ publicId }) => publicId)).toEqual([
    "public-history.01",
    "public-history.00",
  ]);
  expect(second.before).toBeNull();
  expect(await (await publicMatches(mergedOwn)).json()).toEqual(first);
  expect(await (await publicMatches(mergedOwn, first.before!)).json()).toEqual(second);
  await expect(publicMatches("unknown-user")).rejects.toMatchObject({ status: 404 });
  await env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(own).run();
  await expect(publicMatches(own)).rejects.toMatchObject({ status: 404 });
  await env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(other).run();
  const retired = (await (
    await get({ accountId: own, tokenHash: "test-session", suspension: null })
  ).json()) as MatchPage;
  expect(retired.matches[0]?.opponents[1]).toEqual({
    seat: 2,
    kind: "human",
    name: "退会したプレイヤー",
    avatar: { kind: "preset", id: autoAvatar(other) },
  });
});

function publicMatches(id: string, before?: string, address = "192.0.2.31", query = "") {
  const url = new URL(`https://example.com/api/users/${id}/matches${query}`);
  if (before !== undefined) url.searchParams.set("before", before);
  return getPublicMatches({
    url,
    params: { id },
    request: new Request(url, { headers: { "CF-Connecting-IP": address } }),
    setHeaders(values) {
      expect(values["Cache-Control"]).toBe("no-store");
    },
  } as Parameters<typeof getPublicMatches>[0]);
}

// 本物の binding は壁時計の分にそろえた窓で数え、埋める途中で分をまたぐと数が戻る。
// 上限を超えた応答だけを確かめるため、断る limiter に差し替える。
test("公開対局 API は接続元の制限を超えると再試行までの時間を返す", async () => {
  const address = "192.0.2.32";
  const keys: string[] = [];
  const PLAYERS_RATE_LIMITER = {
    async limit({ key }: { key: string }) {
      keys.push(key);
      return { success: false };
    },
  };
  const response = await (withEnv({ ...env, PLAYERS_RATE_LIMITER }, () =>
    publicMatches("unknown-user", undefined, address),
  ) as Promise<Response>);
  expect(keys).toEqual([`user-matches:${address}`]);
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("最近の対局でレート戦の CPU を区別する", async () => {
  const own = "history-rated-viewer";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(own),
    ...saveMatch(
      "history-rated",
      1,
      [person(own, 1), { level: { rated: "r1" }, rank: 2 }],
      "shogi",
      1,
    ),
  ]);
  const page = await readMypage(env.DB, own);
  expect(page.recent.matches[0]?.opponents).toEqual([{ seat: 1, kind: "cpu", name: "CPU" }]);
});

test("最近の四人将棋ではレート戦の CPU の人数に応じて席順の番号を出す", async () => {
  const own = "history-named-cpu-viewer";
  const other = "history-named-cpu-other";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(own, other),
    ...saveMatch(
      "history-three-rated-cpus",
      2,
      [ratedCpu(3, 1), person(own, 2), ratedCpu(5, 3), ratedCpu(3, 4)],
      "four-shogi",
      1,
    ),
    ...saveMatch(
      "history-one-rated-cpu",
      1,
      [person(own, 1), person(other, 2), person(other, 3), ratedCpu(3, 4)],
      "four-shogi",
      1,
    ),
  ]);
  const { matches } = await readRecentMatches(env.DB, own);
  expect(matches[0]?.opponents).toEqual([
    { seat: 0, kind: "cpu", name: "ヨツメ 1" },
    { seat: 2, kind: "cpu", name: "カコイ 2" },
    { seat: 3, kind: "cpu", name: "ヨツメ 3" },
  ]);
  expect(matches[1]?.opponents.filter(({ kind }) => kind === "cpu")).toEqual([
    { seat: 3, kind: "cpu", name: "ヨツメ" },
  ]);
});

test("最近の対局では記録だけの相手にリンクを付けず、旧版の CPU は強さを出さない", async () => {
  const own = "history-legacy-viewer";
  const other = "history-legacy-record-only";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(own, other),
    env.DB.prepare("INSERT INTO legacy_record_accounts VALUES (?, ?)").bind(other, "四つ葉"),
    ...saveMatch("history-legacy", 1, [
      person(own, 1),
      person(other, 2),
      { level: { legacy: "3" }, rank: 3 },
      cpu(4),
    ]),
    env.DB.prepare("UPDATE matches SET origin = 'legacy' WHERE id = 'history-legacy'"),
  ]);
  const page = await readMypage(env.DB, own);
  expect(page.recent.matches[0]?.opponents).toEqual([
    { seat: 1, kind: "human", name: "四つ葉", avatar: { kind: "preset", id: autoAvatar(other) } },
    { seat: 2, kind: "cpu", name: "CPU" },
    { seat: 3, kind: "cpu", name: "CPU（ふつう）" },
  ]);
});

test("最近の対局は、統合元からプロフィールまで 1 回の往復で読む", async () => {
  const own = "trips-own";
  const other = "trips-other";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0), (?, 0)").bind(own, other),
    ...saveMatch("trips-match", 10, [person(own, 1), person(other, 2)], "shogi", 1),
    env.DB.prepare(
      `
      INSERT INTO rating_changes VALUES ('trips-match', ?, 'shogi', 6, 1500, 1514, NULL, NULL, 0)
    `,
    ).bind(own),
  ]);
  const trips = countD1Trips();
  try {
    const page = await readRecentMatches(env.DB, own);
    expect(trips()).toBe(1);
    expect(page.matches[0]?.rating).toEqual({ delta: 14 });
    expect(page.matches[0]?.opponents).toEqual([
      expect.objectContaining({ seat: 1, kind: "human", accountId: other }),
    ]);
  } finally {
    vi.restoreAllMocks();
  }
});

test("統合元が多くても同じ局を一度だけ数え、21 局目があるときだけカーソルを返す", async () => {
  const own = "merged-history-own";
  const sources = Array.from({ length: 20 }, (_, index) => `merged-history-source-${index}`);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(own),
    ...sources.flatMap((source, index) => [
      env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, own),
      ...saveMatch(
        `merged-history-${index}`,
        index + 1,
        index === 19
          ? [person(source, 1), person(own, 2), cpu(3), cpu(4)]
          : [person(source, 1), cpu(2)],
      ),
    ]),
  ]);
  const twenty = await readRecentMatches(env.DB, own);
  expect(twenty.matches.map(({ publicId }) => publicId)).toEqual(
    sources.map((_, index) => `public-merged-history-${index}`).toReversed(),
  );
  expect(twenty.matches[0]).toMatchObject({ result: 1, opponents: [{ seat: 2 }, { seat: 3 }] });
  expect(twenty.before).toBeNull();

  await env.DB.batch(saveMatch("merged-history-old", 0, [person(own, 1), cpu(2)]));
  const first = await readRecentMatches(env.DB, own);
  expect(first.matches).toEqual(twenty.matches);
  expect(first.before).toBe("1.merged-history-0");
  const second = await readRecentMatches(env.DB, own, { endedAt: 1, id: "merged-history-0" });
  expect(second.matches.map(({ publicId }) => publicId)).toEqual(["public-merged-history-old"]);
  expect(second.before).toBeNull();
});

test("最近の対局の両方の文は内部 ID と終局時刻の索引を使う", async () => {
  const prepare = vi.spyOn(Object.getPrototypeOf(env.DB) as D1Database, "prepare");
  const before = { endedAt: 100, id: "cursor" };
  let queries: string[];
  try {
    await readRecentMatches(env.DB, "plan-own", before);
    queries = prepare.mock.calls.map(([sql]) => sql);
  } finally {
    prepare.mockRestore();
  }
  expect(queries).toHaveLength(2);
  const plans = await env.DB.batch<{ detail: string }>(
    queries.map((sql) =>
      env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind("plan-own", before.endedAt, before.id),
    ),
  );
  for (const { results } of plans) {
    expect(results.map(({ detail }) => detail).join("\n")).toContain(
      "USING INDEX match_players_account_ended (account_id=? AND ended_at>? AND ended_at<?)",
    );
  }
});

test("対局 API は本人の公開レートの差か認定局数だけを返す", async () => {
  const owner = "recent-rating-owner";
  const rival = "recent-rating-rival";
  const cases = [
    {
      id: "elo",
      game: "shogi",
      rated: 1,
      games: 6,
      before: 1500.4,
      after: 1513.6,
      rating: { delta: 14 },
    },
    {
      id: "skill",
      game: "four-shogi",
      rated: 1,
      games: 6,
      before: 25.008,
      after: 24.816,
      rating: { delta: -9 },
    },
    {
      id: "placement",
      game: "shogi",
      rated: 1,
      games: 5,
      before: 1500,
      after: 1514,
      rating: { placement: 5 },
    },
    { id: "legacy", game: "shogi", rated: 1, games: 4, before: 1500, after: 1514 },
    { id: "missing", game: "shogi", rated: 1, games: null, before: 1500, after: 1514 },
    { id: "closed", game: "four-reversi", rated: 1, games: 6, before: 25, after: 26 },
    { id: "unrated", game: "shogi", rated: 0, games: 3, before: 1500, after: 1514 },
  ];
  const change = env.DB.prepare(`
    INSERT INTO rating_changes VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(owner, rival),
    ...cases.flatMap(({ id, game, rated, games, before, after }, index) => {
      const players = [person(rival, 2), person(owner, 1)];
      if (game.startsWith("four-")) players.push(cpu(3), cpu(4));
      const sigma = game.startsWith("four-") ? 2 : null;
      return [
        ...saveMatch(id, index + 1, players, game, rated),
        ...(games === null
          ? []
          : [change.bind(id, owner, game, games, before, after, sigma, sigma)]),
      ];
    }),
    env.DB.prepare("UPDATE matches SET origin = 'legacy' WHERE id = 'legacy'"),
    change.bind("elo", rival, "shogi", 6, 1500.6, 1487.4, null, null),
    change.bind("missing", rival, "shogi", 5, 1500, 1514, null, null),
  ]);

  const ownPage = (await (
    await get({ accountId: owner, tokenHash: "test-session", suspension: null })
  ).json()) as MatchPage;
  expect(await (await publicMatches(owner)).json()).toEqual(ownPage);
  expect(ownPage.matches).toHaveLength(cases.length);
  for (const { id, rating } of cases) {
    const match = ownPage.matches.find(({ publicId }) => publicId === `public-${id}`)!;
    expect(match.rating).toEqual(rating);
    expect(Object.keys(match).toSorted()).toEqual(
      [
        "publicId",
        "rated",
        "gameId",
        "mode",
        "result",
        "endedAt",
        "opponents",
        ...(rating ? ["rating"] : []),
      ].toSorted(),
    );
  }
  const rivalPage = (await (await publicMatches(rival)).json()) as MatchPage;
  expect(rivalPage.matches.find(({ publicId }) => publicId === "public-elo")?.rating).toEqual({
    delta: -14,
  });
  expect(rivalPage.matches.find(({ publicId }) => publicId === "public-missing")?.rating).toEqual({
    placement: 5,
  });
});

test("公開レートと直近30局、大会優勝を戦績と同じ batch で読む", async () => {
  const own = "mypage-rating-owner";
  const db = env.DB;
  await db.batch([
    db.prepare("INSERT INTO accounts VALUES (?, 0)").bind(own),
    ...saveMatch("mypage-rating-match", 10, [person(own, 1), person("rating-rival", 2)], "shogi"),
    db
      .prepare(
        `
      INSERT INTO ratings VALUES
        (?1, 'four-shogi', 26.24, 2, 34, 0),
        (?1, 'shogi', 1432.7, NULL, 2, 0),
        (?1, 'four-reversi', 25, 2, 34, 0)
    `,
      )
      .bind(own),
    db
      .prepare(
        `
      WITH RECURSIVE games(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM games WHERE n < 34)
      INSERT INTO rating_changes
      SELECT 'mypage-rating-' || n, ?1, 'four-shogi', n, 25, 25 + n, 2, 2, 0 FROM games
      UNION ALL SELECT 'mypage-closed-rating', ?1, 'four-reversi', 1, 25, 27, 2, 2, 0
    `,
      )
      .bind(own),
    db.prepare(`
      INSERT INTO legacy_tournaments (id, name, game_id, starts_at, ends_at, finalized_at) VALUES
        ('mypage-tournament-1', '大会', 'four-shogi', NULL, NULL, 0),
        ('mypage-tournament-2', '大会', 'four-reversi', NULL, NULL, 0),
        ('mypage-tournament-3', '大会', 'four-reversi', NULL, NULL, 0)
    `),
    db
      .prepare(
        `
      INSERT INTO legacy_tournament_results VALUES
        ('mypage-tournament-1', ?1, 1, 12, 1),
        ('mypage-tournament-2', ?1, 1, 12, 1),
        ('mypage-tournament-3', ?1, 2, 0, 1)
    `,
      )
      .bind(own),
  ]);
  const trips = countD1Trips();
  try {
    const result = await readMypage(db, own);
    expect(result.ratings).toEqual([
      { gameId: "four-shogi", rating: 1562, games: 34 },
      { gameId: "shogi", rating: 1433, games: 2 },
    ]);
    expect(result.trends).toEqual(
      Array.from({ length: 30 }, (_, i) => ({
        gameId: "four-shogi",
        rating: 1500 + 50 * (i + 5),
        games: i + 5,
      })),
    );
    expect(result.tournamentWins).toEqual([
      { gameId: "four-reversi", wins: 1 },
      { gameId: "four-shogi", wins: 1 },
    ]);
    expect(trips()).toBe(2);
  } finally {
    vi.restoreAllMocks();
  }
});

test("集計と 1 局 1 行の戦績の条件は、同じ局を数える", async () => {
  const players = [person("owner", 1), person("other", 2)];
  const cpuPlayers = [players[0]!, cpu(2)];
  await env.DB.batch([
    ...saveMatch("humans", 1, players, "shogi"),
    ...saveMatch("room-cpu", 2, cpuPlayers, "shogi"),
    ...saveMatch("rated-cpu", 3, cpuPlayers, "shogi", 1),
    ...saveMatch(
      "tournament-cpu",
      4,
      [players[0]!, cpu(2), cpu(3), cpu(4)],
      "four-shogi",
      0,
      "tournament",
    ),
  ]);
  const aggregate = await env.DB.prepare(`
    SELECT m.id FROM matches m JOIN match_players p ON p.match_id = m.id
    WHERE m.id IN ('humans', 'room-cpu', 'rated-cpu', 'tournament-cpu')
    GROUP BY m.id HAVING ${countedMatchAggregate("m")} ORDER BY m.id
  `).all<{ id: string }>();
  const single = await env.DB.prepare(`
    SELECT m.id FROM matches m
    WHERE m.id IN ('humans', 'room-cpu', 'rated-cpu', 'tournament-cpu') AND ${countedMatch("m")} ORDER BY m.id
  `).all<{ id: string }>();
  expect(aggregate.results).toEqual([
    { id: "humans" },
    { id: "rated-cpu" },
    { id: "tournament-cpu" },
  ]);
  expect(single.results).toEqual(aggregate.results);
  const { results: kinds } = await env.DB.prepare(`
    SELECT m.id, m.kind, p.game_id AS game, p.match_kind AS seatKind
    FROM matches m JOIN match_players p ON p.match_id = m.id
    WHERE m.id IN ('humans', 'room-cpu', 'rated-cpu', 'tournament-cpu') ORDER BY m.id, p.seat
  `).all<{ id: string; game: string; seatKind: MatchKind; kind: MatchKind }>();
  expect(kinds.map(({ game, kind, seatKind }) => [game, kind, seatKind])).toEqual([
    ...Array.from({ length: 2 }, () => ["shogi", "human", "human"]),
    ...Array.from({ length: 2 }, () => ["shogi", "rated", "rated"]),
    ...Array.from({ length: 2 }, () => ["shogi", "cpu", "cpu"]),
    ...Array.from({ length: 4 }, () => ["four-shogi", "tournament", "tournament"]),
  ]);
  const counted = [...new Set(kinds.filter(({ kind }) => countedKind(kind)).map(({ id }) => id))];
  expect(counted.map((id) => ({ id }))).toEqual(aggregate.results);
  await env.DB.prepare("UPDATE matches SET rated = 1 WHERE id = 'room-cpu'").run();
  const { results } = await env.DB.prepare(`
    SELECT m.kind, p.match_kind AS seatKind FROM matches m
    JOIN match_players p ON p.match_id = m.id WHERE m.id = 'room-cpu'
  `).all();
  expect(results).toEqual([
    { kind: "rated", seatKind: "rated" },
    { kind: "rated", seatKind: "rated" },
  ]);
});

test("4 人の個人戦で全員が同じ順位の局は、旧版から移した局も含めて引き分けに数える", async () => {
  // ゲームの最近の対局を読むほかのテストに残さない。
  onTestFinished(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM match_players WHERE match_id LIKE 'tie-%'"),
      env.DB.prepare("DELETE FROM matches WHERE id LIKE 'tie-%'"),
    ]);
  });
  const owner = "tie-owner";
  const game = "four-gomoku";
  const others = ["tie-a", "tie-b", "tie-c"];
  const ranked = (ranks: number[]) =>
    ranks.map((rank, seat) => person(seat === 0 ? owner : others[seat - 1]!, rank));
  const matches = {
    "tie-all": [1, 1, 1, 1],
    "tie-legacy": [1, 1, 1, 1],
    "tie-part": [1, 1, 3, 4],
    "tie-none": [2, 1, 3, 4],
  };
  await env.DB.batch([
    ...Object.entries(matches).flatMap(([id, ranks], index) =>
      saveMatch(id, 900 + index, ranked(ranks), game),
    ),
    ...saveMatch("tie-two", 905, [person(owner, 1), person("tie-a", 1)], "gomoku"),
    env.DB.prepare("UPDATE matches SET origin = 'legacy', room_id = NULL WHERE id = 'tie-legacy'"),
  ]);
  const page = await readMypage(env.DB, owner);
  expect(
    page.standings
      .filter((row) => row.gameId === game)
      .toSorted((a, b) => String(a.result).localeCompare(String(b.result))),
  ).toEqual([
    { gameId: game, mode: "singles", result: 1, count: 1 },
    { gameId: game, mode: "singles", result: 2, count: 1 },
    { gameId: game, mode: "singles", result: "draw", count: 2 },
  ]);
  expect(page.standings.find((row) => row.gameId === "gomoku")?.result).toBe("draw");
  expect(badgeCounts(game, page).wins).toBe(1);
  expect(
    Object.fromEntries(page.recent.matches.map(({ publicId, result }) => [publicId, result])),
  ).toEqual({
    "public-tie-all": "draw",
    "public-tie-legacy": "draw",
    "public-tie-part": 1,
    "public-tie-none": 2,
    "public-tie-two": "draw",
  });
  const listed = await readGameMatches(env.DB, game, owner);
  const all = listed.matches.find(({ publicId }) => publicId === "public-tie-legacy");
  expect(all?.players.map(({ result }) => result)).toEqual(["draw", "draw", "draw", "draw"]);

  // 席ごとに集めた形、ある席から確かめる形、TS の形が同じ局を引き分けにする。
  const ids = Object.keys(matches);
  const aggregate = await env.DB.prepare(`
    SELECT p.match_id AS id FROM match_players p WHERE p.match_id IN (${ids.map(() => "?").join()})
    GROUP BY p.match_id HAVING ${drawnMatchAggregate("p")} ORDER BY p.match_id
  `)
    .bind(...ids)
    .all<{ id: string }>();
  const single = await env.DB.prepare(`
    SELECT p.match_id AS id FROM match_players p
    WHERE p.seat = 0 AND p.match_id IN (${ids.map(() => "?").join()}) AND ${drawnMatch("p")}
    ORDER BY p.match_id
  `)
    .bind(...ids)
    .all<{ id: string }>();
  const expected = Object.entries(matches)
    .filter(([, ranks]) => allSameRank(ranks))
    .map(([id]) => ({ id }))
    .toSorted((a, b) => a.id.localeCompare(b.id));
  expect(aggregate.results).toEqual(expected);
  expect(single.results).toEqual(expected);
});

test("統合元と本人が参加した大会をゲームごとに重複なく数える", async () => {
  const accountId = "tournament-owner";
  const source = "tournament-source";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, accountId),
    env.DB.prepare(`
      INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, finalized_at, created_at)
      VALUES ('ts1', 801, 'four-shogi', 'special', 1, 2, '{}', NULL, 0),
             ('ts2', 802, 'four-shogi', 'special', 2, 3, '{}', 4, 0),
             ('tr1', 803, 'four-reversi', 'special', 1, 2, '{}', NULL, 0)
    `),
    env.DB.prepare(`
      INSERT INTO tournament_points VALUES
        ('match-a', ?1, 'ts1', 1, 60, 3),
        ('match-b', ?1, 'ts1', 4, 0, 0),
        ('match-b', ?2, 'ts1', 3, 24, 1),
        ('match-c', ?2, 'ts2', 1, 60, 3),
        ('match-d', ?1, 'tr1', 4, 0, NULL)
    `).bind(accountId, source),
  ]);
  expect((await readMypage(env.DB, accountId)).tournaments).toEqual([
    { gameId: "four-reversi", count: 1 },
    { gameId: "four-shogi", count: 2 },
  ]);
});

function tacticsRequest(session: Session | null) {
  return getAccountTactics({
    locals: { session },
    setHeaders: (values) => expect(values["Cache-Control"]).toBe("no-store"),
  } as Parameters<typeof getAccountTactics>[0]);
}

test("戦法は本人と統合元の数えるシングルスだけを順位ごとに集計し、全員が同じ順位の局は引き分けに分ける", async () => {
  const own = "tactics-self";
  const source = "tactics-merged";
  const rivals = [
    person("tactics-rival1", 1),
    person("tactics-rival2", 2),
    person("tactics-rival3", 4),
  ];
  const ownWithCpu = [person(own, 1), cpu(2), cpu(3), cpu(4)];
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(own),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, own),
    ...saveMatch("tactics-merged-human", 1, [person(source, 2), ...rivals]),
    ...saveMatch("tactics-unrated-cpu", 2, ownWithCpu),
    ...saveMatch("tactics-rated-cpu", 3, ownWithCpu, "four-shogi", 1),
    ...saveMatch("tactics-tournament", 4, [person(own, 4), cpu(1), cpu(2), cpu(3)]),
    ...saveMatch("tactics-no-mask", 5, [person(own, 3), ...rivals]),
    ...saveMatch("tactics-invalid-rank", 6, [person(own, 5), ...rivals]),
    ...saveMatch("tactics-draw", 8, [
      person(own, 1),
      ...rivals.map((rival) => ({ ...rival, rank: 1 })),
    ]),
    ...saveMatch(
      "tactics-teams",
      7,
      [person(own, 1, 0), person("other", 2, 1), cpu(1), cpu(2)],
      "four-shogi",
      1,
    ),
    env.DB.prepare("UPDATE matches SET tournament_id = 'cup' WHERE id = 'tactics-tournament'"),
    env.DB.prepare(`
      UPDATE match_players SET tactics = CASE match_id
        WHEN 'tactics-merged-human' THEN CASE seat WHEN 0 THEN 5 ELSE 8 END
        WHEN 'tactics-rated-cpu' THEN 1
        WHEN 'tactics-tournament' THEN 4
        WHEN 'tactics-unrated-cpu' THEN 2
        WHEN 'tactics-invalid-rank' THEN 16
        WHEN 'tactics-teams' THEN 32
        WHEN 'tactics-draw' THEN 4
      END WHERE match_id LIKE 'tactics-%'
    `),
  ]);
  expect(await readTactics(env.DB, own)).toEqual([
    { id: "tenshukaku", ranks: [1, 1, 0, 0], draws: 0 },
    { id: "e-shape", ranks: [0, 1, 0, 1], draws: 1 },
  ]);
  const response = await tacticsRequest({
    accountId: own,
    tokenHash: "test-session",
    suspension: null,
  });
  expect(await response.json()).toEqual({ used: ["tenshukaku", "e-shape"] });
  await expect(tacticsRequest(null)).rejects.toMatchObject({ status: 401 });
});

test("最近の対局は種類とゲームで絞り、統合元の席とカーソルも扱う", async () => {
  const own = "filter-own";
  const source = "filter-source";
  const opponent = person("guest-filter", 2);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(own),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, own),
    ...saveMatch("filter-a", 1, [person(own, 1), cpu(2)], "shogi"),
    ...saveMatch("filter-b", 2, [person(source, 1), cpu(2)], "shogi"),
    ...saveMatch("filter-c", 2, [person(own, 1), cpu(2)], "reversi"),
    ...saveMatch("filter-d", 3, [person(own, 1), opponent], "shogi"),
    ...saveMatch("filter-e", 4, [person(own, 1), cpu(2)], "shogi", 1),
  ]);
  async function ids(
    filter: Parameters<typeof readRecentMatches>[3],
    before?: Parameters<typeof readRecentMatches>[2],
  ) {
    return (await readRecentMatches(env.DB, own, before, filter)).matches.map(
      ({ publicId }) => publicId,
    );
  }
  expect(await ids({ kind: "cpu" })).toEqual([
    "public-filter-c",
    "public-filter-b",
    "public-filter-a",
  ]);
  expect(await ids({ game: "shogi" })).toEqual([
    "public-filter-e",
    "public-filter-d",
    "public-filter-b",
    "public-filter-a",
  ]);
  expect(await ids({ game: "shogi", kind: "cpu" })).toEqual(["public-filter-b", "public-filter-a"]);
  expect(await ids({ game: "shogi", kind: "cpu" }, { endedAt: 2, id: "filter-b" })).toEqual([
    "public-filter-a",
  ]);
  const session = { accountId: own, tokenHash: "test-session", suspension: null };
  const query = "?game=shogi&kind=cpu";
  const personal = await (await get(session, undefined, query)).json();
  expect(personal).toMatchObject({
    matches: [{ publicId: "public-filter-b" }, { publicId: "public-filter-a" }],
  });
  expect(await (await publicMatches(own, undefined, "192.0.2.57", query)).json()).toEqual(personal);
  await expect(get(session, undefined, "?game=unknown")).rejects.toMatchObject({ status: 400 });
  await expect(publicMatches(own, undefined, "192.0.2.57", "?kind=unknown")).rejects.toMatchObject({
    status: 400,
  });
});

test("ゲームの最近の対局はゲストの局を載せ、CPU 戦を除く", async () => {
  const owner = "game-history-owner";
  const source = "game-history-source";
  const game = "four-gomoku";
  const guests = [
    person("game-guest-a", 3),
    person(source, 1),
    person("game-guest-b", 4),
    person("game-guest-c", 2),
  ];
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(owner),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, owner),
    ...saveMatch("game-history-human", 1, guests, game),
    ...saveMatch("game-history-rated", 2, [cpu(2), guests[1]!, cpu(4), cpu(3)], game, 1),
    ...saveMatch("game-history-cpu", 3, [guests[1]!, cpu(2), cpu(3), cpu(4)], game),
    env.DB.prepare(
      "UPDATE matches SET moves = 18, origin = 'legacy' WHERE id = 'game-history-human'",
    ),
  ]);
  const first = await readGameMatches(env.DB, game, owner, { limit: 1 });
  expect(first.before).toBe("2.game-history-rated");
  expect(first.matches[0]).toMatchObject({ publicId: "public-game-history-rated", kind: "rated" });
  const next = await readGameMatches(env.DB, game, owner, {
    before: { endedAt: 2, id: "game-history-rated" },
  });
  expect(next.before).toBeNull();
  expect(next.matches).toMatchObject([
    {
      publicId: "public-game-history-human",
      moves: 18,
      players: [
        { result: 1, viewer: true, accountId: owner },
        { result: 2 },
        { result: 3 },
        { result: 4 },
      ],
    },
  ]);
  const filtered = await readGameMatches(env.DB, game, null, { kind: "human" });
  expect(filtered.matches.map(({ publicId }) => publicId)).toEqual(["public-game-history-human"]);
  expect(filtered.matches[0]?.players.some(({ viewer }) => viewer)).toBe(false);
});

test("絞り込んだ履歴とゲームの一覧は、種類と終局時刻の部分索引を使う", async () => {
  const db = env.DB;
  const before = { endedAt: 100, id: "cursor" };
  const prepare = vi.spyOn(Object.getPrototypeOf(db) as D1Database, "prepare");
  const bindings = [
    ["plan-own", before.endedAt, before.id, "shogi", "cpu"],
    ["shogi", before.endedAt, before.id, 20, null, "rated", "tournament", "human"],
  ];
  let queries: string[] = [];
  try {
    await readRecentMatches(db, "plan-own", before, { game: "shogi", kind: "cpu" });
    await readGameMatches(db, "shogi", null, { before });
    queries = prepare.mock.calls.map(([sql]) => sql);
  } finally {
    prepare.mockRestore();
  }
  expect(queries).toHaveLength(4);
  const plans = await db.batch<{ detail: string }>(
    queries.map((sql, index) =>
      db.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...bindings[Math.floor(index / 2)]!),
    ),
  );
  plans.forEach(({ results }, index) => {
    expect(results.map(({ detail }) => detail).join("\n")).toContain(
      index < 2
        ? "USING COVERING INDEX match_players_account_game_kind"
        : "USING COVERING INDEX matches_game_kind_ended",
    );
    expect(results.some(({ detail }) => /^SCAN (match_players|matches)( |$)/.test(detail))).toBe(
      false,
    );
  });
});

test("ゲームの対局 API はゲームと条件を確認し、公開 API の回数制限を使う", async () => {
  const address = "192.0.2.55";
  function request(gameId: string, params = "") {
    const url = new URL(`https://example.com/api/games/${gameId}/matches${params}`);
    return getGameMatches({
      url,
      params: { gameId },
      locals: {},
      request: new Request(url, { headers: { "CF-Connecting-IP": address } }),
      setHeaders: (headers) => expect(headers["Cache-Control"]).toBe("no-store"),
    } as Parameters<typeof getGameMatches>[0]);
  }
  await expect(request("unknown")).rejects.toMatchObject({ status: 404 });
  await expect(request("shogi", "?kind=cpu")).rejects.toMatchObject({ status: 400 });
  await expect(request("shogi", "?before=broken")).rejects.toMatchObject({ status: 400 });
  expect(await (await request("gomoku", "?kind=human")).json()).toEqual({
    matches: [],
    before: null,
  });
  const limit = vi
    .fn<typeof env.PLAYERS_RATE_LIMITER.limit>()
    .mockResolvedValue({ success: false });
  const response = await (withEnv({ ...env, PLAYERS_RATE_LIMITER: { limit } }, () =>
    request("shogi"),
  ) as Promise<Response>);
  expect(limit).toHaveBeenCalledWith({ key: `game-matches:${address}` });
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});
