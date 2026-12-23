import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { invalidateAll } from "$app/navigation";
import FeedbackPage from "./+page.svelte";
import ShownAccountTestProvider from "#lib/ShownAccountTestProvider.svelte";
import { accountChangedMessage } from "#lib/shown-account.ts";

vi.mock("$app/navigation", () => ({
  afterNavigate: vi.fn<typeof import("$app/navigation").afterNavigate>(),
  invalidateAll: vi.fn<() => Promise<void>>(async () => {}),
}));

afterEach(() => vi.restoreAllMocks());

test("空では送れず、受付後はフォームを開き直せて、429 のときは入力が残る", async () => {
  const fetch = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  const screen = await render(FeedbackPage, {
    params: {},
    form: null,
    data: {
      account: { state: "none" },
      bell: { unread: false },
      availableProviders: [],
      suspension: null,
      suspensionRequested: false,
    },
  });
  const send = screen.getByRole("button", { name: "送る", exact: true });
  const body = screen.getByRole("textbox", { name: "内容" });
  await expect.element(send).toBeDisabled();
  await body.fill("最初のフィードバック");
  await send.click();
  await expect.element(screen.getByRole("heading", { name: "受け付けました" })).toHaveFocus();
  expect(fetch).toHaveBeenNthCalledWith(1, "/api/session/guest", { method: "POST" });
  expect(invalidateAll).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    "/api/feedback",
    expect.objectContaining({
      body: expect.stringContaining('"kind":"bug"'),
    }),
  );

  await screen.getByRole("button", { name: "もう 1 件送る" }).click();
  await expect.element(body).toHaveValue("");
  await body.fill("二度目のフィードバック");
  await send.click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("送る回数が上限に達しました。時間をおいてください。");
  await expect.element(body).toHaveValue("二度目のフィードバック");
});

test("利用停止中だけ利用停止についてを選べる", async () => {
  const data = {
    account: { state: "none" } as const,
    bell: { unread: false },
    availableProviders: [],
    suspension: null,
    suspensionRequested: false,
  };
  const screen = await render(FeedbackPage, { data, params: {}, form: null });
  const choice = screen.getByRole("radio", { name: "利用停止について" });
  await expect.element(choice).not.toBeInTheDocument();
  await screen.rerender({
    data: {
      ...data,
      suspension: { reason: "spam", endsAt: null },
      suspensionRequested: true,
    },
  });
  await expect.element(choice).toBeChecked();
  await expect
    .element(screen.getByRole("textbox", { name: "内容" }))
    .toHaveAttribute("placeholder", "まちがいだと思う理由や、退会の希望などを書いてください");
});

test.each([200, 201])("本人が替わったときは本文を残す（ゲスト作成 %s）", async (status) => {
  const fetch = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(new Response(null, { status }))
    .mockResolvedValueOnce(Response.json({ error: { code: "account_changed" } }, { status: 409 }));
  const screen = await render(FeedbackPage, {
    params: {},
    form: null,
    data: {
      account: { state: "none" },
      bell: { unread: false },
      availableProviders: [],
      suspension: null,
      suspensionRequested: false,
    },
  });
  const body = screen.getByRole("textbox", { name: "内容" });
  await body.fill("送信前に書いた本文");
  await screen.getByRole("button", { name: "送る", exact: true }).click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent(accountChangedMessage);
  await expect.element(body).toHaveValue("送信前に書いた本文");
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(
    status === 200 ? ["/api/session/guest"] : ["/api/session/guest", "/api/feedback"],
  );
});

test.each(["created", "other"])("作ったゲストが表示されるときだけ送る（%s）", async (accountId) => {
  const fetch = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(Response.json({ account: { id: "created" } }, { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }));
  let shown = "none";
  vi.mocked(invalidateAll).mockImplementationOnce(async () => {
    shown = accountId;
  });
  const screen = await render(
    FeedbackPage,
    {
      params: {},
      form: null,
      data: {
        account: { state: "none" },
        bell: { unread: false },
        availableProviders: [],
        suspension: null,
        suspensionRequested: false,
      },
    },
    {
      wrapper: ShownAccountTestProvider,
      wrapperProps: { account: { read: () => shown, changed: async () => accountChangedMessage } },
    },
  );
  await screen.getByRole("textbox", { name: "内容" }).fill("送信前に書いた本文");
  await screen.getByRole("button", { name: "送る", exact: true }).click();
  const result =
    accountId === "created"
      ? screen.getByRole("heading", { name: "受け付けました" })
      : screen.getByRole("alert");
  await expect.element(result).toBeVisible();
  expect(
    fetch.mock.calls.map(([url, init]) => [
      url,
      new Headers(init?.headers).get("X-TetraBoard-Account"),
    ]),
  ).toEqual(
    accountId === "created"
      ? [
          ["/api/session/guest", null],
          ["/api/feedback", "created"],
        ]
      : [["/api/session/guest", null]],
  );
});
