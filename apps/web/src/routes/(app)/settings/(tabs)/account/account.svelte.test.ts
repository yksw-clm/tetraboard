import { beforeEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { testProfile } from "../../../../../../test/profile";
import type { Account } from "#lib/auth.ts";
import AccountPage from "./+page.svelte";
import type { PageProps } from "./$types";

const { page, goto, invalidateAll } = vi.hoisted(() => ({
  page: {
    url: new URL("https://tetraboard.net/settings/account"),
    state: {},
    shallow: undefined as { url: URL } | undefined,
  },
  goto: vi.fn<typeof import("$app/navigation").goto>(async () => {}),
  invalidateAll: vi.fn<typeof import("$app/navigation").invalidateAll>(async () => {}),
}));
vi.mock("$app/state", () => ({ page }));
vi.mock("$app/navigation", () => ({ goto, invalidateAll }));

beforeEach(() => {
  page.url = new URL("https://tetraboard.net/settings/account");
  page.shallow = undefined;
  vi.clearAllMocks();
});

const guest = { state: "guest", id: "guest", profile: testProfile("guest") } satisfies Account;
const member = {
  state: "member",
  id: "member",
  profile: testProfile("member"),
  providers: ["google"],
} satisfies Account;

function show(account: Account, overrides: Partial<PageProps["data"]> = {}) {
  return render(AccountPage, {
    params: {},
    form: null,
    data: {
      account,
      bell: { unread: false },
      availableProviders: ["google", "discord", "x"],
      suspension: null,
      premiumSummary: null,
      offered: false,
      portalAvailable: true,
      suspended: false,
      devices: [],
      deviceTotal: 0,
      deviceNow: Date.UTC(2026, 11, 23),
      ...overrides,
    },
  });
}

test.each([{ state: "none" }, guest] satisfies Account[])(
  "$state にログインを案内し、ゲストだけ退会できる",
  async (account) => {
    const isGuest = account.state === "guest";
    const screen = await show(account, { offered: isGuest });
    await expect
      .element(screen.getByRole("heading", { name: "ログインしている端末" }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByRole("heading", { name: "ログイン方法" })).toBeVisible();
    await expect
      .element(screen.getByText(isGuest ? "ゲストで遊んでいます" : "ログインしていません"))
      .toBeVisible();
    await expect.element(screen.getByText(/同じ記録で遊べます/)).toBeVisible();
    for (const [provider, name] of [
      ["google", "Google"],
      ["discord", "Discord"],
      ["x", "X"],
    ]) {
      const button = screen.getByRole("button", { name: `${name} でログイン` });
      await expect.element(button).toBeVisible();
      const form = button.element().closest("form")!;
      expect(form.method).toBe("post");
      expect(form.getAttribute("action")).toBe(`/api/auth/${provider}`);
      expect(new FormData(form).get("returnTo")).toBe("/settings/account");
    }
  },
);

test("本人なしでは引き継ぎと退会の案内を出さない", async () => {
  const screen = await show({ state: "none" });
  await expect
    .element(screen.getByText(/ゲストで遊んだ記録は引き継げます/))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByText("Premium は、ログインすると申し込めます。"))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("link", { name: "退会の手続きへ" }))
    .not.toBeInTheDocument();
});

test("ゲストに引き継ぎと退会を案内し、受付中なら Premium の案内を出す", async () => {
  const screen = await show(guest, { offered: true });
  await expect.element(screen.getByText(/ゲストで遊んだ記録は引き継げます/)).toBeVisible();
  await expect.element(screen.getByText("Premium は、ログインすると申し込めます。")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "退会の手続きへ" }))
    .toHaveAttribute("href", "/settings/account-deletion");
});

test("使えるログイン方法がなければ伝える", async () => {
  const screen = await show({ state: "none" }, { availableProviders: [] });
  await expect.element(screen.getByText("いまはログインできません。")).toBeVisible();
});

test("Google だけと 2 つのログイン方法を表示し、2 つのときだけ補足を出す", async () => {
  const screen = await show(member);
  const rows = screen.getByRole("list").getByRole("listitem");
  const hint = screen.getByText("どれでも同じアカウントにログインできます。");

  await expect.element(rows.nth(0).getByText("Google", { exact: true })).toBeVisible();
  await expect.element(rows.nth(0).getByText("つながっています")).toBeVisible();
  await expect.element(rows.nth(1).getByText("Discord", { exact: true })).toBeVisible();
  await expect.element(rows.nth(1).getByText("つながっていません")).toBeVisible();
  await expect.element(rows.nth(2).getByText("X", { exact: true })).toBeVisible();
  await expect.element(rows.nth(2).getByText("つながっていません")).toBeVisible();
  await expect.element(hint).not.toBeInTheDocument();
  await expect.element(rows.nth(0).getByRole("button", { name: "外す" })).toBeDisabled();
  await expect.element(screen.getByText("最後のログイン方法は外せません。")).toBeVisible();
  expect(
    rows
      .nth(1)
      .getByRole("button", { name: "つなぐ" })
      .element()
      .closest("form")
      ?.getAttribute("action"),
  ).toBe("/api/account/login-methods/discord");
  await expect.element(screen.getByRole("heading", { name: "Premium" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("heading", { name: "ログアウトと退会" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "ログアウト" })).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "退会の手続きへ" }))
    .toHaveAttribute("href", "/settings/account-deletion");

  await screen.rerender({
    data: {
      account: { ...member, providers: ["x", "google"] },
      bell: { unread: false },
      availableProviders: [],
      premiumSummary: null,
      suspension: null,
      offered: false,
      portalAvailable: true,
      suspended: false,
      devices: [],
      deviceTotal: 0,
      deviceNow: Date.UTC(2026, 11, 23),
    },
  });
  await expect.element(rows.nth(2).getByText("X", { exact: true })).toBeVisible();
  await expect.element(rows.nth(2).getByText("つながっています")).toBeVisible();
  await expect.element(hint).toBeVisible();
});

