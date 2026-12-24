import { isHttpError, isRedirect } from "@sveltejs/kit";
import { playerProfile } from "#lib/profile/players.ts";
import { env } from "cloudflare:workers";
import { fourShogi } from "@tetraboard/four-shogi";
import {
  thirdAttackKifu,
  thirdAttackMoves,
} from "../../../../../../packages/four-shogi/test/third-attack-moves.ts";
import { isAutomaticEvent as isFourShogiAutomaticEvent } from "../../games/four-shogi/presentation";
import { reversi } from "@tetraboard/reversi";
import { assert, expect, test, vi } from "vitest";
import { countD1Trips } from "../../../../test/d1-trips.ts";
import { GET as legacyGet } from "../../../routes/account/matches/[matchId]/+server";
import { load } from "../../../routes/matches/[matchId]/+page.server";
import { isAutomaticEvent } from "../../games/reversi/presentation";
import { replayPosition, replaySteps } from "../../replay/frames";

const id = "legacy-replay-uuid";
const publicId = "0123456789";
const member = "replay-member";
const merged = "replay-merged-member";
const source = "replay-guest";

function loadPage(matchId: string, accountId?: string, search = "") {
  const headers = new Headers();
  const data = load({
    params: { matchId },
    url: new URL(`https://tetraboard.test/matches/${matchId}${search}`),
    locals: { session: accountId === undefined ? null : { accountId } },
    setHeaders: (values) =>
      Object.entries(values).forEach(([key, value]) => headers.set(key, value)),
  } as Parameters<typeof load>[0]);
  return { data, headers };
}

function legacyPage(matchId: string, search = "") {
  return legacyGet({
    params: { matchId },
    url: new URL(`https://tetraboard.test/account/matches/${matchId}${search}`),
  } as Parameters<typeof legacyGet>[0]);
}

