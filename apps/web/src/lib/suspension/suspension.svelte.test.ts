import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import SuspensionHarness from "./SuspensionHarness.svelte";
import { suspensionDayMs } from "./options";

vi.mock("$app/navigation", () => ({
  afterNavigate: vi.fn<typeof import("$app/navigation").afterNavigate>(),
  invalidateAll: vi.fn<() => Promise<void>>(),
}));

test("利用停止中だけ帯を出し、シートに理由、期限、残り日数を表示する", async () => {
  const screen = await render(SuspensionHarness, { suspension: null });
  await expect
    .element(screen.getByText("利用を止めています", { exact: true }))
    .not.toBeInTheDocument();

  await screen.rerender({
    suspension: { reason: "harassment", endsAt: Date.now() + 6.5 * suspensionDayMs },
  });
  await expect.element(screen.getByText("利用を止めています", { exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "くわしく" }).click();
  const sheet = screen.getByRole("dialog", { name: "いまは対局できません" });
  await expect.element(sheet.getByText("暴言・嫌がらせ")).toBeVisible();
  await expect.element(sheet.getByText("あと 7 日")).toBeVisible();
  await expect
    .element(sheet.getByRole("link", { name: "運営に伝える" }))
    .toHaveAttribute("href", "/feedback?kind=suspension");
  await sheet.getByRole("button", { name: "閉じる" }).click();

  await screen.rerender({ suspension: { reason: "spam", endsAt: null } });
  await screen.getByRole("button", { name: "くわしく" }).click();
  await expect.element(sheet.getByText("期限なし")).toBeVisible();
  await expect.element(sheet.getByText(/あと \d+ 日/)).not.toBeInTheDocument();
});
