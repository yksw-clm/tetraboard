import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import { premiumPerks } from "#lib/premium/perks.ts";
import PremiumPage from "./+page.svelte";
import type { PageData } from "./$types";

const data: PageData = {
  account: { state: "none" },
  suspension: null,
  availableProviders: [],
  applicant: "member",
  suspended: false,
  premium: false,
  premiumUntil: null,
  nextRenewal: null,
  offered: true,
  today: Date.UTC(2026, 11, 23),
  perks: premiumPerks,
  legalLinks: [],
  returned: null,
};

test("月と年の確認を切り替え、ゲストと利用停止中の案内を出す", async () => {
  const screen = await render(PremiumPage, { data, form: null, params: {} });
  const confirm = screen.getByRole("button", { name: "申し込む内容を確かめる" });
  const dialog = screen.getByRole("dialog");

  await confirm.click();
  await expect.element(dialog.getByText("毎月 480 円", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(/2027年1月23日/)).toBeVisible();
  await dialog.getByRole("button", { name: "戻る" }).click();
  await expect.element(dialog).not.toBeInTheDocument();

  await screen.getByRole("radio", { name: /年払い/ }).click();
  await confirm.click();
  await expect.element(dialog.getByText("毎年 4,800 円", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(/2027年12月23日/)).toBeVisible();
  await dialog.getByRole("button", { name: "戻る" }).click();

  await screen.rerender({ data: { ...data, applicant: "guest" } });
  await expect
    .element(screen.getByRole("link", { name: "ログインして申し込む" }))
    .toHaveAttribute("href", "/login?returnTo=%2Fpremium");
  await expect.element(screen.getByText(/ゲストのままでは申し込めません/)).toBeVisible();

  await screen.rerender({ data: { ...data, suspended: true } });
  await expect.element(screen.getByText("利用を止めている間は申し込めません。")).toBeVisible();
  await expect.element(confirm).not.toBeInTheDocument();
});