test("公開棋譜を読み、本人・統合元・観戦者の席を区別し、旧 URL を転送する", async () => {
  const settings = reversi.defaultSettings;
  const ctx = { now: 100, random: () => 0 };
  const initial = reversi.initialState(settings, 2);
  const started = reversi.setup(initial, ctx);
  let state = started.reduce(reversi.apply, initial);
  const decide = reversi.decide(state, 0, { type: "place", x: 3, y: 2 }, { ...ctx, now: 200 });
  assert(decide.ok);
  state = decide.events.reduce(reversi.apply, state);
  const ended = reversi.forfeit(state, 1, "resigned", { ...ctx, now: 300 });
  const events = [...started, ...decide.events, ...ended];
  const outcome = reversi.outcome(ended.reduce(reversi.apply, state));
  assert(outcome);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(merged),
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES ('spectator-premium', 0)"),
    env.DB.prepare(
      "INSERT INTO appearance_choices VALUES ('spectator-premium', 'shogi', 'dark', 0)",
    ),
    env.DB.prepare(
      "INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan, current_period_start, current_period_end, cancel_at_period_end, updated_at) VALUES ('sub_replay', 'spectator-premium', 'active', 'month', 0, ?, 1, 0)",
    ).bind(Date.now() + 60_000),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, merged),
    env.DB.prepare(`
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
      VALUES (?, ?, 'reversi', ?, ?, 2, 100, 300, ?)
    `).bind(
      id,
      publicId,
      reversi.rulesVersion,
      JSON.stringify(settings),
      JSON.stringify(outcome.detail),
    ),
    env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, account_id, rank)
      VALUES (?, ?, 'human', ?, ?)
    `).bind(id, 1, source, outcome.placements.find(({ seat }) => seat === 1)?.rank),
    env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, account_id, rank)
      VALUES (?, ?, 'human', ?, ?)
    `).bind(id, 0, member, outcome.placements.find(({ seat }) => seat === 0)?.rank),
    env.DB.prepare("INSERT INTO match_events VALUES (?, ?)").bind(id, JSON.stringify(events)),
  ]);

  // 棋譜と席とプロフィールを、D1 への 1 回の往復で読む（docs/performance.md）。
  const trips = countD1Trips();
  const page = loadPage(publicId, member);
  let record: Awaited<typeof page.data>;
  try {
    record = await page.data;
    expect(trips()).toBe(1);
  } finally {
    vi.restoreAllMocks();
  }
  expect(page.headers.get("X-Robots-Tag")).toBe("noindex");
  expect(page.headers.get("Cache-Control")).toBe("private, no-store");
  expect(record).toEqual({
    publicId,
    origin: "room",
    gameId: "reversi",
    rulesVersion: reversi.rulesVersion,
    settings,
    seatCount: 2,
    profiles: new Map([
      [member, playerProfile(member)],
      [merged, playerProfile(merged)],
    ]),
    players: [
      { kind: "human", playerId: member },
      // 統合したゲストの席は、統合先の内部 ID で返す（ADR 0029）。
      { kind: "human", playerId: merged },
    ],
    startedAt: 100,
    endedAt: 300,
    events,
    viewerSeat: 0,
    viewerPremium: false,
    rated: null,
    premium: false,
    canSave: true,
    appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
    advantageAccess: "hidden",
    placements: outcome.placements,
  });
  expect(await loadPage(publicId, merged).data).toMatchObject({ viewerSeat: 1 });
  expect(await loadPage(publicId, "spectator").data).toMatchObject({ viewerSeat: null });
  expect(await loadPage(publicId, "spectator-premium").data).toMatchObject({
    viewerSeat: null,
    viewerPremium: true,
    premium: true,
    canSave: true,
    appearance: { shogi: "dark", reversi: "standard", gomoku: "standard" },
    advantageAccess: "graph",
  });
  expect(await loadPage(publicId).data).toMatchObject({
    viewerSeat: null,
    viewerPremium: false,
    canSave: false,
  });

  const steps = replaySteps(reversi, isAutomaticEvent, record);
  const positions = steps?.map((step, index) => replayPosition(reversi, record, step, index));
  expect(positions?.map(({ serverTime }) => serverTime)).toEqual([100, 200, 300]);
  expect(positions?.map(({ snapshot }) => snapshot.status)).toEqual([
    "playing",
    "playing",
    "finished",
  ]);
  const detail = await env.DB.prepare("SELECT outcome_detail FROM matches WHERE id = ?")
    .bind(id)
    .first<string>("outcome_detail");
  const placements = await env.DB.prepare(
    "SELECT seat, rank FROM match_players WHERE match_id = ? ORDER BY seat",
  )
    .bind(id)
    .all();
  assert(detail);
  expect(positions?.at(-1)?.snapshot.outcome).toEqual({
    detail: JSON.parse(detail),
    placements: placements.results,
  });

  await expect(loadPage(id).data).rejects.toSatisfy(
    (e: unknown) => isRedirect(e) && e.status === 301 && e.location === `/matches/${publicId}`,
  );
  const response = await legacyPage(id);
  expect(response.status).toBe(301);
  expect(response.headers.get("Location")).toBe(`/matches/${publicId}`);
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex");

  // 旧版の掲示板が付けた局面の番号は、開く手として引き継ぐ。
  await expect(loadPage(id, undefined, "?position=2").data).rejects.toSatisfy(
    (e: unknown) => isRedirect(e) && e.location === `/matches/${publicId}?step=2`,
  );
  const withPosition = await legacyPage(id, "?position=1");
  expect(withPosition.headers.get("Location")).toBe(`/matches/${publicId}?step=1`);
  const broken = await legacyPage(id, "?position=x");
  expect(broken.headers.get("Location")).toBe(`/matches/${publicId}`);
});

