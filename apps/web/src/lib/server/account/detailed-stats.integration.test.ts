import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { countD1Trips } from "../../../../test/d1-trips.ts";
import { readDetailedStats } from "./detailed-stats.ts";
import { readMypage } from "./mypage.ts";

vi.mock("@tetraboard/rating/public", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tetraboard/rating/public")>();
  const open = ["four-shogi", "shogi"];
  return { ...actual, ratedOpenGames: open, isRatedOpen: (id: string) => open.includes(id) };
});

afterEach(() => vi.restoreAllMocks());

type Player = { id: string | null; rank: number; order?: number; team?: number };

function saveMatch(id: string, game: string, endedAt: number, detail: unknown, players: Player[]) {
  return [
    env.DB.prepare(`
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
      VALUES (?, ?, ?, 1, '{}', ?, 0, ?, ?)
    `).bind(id, `public-${id}`, game, players.length, endedAt, JSON.stringify(detail)),
    ...players.map((player, seat) =>
      env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, account_id, kind, rank, team, cpu_level, ended_at, turn_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
        id,
        seat,
        player.id,
        player.id === null ? "cpu" : "human",
        player.rank,
        player.team ?? null,
        player.id === null ? "1" : null,
        endedAt,
        player.order ?? null,
      ),
    ),
  ];
}

const now = 400 * 86_400_000;
const since = now - 91 * 86_400_000;
const shogiQuery = { gameId: "shogi", mode: "singles", period: "3m", now } as const;

test("対局を期間と手番で分け、統合元の局と退会していない相手を数える", async () => {
  const own = "detailed-own";
  const source = "detailed-source";
  const retired = "detailed-retired";
  const rival = "detailed-rival";
  const rivalSource = "detailed-rival-source";
  const record = "detailed-record";
  const reason = { reason: "resigned" };
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0), (?, 0), (?, 0)").bind(
      own,
      rival,
      record,
    ),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0), (?, ?, 0)").bind(
      source,
      own,
      rivalSource,
      rival,
    ),
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(retired),
    env.DB.prepare(
      "INSERT INTO legacy_record_accounts (account_id, display_name) VALUES (?, ?)",
    ).bind(record, "旧版の相手"),
    ...saveMatch("detailed-old", "shogi", since - 1, reason, [
      { id: own, rank: 1 },
      { id: rival, rank: 2 },
    ]),
    ...saveMatch("detailed-first", "shogi", since, reason, [
      { id: rivalSource, rank: 2 },
      { id: source, rank: 1, order: 1 },
    ]),
    ...saveMatch("detailed-second", "shogi", since, { reason: "timeout" }, [
      { id: own, rank: 1 },
      { id: retired, rank: 2 },
    ]),
    ...saveMatch("detailed-cpu", "shogi", since + 2, reason, [
      { id: own, rank: 1, order: 1 },
      { id: null, rank: 2 },
    ]),
    ...saveMatch("detailed-third", "shogi", since + 3, reason, [
      { id: own, rank: 1 },
      { id: rival, rank: 1 },
    ]),
    ...saveMatch("detailed-fourth", "shogi", since + 4, { reason: "disconnected" }, [
      { id: own, rank: 2, order: 2 },
      { id: retired, rank: 1 },
    ]),
    ...saveMatch("detailed-fifth", "shogi", since + 4, reason, [
      { id: own, rank: 2, order: 2 },
      { id: record, rank: 1 },
    ]),
    ...["one", "two", "three", "four"].flatMap((suffix, i) =>
      saveMatch(`detailed-spare-${suffix}`, "shogi", since + i, reason, [
        { id: own, rank: 1 },
        { id: `rival-${suffix}`, rank: 1 },
      ]),
    ),
  ]);
  const counted = countD1Trips();
  const stats = await readDetailedStats(env.DB, own, shogiQuery);
  expect(counted()).toBe(2);
  expect(stats.total).toBe(9);
  expect(stats.bestStreak).toBe(2);
  expect(stats.results.map(({ count }) => count)).toEqual([2, 5, 2]);
  expect(stats.turns.map(({ results }) => results.map(({ count }) => count))).toEqual([
    [1, 0, 0],
    [0, 0, 2],
  ]);
  expect(stats.endings).toEqual({
    kind: "two",
    win: [
      { kind: "resigned", count: 1 },
      { kind: "timeout", count: 1 },
    ],
    loss: [
      { kind: "resigned", count: 1 },
      { kind: "left", count: 1 },
    ],
  });
  expect(stats.opponents).toHaveLength(5);
  expect(stats.opponents.map(({ accountId }) => accountId)).toEqual([
    rival,
    undefined,
    "rival-four",
    "rival-three",
    "rival-two",
  ]);
  expect(stats.opponents[0]).toMatchObject({
    games: 2,
    win: 1,
    draw: 1,
    loss: 0,
    avatar: { kind: "preset" },
  });
  expect(stats.opponents[1]).toMatchObject({ name: "旧版の相手", games: 1, loss: 1 });
  expect(stats.rating).toEqual({ current: null, placement: null, peak: null, points: [] });
});