test("Premium の受付だけなら案内し、契約があれば管理を表示する", async () => {
  const offer = await show(member, { offered: true });
  await expect.element(offer.getByRole("heading", { name: "Premium" })).toBeVisible();
  await expect.element(offer.getByText(/振り返りの道具を増やす/)).toBeVisible();
  await expect
    .element(offer.getByRole("link", { name: "くわしく" }))
    .toHaveAttribute("href", "/premium");
  offer.unmount();

  const active = await show(member, {
    offered: true,
    premiumSummary: {
      kind: "active",
      plan: "month",
      renewsAt: Date.UTC(2027, 0, 23),
      scheduledPlan: null,
      trialing: false,
    },
  });
  await expect.element(active.getByRole("heading", { name: "Premium" })).toBeVisible();
  await expect.element(active.getByRole("button", { name: "支払いと解約" })).toBeVisible();
  await expect.element(active.getByRole("link", { name: "くわしく" })).not.toBeInTheDocument();
});

test("ログアウトに失敗したときは行にエラーを表示する", async () => {
  const request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 500 }));
  try {
    const screen = await show(member);
    await screen.getByRole("button", { name: "ログアウト" }).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("ログアウトできませんでした。");
  } finally {
    request.mockRestore();
  }
});

test("外す前に残るログイン方法を伝え、結果を行の下に表示する", async () => {
  const fetchDelete = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 204 }));
  try {
    const screen = await show({ ...member, providers: ["google", "discord", "x"] });
    const row = screen.getByRole("listitem").nth(1);
    await row.getByRole("button", { name: "外す" }).click();
    const sheet = screen.getByRole("dialog", { name: "Discord を外しますか" });
    await expect.element(sheet.getByRole("heading")).toHaveTextContent("Discord を外しますか");
    await expect
      .element(sheet.getByText("外すと、Discord ではこのアカウントにログインできなくなります。"))
      .toBeVisible();
    await expect
      .element(sheet.getByText(/新しい別のアカウントができます。今の記録は引き継ぎません。/))
      .toBeVisible();
    await expect
      .element(sheet.getByText("このアカウントには、Google または X でログインできます。"))
      .toBeVisible();
    await sheet.getByRole("button", { name: "やめる" }).click();
    expect(fetchDelete).not.toHaveBeenCalled();
    await row.getByRole("button", { name: "外す" }).click();
    await sheet.getByRole("button", { name: "外す" }).click();
    await expect
      .element(row.getByRole("status"))
      .toHaveTextContent(
        "Discord を外しました。ほかの端末のログインはそのままです。 ログインしている端末",
      );
    await expect
      .element(row.getByRole("link", { name: "ログインしている端末" }))
      .toHaveAttribute("href", "#devices");
    expect(fetchDelete).toHaveBeenCalledExactlyOnceWith("/api/account/login-methods/discord", {
      method: "DELETE",
    });
    expect(invalidateAll).toHaveBeenCalledOnce();
  } finally {
    fetchDelete.mockRestore();
  }
});

test("置き換えたあとの URL に結果のクエリがなければ、何も出さない", async () => {
  page.url.search = "?link=in_use&provider=x";
  page.shallow = { url: new URL("https://tetraboard.net/settings/account") };
  const screen = await show(member);
  await expect.element(screen.getByRole("listitem").nth(2)).toBeVisible();
  expect(screen.getByRole("alert").elements()).toHaveLength(0);
  expect(goto).not.toHaveBeenCalled();
});

test("追加の結果を該当する行に出し、結果のクエリだけを消す", async () => {
  page.url.search = "?link=in_use&provider=x&keep=1";
  const screen = await show(member);
  const row = screen.getByRole("listitem").nth(2);
  await expect
    .element(row.getByRole("alert"))
    .toHaveTextContent("この X は、別のアカウントで使われています。");
  // 浅い置き換えでは page.url が変わらないので、置き換えたあとの URL を読んで、二度は置き換えない。
  expect(goto).toHaveBeenCalledExactlyOnceWith(
    new URL("https://tetraboard.net/settings/account?keep=1"),
    { state: {}, shallow: true, replace: true },
  );
});

test("「つなぎました」は、その方法が今のアカウントにつながっているときだけ出す", async () => {
  page.url.search = "?link=linked&provider=discord";
  const missing = await show(member);
  await expect.element(missing.getByRole("listitem").nth(1)).toBeVisible();
  expect(missing.getByRole("status").elements()).toHaveLength(0);
  expect(goto).toHaveBeenCalledOnce();
  missing.unmount();

  vi.clearAllMocks();
  page.url = new URL("https://tetraboard.net/settings/account?link=linked&provider=discord");
  const screen = await show({ ...member, providers: ["google", "discord"] });
  await expect
    .element(screen.getByRole("listitem").nth(1).getByRole("status"))
    .toHaveTextContent(
      "Discord をつなぎました。ほかの端末のログインはそのままです。 ログインしている端末",
    );
  await expect
    .element(
      screen.getByRole("listitem").nth(1).getByRole("link", { name: "ログインしている端末" }),
    )
    .toHaveAttribute("href", "#devices");
});
