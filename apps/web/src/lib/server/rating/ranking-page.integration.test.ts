import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { load } from "../../../routes/(app)/games/[gameId]/ranking/+page.server.ts";

vi.mock("@tetraboard/rating/public", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tetraboard/rating/public")>();
  const open = ["shogi", "four-shogi", "unknown"];
  return { ...actual, ratedOpenGames: open, isRatedOpen: (id: string) => open.includes(id) };
});

const accountId = "ranking-page-player";

function loadRanking(gameId: string, viewerId?: string) {
  const setHeaders = vi.fn<Parameters<typeof load>[0]["setHeaders"]>();
  const result = load({
    params: { gameId },
    locals: { session: viewerId ? { accountId: viewerId } : null },
    setHeaders: (headers) => setHeaders(headers),
  } as Parameters<typeof load>[0]);
  return { result, setHeaders };
}

test.each(["reversi", "unknown"])("%s のランキングは 404 を返す", async (gameId) => {
  await expect(loadRanking(gameId).result).rejects.toMatchObject({ status: 404 });
});

test("開いたゲームのランキングと切り替え先を返し、検索に出さない", async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
      accountId,
      accountId,
    ),
    env.DB.prepare("INSERT INTO ratings VALUES (?, 'shogi', 1776.6, NULL, 5, 0)").bind(accountId),
  ]);
  const { result, setHeaders } = loadRanking("shogi", accountId);
  const entry = { accountId, rank: 1, rating: 1777 };
  await expect(result).resolves.toMatchObject({
    game: { id: "shogi" },
    openGames: [{ id: "four-shogi" }, { id: "shogi" }],
    top: [entry],
    viewer: entry,
  });
  expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex" });
  await expect(loadRanking("shogi").result).resolves.toMatchObject({ top: [entry], viewer: null });
});
