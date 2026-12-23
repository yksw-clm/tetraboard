import { env } from "cloudflare:workers";
import { beforeEach, expect, test, vi } from "vitest";
import { badgeCounts } from "#lib/badges/catalog.ts";
import { readMypage } from "#lib/server/account/mypage.ts";
import { GET } from "../../../routes/api/rooms/[roomId]/badges/+server";
import { readBadgeNotice } from "./notice.ts";

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM matches WHERE id LIKE 'badge-%'").run();
});

const own = "badge-self";
const source = "badge-source";

function match(
  at: number,
  {
    room = `room-${at}`,
    game = "four-shogi",
    players = 4,
    rank = 2,
    knockouts = 0,
    rated = 0,
    cpu = false,
    doubles = false,
    draw = false,
    account = own,
    secondAccount = "badge-rival-1",
    id = `badge-${at}`,
    tournamentId = null as string | null,
  } = {},
) {
  return [
    env.DB.prepare(`
      INSERT INTO matches (id, public_id, room_id, game_id, rules_version, settings,
        seat_count, started_at, ended_at, outcome_detail, rated, tournament_id)
      VALUES (?, ?, ?, ?, 1, '{}', ?, 0, ?, '{}', ?, ?)
    `).bind(id, `public-${id}`, room, game, players, at, rated, tournamentId),
    ...Array.from({ length: players }, (_, seat) => {
      const isCpu = cpu && seat === 1;
      return env.DB.prepare(`
        INSERT INTO match_players (match_id, seat, kind, account_id, rank,
          team, cpu_level, ended_at, knockouts)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id,
        seat,
        isCpu ? "cpu" : "human",
        isCpu ? null : seat === 0 ? account : seat === 1 ? secondAccount : `badge-rival-${seat}`,
        draw
          ? 1
          : doubles
            ? (seat % 2) + 1
            : seat === 0
              ? rank
              : seat === 1 && rank === 2
                ? 1
                : seat + 1,
        doubles ? seat % 2 : null,
        isCpu ? "2" : null,
        at,
        game === "four-shogi" && !doubles ? (seat === 0 ? knockouts : 0) : null,
      );
    }),
  ];
}

async function badges(at: number | string, account = own) {
  const room = typeof at === "number" ? `room-${at}` : at;
  return (await readBadgeNotice(env.DB, account, room))?.badges ?? [];
}

const games = (tier: number, count: number) => [{ kind: "games", tier, count }];

test("対局数は 5・20・100 局目で上がり、終了時点より後の局は数えない", async () => {
  await env.DB.batch(
    Array.from({ length: 101 }, (_, i) =>
      match(i + 1, { room: i === 3 || i === 4 ? "rematch" : `room-${i + 1}` }),
    ).flat(),
  );
  expect(await badges(3)).toEqual([]);
  expect(await badges("rematch")).toEqual(games(1, 5));
  expect(await badges(20)).toEqual(games(2, 20));
  expect(await badges(100)).toEqual(games(3, 100));
  expect(await badges(101)).toEqual([]);
});

test("優勝、勝利、撃破、完全優勝を戦績と同じ条件で数える", async () => {
  await env.DB.batch([
    ...match(1, { rank: 1, knockouts: 2 }),
    ...match(2, { rank: 1, cpu: true, knockouts: 3 }),
    ...match(3, { rank: 1, doubles: true }),
    ...match(4, { rank: 1, players: 3 }),
    ...match(5, { rank: 1, rated: 1, cpu: true }),
    ...match(6),
    ...match(7, { rank: 1, knockouts: 3 }),
    ...match(8, { game: "reversi", players: 2, draw: true }),
    ...Array.from({ length: 5 }, (_, i) =>
      match(i + 9, { game: "reversi", players: 2, rank: 1 }),
    ).flat(),
  ]);
  const fourShogi = await badges(7);
  expect(fourShogi).toEqual([
    { kind: "games", tier: 1, count: 5 },
    { kind: "wins", tier: 1, count: 3 },
    { kind: "knockouts", tier: 1, count: 5 },
    { kind: "perfect", tier: 1, count: 1 },
  ]);
  expect(await badges(12)).toEqual([{ kind: "games", tier: 1, count: 5 }]);
  const reversi = await badges(13);
  expect(reversi).toEqual([{ kind: "wins", tier: 1, count: 5 }]);
  const mypage = await readMypage(env.DB, own);
  for (const badge of fourShogi)
    expect(badgeCounts("four-shogi", mypage)[badge.kind]).toBe(badge.count);
  for (const badge of reversi) expect(badgeCounts("reversi", mypage)[badge.kind]).toBe(badge.count);
});

test("4 人の個人戦で全員が同じ順位の局は優勝に数えない", async () => {
  await env.DB.batch([
    ...match(1, { rank: 1 }),
    ...match(2, { rank: 1 }),
    ...match(3, { draw: true }),
    ...match(4, { rank: 1 }),
  ]);
  expect(await badges(3)).toEqual([]);
  const earned = await badges(4);
  expect(earned).toEqual([{ kind: "wins", tier: 1, count: 3 }]);
  expect(badgeCounts("four-shogi", await readMypage(env.DB, own)).wins).toBe(3);
});

test("観戦、CPU のふつうのルーム、ダブルスは履歴を数えない", async () => {
  await env.DB.batch([
    ...match(1, { cpu: true }),
    ...match(2, { doubles: true }),
    ...match(3, { account: "another" }),
    ...match(4, { game: "unknown" }),
  ]);
  const statement = Object.getPrototypeOf(env.DB.prepare("SELECT 1")) as D1PreparedStatement;
  const reads = vi.spyOn(statement, "all");
  try {
    for (const at of [1, 2, 3, 4])
      expect(await readBadgeNotice(env.DB, own, `room-${at}`)).toBeNull();
    expect(reads).toHaveBeenCalledTimes(4);
  } finally {
    reads.mockRestore();
  }
});

test("統合元の局を含め、両方の席がある局は席番号の小さい方で数える", async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(own),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, own),
    ...match(1, { account: source, rank: 1 }),
    ...match(2, { rank: 1 }),
    ...match(3, { account: own, secondAccount: source }),
    ...match(4),
    ...match(5, { account: source, secondAccount: own, rank: 1, room: "same-time", id: "badge-z" }),
    ...match(5, { account: "another", room: "same-time", id: "badge-zz" }),
    ...match(5, { account: own, rank: 2, room: "same-time", id: "badge-a" }),
  ]);
  expect(await badges(4)).toEqual([]);
  // 同じ時刻は時点の集計に含む。最後の局の増え分は id と本人の最小席で選ぶ。
  expect(await badges("same-time")).toEqual([{ kind: "wins", tier: 1, count: 3 }]);
});

test("本人と統合元の大会参加を、点の付いた最初の局で一度だけ数える", async () => {
  const account = "badge-tournament-self";
  const merged = "badge-tournament-merged";
  const tournaments = Array.from({ length: 7 }, (_, i) => `badge-tournament-${i + 1}`);
  const [first, second, third, fourth, fifth, finalized, otherGame] = tournaments;
  const points = [
    ["badge-1", merged, first],
    ["badge-1b", account, first],
    ["badge-3", account, second],
    ["badge-4", account, third],
    ["badge-5", account, fourth],
    ["badge-6", account, otherGame],
    ["badge-7", account, fifth],
  ] as const;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(account),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(merged, account),
    ...tournaments.map((id, i) =>
      env.DB.prepare(`
        INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings,
          finalized_at, created_at)
        VALUES (?, ?, ?, 'special', 0, 100, '{}', ?, 0)
      `).bind(
        id,
        i + 1,
        id === otherGame ? "four-reversi" : "four-shogi",
        id === finalized ? 1 : null,
      ),
    ),
    ...match(1, { account: merged, tournamentId: first!, cpu: true }),
    ...match(1, { account, tournamentId: first!, room: "round-two", id: "badge-1b" }),
    ...match(2, { account, tournamentId: finalized! }),
    ...match(3, { account, tournamentId: second! }),
    ...match(4, { account, tournamentId: third!, cpu: true }),
    ...match(5, { account, tournamentId: fourth! }),
    ...match(6, { account, tournamentId: otherGame!, game: "four-reversi" }),
    ...match(7, { account, tournamentId: fifth! }),
    ...points.map(([id, player, tournamentId]) =>
      env.DB.prepare(`
        INSERT INTO tournament_points (match_id, account_id, tournament_id, rank, units)
        VALUES (?, ?, ?, 2, 12)
      `).bind(id, player, tournamentId),
    ),
  ]);

  expect(await badges(1, account)).toEqual([{ kind: "tournaments", tier: 1, count: 1 }]);
  expect(await badges("round-two", account)).toEqual([]);
  expect(await badges(2, account)).toEqual([]);
  expect(await badges(4, account)).toEqual(games(1, 5));
  expect(await badges(6, account)).toEqual([{ kind: "tournaments", tier: 1, count: 1 }]);
  const earned = await badges(7, account);
  expect(earned).toEqual([{ kind: "tournaments", tier: 2, count: 5 }]);
  const mypage = await readMypage(env.DB, account);
  expect(badgeCounts("four-shogi", mypage).tournaments).toBe(earned[0]?.count);
});

test("API はゲストのセッションを受け付け、保存しないレスポンスを返す", async () => {
  const setHeaders = vi.fn<Parameters<typeof GET>[0]["setHeaders"]>();
  const event = { params: { roomId: "missing" }, locals: {}, setHeaders } as unknown as Parameters<
    typeof GET
  >[0];
  await expect(GET(event)).rejects.toMatchObject({ status: 401 });
  const response = await GET({
    ...event,
    locals: { session: { accountId: own } } as typeof event.locals,
  });
  expect(setHeaders).toHaveBeenCalledWith({ "Cache-Control": "no-store" });
  expect(await response.json()).toEqual({ badges: [] });
});

test("1,500 局の人でも、知らせで読む行は 2,000 行より少ない", async () => {
  for (let start = 1; start <= 1500; start += 100) {
    await env.DB.batch(
      Array.from({ length: 100 }, (_, index) => {
        const at = start + index;
        return match(at, { rank: at % 3 === 1 ? 1 : 2, knockouts: at % 3 === 2 ? 2 : 0 });
      }).flat(),
    );
  }
  const statement = Object.getPrototypeOf(env.DB.prepare("SELECT 1")) as D1PreparedStatement;
  const reads = vi.spyOn(statement, "all");
  try {
    // 数える文は上限の局数で止まる（ADR 0191 の決定 4）。マイページの戦績の文は同じデータで 36,000 行ほど読む。
    for (const [rank, knockouts] of [
      [2, 0],
      [1, 0],
      [2, 2],
    ] as const) {
      await env.DB.prepare(`
        UPDATE match_players SET rank = CASE seat WHEN 0 THEN ?1 ELSE 3 - ?1 END,
          knockouts = CASE seat WHEN 0 THEN ?2 ELSE 0 END
        WHERE match_id = 'badge-1500' AND seat IN (0, 1)
      `)
        .bind(rank, knockouts)
        .run();
      reads.mockClear();
      expect(await badges(1500)).toEqual([]);
      const results: D1Result[] = await Promise.all(reads.mock.results.map(({ value }) => value));
      expect(results).toHaveLength(2);
      expect(results.reduce((sum, { meta }) => sum + meta.rows_read, 0)).toBeLessThan(2_000);
    }
  } finally {
    reads.mockRestore();
  }
});
