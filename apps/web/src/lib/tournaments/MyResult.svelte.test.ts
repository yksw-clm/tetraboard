import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import { playerProfile } from "#lib/profile/players.ts";
import MyResult from "./MyResult.svelte";

test("優勝したゲストにログインへのリンクを出す", async () => {
  const screen = await render(MyResult, {
    player: playerProfile("guest"),
    rank: 1,
    people: 26,
    units: 372,
    games: 9,
    guest: true,
  });
  await expect.element(screen.getByText("優勝", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByText("ログインすると、この優勝を記録に残せます。"))
    .toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "ログインする" }))
    .toHaveAttribute("href", "/login");
});

test("優勝以外のゲストは順位と人数が見える", async () => {
  const screen = await render(MyResult, {
    player: playerProfile("guest"),
    rank: 7,
    people: 26,
    units: 168,
    games: 5,
    guest: true,
  });
  await expect.element(screen.getByText("7位")).toBeVisible();
  await expect.element(screen.getByText("26人中")).toBeVisible();
  await expect.element(screen.getByRole("link")).not.toBeInTheDocument();
});
