import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { testProfile } from "../../../../../../test/profile";
import type { Account } from "#lib/auth.ts";
import AccountPage from "./+page.svelte";
import type { PageProps } from "./$types";

const guest = { state: "guest", id: "guest", profile: testProfile("guest") } satisfies Account;
const member = {
  state: "member",
  id: "member",
  profile: testProfile("member"),
  providers: ["google"],
} satisfies Account;

function show(account: Account, overrides: Partial<PageProps["data"]> = {}) {
  return render(AccountPage, {
    params: {},
    form: null,
    data: {
      account,
      availableProviders: ["google", "discord", "x"],
      suspension: null,
      premiumSummary: null,
      offered: false,
      portalAvailable: true,
      suspended: false,
      ...overrides,
    },
  });
}

test.each([{ state: "none" }, guest] satisfies Account[])(
  "$state にログインを案内し、ゲストだけ退会できる",
  async (account) => {
    const isGuest = account.state === "guest";
    const screen = await show(account, { offered: isGuest });
    await expect.element(screen.getByRole("heading", { name: "ログイン方法" })).toBeVisible();
    await expect
      .element(screen.getByText(isGuest ? "ゲストで遊んでいます" : "ログインしていません"))
      .toBeVisible();
    await expect.element(screen.getByText(/同じ記録で遊べます/)).toBeVisible();
    for (const [provider, name] of [
      ["google", "Google"],
      ["discord", "Discord"],
      ["x", "X"],
    ]) {
      const button = screen.getByRole("button", { name: `${name} でログイン` });
      await expect.element(button).toBeVisible();
      const form = button.element().closest("form")!;
      expect(form.method).toBe("post");
      expect(form.getAttribute("action")).toBe(`/api/auth/${provider}`);
      expect(new FormData(form).get("returnTo")).toBe("/settings/account");
    }
  },
);

test("本人なしでは引き継ぎと退会の案内を出さない", async () => {
  const screen = await show({ state: "none" });
  await expect
    .element(screen.getByText(/ゲストで遊んだ記録は引き継げます/))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByText("Premium は、ログインすると申し込めます。"))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("link", { name: "退会の手続きへ" }))
    .not.toBeInTheDocument();
});

test("ゲストに引き継ぎと退会を案内し、受付中なら Premium の案内を出す", async () => {
  const screen = await show(guest, { offered: true });
  await expect.element(screen.getByText(/ゲストで遊んだ記録は引き継げます/)).toBeVisible();
  await expect.element(screen.getByText("Premium は、ログインすると申し込めます。")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "退会の手続きへ" }))
    .toHaveAttribute("href", "/settings/account-deletion");
});

test("使えるログイン方法がなければ伝える", async () => {
  const screen = await show({ state: "none" }, { availableProviders: [] });
  await expect.element(screen.getByText("いまはログインできません。")).toBeVisible();
});

test("Google だけと 2 つのログイン方法を表示し、2 つのときだけ補足を出す", async () => {
  const screen = await show(member);
  const rows = screen.getByRole("list").getByRole("listitem");
  const hint = screen.getByText("どれでも同じアカウントにログインできます。");

  await expect.element(rows.nth(0).getByText("Google", { exact: true })).toBeVisible();
  await expect.element(rows.nth(0).getByText("つながっています")).toBeVisible();
  await expect.element(rows.nth(1).getByText("Discord", { exact: true })).toBeVisible();
  await expect.element(rows.nth(1).getByText("つながっていません")).toBeVisible();
  await expect.element(rows.nth(2).getByText("X", { exact: true })).toBeVisible();
  await expect.element(rows.nth(2).getByText("つながっていません")).toBeVisible();
  await expect.element(hint).not.toBeInTheDocument();
  await expect.element(screen.getByRole("heading", { name: "Premium" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("heading", { name: "ログアウトと退会" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "ログアウト" })).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "退会の手続きへ" }))
    .toHaveAttribute("href", "/settings/account-deletion");

  await screen.rerender({
    data: {
      account: { ...member, providers: ["x", "google"] },
      availableProviders: [],
      premiumSummary: null,
      suspension: null,
      offered: false,
      portalAvailable: true,
      suspended: false,
    },
  });
  await expect.element(rows.nth(2).getByText("X", { exact: true })).toBeVisible();
  await expect.element(rows.nth(2).getByText("つながっています")).toBeVisible();
  await expect.element(hint).toBeVisible();
});

test("Premium の受付だけなら案内し、契約があれば管理を表示する", async () => {
  const offer = await show(member, { offered: true });
  await expect.element(offer.getByRole("heading", { name: "Premium" })).toBeVisible();
  await expect.element(offer.getByText(/振り返りの道具を増やす/)).toBeVisible();
  await expect
    .element(offer.getByRole("link", { name: "くわしく" }))
    .toHaveAttribute("href", "/premium");
  offer.unmount();

  const active = await show(member, {
    offered: true,
    premiumSummary: {
      kind: "active",
      plan: "month",
      renewsAt: Date.UTC(2027, 0, 23),
      scheduledPlan: null,
      trialing: false,
    },
  });
  await expect.element(active.getByRole("heading", { name: "Premium" })).toBeVisible();
  await expect.element(active.getByRole("button", { name: "支払いと解約" })).toBeVisible();
  await expect.element(active.getByRole("link", { name: "くわしく" })).not.toBeInTheDocument();
});

test("ログアウトに失敗したときは行にエラーを表示する", async () => {
  const request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 500 }));
  try {
    const screen = await show(member);
    await screen.getByRole("button", { name: "ログアウト" }).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("ログアウトできませんでした。");
  } finally {
    request.mockRestore();
  }
});
