import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import Board from "./Board.svelte";

test("手番外も「盤」のまとまりから押せないマスを読める", async () => {
  const screen = await render(Board, { label: ({ x, y }) => `${x + 1}筋 ${y + 1}段` });
  const board = screen.getByRole("group", { name: "盤" });
  await expect.element(board.getByRole("button")).toHaveLength(81);
  const square = board.getByRole("button", { name: "2筋 3段", exact: true });
  await expect.element(square).toBeDisabled();
  expect(
    board.element().querySelectorAll('button[aria-disabled="true"][tabindex="-1"]'),
  ).toHaveLength(81);
});
