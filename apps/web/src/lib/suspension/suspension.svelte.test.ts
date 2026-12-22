import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { invalidateAll } from "$app/navigation";
import { suspensionUntil } from "./presentation";
import SuspensionHarness from "./SuspensionHarness.svelte";
import { suspensionDayMs } from "./options";

vi.mock("$app/navigation", () => ({
  afterNavigate: vi.fn<typeof import("$app/navigation").afterNavigate>(),
  invalidateAll: vi.fn<() => Promise<void>>(async () => {}),
}));

afterEach(() => vi.clearAllMocks());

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
  await expect
    .element(sheet.getByText("まちがいだと思うときは、運営に伝えてください。"))
    .toBeVisible();
  await expect.element(sheet.getByText(/あと \d+ 日/)).not.toBeInTheDocument();
});

test("期限を日本時間の曜日つきで表示する", () => {
  expect(suspensionUntil(Date.UTC(2026, 11, 29, 15))).toBe("12月30日（水）00:00 まで");
});

test("利用停止の応答を受けたら帯と理由・期限のシートを出す", async () => {
  const attempt = vi.fn<() => Promise<Response>>(async () =>
    Response.json({ error: { code: "account_suspended" } }, { status: 403 }),
  );
  const screen = await render(SuspensionHarness, { suspension: null, attempt });
  const endsAt = Date.now() - suspensionDayMs;
  vi.mocked(invalidateAll).mockImplementationOnce(async () => {
    await screen.rerender({ suspension: { reason: "spam", endsAt } });
  });
  await screen.getByRole("button", { name: "席に着く" }).click();
  const sheet = screen.getByRole("dialog");
  await expect.element(sheet.getByText("宣伝・スパム")).toBeVisible();
  await expect.element(sheet.getByText("あと 0 日")).toBeVisible();
  expect(sheet.element().textContent).toContain(suspensionUntil(endsAt));
  await expect.element(screen.getByText("利用を止めています", { exact: true })).toBeVisible();
});

test("最新の状態で期限が終わっていれば操作を送る", async () => {
  const attempt = vi.fn<() => Promise<Response>>(async () => new Response(null, { status: 204 }));
  const screen = await render(SuspensionHarness, {
    suspension: { reason: "spam", endsAt: Date.now() + suspensionDayMs },
    attempt,
  });
  vi.mocked(invalidateAll).mockImplementationOnce(async () => {
    await screen.rerender({ suspension: null });
  });
  await screen.getByRole("button", { name: "席に着く" }).click();
  await vi.waitFor(() => expect(attempt).toHaveBeenCalledOnce());
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
});
