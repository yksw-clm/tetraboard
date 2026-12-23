import { invalidateAll } from "$app/navigation";
import { PLAYING_DISCONNECT_MS } from "@tetraboard/realtime-api";
import { page, userEvent } from "vitest/browser";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import type { Account } from "#lib/auth.ts";
import { onSessionEnded } from "#lib/session-signal.ts";
import { testProfile } from "../../../test/profile.ts";
import AppHeader from "./AppHeader.svelte";

vi.mock("$app/navigation", () => ({
  afterNavigate: vi.fn<() => void>(),
  onNavigate: vi.fn<() => void>(),
  invalidateAll: vi.fn<() => Promise<void>>(async () => {}),
}));

const member = {
  state: "member",
  id: "member",
  profile: testProfile("member", true),
  providers: ["google"],
} satisfies Account;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function openLogout(width: number, entry: string) {
  await page.viewport(width, 700);
  const screen = await render(AppHeader, { account: member, pathname: "/" });
  const trigger = screen.getByRole("button", { name: entry });
  (trigger.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const logout = screen.getByRole("button", { name: "ログアウト", exact: true });
  await expect.element(logout).toBeVisible();
  return { trigger, logout };
}

const entries = [
  [1024, "アカウント"],
  [375, "ナビゲーションを開く"],
] as const;

test.each(entries)("%i px の %s からログアウトを確かめる", async (width, entry) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, options) =>
    options?.body
      ? Response.json({ error: { code: "playing" } }, { status: 409 })
      : new Response(null, { status: 204 }),
  );
  vi.stubGlobal("fetch", fetch);
  const ended = vi.fn<() => void>();
  const unsubscribe = onSessionEnded(ended);

  try {
    const { trigger, logout } = await openLogout(width, entry);
    const sheet = page.getByRole("dialog", { name: "ログアウトの確認" });
    const cancel = sheet.getByRole("button", { name: "やめる" });
    await logout.click();
    await expect
      .element(
        sheet.getByText(
          `対局中のルームがあります。ログアウトすると切断として扱われ、${PLAYING_DISCONNECT_MS / 1000} 秒で負けになります`,
        ),
      )
      .toBeVisible();
    await expect.element(cancel).toHaveFocus();
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ check: true }));
    await cancel.click();
    await expect.element(sheet).not.toBeInTheDocument();
    await expect.element(logout).toHaveFocus();
    expect(fetch).toHaveBeenCalledOnce();
    expect(ended).not.toHaveBeenCalled();

    await logout.click();
    await expect.element(cancel).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(sheet).not.toBeInTheDocument();
    await expect.element(logout).toHaveFocus();

    await logout.click();
    await sheet.getByRole("button", { name: "ログアウトする" }).click();
    await expect.element(logout).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(fetch).toHaveBeenLastCalledWith("/api/session/logout", { method: "POST" });
    expect(ended).toHaveBeenCalledOnce();
    expect(invalidateAll).toHaveBeenCalledOnce();
  } finally {
    unsubscribe();
  }
});

test.each(entries)("%i px の %s で確認が遅いときはそのままログアウトする", async (width, entry) => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async (_url, options) => {
      const signal = options?.signal;
      const response = new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
      return response;
    })
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  const { logout } = await openLogout(width, entry);
  const expire = Promise.withResolvers<() => void>();
  const setTimer = window.setTimeout.bind(window);
  vi.stubGlobal("setTimeout", (callback: TimerHandler, delay?: number, ...args: unknown[]) => {
    if (delay === 2500 && typeof callback === "function") {
      expire.resolve(() => callback(...args));
      return 0;
    }
    return setTimer(callback, delay, ...args);
  });
  await logout.click();
  (await expire.promise)();
  await expect.element(logout).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("dialog", { name: "ログアウトの確認" }))
    .not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith("/api/session/logout", { method: "POST" });
});
