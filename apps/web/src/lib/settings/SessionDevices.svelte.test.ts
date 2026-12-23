import { PLAYING_DISCONNECT_MS } from "@tetraboard/realtime-api";
import { beforeEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import SessionDevices from "./SessionDevices.svelte";
import type { SessionDevice } from "./devices";

const { invalidateAll } = vi.hoisted(() => ({
  invalidateAll: vi.fn<typeof import("$app/navigation").invalidateAll>(async () => {}),
}));
vi.mock("$app/navigation", () => ({ invalidateAll }));
beforeEach(() => vi.clearAllMocks());

const now = Date.UTC(2026, 11, 22, 15, 30);
const current = {
  id: "current",
  device: "mac/safari",
  current: true,
  createdAt: now,
  lastUsedAt: now,
} satisfies SessionDevice;
const other = {
  id: "other",
  device: "iphone/safari",
  current: false,
  createdAt: Date.UTC(2025, 10, 1, 15),
  lastUsedAt: now - 3_600_000,
} satisfies SessionDevice;

test("今の端末にログアウトを出さず、ほかがないことを伝える", async () => {
  const screen = await render(SessionDevices, { now, devices: [current], deviceTotal: 1 });
  await expect.element(screen.getByText("このブラウザ・12月23日から")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /ログアウト/ })).not.toBeInTheDocument();
  await expect.element(screen.getByText("ほかの端末ではログインしていません。")).toBeVisible();
});

test("10 件を超えた分を知らせ、まとめてログアウトするときは対象の総数を出す", async () => {
  const devices = [
    current,
    ...Array.from({ length: 9 }, (_, index) => ({ ...other, id: String(index) })),
  ];
  const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ended: 12 }));
  try {
    const screen = await render(SessionDevices, { now, devices, deviceTotal: 13 });
    await expect.element(screen.getByText("ほか 3 つの端末でもログインしています。")).toBeVisible();
    expect(screen.getByRole("button", { name: "ログアウト", exact: true }).elements()).toHaveLength(
      9,
    );
    await screen.getByRole("button", { name: "ほかの端末をすべてログアウト" }).click();
    const sheet = screen.getByRole("dialog", { name: "ほかの端末からログアウトしますか" });
    await expect.element(sheet.getByRole("button", { name: "やめる" })).toHaveFocus();
    await expect
      .element(
        sheet.getByText(
          "ほかの 12 つの端末でログインが切れます。このブラウザはログインしたままです。",
        ),
      )
      .toBeVisible();
    await expect
      .element(
        sheet.getByText(
          `その端末で対局中なら、切断として扱われ、${PLAYING_DISCONNECT_MS / 1000} 秒で負けになります。`,
        ),
      )
      .toBeVisible();
    await sheet.getByRole("button", { name: "ログアウトする" }).click();
    await expect
      .element(screen.getByRole("status"))
      .toHaveTextContent("ほかの 12 つの端末からログアウトしました。");
    expect(request).toHaveBeenCalledExactlyOnceWith("/api/session/others", { method: "DELETE" });
    expect(invalidateAll).toHaveBeenCalledOnce();
  } finally {
    request.mockRestore();
  }
});

test.each([
  [200, "iPhone・Safari からログアウトしました。", "status", true],
  [404, "その端末はもうログインしていません。", "status", true],
  [401, "時間が切れたか、ログインの状態が変わりました。もう一度お試しください。", "alert", false],
  [403, "時間が切れたか、ログインの状態が変わりました。もう一度お試しください。", "alert", false],
  [500, "ログアウトできませんでした。もう一度お試しください。", "alert", false],
  [0, "ログアウトできませんでした。もう一度お試しください。", "alert", false],
] as const)("1 つの端末の応答が %s のときに結果を出す", async (code, message, role, refresh) => {
  const request = vi.spyOn(globalThis, "fetch");
  if (code) request.mockResolvedValue(Response.json({ ended: 1 }, { status: code }));
  else request.mockRejectedValue(new TypeError("offline"));
  try {
    const screen = await render(SessionDevices, { now, devices: [current, other], deviceTotal: 2 });
    await expect.element(screen.getByText("昨日に使用・2025年11月2日から")).toBeVisible();
    await screen.getByRole("button", { name: "ログアウト", exact: true }).click();
    const sheet = screen.getByRole("dialog", { name: "iPhone・Safari からログアウトしますか" });
    await expect
      .element(
        sheet.getByText("その端末ではログインが切れます。このブラウザはログインしたままです。"),
      )
      .toBeVisible();
    await sheet.getByRole("button", { name: "ログアウトする" }).click();
    await expect.element(screen.getByRole(role)).toHaveTextContent(message);
    expect(request).toHaveBeenCalledExactlyOnceWith("/api/session/others/other", {
      method: "DELETE",
    });
    expect(invalidateAll).toHaveBeenCalledTimes(Number(refresh));
  } finally {
    request.mockRestore();
  }
});
