import { invalidateAll } from "$app/navigation";
import { createGuestSession } from "#lib/guest-session.ts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import NotificationsPage from "../../routes/(app)/settings/(tabs)/notifications/+page.svelte";
import TournamentPush from "../tournaments/TournamentPush.svelte";
import { ensureRegistration, readGames, setGames } from "./client.ts";
import { pushSupport } from "./support.ts";
import { settings as localSettings } from "#lib/settings/settings.svelte.ts";

vi.mock("./client.ts", () => ({
  ensureRegistration: vi.fn<typeof ensureRegistration>(),
  readGames: vi.fn<typeof readGames>(),
  setGames: vi.fn<typeof setGames>(),
}));
vi.mock("./support.ts", () => ({ pushSupport: vi.fn<typeof pushSupport>() }));

vi.mock("$app/navigation", () => ({ invalidateAll: vi.fn<typeof invalidateAll>() }));
vi.mock("#lib/guest-session.ts", () => ({
  createGuestSession: vi.fn<typeof createGuestSession>(),
}));
const key =
  "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const off = { "four-shogi": false, "four-reversi": false };
const on = { ...off, "four-shogi": true };
const requestPermission = vi.fn<() => Promise<NotificationPermission>>();

beforeEach(() => {
  vi.mocked(pushSupport).mockReturnValue("ok");
  vi.mocked(readGames).mockResolvedValue(off);
  vi.mocked(setGames).mockResolvedValue(on);
  requestPermission.mockResolvedValue("granted");
  vi.mocked(createGuestSession).mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal("Notification", { permission: "default", requestPermission });
  vi.stubGlobal("requestIdleCallback", undefined);
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  localSettings.setRoomNotice(false);
});

test("大会では許可を聞いたあとゲームをオンにし、止めるとオフに戻す", async () => {
  const screen = await render(TournamentPush, {
    game: "four-shogi",
    publicKey: key,
    hasSession: true,
  });
  await screen.getByRole("button", { name: "毎週の開始を知らせる" }).click();
  expect(requestPermission).toHaveBeenCalledOnce();
  await expect.element(screen.getByText("毎週土曜 19:50 に知らせます")).toBeVisible();
  expect(setGames).toHaveBeenCalledWith(key, on);
  expect(createGuestSession).not.toHaveBeenCalled();
  expect(invalidateAll).not.toHaveBeenCalled();
  await expect
    .element(screen.getByRole("link", { name: "設定の「通知」" }))
    .toHaveAttribute("href", "/settings/notifications");
  vi.mocked(setGames).mockResolvedValue(off);
  await screen.getByRole("button", { name: "止める" }).click();
  await expect.element(screen.getByRole("button", { name: "毎週の開始を知らせる" })).toBeEnabled();
  expect(setGames).toHaveBeenLastCalledWith(key, off);
});

test("許可を断ると購読せず、許可の案内が出る", async () => {
  requestPermission.mockResolvedValue("denied");
  const screen = await render(TournamentPush, {
    game: "four-shogi",
    publicKey: key,
    hasSession: true,
    special: true,
  });
  await screen.getByRole("button", { name: "開始を知らせる" }).click();
  await expect
    .element(screen.getByRole("button", { name: "通知が止められています" }))
    .toBeDisabled();
  expect(setGames).not.toHaveBeenCalled();
});

test("iOS のタブでは、押すと追加手順が開く", async () => {
  vi.mocked(pushSupport).mockReturnValue("ios-tab");
  const screen = await render(TournamentPush, {
    game: "four-reversi",
    publicKey: key,
    hasSession: true,
  });
  await screen.getByRole("button", { name: "ホーム画面に追加する方法 ›" }).click();
  await expect
    .element(screen.getByRole("dialog", { name: "ホーム画面に追加して通知を受け取る" }))
    .toBeVisible();
  expect(readGames).not.toHaveBeenCalled();
});

test("非対応ブラウザでは Chrome や Safari を案内する", async () => {
  vi.mocked(pushSupport).mockReturnValue("unsupported");
  const screen = await render(TournamentPush, {
    game: "four-shogi",
    publicKey: key,
    hasSession: true,
  });
  await expect
    .element(
      screen.getByText("このブラウザは通知に対応していません。Chrome や Safari で開いてください。"),
    )
    .toBeVisible();
});

function settings(vapidPublicKey: string | null, canSave = true) {
  return render(NotificationsPage, {
    params: {},
    form: null,
    data: {
      account: { state: "none" },
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      vapidPublicKey,
      canSave,
      member: false,
      settings: { tournaments: true, replies: true, announcements: true },
    },
  });
}

test("公開鍵があれば端末の設定を出し、まだ許可を聞いていなければ案内を出す", async () => {
  const screen = await settings(key);
  await expect
    .element(screen.getByRole("heading", { name: "ブラウザ通知（この端末）" }))
    .toBeVisible();
  await expect
    .element(screen.getByText("オンにすると、ブラウザが通知を受け取ってよいかを聞きます。"))
    .toBeVisible();
  const shogi = screen.getByRole("group", { name: /四人将棋大会の開始/u });
  const enabled = shogi.getByRole("radio", { name: "オン" });
  const disabled = shogi.getByRole("radio", { name: "オフ" });
  vi.mocked(setGames).mockRejectedValue(new Error("offline"));
  await enabled.click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("通知の設定を保存できませんでした。");
  await expect.element(disabled).toBeChecked();
});

