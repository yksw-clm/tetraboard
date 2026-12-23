import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面の寸法をトークン付きで確かめる。
import "@tetraboard/ui/tokens.css";
import GameMatchCard from "./GameMatchCard.svelte";
import type { GameMatch } from "./game-matches.ts";

test("四人の順位と閲覧者の席を出し、長い名前と引き分けも表示する", async () => {
  await page.viewport(375, 650);
  const name = "とても長い名前のプレイヤー".repeat(3);
  const match: GameMatch = {
    publicId: "record",
    endedAt: 0,
    kind: "rated",
    moves: 214,
    mode: "singles",
    players: [
      { seat: 2, kind: "human", name, accountId: "viewer", result: 1, viewer: true },
      { seat: 0, kind: "human", name: "二人目", accountId: "second", result: 2 },
      { seat: 3, kind: "cpu", name: "CPU（ふつう）", result: 3 },
      { seat: 1, kind: "human", name: "退会したプレイヤー", result: 4 },
    ],
  };
  const screen = await render(GameMatchCard, { match, now: 0 });
  await expect.element(screen.getByText("214手")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: /棋譜を開く/ }))
    .toHaveAttribute("href", "/matches/record");
  await expect.element(screen.getByRole("link", { name })).toHaveClass("viewer");
  await expect.element(screen.getByRole("link", { name })).toHaveAttribute("href", "/users/viewer");
  expect(
    screen
      .getByRole("listitem")
      .elements()
      .map((row) => row.textContent?.trim()),
  ).toEqual([
    expect.stringMatching(/^1位/),
    expect.stringMatching(/^2位/),
    expect.stringMatching(/^3位/),
    expect.stringMatching(/^4位/),
  ]);
  await screen.rerender({
    match: {
      ...match,
      kind: "human",
      moves: null,
      players: match.players.slice(0, 2).map((player) => ({ ...player, result: "draw" })),
    },
  });
  await expect.element(screen.getByText("引き分け", { exact: true })).toHaveLength(2);
});
