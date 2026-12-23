import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import AccountPage from "../../routes/(app)/account/+page.svelte";
import LoginPage from "../../routes/(app)/login/+page.svelte";
import MergePage from "../../routes/(app)/login/merge/+page.svelte";
import SoundPage from "../../routes/(app)/settings/(tabs)/sound/+page.svelte";
import AppearancePage from "../../routes/(app)/settings/(tabs)/appearance/+page.svelte";
import NotificationsPage from "../../routes/(app)/settings/(tabs)/notifications/+page.svelte";
import SettingsAccountPage from "../../routes/(app)/settings/(tabs)/account/+page.svelte";
import DeletionPage from "../../routes/(app)/settings/account-deletion/+page.svelte";

const params = {};
const data = {
  account: { state: "none" } as const,
  suspension: null,
  bell: { unread: false },
  availableProviders: [],
};

test("本人なしの通知設定にはログインの案内を出す", async () => {
  const screen = await render(NotificationsPage, {
    params,
    form: null,
    data: {
      ...data,
      canSave: false,
      vapidPublicKey: null,
      member: false,
      settings: { announcements: true, tournaments: true, replies: true },
    },
  });
  await expect
    .element(screen.getByText("ログインするか、ゲストで遊び始めると選べます。"))
    .toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "ログイン" }))
    .toHaveAttribute("href", "/login?returnTo=%2Fsettings%2Fnotifications");
  const account = screen.getByRole("group", { name: "通知の種類" });
  await expect.element(account.getByRole("radio", { name: "オン" })).not.toBeInTheDocument();
  const device = screen.getByRole("group", { name: "ブラウザ通知（この端末）" });
  await expect.element(device.getByRole("group", { name: /ルームに人が来た/u })).toBeVisible();
});

test.each([
  [
    "/account",
    () =>
      render(AccountPage, {
        params,
        form: null,
        data: {
          ...data,
          now: 0,
          cover: null,
          coverUploads: "closed",
          premium: false,
          coverEntry: false,
          hasSelectedCover: false,
          avatarUploads: "closed",
          mypage: {
            createdAt: null,
            total: 0,
            standings: [],
            ratings: [],
            trends: [],
            tournamentWins: [],
            knockouts: [],
            tournaments: [],
            recent: { matches: [], before: null },
          },
        },
      }),
  ],
  [
    "/login",
    () =>
      render(LoginPage, {
        params,
        form: null,
        data: { ...data, error: null, provider: null, returnTo: "/" },
      }),
  ],
  [
    "/login/merge",
    () => render(MergePage, { params, form: null, data: { ...data, returnTo: "/" } }),
  ],
  ["/settings/sound", () => render(SoundPage)],
  [
    "/settings/appearance",
    () =>
      render(AppearancePage, {
        params,
        form: null,
        data: {
          ...data,
          appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
          premium: false,
          canSave: false,
        },
      }),
  ],
  [
    "/settings/account",
    () =>
      render(SettingsAccountPage, {
        params,
        data: {
          ...data,
          premiumSummary: null,
          devices: [],
          deviceTotal: 0,
          deviceNow: 0,
          portalAvailable: false,
          offered: false,
          suspended: false,
        },
        form: null,
      }),
  ],
  ["/settings/account-deletion", () => render(DeletionPage, { params, data })],
] as const)("%s の robots メタに noindex を出す", async (_path, renderPage) => {
  await renderPage();
  expect(document.head.querySelector("meta[name=robots]")?.getAttribute("content")).toBe("noindex");
  expect(document.head.querySelector("link[rel=canonical]")).toBeNull();
});
