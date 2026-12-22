import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import SuspendPanel from "./SuspendPanel.svelte";

const props = {
  id: "account",
  name: "ひだまりリバーシ",
  handle: "hidamari",
  suspension: { active: null, count: 0, blocked: null, now: 0 },
  seats: [],
  action: (value: string) => "?/" + value,
};

test("理由を選ぶまで止められず、選んだ期間をボタンに出す", async () => {
  const screen = await render(SuspendPanel, { ...props, blocked: null });
  await screen.getByRole("button", { name: "利用を止める…" }).click();
  const dialog = screen.getByRole("dialog");
  await expect.element(dialog.getByRole("button", { name: "7 日止める" })).toBeDisabled();
  await dialog.getByRole("radio", { name: "暴言・嫌がらせ" }).click();
  await expect.element(dialog.getByRole("button", { name: "7 日止める" })).toBeEnabled();
  await dialog.getByRole("radio", { name: "無期限" }).click();
  await expect.element(dialog.getByRole("button", { name: "無期限で止める" })).toBeEnabled();
});

test("管理者の利用を止めるボタンを出さない", async () => {
  const screen = await render(SuspendPanel, { ...props, blocked: "管理者は止められません。" });
  await expect.element(screen.getByText("管理者は止められません。")).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "利用を止める…" }))
    .not.toBeInTheDocument();
});