test("公開 ID のない対局と存在しない ID は 404 にする", async () => {
  await env.DB.prepare(`
    INSERT INTO matches (id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
    VALUES ('replay-without-public-id', 'reversi', 1, '{}', 2, 0, 1, '{}')
  `).run();
  for (const matchId of ["replay-without-public-id", "missing-match", "9999999999"]) {
    await expect(loadPage(matchId).data).rejects.toSatisfy((e: unknown) => isHttpError(e, 404));
    await expect(legacyPage(matchId)).rejects.toSatisfy((e: unknown) => isHttpError(e, 404));
  }
});

test("ルームの局に旧版の終局があれば、棋譜を返さず保存した順位を返す", async () => {
  const key = "replay-invalid-legacy-ended";
  const events = [{ type: "legacyEnded", at: 1, reason: "no_humans" }];
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
      VALUES (?, '012345678a', 'reversi', 1, '{}', 1, 0, 1, '{}')
    `).bind(key),
    env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, cpu_level, rank)
      VALUES (?, 0, 'cpu', '{"legacy":"3"}', 1)
    `).bind(key),
    env.DB.prepare("INSERT INTO match_events VALUES (?, ?)").bind(key, JSON.stringify(events)),
  ]);
  await expect(loadPage("012345678a").data).resolves.toMatchObject({
    origin: "room",
    events: [],
    settings: null,
    players: [],
    placements: [{ seat: 0, rank: 1 }],
  });
  await env.DB.prepare("UPDATE matches SET origin = 'legacy' WHERE id = ?").bind(key).run();
  await expect(loadPage("012345678a").data).resolves.toMatchObject({
    origin: "legacy",
    events,
    players: [{ kind: "cpu", level: { legacy: "3" } }],
  });
});

test("対局を出どころなしで書くと room になり、知らない値は書けない", async () => {
  const matchId = "replay-origin-default";
  const insert = env.DB.prepare(`
    INSERT INTO matches (id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
    VALUES (?, 'reversi', 1, '{}', 2, 0, 1, '{}') RETURNING origin
  `);
  expect(await insert.bind(matchId).first("origin")).toBe("room");
  await expect(
    env.DB.prepare("UPDATE matches SET origin = 'other' WHERE id = ?").bind(matchId).run(),
  ).rejects.toThrow("CHECK constraint failed");
});

test("レート戦を開いていないゲームの棋譜には印だけ出す", async () => {
  const key = "replay-rated";
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail, rated)
      VALUES (?, '012345678b', 'reversi', 1, ?, 2, 0, 1, '{}', 1)
    `).bind(key, JSON.stringify(reversi.defaultSettings)),
    env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, account_id, cpu_level, rank)
      VALUES (?, 0, 'human', ?, NULL, 1), (?, 1, 'cpu', NULL, '{"rated":"r1"}', 2)
    `).bind(key, member, key),
    env.DB.prepare("INSERT INTO match_events VALUES (?, '[]')").bind(key),
  ]);
  await expect(loadPage("012345678b").data).resolves.toMatchObject({
    rated: { seats: null, excluded: false },
    players: [
      { kind: "human", playerId: member },
      { kind: "cpu", level: { rated: "r1" } },
    ],
  });
});

