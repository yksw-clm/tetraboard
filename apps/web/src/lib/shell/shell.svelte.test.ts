import { testProfile } from "../../../test/profile.ts";
import { page, userEvent } from "vitest/browser";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import type { Account } from "#lib/auth.ts";
import AccountSummary from "./AccountSummary.svelte";
import AppHeader from "./AppHeader.svelte";
import LoginForm from "./LoginForm.svelte";
import MergeForm from "./MergeForm.svelte";

const none = { state: "none" } satisfies Account;
const guest = { state: "guest", id: "guest", profile: testProfile("guest") } satisfies Account;
const member = {
  state: "member",
  id: "member",
  profile: testProfile("member", true),
  providers: ["google"],
} satisfies Account;

afterEach(() => {
  vi.unstubAllGlobals();
});

test("本人の欄に本人なし、ゲスト、メンバーの案内が出る", async () => {
  const screen = await render(AccountSummary, { account: none as Account });
  await expect
    .element(screen.getByText("ログインすると、ほかの端末でも記録を続けられます。"))
    .toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "ログイン" }))
    .toHaveAttribute("href", "/login");

  await expect
    .element(screen.getByRole("link", { name: "設定" }))
    .toHaveAttribute("href", "/settings");

  const mypage = screen.getByRole("link", { name: "マイページ" });
  await expect.element(mypage).not.toBeInTheDocument();

  await screen.rerender({ account: guest });
  await expect.element(mypage).toHaveAttribute("href", "/account");
  await expect.element(screen.getByText("ゲストuest", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("ゲストで遊んでいます")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "ログインして記録を残す" }))
    .toHaveAttribute("href", "/login");

  await screen.rerender({ account: member });
  await expect.element(mypage).toHaveAttribute("href", "/account");
  await expect.element(screen.getByText("プレイヤーmber")).toBeVisible();
  await expect.element(screen.getByText(/でログイン中/)).not.toBeInTheDocument();
  await expect.element(screen.getByRole("link", { name: /ログイン/ })).not.toBeInTheDocument();
});

test("ヘッダーにマーク画像付きの TetraBoard ホームリンクが出る", async () => {
  const screen = await render(AppHeader, { account: none, pathname: "/" });
  const logo = screen.getByRole("link", { name: "TetraBoard", exact: true });
  await expect.element(logo).toHaveAttribute("href", "/");
  const mark = logo.getByRole("presentation");
  await expect.element(mark).toBeVisible();
  await expect.poll(() => (mark.element() as HTMLImageElement).naturalWidth).toBeGreaterThan(0);
});

test.each([390, 1024])("%i px のベルを開くと一覧の時刻を既読にする", async (width) => {
  await page.viewport(width, 700);
  const fetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(async (path) => {
    if (path === "/api/notifications/seen") {
      return new Response(null, { status: 204 });
    }
    return Response.json({
      items: [
        {
          id: "news",
          announcementId: "news",
          kind: "announcement",
          title: "新しいお知らせ",
          unread: true,
          createdAt: 123,
        },
      ],
      through: 123,
    });
  });
  vi.stubGlobal("fetch", fetch);
  const screen = await render(AppHeader, {
    account: member,
    pathname: "/",
    bell: { unread: true },
  });
  const unread = screen.getByRole("button", { name: "通知（未読あり）", exact: true });
  await unread.click();
  const overlay = page.getByRole(width < 1024 ? "dialog" : "group", { name: "通知", exact: true });
  await expect
    .element(overlay.getByRole("link", { name: /新しいお知らせ/ }))
    .toHaveAttribute("href", "/updates/news");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0]?.[0]).toBe("/api/notifications");
  expect(fetch.mock.calls[1]).toEqual([
    "/api/notifications/seen",
    expect.objectContaining({ method: "POST", body: '{"through":123}' }),
  ]);
  await userEvent.keyboard("{Escape}");
  await expect.element(overlay).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "通知", exact: true }))
    .toHaveAttribute("aria-expanded", "false");
});

