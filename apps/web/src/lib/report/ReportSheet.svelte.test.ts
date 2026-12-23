import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { autoAvatar } from "#lib/profile/avatars.ts";
import ReportSheet from "./ReportSheet.svelte";
import ShownAccountTestProvider from "#lib/ShownAccountTestProvider.svelte";
import { roomAccountChangedMessage } from "#lib/shown-account.ts";

afterEach(() => vi.unstubAllGlobals());

const roomId = "0000000001";

test("375 × 548 で対象と理由を順に選び、通報を送る", async () => {
  await page.viewport(375, 548);
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", send);
  const screen = await render(ReportSheet, {
    roomId,
    targets: [{ kind: "room_name", label: "待ち合わせ" }],
    close: vi.fn<() => void>(),
  });

  await expect.element(screen.getByRole("heading", { name: "通報する" })).toBeVisible();
  await screen.getByRole("button", { name: /ルーム名.*待ち合わせ/ }).click();
  await expect.element(screen.getByRole("heading", { name: "ルーム名を通報" })).toBeVisible();
  const dialog = screen.getByRole("dialog").element();
  expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
  const submit = screen.getByRole("button", { name: "通報する" });
  await expect.element(submit).toBeDisabled();
  await screen.getByRole("radio", { name: "宣伝・スパム" }).click();
  const note = screen.getByPlaceholder("運営だけが読みます");
  await note.fill("👩🏽‍💻".repeat(201));
  await expect.element(screen.getByText("201 / 200")).toBeVisible();
  await expect.element(submit).toBeDisabled();
  await note.fill("　詳しい内容　");
  await submit.click();
  await expect.element(screen.getByRole("heading", { name: "通報を受け付けました" })).toBeVisible();
  expect(send).toHaveBeenCalledWith("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      target: { kind: "room_name", roomId },
      reason: "spam",
      note: "詳しい内容",
    }),
  });
});

test("通報の回数が上限に達したときは理由の画面に文を出す", async () => {
  await page.viewport(1024, 700);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 })),
  );
  const screen = await render(ReportSheet, {
    roomId,
    targets: [
      {
        kind: "account",
        accountId: "player0001",
        label: "ゲスト0001",
        seat: 0,
        avatar: { kind: "preset", id: autoAvatar("player0001") },
      },
    ],
    close: vi.fn<() => void>(),
  });

  await screen.getByRole("button", { name: /席1のプレイヤー.*ゲスト0001/ }).click();
  await screen.getByRole("radio", { name: "暴言・嫌がらせ" }).click();
  await screen.getByRole("button", { name: "通報する" }).click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("通報の回数が上限に達しました。時間をおいてください。");
});

test("アイコンとカバー画像の理由を、その画像がある人にだけ出す", async () => {
  const preset = autoAvatar("player0001");
  const screen = await render(ReportSheet, {
    roomId,
    targets: [
      {
        kind: "account",
        accountId: "player0001",
        label: "画像の人",
        seat: 0,
        avatar: { kind: "image", id: "uploaded", fallback: preset },
      },
      {
        kind: "account",
        accountId: "player0002",
        label: "絵柄の人",
        coverImage: "cover",
        seat: 1,
        avatar: { kind: "preset", id: preset },
      },
    ],
    close: vi.fn<() => void>(),
  });
  const reason = screen.getByRole("radio", { name: "不適切なアイコン" });
  const coverReason = screen.getByRole("radio", { name: "不適切なカバー画像" });
  await screen.getByRole("button", { name: /絵柄の人/ }).click();
  await expect.element(reason).not.toBeInTheDocument();
  await expect.element(coverReason).toBeVisible();
  await screen.getByRole("button", { name: "戻る" }).click();
  await screen.getByRole("button", { name: /画像の人/ }).click();
  await expect.element(reason).toBeVisible();
  await expect.element(coverReason).not.toBeInTheDocument();
});

