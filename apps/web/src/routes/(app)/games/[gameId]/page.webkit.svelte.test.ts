import { page } from "vitest/browser";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import Page from "./+page.svelte";

test.each([375, 1024])("練習の下にルーム作成を並べる（幅 %i）", async (width) => {
  await page.viewport(width, 640);
  const screen = await render(Page, {
    data: {
      account: { state: "none" },
      game: lobbyGames[0],
      intro: { name: lobbyGames[0].name, lead: "", questions: [] },
      rooms: [],
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      ratedOpen: false,
      leader: null,
      ownRating: null,
      recent: { matches: [], before: null },
      now: 0,
    },
  });
  const practice = screen.getByRole("button", { name: "CPU と練習" });
  const create = screen.getByRole("button", { name: "ルームを作る" });
  await expect.element(practice).toBeVisible();
  await expect.element(create).toBeVisible();
  const first = practice.element().getBoundingClientRect();
  const second = create.element().getBoundingClientRect();
  const title = screen.getByRole("heading", { level: 1 }).element().getBoundingClientRect();
  expect(first.bottom).toBeLessThan(second.top);
  expect(first.left).toBe(second.left);
  expect(first.width).toBe(second.width);
  expect(
    width >= 1024 ? first.left - title.right : first.top - title.bottom,
  ).toBeGreaterThanOrEqual(0);
});