test.each([
  ["denied", /ブラウザの設定（アドレス欄/u],
  ["ios-tab", /そこから開いたときだけ通知を選べます/u],
  ["unsupported", /このブラウザは通知に対応していません/u],
] as const)("設定で受け取れない理由を出し、行を無効にする %s", async (support, notice) => {
  vi.mocked(pushSupport).mockReturnValue(support);
  const screen = await settings(key);
  await expect.element(screen.getByText(notice)).toBeVisible();
  const room = screen.getByRole("group", { name: /ルームに人が来た/u });
  await expect.element(room.getByRole("radio", { name: "オン" })).toBeDisabled();
  const shogi = screen.getByRole("group", { name: /四人将棋大会の開始/u });
  await expect.element(shogi.getByRole("radio", { name: "オン" })).toBeDisabled();
});

test("許可済みなら設定の帯に受け取れることを表示する", async () => {
  vi.stubGlobal("Notification", { permission: "granted", requestPermission });
  const screen = await settings(key);
  await expect.element(screen.getByText("このブラウザは通知を受け取れます。")).toBeVisible();
});

test("公開鍵がなくてもルームの通知だけを選べる", async () => {
  const screen = await settings(null);
  const room = screen.getByRole("group", { name: /ルームに人が来た/u });
  const roomOn = room.getByRole("radio", { name: "オン" });
  await roomOn.click();
  await expect.element(roomOn).toBeChecked();
  expect(localSettings.roomNotice).toBe(true);
  expect(requestPermission).toHaveBeenCalledBefore(vi.mocked(ensureRegistration));
  await expect.element(screen.getByRole("group", { name: /大会の開始/u })).not.toBeInTheDocument();
  expect(readGames).not.toHaveBeenCalled();
});

test.each([false, true])(
  "大会ページはセッションがなくても通知を保存できる（特別な回: %s）",
  async (special) => {
    const screen = await render(TournamentPush, {
      game: "four-shogi",
      publicKey: key,
      hasSession: false,
      special,
    });
    await expect.element(screen.getByText(/ログインしていなくても届きます。/u)).toBeVisible();
    await expect.element(screen.getByRole("link", { name: "ログイン" })).not.toBeInTheDocument();
    await expect.element(screen.getByText(/ログインするか、ゲストで/u)).not.toBeInTheDocument();
    await screen
      .getByRole("button", { name: special ? "開始を知らせる" : "毎週の開始を知らせる" })
      .click();
    await expect.poll(() => vi.mocked(invalidateAll).mock.calls.length).toBe(1);
    expect(requestPermission).toHaveBeenCalledBefore(vi.mocked(createGuestSession));
    expect(createGuestSession).toHaveBeenCalledBefore(vi.mocked(setGames));
    expect(setGames).toHaveBeenCalledBefore(vi.mocked(invalidateAll));
  },
);

test("通知設定でもログインの案内なしにゲストで大会の通知を保存できる", async () => {
  const screen = await settings(key, false);
  const card = screen.getByRole("group", { name: "ブラウザ通知（この端末）" });
  await expect.element(card.getByRole("link", { name: "ログイン" })).not.toBeInTheDocument();
  await expect.element(card.getByText(/ログインするか、ゲストで/u)).not.toBeInTheDocument();
  const radio = card
    .getByRole("group", { name: /四人将棋大会の開始/u })
    .getByRole("radio", { name: "オン" });
  await radio.click();
  await expect.poll(() => vi.mocked(invalidateAll).mock.calls.length).toBe(1);
  expect(requestPermission).toHaveBeenCalledBefore(vi.mocked(createGuestSession));
  expect(createGuestSession).toHaveBeenCalledBefore(vi.mocked(setGames));
  expect(setGames).toHaveBeenCalledBefore(vi.mocked(invalidateAll));
  await expect.element(radio).toBeChecked();
});

test.each(["default", "denied"] as const)("許可が %s ならゲストを作らない", async (permission) => {
  requestPermission.mockResolvedValue(permission);
  const screen = await settings(key, false);
  const shogi = screen.getByRole("group", { name: /四人将棋大会の開始/u });
  await shogi.getByRole("radio", { name: "オン" }).click();
  await expect.element(shogi.getByRole("radio", { name: "オフ" })).toBeChecked();
  expect(requestPermission).toHaveBeenCalledOnce();
  expect(createGuestSession).not.toHaveBeenCalled();
  expect(setGames).not.toHaveBeenCalled();
});

test("ゲストを作れなかった場合は購読せずにエラーを表示する", async () => {
  vi.mocked(createGuestSession).mockResolvedValue(new Response(null, { status: 503 }));
  const screen = await settings(key, false);
  const shogi = screen.getByRole("group", { name: /四人将棋大会の開始/u });
  await shogi.getByRole("radio", { name: "オン" }).click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("通知の設定を保存できませんでした。");
  await expect.element(shogi.getByRole("radio", { name: "オフ" })).toBeChecked();
  expect(setGames).not.toHaveBeenCalled();
  expect(invalidateAll).not.toHaveBeenCalled();
});

test("ルームの通知を許可しなければオフに戻す", async () => {
  requestPermission.mockResolvedValue("default");
  const screen = await settings(null);
  const room = screen.getByRole("group", { name: /ルームに人が来た/u });
  await room.getByRole("radio", { name: "オン" }).click();
  await expect.element(room.getByRole("radio", { name: "オフ" })).toBeChecked();
  expect(ensureRegistration).not.toHaveBeenCalled();
});
