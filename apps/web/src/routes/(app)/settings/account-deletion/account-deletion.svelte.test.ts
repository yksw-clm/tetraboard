import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { autoAvatar } from "#lib/profile/avatars.ts";
import AccountDeletion from "./+page.svelte";
import { accountChangedMessage } from "#lib/shown-account.ts";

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
  bell: { unread: false },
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

const premiumLine = "Premium の契約。退会したときに終わり、残りの期間の返金はしません";

test.each([
  ["member", 1],
  ["payment", 1],
  ["offer", 0],
  [undefined, 0],
] as const)("Premium の欄が %s なら契約の一言を %i 行出す", async (premiumMenu, count) => {
  const screen = await render(AccountDeletion, {
    params: {},
    data: { ...data, ...(premiumMenu ? { premiumMenu } : {}) },
  });
  await expect.element(screen.getByText("消えるもの")).toBeVisible();
  expect(screen.getByText(premiumLine).elements()).toHaveLength(count);
});

test("Premium の契約を止められなかったときは、退会していないと伝える", async () => {
  vi.spyOn(window, "fetch").mockResolvedValue(
    Response.json({ error: { code: "premium_unavailable" } }, { status: 503 }),
  );
  const screen = await render(AccountDeletion, {
    params: {},
    data: { ...data, premiumMenu: "member" as const },
  });
  await screen
    .getByRole("textbox", { name: "確かめのため「退会する」と入力してください" })
    .fill("退会する");
  await screen.getByRole("button", { name: "退会する", exact: true }).click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent(
      "Premium の契約を止められたか確かめられなかったため、退会していません。もう一度お試しください。",
    );
  await expect
    .element(screen.getByRole("heading", { name: "退会しました" }))
    .not.toBeInTheDocument();
});

test("本人が替わったときは退会の確認欄に案内を出す", async () => {
  vi.spyOn(window, "fetch").mockResolvedValue(
    Response.json({ error: { code: "account_changed" } }, { status: 409 }),
  );
  const screen = await render(AccountDeletion, { params: {}, data });
  const input = screen.getByRole("textbox");
  await input.fill("退会する");
  await screen.getByRole("button", { name: "退会する", exact: true }).click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent(accountChangedMessage);
  await expect.element(input).toHaveValue("退会する");
});