test("PC ではヘッダーのナビを強調し、アカウントメニューは Esc と外側で閉じる", async () => {
  await page.viewport(1024, 700);
  const screen = await render(AppHeader, { account: member, pathname: "/" });
  const lobby = screen.getByRole("link", { name: "ロビー" });
  await expect.element(lobby).toHaveAttribute("aria-current", "page");
  const nav = screen.getByRole("navigation", { name: "メインナビゲーション" });
  const updates = nav.getByRole("link", { name: "お知らせ" });
  await expect.element(updates).not.toHaveAttribute("aria-current");
  await expect
    .element(nav.getByRole("link", { name: "フィードバック" }))
    .not.toHaveAttribute("aria-current");
  await expect
    .element(nav.getByRole("link", { name: "フィードバック" }))
    .toHaveAttribute("href", "/feedback");
  await expect.element(nav.getByRole("link", { name: "掲示板" })).toHaveAttribute("href", "/board");
  await expect.element(nav.getByRole("link", { name: "マイページ" })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "ナビゲーションを開く" }))
    .not.toBeInTheDocument();
  const account = screen.getByRole("button", { name: "アカウント" });
  await expect.element(account).toHaveAttribute("aria-expanded", "false");
  await account.click();
  await expect.element(account).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText(/でログイン中/)).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("link", { name: "マイページ" }))
    .toHaveAttribute("href", "/account");
  await expect
    .element(screen.getByRole("link", { name: "設定" }))
    .toHaveAttribute("href", "/settings");
  await expect.element(nav.getByRole("link", { name: "設定" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "ログアウト" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  expect(document.activeElement).toBe(account.element());
  await expect.element(account).toHaveAttribute("aria-expanded", "false");
  await account.click();
  await userEvent.click(screen.getByRole("banner").element(), { position: { x: 700, y: 30 } });
  await expect.element(account).toHaveAttribute("aria-expanded", "false");

  await screen.rerender({ pathname: "/feedback" });
  await expect
    .element(nav.getByRole("link", { name: "フィードバック" }))
    .toHaveAttribute("aria-current", "page");
  await expect.element(lobby).not.toHaveAttribute("aria-current");
  await screen.rerender({ pathname: "/updates/abc" });
  await expect.element(updates).toHaveAttribute("aria-current", "page");
  await expect.element(lobby).not.toHaveAttribute("aria-current");
});

test.each([390, 1024])(
  "%i px で、大会を開いているときだけロビーの次に「大会」を出す",
  async (width) => {
    await page.viewport(width, 700);
    const screen = await render(AppHeader, { account: guest, pathname: "/tournaments/87" });
    if (width < 1024) await screen.getByRole("button", { name: "ナビゲーションを開く" }).click();
    const nav = page.getByRole("navigation", { name: "メインナビゲーション" });
    await expect.element(nav.getByRole("link", { name: "ロビー" })).toBeVisible();
    await expect.element(nav.getByRole("link", { name: "大会" })).not.toBeInTheDocument();
    if (width < 1024) await page.getByRole("button", { name: "閉じる" }).click();

    await screen.rerender({ tournaments: true });
    if (width < 1024) await screen.getByRole("button", { name: "ナビゲーションを開く" }).click();
    const tournaments = nav.getByRole("link", { name: "大会" });
    await expect.element(tournaments).toHaveAttribute("href", "/tournaments");
    await expect.element(tournaments).toHaveAttribute("aria-current", "page");
    expect(
      nav
        .getByRole("link")
        .elements()
        .map((link) => link.textContent?.trim()),
    ).toEqual(["ロビー", "大会", "お知らせ", "掲示板", "フィードバック"]);
  },
);

test.each([
  [375, 548],
  [390, 664],
])("%i×%i でドロワーとゲストのログインの入口が収まる", async (width, height) => {
  await page.viewport(width!, height!);
  const screen = await render(AppHeader, { account: guest, pathname: "/" });
  const trigger = screen.getByRole("button", { name: "ナビゲーションを開く" });
  await expect.element(screen.getByRole("link", { name: "ロビー" })).not.toBeInTheDocument();
  await trigger.click();
  const drawer = page.getByRole("dialog", { name: "ナビゲーション" });
  await expect
    .element(drawer.getByRole("link", { name: "掲示板" }))
    .toHaveAttribute("href", "/board");
  await expect
    .element(drawer.getByRole("link", { name: "ロビー" }))
    .toHaveAttribute("aria-current", "page");
  await expect
    .element(drawer.getByRole("link", { name: "マイページ" }))
    .toHaveAttribute("href", "/account");
  await expect
    .element(drawer.getByRole("link", { name: "設定" }))
    .toHaveAttribute("href", "/settings");
  await expect.element(drawer.getByRole("link", { name: "ログインして記録を残す" })).toBeVisible();
  expect(drawer.element().getBoundingClientRect().right).toBeLessThanOrEqual(width!);
  await drawer.getByRole("button", { name: "閉じる" }).click();
  await expect.element(drawer).not.toBeInTheDocument();

  await screen.getByRole("button", { name: "アカウント" }).click();
  await expect
    .element(screen.getByRole("link", { name: "マイページ" }))
    .toHaveAttribute("href", "/account");
  const link = screen.getByRole("link", { name: "ログインして記録を残す" });
  await expect.element(link).toBeVisible();
  expect(link.element().getBoundingClientRect().right).toBeLessThanOrEqual(width!);
});

test.each([
  ["cancelled", "ログインをキャンセルしました。"],
  ["expired", "ログインの途中で時間が切れました。もう一度お試しください。"],
  ["rate_limited", "短い間にログインが続きました。1 分ほど待ってからお試しください。"],
  ["failed", "ログインを完了できませんでした。もう一度お試しください。"],
  ["signed_in", "ほかのアカウントでログインしています。ログアウトしてからお試しください。"],
  ["unknown", "ログインを完了できませんでした。もう一度お試しください。"],
])("ログイン画面で %s の案内を出し、使える手段のフォームを出す", async (error, message) => {
  const screen = await render(LoginForm, {
    providers: ["google"],
    error,
    returnTo: "/?from=lobby",
  });
  await expect.element(screen.getByRole("alert")).toHaveTextContent(message!);
  const button = screen.getByRole("button", { name: "Google でログイン" }).element();
  const form = button.closest("form")!;
  expect(form.getAttribute("action")).toBe("/api/auth/google");
  expect(form.method).toBe("post");
  expect(new FormData(form).get("returnTo")).toBe("/?from=lobby");
  await expect
    .element(screen.getByRole("button", { name: "X でログイン" }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "Discord でログイン" }))
    .not.toBeInTheDocument();
});

