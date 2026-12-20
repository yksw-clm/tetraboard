import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import ResultSheet from "./ResultSheet.svelte";
import type { Chair } from "./presentation";

const chairs: Chair[] = [
  { kind: "other", connected: true, name: "ゲスト1", host: true },
  { kind: "other", connected: true, name: "ゲスト2", host: false },
];

test.each([
  { ownSeat: 0, draw: false, heading: "勝ち", results: ["勝ち", "負け"] },
  { ownSeat: 1, draw: false, heading: "負け", results: ["勝ち", "負け"] },
  { ownSeat: 1, draw: true, heading: "引き分け", results: ["引き分け", "引き分け"] },
  { ownSeat: null, draw: false, heading: null, results: ["勝ち", "負け"] },
])(
  "2 人用の結果を表示する（ownSeat=$ownSeat, draw=$draw）",
  async ({ ownSeat, draw, heading, results }) => {
    const screen = await render(ResultSheet, {
      closed: false,
      keyboard: false,
      outcome: {
        detail: null,
        placements: [
          { seat: 0, rank: 1 },
          { seat: 1, rank: draw ? 1 : 2 },
        ],
      },
      reason: "対局が終わりました",
      draw,
      notes: new Map(draw ? [] : [[1, "投了"]]),
      chairs,
      ownSeat,
      close: vi.fn<() => void>(),
      home: vi.fn<() => void>(),
    });
    const dialog = screen.getByRole("dialog", { name: "対局終了" });
    await expect.element(dialog).toBeVisible();
    const content = dialog.element();
    expect(content.querySelector(".rank")?.textContent?.trim() ?? null).toBe(heading);
    expect(content.querySelector("li b")).toBeNull();
    expect(Array.from(content.querySelectorAll("li .result"), (cell) => cell.textContent)).toEqual(
      results,
    );
    expect(content.querySelector("li:nth-child(2) .note")?.textContent).toBe(
      draw ? undefined : "投了",
    );
  },
);

test("4 人用の個人戦では順位を表示する", async () => {
  const screen = await render(ResultSheet, {
    closed: false,
    keyboard: false,
    outcome: {
      detail: null,
      placements: [{ seat: 0, rank: 3 }],
    },
    reason: "対局が終わりました",
    draw: false,
    notes: new Map(),
    chairs: [...chairs, { kind: "empty" }, { kind: "empty" }],
    ownSeat: 0,
    close: vi.fn<() => void>(),
    home: vi.fn<() => void>(),
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog).toBeVisible();
  expect(dialog.element().querySelector(".rank")?.textContent?.replace(/\s/g, "")).toBe("3位");
});
