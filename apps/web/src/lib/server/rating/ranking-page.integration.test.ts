import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { load } from "../../../routes/(app)/games/[gameId]/ranking/+page.server.ts";

vi.mock("@tetraboard/rating/public", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tetraboard/rating/public")>();
  const open = ["shogi", "four-shogi", "unknown"];
  return { ...actual, ratedOpenGames: open, isRatedOpen: (id: string) => open.includes(id) };
});

const accountId = "ranking-page-player";

function loadRanking(gameId: string, viewerId?: string, query = "") {
  const setHeaders = vi.fn<Parameters<typeof load>[0]["setHeaders"]>();
  const result = load({
    params: { gameId },
    url: new URL(`https://example.com/games/${gameId}/ranking${query}`),
    locals: { session: viewerId ? { accountId: viewerId } : null },
    setHeaders: (headers) => setHeaders(headers),
  } as Parameters<typeof load>[0]);
  return { result, setHeaders };
}

test("存在しないゲームのランキングは 404 を返す", async () => {
  await expect(loadRanking("unknown").result).rejects.toMatchObject({ status: 404 });
});

test("レート戦を開いていないゲームは回数のランキングを出す", async () => {
  await expect(
    loadRanking("gomoku", undefined, "?type=rating&period=invalid").result,
  ).resolves.toMatchObject({
    game: { id: "gomoku" },
    type: "wins",
    period: "month",
    top: [],
    viewer: null,
  });
});

test("レートを選ぶと従来の順位を返し、検索に出さない", async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
      accountId,
      accountId,
    ),
    env.DB.prepare("INSERT INTO ratings VALUES (?, 'shogi', 1776.6, NULL, 5, 0)").bind(accountId),
  ]);
  const { result, setHeaders } = loadRanking("shogi", accountId, "?type=rating");
  const entry = { accountId, rank: 1, rating: 1777 };
  await expect(result).resolves.toMatchObject({
    game: { id: "shogi" },
    type: "rating",
    top: [entry],
    viewer: entry,
  });
  expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex" });
  await expect(loadRanking("shogi", undefined, "?type=rating").result).resolves.toMatchObject({
    top: [entry],
    viewer: null,
  });
});