test("発言の通報を受け付けたあと、同じ送り手の発言を隠せる", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 201 })),
  );
  const hideSender = vi.fn<(playerId: string) => void>();
  const screen = await render(ReportSheet, {
    roomId,
    initial: {
      kind: "chat_message",
      messageId: "message",
      playerId: "player0001",
      label: "花子",
      body: "発言",
    },
    hideSender,
    close: vi.fn<() => void>(),
  });
  const hide = screen.getByRole("button", { name: "この人の発言を隠す" });
  await expect.element(hide).not.toBeInTheDocument();
  await screen.getByRole("radio", { name: "暴言・嫌がらせ" }).click();
  await screen.getByRole("button", { name: "通報する" }).click();
  await expect
    .element(screen.getByText("このルームにいる間、花子の発言をあなたの画面で隠せます。"))
    .toBeVisible();
  await hide.click();
  expect(hideSender).toHaveBeenCalledWith("player0001");
  await expect.element(screen.getByText("花子の発言を隠しました。")).toBeVisible();
  await expect.element(hide).not.toBeInTheDocument();
});

test("書き込みを直接選び、ログインが必要なときに案内する", async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ error: { code: "login_required" } }, { status: 403 }));
  vi.stubGlobal("fetch", send);
  const postId = "00000000-0000-4000-8000-000000000001";
  const screen = await render(ReportSheet, {
    initial: { kind: "board_post", postId, label: "書いた人", body: "書き込みの本文" },
    close: vi.fn<() => void>(),
  });
  await expect.element(screen.getByRole("heading", { name: "書き込みを通報" })).toBeVisible();
  await expect.element(screen.getByText("書いた人")).toBeVisible();
  await expect.element(screen.getByText("書き込みの本文")).toBeVisible();
  await screen.getByRole("radio", { name: "個人情報" }).click();
  await screen.getByRole("button", { name: "通報する" }).click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent("ログインすると通報できます。");
  expect(send).toHaveBeenCalledWith("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target: { kind: "board_post", postId }, reason: "personal_info" }),
  });
});

test("ページの通報は表示中のひとことを理由に選び、roomId を付けずに送る", async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ error: { code: "login_required" } }, { status: 403 }));
  vi.stubGlobal("fetch", send);
  const subject = {
    kind: "account",
    accountId: "page-player",
    label: "すずめ",
    avatar: { kind: "preset", id: autoAvatar("page-player") },
  } as const;
  const screen = await render(ReportSheet, { initial: subject, close: () => {} });
  const messageReason = screen.getByRole("radio", { name: "不適切なひとこと" });
  await expect.element(messageReason).not.toBeInTheDocument();
  await screen.rerender({ initial: { ...subject, message: "対局募集中" } });
  await expect.element(screen.getByText("「対局募集中」")).toBeVisible();
  await expect
    .element(screen.getByRole("radio", { name: "暴言・嫌がらせ" }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByText(/^席/)).not.toBeInTheDocument();
  await messageReason.click();
  await screen.getByRole("button", { name: "通報する" }).click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent("ログインすると通報できます。");
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
    target: { kind: "account", accountId: "page-player" },
    reason: "inappropriate_message",
  });
});

test("本人が替わったときは通報のシートと理由と補足を残す", async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ error: { code: "account_changed" } }, { status: 409 }));
  vi.stubGlobal("fetch", send);
  const close = vi.fn<() => void>();
  const screen = await render(
    ReportSheet,
    { roomId, targets: [{ kind: "room_name", label: "待ち合わせ" }], close },
    {
      wrapper: ShownAccountTestProvider,
      wrapperProps: {
        account: { read: () => "shown", changed: async () => roomAccountChangedMessage },
      },
    },
  );
  await screen.getByRole("button", { name: /ルーム名.*待ち合わせ/ }).click();
  const reason = screen.getByRole("radio", { name: "宣伝・スパム" });
  const note = screen.getByPlaceholder("運営だけが読みます");
  await reason.click();
  await note.fill("詳しい内容");
  await screen.getByRole("button", { name: "通報する" }).click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent(roomAccountChangedMessage);
  await expect.element(screen.getByRole("dialog")).toBeVisible();
  await expect.element(reason).toBeChecked();
  await expect.element(note).toHaveValue("詳しい内容");
  expect(close).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledExactlyOnceWith(
    "/api/reports",
    expect.objectContaining({
      headers: { "Content-Type": "application/json", "X-TetraBoard-Account": "shown" },
    }),
  );
});