test("公開棋譜は統合前の席 ID でレートを引き、見る人によらず同じ値を返す", async () => {
  const key = "replay-rated-four";
  const ratedId = "012345678d";
  const deleted = "replay-deleted";
  const ratedTarget = "replay-rated-merged";
  const ratedSource = "replay-rated-source";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(ratedTarget),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(ratedSource, ratedTarget),
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(deleted),
    env.DB.prepare(`
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail, rated)
      VALUES (?, ?, 'four-shogi', ?, ?, 4, 0, 1, '{}', 1)
    `).bind(key, ratedId, fourShogi.rulesVersion, JSON.stringify(fourShogi.defaultSettings)),
    env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, account_id, cpu_level, rank)
      VALUES (?, 0, 'human', ?, NULL, 4), (?, 1, 'human', ?, NULL, 1),
        (?, 2, 'cpu', NULL, '{"rated":"four-shogi-rated-5-v1"}', 2),
        (?, 3, 'human', ?, NULL, 3)
    `).bind(key, ratedSource, key, deleted, key, key, member),
    env.DB.prepare(`
      INSERT INTO rating_changes
        (match_id, account_id, game_id, games, rating_before, rating_after, created_at)
      VALUES (?, ?, 'four-shogi', 6, 27.241, 26.961, 1),
        (?, ?, 'four-shogi', 3, 25, 25.41, 1)
    `).bind(key, ratedSource, key, deleted),
    env.DB.prepare("INSERT INTO match_events VALUES (?, '[]')").bind(key),
  ]);

  const trips = countD1Trips();
  const rated = {
    excluded: false,
    seats: [
      { kind: "change", before: 1612, after: 1598, games: 6 },
      { kind: "change", before: 1500, after: 1521, games: 3 },
      { kind: "cpu", rating: 1512 },
      null,
    ],
  };
  try {
    await expect(loadPage(ratedId, ratedTarget).data).resolves.toMatchObject({
      viewerSeat: 0,
      rated,
    });
    expect(trips()).toBe(1);
    await expect(loadPage(ratedId).data).resolves.toMatchObject({ viewerSeat: null, rated });
    expect(trips()).toBe(2);
  } finally {
    vi.restoreAllMocks();
  }
  await expect(loadPage(ratedId, "spectator").data).resolves.toMatchObject({ rated });

  for (const level of ['{"rated":"constructor"}', '{"legacy":"3"}', "1"]) {
    await env.DB.prepare("UPDATE match_players SET cpu_level = ? WHERE match_id = ? AND seat = 2")
      .bind(level, key)
      .run();
    await expect(loadPage(ratedId).data).resolves.toMatchObject({
      rated: { excluded: false, seats: [...rated.seats.slice(0, 2), null, null] },
    });
  }
  await env.DB.prepare("UPDATE matches SET rating_exclusion = 'cpu_fallback' WHERE id = ?")
    .bind(key)
    .run();
  await expect(loadPage(ratedId).data).resolves.toMatchObject({
    rated: { excluded: true, seats: [null, null, null, null] },
  });
  await env.DB.prepare("UPDATE matches SET origin = 'legacy' WHERE id = ?").bind(key).run();
  await expect(loadPage(ratedId).data).resolves.toMatchObject({
    rated: { excluded: false, seats: null },
  });
});

test("三人攻撃ありの公開棋譜は、その局でだけ指せる手を再生する", async () => {
  const key = "replay-third-attack";
  const thirdAttackPublicId = "012345678c";
  const { settings, events, state } = thirdAttackKifu();
  const outcome = fourShogi.outcome(state);
  assert(outcome);
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
      VALUES (?, ?, 'four-shogi', ?, ?, 4, 100, 100, ?)
    `).bind(
      key,
      thirdAttackPublicId,
      fourShogi.rulesVersion,
      JSON.stringify(settings),
      JSON.stringify(outcome.detail),
    ),
    ...outcome.placements.map(({ seat, rank }) =>
      env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, cpu_level, rank)
      VALUES (?, ?, 'cpu', '1', ?)
    `).bind(key, seat, rank),
    ),
    env.DB.prepare("INSERT INTO match_events VALUES (?, ?)").bind(key, JSON.stringify(events)),
  ]);

  const record = await loadPage(thirdAttackPublicId).data;
  expect(record.settings).toEqual(settings);
  const steps = replaySteps(fourShogi, isFourShogiAutomaticEvent, record);
  assert(steps);
  const index = thirdAttackMoves.length;
  const position = replayPosition(fourShogi, record, steps[index]!, index);
  expect(position.snapshot.game).toMatchObject({
    threePlayerAttackProhibited: false,
    moveNumber: index,
    lastMove: { action: thirdAttackMoves.at(-1) },
  });
  expect(
    replaySteps(fourShogi, isFourShogiAutomaticEvent, {
      ...record,
      settings: { ...settings, threePlayerAttackProhibited: true },
    }),
  ).toBeNull();
});
