import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { premiumPerks } from "#lib/premium/perks.ts";
import PremiumPage from "./+page.svelte";
import type { PageData } from "./$types";

const data: PageData = {
  account: { state: "none" },
  suspension: null,
  bell: { unread: false },
  availableProviders: [],
  applicant: "member",
  suspended: false,
  premium: false,
  premiumUntil: null,
  nextRenewal: null,
  premiumSummary: null,
  portalAvailable: false,
  offered: true,
  perks: premiumPerks,
  legalLinks: [],
  returned: null,
};

test("月と年の確認を切り替え、ゲストと利用停止中の案内を出す", async () => {
  const screen = await render(PremiumPage, { data, form: null, params: {} });
  await expect
    .element(screen.getByText("解約の予約を取り消すと、切り替えの予約はどうなりますか？"))
    .toBeVisible();
  const confirm = screen.getByRole("button", { name: "申し込む内容を確かめる" });
  const dialog = screen.getByRole("dialog");

  vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 23));
  await confirm.click();
  await expect.element(dialog.getByText("毎月 480 円", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(/2027年1月23日/)).toBeVisible();
  await dialog.getByRole("button", { name: "戻る" }).click();
  await expect.element(dialog).not.toBeInTheDocument();

  await screen.getByRole("radio", { name: /年払い/ }).click();
  await confirm.click();
  await expect.element(dialog.getByText("毎年 4,800 円", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(/2027年12月23日/)).toBeVisible();
  await screen.rerender({ form: { code: "payment_issue" } });
  await expect
    .element(dialog.getByRole("alert"))
    .toHaveTextContent(
      "前の契約の支払いが済んでいません。カードを確かめるか、解約してから申し込んでください。",
    );
  await expect
    .element(dialog.getByRole("button", { name: "支払いと解約（Stripe）" }))
    .toHaveAttribute("formaction", "/settings/account?/portal");
  await expect
    .element(dialog.getByRole("link", { name: "設定で契約を見る" }))
    .toHaveAttribute("href", "/settings/account");
  await dialog.getByRole("button", { name: "戻る" }).click();

  vi.restoreAllMocks();

  await screen.rerender({ data: { ...data, applicant: "guest" }, form: null });
  await expect
    .element(screen.getByRole("link", { name: "ログインして申し込む" }))
    .toHaveAttribute("href", "/login?returnTo=%2Fpremium");
  await expect.element(screen.getByText(/ゲストのままでは申し込めません/)).toBeVisible();

  await screen.rerender({ data: { ...data, suspended: true } });
  await expect.element(screen.getByText("利用を止めている間は申し込めません。")).toBeVisible();
  await expect.element(confirm).not.toBeInTheDocument();
});

test.each([
  ["done", "Premium になりました", "設定を見る", "/settings/account"],
  ["canceled", "申し込みをやめました。料金はかかっていません。", "ロビーへ", "/"],
] as const)(
  "受付を閉じた戻り（%s）では結果と戻り先だけを出す",
  async (returned, message, link, href) => {
    const screen = await render(PremiumPage, {
      data: { ...data, offered: false, returned, premium: returned === "done" },
      form: null,
      params: {},
    });
    await expect.element(screen.getByText(message, { exact: true })).toBeVisible();
    await expect.element(screen.getByRole("link", { name: link })).toHaveAttribute("href", href);
    for (const heading of [
      "Premium でできること",
      "準備しているもの",
      "プランを選ぶ",
      "よくある質問",
    ]) {
      await expect.element(screen.getByRole("heading", { name: heading })).not.toBeInTheDocument();
    }
    await expect.element(screen.getByText("480 円")).not.toBeInTheDocument();
  },
);

test("駒と盤の着せ替えは利用できる特典の欄に出す", async () => {
  const perk = premiumPerks.find(({ id }) => id === "shogi-skin");
  expect(perk).toMatchObject({
    ready: true,
    body: "将棋と四人将棋の駒と盤を、ダークと二文字に変えられます。変わるのは自分の画面だけです。",
  });
  const screen = await render(PremiumPage, { data, form: null, params: {} });
  await expect.element(screen.getByRole("heading", { name: "駒と盤の着せ替え" })).toBeVisible();
});
