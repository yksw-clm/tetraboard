import { isHttpError } from "@sveltejs/kit";
import { fourShogi } from "@tetraboard/four-shogi";
import { env } from "cloudflare:workers";
import { assert, expect, test, vi } from "vitest";
import { load as topicPage } from "../../../routes/(app)/board/[number]/+page.server";
import { load as listPage } from "../../../routes/(app)/board/+page.server";
import { readBoardPosition } from "./position";

test("番号の形が違う話題と、ない話題を 404 にする", async () => {
  for (const number of ["01", "-1", "9.1", "9007199254740992", "2147483647"]) {
    const setHeaders = vi.fn<Parameters<typeof topicPage>[0]["setHeaders"]>();
    await expect(
      topicPage({
        params: { number },
        locals: { session: null },
        setHeaders,
      } as unknown as Parameters<typeof topicPage>[0]),
    ).rejects.toSatisfy((reason: unknown) => isHttpError(reason, 404));
    expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex" });
  }
});

test("知らないゲームの札は絞り込まずに読む", async () => {
  const setHeaders = vi.fn<Parameters<typeof topicPage>[0]["setHeaders"]>();
  const list = await listPage({
    url: new URL("https://tetraboard.test/board?game=unknown"),
    locals: { session: null },
    setHeaders,
  } as unknown as Parameters<typeof listPage>[0]);
  expect(list.game).toBeNull();
  expect(Number.isFinite(list.now)).toBe(true);
  expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex, follow" });
});

test("四人将棋の棋譜を読み、範囲外の手を最後の局面に収める", async () => {
  const id = "board-four-shogi-test";
  const publicId = "0123456789";
  const settings = fourShogi.defaultSettings;
  const ctx = { now: 100, random: () => 0 };
  let state = fourShogi.initialState(settings, 4);
  const events = [...fourShogi.setup(state, ctx)];
  state = events.reduce(fourShogi.apply, state);
  for (const seat of [3, 2, 1]) {
    const turns = fourShogi.forfeit(state, seat, "left", { ...ctx, now: 400 - seat });
    assert(turns.length);
    events.push(...turns);
    state = turns.reduce(fourShogi.apply, state);
  }
  const outcome = fourShogi.outcome(state);
  assert(outcome);
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
      VALUES (?, ?, 'four-shogi', ?, ?, 4, 100, 399, ?)
    `).bind(
      id,
      publicId,
      fourShogi.rulesVersion,
      JSON.stringify(settings),
      JSON.stringify(outcome.detail),
    ),
    ...outcome.placements.map(({ seat, rank, team }) =>
      env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, cpu_level, rank, team)
      VALUES (?, ?, 'cpu', '1', ?, ?)
    `).bind(id, seat, rank, team ?? null),
    ),
    env.DB.prepare("INSERT INTO match_events VALUES (?, ?)").bind(id, JSON.stringify(events)),
  ]);

  const position = await readBoardPosition(env.DB, { publicId, step: 999 });
  expect(position?.step).toBe(3);
  expect(position?.board.kind).toBe("shogi");
  expect(position?.board.pieces).toContainEqual({ x: 0, y: 4, kind: "king", angle: 90 });
  expect(await readBoardPosition(env.DB, { publicId, step: 0 })).toMatchObject({ step: 0 });
});
