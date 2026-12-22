import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { testProfile } from "../../../test/profile";
import ProfileEditor from "./ProfileEditor.svelte";

test("375×548 で 20 字の過去の ID が 9 回分あっても保存ボタンを押せる", async () => {
  await page.viewport(375, 548);
  await render(ProfileEditor, {
    account: {
      state: "member",
      id: "member",
      providers: ["google"],
      profile: { ...testProfile("member", true), handle: "current" },
    },
    handleChange: {
      windowUsed: 0,
      totalUsed: 10,
      nextAt: null,
      pastHandles: Array.from(
        { length: 9 },
        (_, index) => `old_handle_${index.toString().padStart(9, "0")}`,
      ),
    },
    close: () => {},
  });
  const dialog = page.getByRole("dialog", { name: "プロフィールの編集" });
  const save = dialog.getByRole("button", { name: "保存する" });
  const cancel = dialog.getByRole("button", { name: "やめる" });
  await expect.element(save).toBeVisible();
  await expect.element(cancel).toBeVisible();
  await expect
    .poll(() => {
      const { top, bottom, left, right } = save.element().getBoundingClientRect();
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      return top >= 0 && bottom <= 548 && left >= 0 && right <= 375 && save.element().contains(hit);
    })
    .toBe(true);
  expect(dialog.element().scrollHeight).toBeGreaterThan(dialog.element().clientHeight);
});
