import { env, withEnv } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { countD1Trips } from "../../../../test/d1-trips";
import { load } from "../../../routes/(app)/+layout.server";
import { getAccount, getAccountWithPremium } from "./account";
import type { Session } from "./session";

vi.mock("#lib/premium/perks.ts", async (importOriginal) => {
  const { premiumPerks } = await importOriginal<typeof import("#lib/premium/perks.ts")>();
  return { premiumPerks: premiumPerks.map((perk, index) => ({ ...perk, ready: index === 0 })) };
});

const accountId = "premium-menu-account";
const member: Session = { accountId, tokenHash: "test-session", suspension: null };

function layout(open: boolean, session: Session | null = member) {
  return withEnv(
    {
      ...env,
      DEPLOY_ENV: undefined,
      PREMIUM_CHECKOUT: open ? "open" : "closed",
      STRIPE_SECRET_KEY: "sk_test_fake",
      STRIPE_WEBHOOK_SECRET: "whsec_fake",
      STRIPE_PRICE_MONTH: "price_month",
      STRIPE_PRICE_YEAR: "price_year",
    },
    () =>
      load({
        locals: { session },
        cookies: { get: () => undefined, set: () => {} },
        setHeaders: () => {},
      } as never),
  ) as ReturnType<typeof load>;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
});

test("アカウントとメニューの状態を同じ D1 の往復で読み、従来の Account には列を足さない", async () => {
  const trips = countD1Trips();
  const menu = async (open: boolean, session: Session | null = member) => {
    const before = trips();
    const data = await layout(open, session);
    // 本人ありの共通レイアウトは、アカウントと並べてベルを 1 往復で読む。
    expect(trips() - before).toBe(session ? 2 : 0);
    return data.premiumMenu;
  };
  expect(await menu(true, null)).toBeUndefined();
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId).run();
  expect(await menu(true)).toBeUndefined();

  await env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)")
    .bind(accountId, accountId)
    .run();
  expect(await menu(false)).toBeUndefined();
  expect(await menu(true)).toBe("offer");
  const before = trips();
  const account = await getAccount(env.DB, member);
  expect(trips() - before).toBe(1);
  expect(account).toEqual({
    state: "member",
    id: accountId,
    providers: ["google"],
    profile: expect.any(Object),
  });

  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan, current_period_start, current_period_end, cancel_at_period_end, updated_at) VALUES ('sub_menu', ?, 'active', 'month', ?, ?, 0, 0)",
  )
    .bind(accountId, now, now + 60_000)
    .run();
  expect(await menu(false)).toBe("member");
  expect((await getAccountWithPremium(env.DB, member, now)).account).toEqual({
    ...account,
    premium: true,
  });
  expect(
    (await getAccountWithPremium(env.DB, member, now + 8 * 24 * 60 * 60 * 1000)).account,
  ).toEqual(account);
  for (const status of ["past_due", "unpaid", "paused"]) {
    await env.DB.prepare("UPDATE premium_subscriptions SET status = ? WHERE account_id = ?")
      .bind(status, accountId)
      .run();
    expect(await menu(false)).toBe("payment");
  }
});
