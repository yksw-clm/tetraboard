import type { Component } from "svelte";
import { render } from "svelte/server";
import { expect, test, vi } from "vitest";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import PracticePage from "./PracticePage.svelte";

vi.mock("$app/env", () => ({ browser: true }));
vi.mock("./PracticePage.svelte", () => ({ default: vi.fn<() => void>() }));

const pages = import.meta.glob<Component>("../../routes/games/*/practice/+page.svelte", {
  import: "default",
});
const loads = import.meta.glob("../../routes/games/*/practice/+page.server.ts");
const supportedGames = lobbyGames.filter((game) => game.canAddCpu);

test("練習できるゲームのページとサーバーの load がそろっている", () => {
  const paths = supportedGames.map(({ id }) => `../../routes/games/${id}/practice`);
  expect(Object.keys(pages).toSorted()).toEqual(
    paths.map((path) => `${path}/+page.svelte`).toSorted(),
  );
  expect(Object.keys(loads).toSorted()).toEqual(
    paths.map((path) => `${path}/+page.server.ts`).toSorted(),
  );
});

test.each(supportedGames)("$id の練習ページは同じゲームの CPU 付きの規則を渡す", async ({ id }) => {
  const page = await pages[`../../routes/games/${id}/practice/+page.svelte`]();
  await render(page);
  expect(PracticePage).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({
      rules: expect.objectContaining({
        id,
        cpu: expect.objectContaining({ choose: expect.any(Function) }),
      }),
    }),
  );
});
