import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import MoveList from "./MoveList.svelte";

test("今の手だけに印を付け、行を押すとその手へ移動する", async () => {
  const go = vi.fn<(step: number) => void>();
  const screen = await render(MoveList, {
    moves: [
      { mark: "", text: "開始", move: false },
      { mark: "▲", markLabel: "先手", text: "7六歩", move: true },
    ],
    step: 1,
    go,
  });
  const first = screen.getByRole("button", { name: "0 開始" });
  const second = screen.getByRole("button", { name: "1 先手 7六歩" });
  await expect.element(second).toHaveAttribute("aria-current", "step");
  await expect.element(first).not.toHaveAttribute("aria-current");
  await first.click();
  expect(go).toHaveBeenCalledExactlyOnceWith(0);
  await screen.rerender({ step: 0 });
  await expect.element(first).toHaveAttribute("aria-current", "step");
  await expect.element(second).not.toHaveAttribute("aria-current");
});

test("手を選べないときは、行を押せない一覧にして最後の手に印を付ける", async () => {
  const screen = await render(MoveList, {
    moves: [
      { mark: "", text: "開始", move: false },
      { mark: "▲", markLabel: "先手", text: "7六歩", move: true },
    ],
    step: 1,
  });
  expect(screen.container.querySelectorAll("button")).toHaveLength(0);
  const rows = [...screen.container.querySelectorAll(".entry")];
  expect(rows.map((row) => row.getAttribute("aria-current"))).toEqual([null, "step"]);
  await expect.element(screen.getByText("▲7六歩")).toBeVisible();
});
