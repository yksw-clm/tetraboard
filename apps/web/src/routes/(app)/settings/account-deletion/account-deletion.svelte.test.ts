import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { autoAvatar } from "#lib/profile/avatars.ts";
import AccountDeletion from "./+page.svelte";

const data = {
  account: {
    state: "guest" as const,
    id: "example",
    profile: {
      name: "ゲスト",
      avatar: { kind: "preset" as const, id: autoAvatar("example") },
      handle: null,
      nameSet: false,
    },
  },
  suspension: null,
  availableProviders: [],
};

afterEach(() => vi.restoreAllMocks());

test("確かめの文字が一致すると送信でき、着席中は退室を案内する", async () => {
  const fetch = vi.spyOn(window, "fetch").mockResolvedValue(new Response(null, { status: 409 }));
  const screen = await render(AccountDeletion, {
    params: {},
    data,
  });
  const input = screen.getByRole("textbox", { name: "確かめのため「退会する」と入力してください" });
  const submit = screen.getByRole("button", { name: "退会する", exact: true });
  await expect.element(submit).toBeDisabled();
  await input.fill("退会する ");
  await expect.element(submit).toBeDisabled();
  expect(fetch).not.toHaveBeenCalled();
  await input.fill("退会する");
  await submit.click();
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/account", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: "退会する" }),
  });
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent(
      "ルームの席にいる間は退会できません。ルームを出てから、もう一度お試しください。",
    );
});

test("利用停止中は退会の代わりに運営への連絡を案内する", async () => {
  const screen = await render(AccountDeletion, {
    params: {},
    data: { ...data, suspension: { reason: "spam", endsAt: null } },
  });
  await expect.element(screen.getByText("利用を止めている間は退会できません。")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "運営に伝える" }))
    .toHaveAttribute("href", "/feedback?kind=suspension");
  await expect
    .element(screen.getByRole("button", { name: "退会する", exact: true }))
    .not.toBeInTheDocument();
});
