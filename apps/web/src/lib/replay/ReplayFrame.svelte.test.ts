import { premiumInfoPath } from "#lib/premium/paths.ts";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import ReplayFrame from "./ReplayFrame.svelte";
import { replayLayout } from "./test-fixtures";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

test("手の一覧をキーボードで開き、選択や帯の操作では閉じず、Esc と帯の外を押すと閉じる", async () => {
  await page.viewport(375, 548);
  const { view, snapshot } = replayLayout(2);
  const go = vi.fn<(step: number) => void>();
  const moves = [
    { mark: "", text: "開始", move: false },
    ...Array.from({ length: 20 }, () => ({ mark: "黒", text: "D3", move: true })),
  ];
  const screen = await render(ReplayFrame, {
    publicId: "0123456789",
    endedAt: 0,
    view,
    position: { snapshot, serverTime: 0 },
    step: 10,
    last: 20,
    go,
    moves,
  });
  const toggle = screen.getByRole("button", { name: "手の一覧（10 / 20 手）" });
  const popup = screen.getByRole("region", { name: "手の一覧" });

  (toggle.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  const current = popup.getByRole("button", { name: "10 黒D3", exact: true });
  await expect.element(current).toHaveFocus();
  const frame = popup.element().getBoundingClientRect();
  const row = current.element().getBoundingClientRect();
  expect(Math.abs((row.top + row.bottom - frame.top - frame.bottom) / 2)).toBeLessThan(2);
  await userEvent.keyboard("{ArrowLeft}");
  expect(go).toHaveBeenLastCalledWith(9);

  await popup.getByRole("button", { name: "11 黒D3", exact: true }).click();
  expect(go).toHaveBeenLastCalledWith(11);
  await expect.element(popup).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(toggle).toHaveFocus();

  await toggle.click();
  await expect.element(popup).toBeVisible();
  await screen.getByRole("button", { name: "1 手戻る" }).click();
  expect(go).toHaveBeenLastCalledWith(9);
  await expect.element(popup).toBeVisible();

  await userEvent.click(screen.container.querySelector(".board")!, { position: { x: 4, y: 4 } });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
});

test("スマホでは形勢と手の一覧を切り替え、Esc で閉じる", async () => {
  await page.viewport(390, 664);
  const { view, snapshot } = replayLayout(2);
  const screen = await render(ReplayFrame, {
    publicId: "0123456789",
    endedAt: 0,
    view,
    position: { snapshot, serverTime: 0 },
    step: 0,
    last: 0,
    go: vi.fn<(step: number) => void>(),
    moves: [{ mark: "", text: "開始", move: false }],
    advantage: { access: "entry", steps: [] },
  });
  const list = screen.getByRole("button", { name: /^手の一覧/ });
  const toggle = screen.getByRole("button", { name: "形勢", exact: true });
  await list.click();
  await toggle.click();
  await expect.element(list).toHaveAttribute("aria-expanded", "false");
  const popup = screen.getByRole("region", { name: "形勢" });
  await expect.element(popup.getByText("形勢のグラフは Premium で見られます。")).toBeVisible();
  await expect
    .element(popup.getByRole("link", { name: "Premium について" }))
    .toHaveAttribute("href", premiumInfoPath);
  await list.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  (toggle.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(popup.getByRole("link", { name: "Premium について" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(toggle).toHaveFocus();

  await screen.rerender({ advantage: { access: "graph", steps: [] } });
  await userEvent.keyboard("{Enter}");
  await expect.element(popup).toHaveFocus();
});
