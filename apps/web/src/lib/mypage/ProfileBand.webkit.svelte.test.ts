import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { testProfile } from "../../../test/profile";
import ProfileBand from "./ProfileBand.svelte";

test("375px で 10 文字の名前をすべて表示し、編集のシートが収まる", async () => {
  await page.viewport(375, 548);
  const name = "明日の対局もよろしく";
  const screen = await render(ProfileBand, {
    account: {
      state: "member",
      id: "member",
      providers: ["google"],
      profile: { ...testProfile("member", true), name, nameSet: true, handle: "mikan" },
    },
    createdAt: null,
    total: 0,
  });
  const heading = screen.getByRole("heading", { name });
  await expect.element(heading).toBeVisible();
  const range = document.createRange();
  range.selectNodeContents(heading.getByText(name).element());
  await expect.poll(() => range.getBoundingClientRect().right).toBeLessThanOrEqual(375);
  await screen.getByRole("button", { name: "プロフィールを編集" }).click();
  const dialog = page.getByRole("dialog", { name: "プロフィールの編集" });
  const save = dialog.getByRole("button", { name: "保存" });
  await expect.element(save).toBeVisible();
  await expect.poll(() => dialog.element().getBoundingClientRect().bottom).toBe(548);
  const bounds = dialog.element().getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(375);
  expect(bounds.top).toBeGreaterThanOrEqual(0);
  dialog.element().scrollTop = dialog.element().scrollHeight;
  await expect.element(dialog.getByRole("button", { name: "四人五目並べ" })).toBeVisible();
  const button = save.element().getBoundingClientRect();
  expect(button.top).toBeGreaterThanOrEqual(bounds.top);
  expect(button.bottom).toBeLessThanOrEqual(bounds.bottom);
});
