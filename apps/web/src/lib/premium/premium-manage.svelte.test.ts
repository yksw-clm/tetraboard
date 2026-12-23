import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { Account } from "#lib/auth.ts";
import AccountSummary from "#lib/shell/AccountSummary.svelte";
import { testProfile } from "../../../test/profile";
import PremiumManage from "./PremiumManage.svelte";

const date = Date.UTC(2027, 0, 23);
const props = { offered: false, suspended: false, portalAvailable: true };
const account = {
  state: "member",
  id: "member",
  providers: ["google"],
  profile: testProfile("member", true),
} satisfies Account;

test("解約の予約中はポータルを開けるときだけ続ける手順を出す", async () => {
  await page.viewport(390, 664);
  const screen = await render(PremiumManage, {
    ...props,
    summary: { kind: "canceling", plan: "year", endsAt: date },
  });
  const steps = screen.getByText(
    "続けるときは、開いた Stripe の画面で「プランを再度有効にする」を押し、次の画面でもう一度「プランを再度有効にする」を押します。",
  );
  await expect.element(steps).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  await screen.rerender({ portalAvailable: false });
  await expect.element(steps).not.toBeInTheDocument();
});

test("契約ごとの案内とポータルのボタン、メニューの入口を表示する", async () => {
  const screen = await render(PremiumManage, {
    ...props,
    summary: {
      kind: "active",
      plan: "month",
      renewsAt: date,
      scheduledPlan: null,
      trialing: false,
    },
  });
  const button = (name: string) => screen.getByRole("button", { name, exact: true });
  await expect.element(screen.getByText("2027年1月23日")).toBeVisible();
  await expect.element(screen.getByText("480 円")).toBeVisible();
  await expect.element(button("支払いと解約")).toBeVisible();
  expect(button("支払いと解約").element().closest("form")?.getAttribute("method")).toBe("POST");
  expect(button("支払いと解約").element().closest("form")?.getAttribute("action")).toBe(
    "/settings/account?/portal",
  );

  await screen.rerender({
    ...props,
    summary: { kind: "canceling", plan: "year", endsAt: date },
    suspended: true,
  });
  await expect.element(screen.getByText(/かかりません（解約の予約があります）/)).toBeVisible();
  await expect.element(screen.getByText(/アカウントが止められている間も/)).toBeVisible();
  await expect.element(button("続ける")).toBeVisible();
  await expect.element(button("支払いと解約")).toBeVisible();

  await screen.rerender({
    ...props,
    summary: { kind: "past_due", plan: "year", fixBy: date },
    portalError: "rate_limited",
  });
  await expect.element(screen.getByText(/2027年1月23日 までにカードを確かめないと/)).toBeVisible();
  await expect.element(screen.getByText("4,800 円")).not.toBeInTheDocument();
  await expect.element(button("カードを確かめる")).toBeVisible();
  await expect.element(button("支払いと解約")).toBeVisible();
  await expect.element(screen.getByRole("alert")).toHaveTextContent("少し時間をおいてください。");

  await screen.rerender({
    ...props,
    summary: { kind: "unpaid", plan: "month" },
    portalError: "stripe_failed",
  });
  await expect
    .element(screen.getByText("支払いができていないため、特典が止まっています。"))
    .toBeVisible();
  await expect.element(button("カードを確かめる")).toBeVisible();
  await expect.element(button("支払いと解約")).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Stripe とつながりませんでした。時間をおいてもう一度試してください。");

  await screen.rerender({
    ...props,
    summary: { kind: "ended", endedAt: date },
    portalError: undefined,
  });
  const rejoin = screen.getByRole("link", { name: "もう一度申し込む" });
  await expect.element(screen.getByText("終わった日")).toBeVisible();
  await expect.element(button("領収書を見る")).toBeVisible();
  await expect.element(rejoin).not.toBeInTheDocument();
  await screen.rerender({ ...props, offered: true, summary: { kind: "ended", endedAt: date } });
  await expect.element(rejoin).toHaveAttribute("href", "/premium");
  await screen.rerender({ ...props, portalAvailable: false });
  await expect.element(button("領収書を見る")).not.toBeInTheDocument();
  await expect.element(screen.getByText(/いまは Stripe の画面を開けません/)).toBeVisible();

  for (const [scheduledPlan, message] of [
    ["month", "次の更新で月払いに変わります。"],
    ["unknown", "切り替えの予約があります。金額は「支払いと解約」で確かめられます。"],
  ] as const) {
    await screen.rerender({
      ...props,
      summary: { kind: "active", plan: "year", renewsAt: date, scheduledPlan, trialing: false },
    });
    await expect.element(screen.getByText(message)).toBeVisible();
    await expect.element(screen.getByText("次の金額")).not.toBeInTheDocument();
  }

  const menu = await render(AccountSummary, { account, premiumMenu: "offer" });
  const entry = menu.getByRole("link", { name: /Premium/ });
  await expect.element(entry).toHaveAccessibleName(/振り返りの道具を増やす/);
  await expect.element(entry).toHaveAttribute("href", "/premium");
  await menu.rerender({ account, premiumMenu: "member" });
  await expect.element(entry).toHaveAccessibleName(/入っています/);
  await expect.element(entry).toHaveAttribute("href", "/settings/account");
  await menu.rerender({ account, premiumMenu: "payment" });
  await expect.element(entry).toHaveAccessibleName(/支払いを確かめてください/);
  await expect.element(entry).toHaveAttribute("href", "/settings/account");
  await menu.rerender({ account, premiumMenu: undefined });
  await expect.element(entry).not.toBeInTheDocument();
});
