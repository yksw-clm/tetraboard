import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import AccountPage from "../../routes/(app)/account/+page.svelte";
import LoginPage from "../../routes/(app)/login/+page.svelte";
import MergePage from "../../routes/(app)/login/merge/+page.svelte";
import SettingsPage from "../../routes/(app)/settings/+page.svelte";
import DeletionPage from "../../routes/(app)/settings/account-deletion/+page.svelte";

const params = {};
const data = { account: { state: "none" } as const, suspension: null, availableProviders: [] };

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
            recent: { matches: [], before: null },
          },
        },
      }),
  ],
  [
    "/login",
    () => render(LoginPage, { params, form: null, data: { ...data, error: null, returnTo: "/" } }),
  ],
  ["/login/merge", () => render(MergePage)],
  [
    "/settings",
    () =>
      render(SettingsPage, {
        params,
        data: {
          ...data,
          premiumSummary: null,
          appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
          premium: false,
          canSave: false,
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