test("ログイン画面に Google、X、Discord の順でロゴ付きのボタンを出す", async () => {
  const screen = await render(LoginForm, {
    providers: ["google", "x", "discord"],
    error: null,
    returnTo: "/",
  });
  const buttons = screen.getByRole("button", { name: /でログイン$/ });
  await expect.element(buttons).toHaveLength(3);
  expect(buttons.elements().map((button) => button.textContent?.trim())).toEqual([
    "Google でログイン",
    "X でログイン",
    "Discord でログイン",
  ]);
  for (const button of buttons.elements()) {
    expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  }
});

test("使える手段がないログイン画面には案内を出す", async () => {
  const screen = await render(LoginForm, { providers: [], error: null, returnTo: "/" });
  await expect.element(screen.getByText("いまはログインできません。")).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Google でログイン" }))
    .not.toBeInTheDocument();
});

test.each([
  ["引き継ぐ", "POST"],
  ["引き継がない", "DELETE"],
])("統合の確認で「%s」を送信し、失敗を表示する", async (label, method) => {
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 409 }));
  vi.stubGlobal("fetch", send);
  const screen = await render(MergeForm);
  await expect
    .element(screen.getByRole("heading"))
    .toHaveTextContent("ゲストの記録を引き継ぎますか");
  await screen.getByRole("button", { name: label, exact: true }).click();
  expect(send).toHaveBeenCalledWith("/api/account/merge", { method });
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("引き継げませんでした。もう一度お試しください。");
});