test("四人戦はモード別に読み、シングルスの順位と本人の脱落理由を数える", async () => {
  const own = "detailed-four-own";
  const source = "detailed-four-source";
  const pair = [
    { id: "first", rank: 1 },
    { id: "last", rank: 4 },
  ];
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(own),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, own),
    ...saveMatch(
      "detailed-four-a",
      "four-shogi",
      now - 1,
      {
        eliminations: [
          { seat: 1, reason: "checkmate" },
          { seat: 2, reason: "resigned" },
        ],
      },
      [pair[0]!, { id: source, rank: 2, order: 3 }, { id: own, rank: 3, order: 1 }, pair[1]!],
    ),
    ...saveMatch("detailed-four-b", "four-shogi", now, {}, [
      { id: own, rank: 1, order: 4 },
      { id: "b", rank: 2 },
      { id: "c", rank: 3 },
      pair[1]!,
    ]),
    ...saveMatch("detailed-four-team", "four-shogi", now, {}, [
      { id: own, rank: 1, team: 0 },
      { id: "b", rank: 1, team: 0 },
      { id: "c", rank: 2, team: 1 },
      { id: "d", rank: 2, team: 1 },
    ]),
  ]);
  const counted = countD1Trips();
  const query = { ...shogiQuery, gameId: "four-shogi" };
  const singles = await readDetailedStats(env.DB, own, query);
  expect(counted()).toBe(1);
  expect(singles).toMatchObject({
    total: 2,
    averageRank: 1.5,
    bestStreak: 1,
    opponents: [],
    endings: { kind: "four", eliminated: [{ kind: "checkmate", count: 1 }] },
  });
  expect(singles.turns[2]?.results[1]?.count).toBe(1);
  const doubles = await readDetailedStats(env.DB, own, { ...query, mode: "doubles" });
  expect(doubles).toMatchObject({ total: 1, averageRank: null, rating: null });
});

const others = (ranks: number[]) =>
  ranks.map((rank, index) => ({ id: `detailed-tie-${index}`, rank }));

