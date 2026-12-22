import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { testProfile } from "../../../test/profile";
import type { Account } from "#lib/auth.ts";
import ProfileEditor from "./ProfileEditor.svelte";

const now = Date.parse("2026-12-22T00:00:00+09:00");
const nextAt = Date.parse("2027-01-05T00:00:00+09:00");
const account: Extract<Account, { state: "member" }> = {
  state: "member",
  id: "member",
  providers: ["google"],
  profile: { ...testProfile("member", true), handle: "current" },
};
const change = { windowUsed: 1, totalUsed: 7, nextAt: null, pastHandles: ["previous"] };
const windowMessage =
  "新しい ID に変えられるのは 30 日に 2 回までです。1 月 5 日（あと 14 日）からまた変えられます。前に使った ID には戻せます。";
const totalMessage =
  "新しい ID に変えられるのは全部で 10 回までで、すべて使いました。前に使った ID には戻せます。";

test("新しい ID の利用回数と残り回数を示し、保存ボタンの文を変える", async () => {
  await page.viewport(375, 548);
  await render(ProfileEditor, { account, handleChange: change, now, close: () => {} });
  const id = page.getByRole("textbox", { name: "ID" });
  await expect
    .element(page.getByText("新しい ID に変えられるのは、全部であと 3 回です。"))
    .toBeVisible();
  for (const handle of ["current", "previous", "ab", ""]) {
    await id.fill(handle);
    await expect.element(page.getByRole("button", { name: "保存する" })).toBeVisible();
  }
  await id.fill("@New_ID");
  await expect
    .element(
      page.getByText(
        "@new_id は新しい ID です。新しい ID に変えられるのは 30 日に 2 回まで、全部で 10 回までです。この 30 日で 2 回目、全部で 8 回目になります。前の ID はほかの人には使えないまま残り、あなたはいつでも戻せます。",
      ),
    )
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "ID を変えて保存" })).toBeVisible();
});

test("初めて ID を決めるときは最初の利用回数を示す", async () => {
  await render(ProfileEditor, {
    account: { ...account, profile: { ...account.profile, handle: null } },
    now,
    close: () => {},
  });
  await page.getByRole("textbox", { name: "ID" }).fill("first");
  await expect
    .element(
      page.getByText(
        "@first は新しい ID です。新しい ID に変えられるのは 30 日に 2 回まで、全部で 10 回までです。この 30 日で 1 回目、全部で 1 回目になります。一度使った ID は、ほかの人には使えなくなります。",
      ),
    )
    .toBeVisible();
});

test.each([
  { message: windowMessage, quota: { ...change, windowUsed: 2, nextAt } },
  { message: totalMessage, quota: { ...change, windowUsed: 2, totalUsed: 10, nextAt } },
])(
  "上限の理由を ID 欄に結び、前の ID と今の ID を選べる ($quota.totalUsed 回)",
  async ({ message, quota }) => {
    await render(ProfileEditor, { account, handleChange: quota, now, close: () => {} });
    const id = page.getByRole("textbox", { name: "ID" });
    await expect.element(id).toHaveAttribute("readonly");
    await expect.element(id).toHaveAccessibleDescription(message);
    await expect.element(page.getByRole("status")).not.toBeInTheDocument();
    await expect.element(page.getByText("前に使った ID に戻す")).toBeVisible();
    const previous = page.getByRole("button", { name: "@previous" });
    const current = page.getByRole("button", { name: "@current" });
    await expect.element(current).toHaveAttribute("aria-pressed", "true");
    await previous.click();
    await expect.element(id).toHaveValue("previous");
    await expect.element(previous).toHaveAttribute("aria-pressed", "true");
    await expect.element(current).toHaveAttribute("aria-pressed", "false");
    await current.click();
    await expect.element(id).toHaveValue("current");
  },
);

test.each([
  { message: windowMessage, error: { limit: "window", nextAt } },
  { message: totalMessage, error: { limit: "total" } },
])("保存 API が返した上限をエラーとして出す ($error.limit)", async ({ message, error }) => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      Response.json({ error: { code: "handle_change_limited", ...error } }, { status: 409 }),
    );
  try {
    await render(ProfileEditor, { account, handleChange: change, now, close: () => {} });
    await page.getByRole("textbox", { name: "ID" }).fill("new_id");
    await page.getByRole("button", { name: "ID を変えて保存" }).click();
    await expect.element(page.getByRole("alert")).toHaveTextContent(message);
  } finally {
    fetch.mockRestore();
    clock.mockRestore();
  }
});
