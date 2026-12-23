import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import { autoAvatar } from "#lib/profile/avatars.ts";
import Page from "./+page.svelte";

test("公開ページの戦績カードに撃破と完全優勝を表示する", async () => {
  const id = "00000000-0000-4000-8000-00000000009a";
  const screen = await render(Page, {
    params: { id },
    form: null,
    data: {
      account: { state: "none" },
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      player: {
        kind: "player",
        id,
        segment: id,
        name: "四つ葉",
        avatar: { kind: "preset", id: autoAvatar(id) },
        guest: true,
        handle: null,
      },
      mypage: {
        createdAt: null,
        total: 1,
        standings: [{ gameId: "four-shogi", mode: "singles", result: 1, count: 1 }],
        ratings: [],
        trends: [],
        tournamentWins: [],
        tournaments: [],
        knockouts: [{ gameId: "four-shogi", games: 1, knockouts: 3, perfect: 1 }],
        recent: { matches: [], before: null },
      },
      own: false,
      canonicalUrl: `https://example.com/users/${id}`,
      cover: null,
      now: 0,
    },
  });
  const stats = screen.getByRole("region", { name: "戦績" });
  await expect.element(stats.getByText("1局")).toBeVisible();
  await expect.element(stats.getByText("撃破 3・撃破率 3.000・完全優勝 1回")).toBeVisible();
});