test("4 人の個人戦で全員が同じ順位の局は引き分けにし、平均順位と連続 1 位に入れない", async () => {
  const own = "detailed-tie-own";
  await env.DB.batch([
    ...saveMatch("detailed-tie-a", "four-reversi", now - 3, {}, [
      { id: own, rank: 2, order: 1 },
      ...others([1, 3, 4]),
    ]),
    ...saveMatch("detailed-tie-b", "four-reversi", now - 2, {}, [
      { id: own, rank: 1, order: 1 },
      ...others([1, 1, 1]),
    ]),
    ...saveMatch("detailed-tie-c", "four-reversi", now - 1, {}, [
      { id: own, rank: 1, order: 2 },
      ...others([1, 3, 4]),
    ]),
    ...saveMatch("detailed-tie-d", "four-reversi", now, {}, [
      { id: own, rank: 1, order: 2 },
      ...others([2, 3, 4]),
    ]),
  ]);
  const stats = await readDetailedStats(env.DB, own, {
    ...shogiQuery,
    gameId: "four-reversi",
  });
  expect(stats).toMatchObject({ total: 4, averageRank: 4 / 3, bestStreak: 2 });
  expect(stats.results).toEqual([
    { result: 1, count: 2 },
    { result: 2, count: 1 },
    { result: 3, count: 0 },
    { result: 4, count: 0 },
    { result: "draw", count: 1 },
  ]);
  expect(stats.turns[0]?.results.map(({ result }) => result)).toEqual([1, 2, 3, 4, "draw"]);
  expect(stats.turns[1]?.results.map(({ result }) => result)).toEqual([1, 2, 3, 4]);
});

test("レートの期間、認定局数、公開値、同じ最高値の最初の時刻を読む", async () => {
  const own = "detailed-rated";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(own),
    env.DB.prepare(
      "INSERT INTO ratings (account_id, game_id, rating, games, updated_at) VALUES (?, 'shogi', 1500.7, 3, ?)",
    ).bind(own, now),
    ...[
      [2, 1800, since - 1],
      [3, 1700.2, since],
      [5, 1550.1, since + 1],
      [6, 1550.2, now],
    ].map(([games, rating, at]) =>
      env.DB.prepare(`
      INSERT INTO rating_changes (match_id, account_id, game_id, games, rating_before, rating_after, created_at)
      VALUES (?, ?, 'shogi', ?, 1500, ?, ?)
    `).bind(`detailed-rating-${games}`, own, games, rating, at),
    ),
  ]);
  const stats = await readDetailedStats(env.DB, own, shogiQuery);
  expect(stats.total).toBe(0);
  expect(stats.rating).toEqual({
    placement: 3,
    current: 1501,
    peak: { at: since + 1, rating: 1550 },
    points: [
      { at: since, rating: 1700 },
      { at: since + 1, rating: 1550 },
      { at: now, rating: 1550 },
    ],
  });
});

test("統合元を含む全期間の対局数と勝ち・負け・引き分けがマイページと一致する", async () => {
  const own = "stats-parity-own";
  const source = "stats-parity-source";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(own),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, own),
    ...saveMatch("stats-parity-win", "shogi", 1, {}, [
      { id: source, rank: 1 },
      { id: own, rank: 2 },
    ]),
    ...saveMatch("stats-parity-loss", "shogi", 2, {}, [
      { id: own, rank: 2 },
      { id: "opponent", rank: 1 },
    ]),
    ...saveMatch("stats-parity-draw", "shogi", 3, {}, [
      { id: source, rank: 1 },
      { id: "opponent", rank: 1 },
    ]),
    ...saveMatch("stats-parity-cpu", "shogi", 4, {}, [
      { id: own, rank: 1 },
      { id: null, rank: 2 },
    ]),
    ...saveMatch("stats-parity-rated-cpu", "shogi", 5, {}, [
      { id: own, rank: 1 },
      { id: null, rank: 2 },
    ]),
    env.DB.prepare(
      "UPDATE matches SET rated = 1, rating_exclusion = 'cpu_error' WHERE id = 'stats-parity-rated-cpu'",
    ),
  ]);
  const detailed = await readDetailedStats(env.DB, own, { ...shogiQuery, period: "all" });
  const page = await readMypage(env.DB, own);
  const matching = page.standings.filter((row) => row.gameId === "shogi" && row.mode === "singles");
  expect(detailed.total).toBe(matching.reduce((sum, row) => sum + row.count, 0));
  expect(detailed.results).toEqual(
    ["win", "draw", "loss"].map((result) => ({
      result,
      count: matching.find((row) => row.result === result)?.count,
    })),
  );
  expect(detailed.total).toBe(4);
});
