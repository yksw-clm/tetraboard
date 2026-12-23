import { testProfile } from "../../../test/profile.ts";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { goto, invalidateAll } from "$app/navigation";
import type { Account } from "#lib/auth.ts";
import { startLobbyLoad } from "#lib/lobby/lobby-loads.ts";
import type { PreviousMatch } from "#lib/lobby/previous-match.ts";
import type { RatingPoint } from "#lib/mypage/records.ts";
import Page from "./+page.svelte";

vi.mock("$app/state", () => ({ page: { url: new URL("/", location.origin) } }));

vi.mock("$app/navigation", () => ({
  goto: vi.fn<() => Promise<void>>(),
  invalidate: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  invalidateAll: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

const guest = { state: "guest", id: "guest", profile: testProfile("guest") } satisfies Account;
const member = {
  state: "member",
  id: "member",
  profile: testProfile("member", true),
  providers: ["google"],
} satisfies Account;
const previous: PreviousMatch = {
  gameId: "four-shogi",
  endedAt: Date.UTC(2026, 11, 19, 16),
  kind: "cpu",
  settings: {
    mode: "singles",
    threePlayerAttackProhibited: true,
    timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
  },
  seat: 2,
  cpus: [{ seat: 0, level: 1 }],
};

function lobby(
  account: Account,
  match: PreviousMatch | null = null,
  favorites: string[] = [],
  ratings: RatingPoint[] = [],
) {
  return render(Page, {
    data: {
      account,
      announcement: null,
      now: 0,
      boardTopics: null,
      previous: match,
      rooms: [],
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      favorites,
      ratings,
    },
  });
}

test("ゲームのカードは公開レートと認定中の局数を表示し、読み上げに説明を付ける", async () => {
  const screen = await lobby(
    member,
    null,
    [],
    [
      { gameId: "shogi", rating: 1523, games: 5 },
      { gameId: "reversi", rating: 1460, games: 2 },
    ],
  );
  const rated = screen.getByRole("link", { name: "2人 将棋 レート 1523", exact: true });
  const placing = screen.getByRole("link", { name: "2人 リバーシ 認定中 2/5局", exact: true });
  await expect.element(rated.getByText("1523", { exact: true })).toBeVisible();
  await expect.element(placing.getByText("2/5局", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "4人 四人将棋", exact: true }))
    .toBeVisible();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test.each([
  [{ state: "none" }, "TetraBoard へようこそ"],
  [guest, "おかえりなさい、ゲストuestさん"],
  [member, "おかえりなさい、プレイヤーmberさん"],
] satisfies [Account, string][])("本人の状態 %j に合わせてあいさつする", async (account, title) => {
  const screen = await lobby(account);
  await expect.element(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
  const welcome = screen.getByText("登録しなくても", { exact: false });
  await expect.element(welcome).toHaveLength(account.state === "none" ? 1 : 0);
  await expect.element(screen.getByText("前回の続きから")).not.toBeInTheDocument();
});

test("前回がレート戦ならゲームのページへ移る操作だけを出す", async () => {
  const screen = await lobby(member, {
    kind: "rated",
    gameId: "four-shogi",
    endedAt: previous.endedAt,
  });
  await expect.element(screen.getByText("前回はレート戦・12/20")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "もう一度マッチング" }))
    .toHaveAttribute("href", "/games/four-shogi?rated=1");
  await expect.element(screen.getByRole("button", { name: "もう一局" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "友達を呼ぶ" })).not.toBeInTheDocument();
});

test("前回に CPU がいなければもう一局だけを出す", async () => {
  const screen = await lobby(member, { ...previous, kind: "friends", cpus: [] });
  await expect.element(screen.getByText("前回は友達と・12/20")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "もう一局" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "友達を呼ぶ" })).not.toBeInTheDocument();
});

test("公開ルームがあるときだけ見出しを出す", async () => {
  const empty = await lobby(guest);
  await expect.element(empty.getByRole("heading", { name: "公開ルーム" })).not.toBeInTheDocument();
  await empty.unmount();
  const screen = await render(Page, {
    data: {
      account: guest,
      announcement: null,
      now: 0,
      boardTopics: null,
      previous: null,
      favorites: [],
      ratings: [],
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      rooms: [
        {
          roomId: "room",
          gameId: "reversi",
          name: "ルーム",
          status: "playing",
          openSeats: 0,
          mine: false,
          seats: [
            { kind: "human", host: true },
            { kind: "cpu", host: false },
          ],
        },
      ],
    },
  });
  await expect.element(screen.getByRole("heading", { name: "公開ルーム" })).toBeVisible();
});

test.each([true, false])("前回の設定で作成する（CPU を引き継ぐ: %s）", async (withCpus) => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ roomId: "room" }));
  vi.stubGlobal("fetch", fetchMock);
  const screen = await lobby(guest, previous);
  await expect.element(screen.getByText("前回は CPU 戦・12/20")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "もう一局" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "友達を呼ぶ" })).toBeVisible();
  await screen.getByRole("button", { name: withCpus ? "もう一局" : "友達を呼ぶ" }).click();
  await vi.waitFor(() => expect(goto).toHaveBeenCalledWith("/rooms/room"));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
    gameId: previous.gameId,
    settings: previous.settings,
    ...(withCpus ? { seat: previous.seat, cpus: previous.cpus } : {}),
  });
});

test("前回がリバーシの CPU 戦なら、前回の設定と CPU 席でもう一局できる", async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ roomId: "room" }));
  vi.stubGlobal("fetch", fetchMock);
  const settings = { timeControl: { mainMs: 60_000, byoyomiMs: 30_000 } };
  const screen = await lobby(guest, { ...previous, gameId: "reversi", settings, seat: 1 });
  await expect.element(screen.getByRole("button", { name: "もう一局" })).toBeVisible();
  await screen.getByRole("button", { name: "もう一局" }).click();
  await vi.waitFor(() => expect(goto).toHaveBeenCalledWith("/rooms/room"));
  expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
    gameId: "reversi",
    settings,
    seat: 1,
    cpus: previous.cpus,
  });
});

test("ゲームを人数で絞り込み、どのカードも押せる", async () => {
  const screen = await lobby({ state: "none" });
  await expect.element(screen.getByRole("listitem")).toHaveLength(6);
  await expect.element(screen.getByText("準備中", { exact: true })).toHaveLength(0);
  const filters = screen.getByRole("group", { name: "絞り込む" });
  await expect.element(filters.getByRole("button")).toHaveLength(4);
  await filters.getByRole("button", { name: "2人", exact: true }).click();
  await expect
    .element(filters.getByRole("button", { name: "2人" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByRole("listitem")).toHaveLength(3);
  await expect.element(screen.getByRole("list").getByRole("link")).toHaveLength(3);
  await expect
    .element(screen.getByRole("link", { name: /五目並べ/ }))
    .toHaveAttribute("href", "/games/gomoku");
  await expect
    .element(screen.getByRole("link", { name: /将棋/ }))
    .toHaveAttribute("href", "/games/shogi");
  await expect
    .element(screen.getByRole("link", { name: /リバーシ/ }))
    .toHaveAttribute("href", "/games/reversi");
  await filters.getByRole("button", { name: "4人", exact: true }).click();
  await expect.element(screen.getByRole("listitem")).toHaveLength(3);
  await expect.element(screen.getByRole("list").getByRole("link")).toHaveLength(3);
  await expect
    .element(screen.getByRole("link", { name: /四人将棋/ }))
    .toHaveAttribute("href", "/games/four-shogi");
  await expect
    .element(screen.getByRole("link", { name: /四人リバーシ/ }))
    .toHaveAttribute("href", "/games/four-reversi");
  await expect
    .element(screen.getByRole("link", { name: /四人五目並べ/ }))
    .toHaveAttribute("href", "/games/four-gomoku");
});

test("トップに WebSite の構造化データを出す", async () => {
  await lobby({ state: "none" });
  const script = document.head.querySelector('script[type="application/ld+json"]');
  expect(JSON.parse(script!.textContent!)).toEqual({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "TetraBoard",
    url: location.origin + "/",
  });
});

function star(screen: Awaited<ReturnType<typeof lobby>>, name: string) {
  return screen.getByRole("button", { name: `${name}をお気に入りにする`, exact: true });
}

async function pressStar(button: ReturnType<typeof star>) {
  (button.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
}

const saved = () => new Response(null, { status: 204 });

test("お気に入りと残りをそれぞれ一覧の順で並べ、外すと元の順に戻す", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async () => saved()),
  );
  const screen = await lobby(member, null, ["reversi", "gomoku"]);
  const links = () =>
    screen
      .getByRole("list")
      .getByRole("link")
      .all()
      .map((link) => link.element().getAttribute("href"));
  expect(links()).toEqual(
    ["gomoku", "reversi", "four-shogi", "four-reversi", "shogi", "four-gomoku"].map(
      (id) => `/games/${id}`,
    ),
  );
  await expect.element(screen.getByText("★を付けると先頭に")).not.toBeInTheDocument();
  const button = star(screen, "五目並べ");
  await expect.element(button).toHaveAttribute("aria-pressed", "true");
  const locationBefore = location.href;
  await button.click();
  await expect.element(button).toHaveAttribute("aria-pressed", "false");
  await expect.element(button).toHaveFocus();
  expect(links()).toEqual(
    ["reversi", "four-shogi", "four-reversi", "gomoku", "shogi", "four-gomoku"].map(
      (id) => `/games/${id}`,
    ),
  );
  expect(location.href).toBe(locationBefore);
  expect(goto).not.toHaveBeenCalled();

  const filter = screen.getByRole("button", { name: "お気に入り", exact: true });
  await filter.click();
  await expect.element(screen.getByRole("listitem")).toHaveLength(1);
  await pressStar(star(screen, "リバーシ"));
  await expect.element(filter).toHaveFocus();
  await expect.element(screen.getByRole("listitem")).toHaveLength(0);
  await expect.element(screen.getByText("★を付けると先頭に")).toBeVisible();
});

test("お気に入りが空でも絞り込めて、案内からすべてに戻れる", async () => {
  const screen = await lobby(member);
  await expect.element(screen.getByText("★を付けると先頭に")).toBeVisible();
  await screen.getByRole("button", { name: "お気に入り", exact: true }).click();
  await expect.element(screen.getByText("★を付けたゲームが、ここに並びます。")).toBeVisible();
  await expect.element(screen.getByText("カードの右上の☆を押すと付けられます。")).toBeVisible();
  await screen.getByRole("button", { name: "すべてのゲームを見る" }).click();
  await expect
    .element(screen.getByRole("button", { name: "すべて", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByRole("listitem")).toHaveLength(6);
});

test("ゲストを一度だけ作り、作成を待って最後の状態を保存してから読み直す", async () => {
  const guestResponse = Promise.withResolvers<Response>();
  const writeResponse = Promise.withResolvers<Response>();
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(guestResponse.promise)
    .mockReturnValueOnce(writeResponse.promise);
  vi.stubGlobal("fetch", fetchMock);
  const screen = await lobby({ state: "none" });
  const shogi = star(screen, "将棋");
  const reversi = star(screen, "リバーシ");
  await pressStar(shogi);
  await pressStar(reversi);
  await pressStar(shogi);
  await expect.element(shogi).toHaveAttribute("aria-pressed", "false");
  await expect.element(reversi).toHaveAttribute("aria-pressed", "true");
  expect(fetchMock.mock.calls).toEqual([["/api/session/guest", { method: "POST" }]]);

  guestResponse.resolve(new Response(null, { status: 201 }));
  await vi.waitFor(() =>
    expect(fetchMock.mock.calls).toEqual([
      ["/api/session/guest", { method: "POST" }],
      ["/api/account/favorite-games/reversi", { method: "PUT" }],
    ]),
  );
  expect(invalidateAll).not.toHaveBeenCalled();
  writeResponse.resolve(saved());
  await vi.waitFor(() => expect(invalidateAll).toHaveBeenCalledTimes(1));
  await screen.rerender({
    data: {
      account: guest,
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      rooms: [],
      announcement: null,
      now: 0,
      boardTopics: null,
      previous: null,
      favorites: ["shogi"],
      ratings: [],
    },
  });
  await expect.element(shogi).toHaveAttribute("aria-pressed", "true");
  await expect.element(reversi).toHaveAttribute("aria-pressed", "false");
});

test("同じゲームは送信を重ねず、三度押した結果と異なるときだけ続けて保存する", async () => {
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  vi.stubGlobal("fetch", fetchMock);
  const screen = await lobby(member);
  const shogi = star(screen, "将棋");
  await pressStar(shogi);
  await pressStar(shogi);
  await pressStar(shogi);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/account/favorite-games/shogi", {
    method: "PUT",
  });
  await screen.rerender({
    data: {
      account: member,
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      rooms: [],
      announcement: null,
      now: 0,
      boardTopics: null,
      previous: null,
      favorites: ["reversi"],
      ratings: [],
    },
  });
  await expect.element(star(screen, "リバーシ")).toHaveAttribute("aria-pressed", "true");
  await expect.element(shogi).toHaveAttribute("aria-pressed", "true");
  first.resolve(saved());
  // 一度目の応答を処理した後、次の押下で外せる。
  await pressStar(shogi);
  expect(fetchMock.mock.calls).toEqual([
    ["/api/account/favorite-games/shogi", { method: "PUT" }],
    ["/api/account/favorite-games/shogi", { method: "DELETE" }],
  ]);
  await pressStar(shogi);
  second.resolve(saved());
  fetchMock.mockResolvedValue(saved());
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  expect(fetchMock).toHaveBeenLastCalledWith("/api/account/favorite-games/shogi", {
    method: "PUT",
  });
  await expect.element(shogi).toHaveAttribute("aria-pressed", "true");
});

test("保存より前に始まった読み直しは★を戻さず、保存のあとに始まった読み直しは反映する", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async () => saved()),
  );
  const screen = await lobby(member);
  const shogi = star(screen, "将棋");
  const data = (favorites: string[]) => ({
    data: {
      account: member,
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      rooms: [],
      announcement: null,
      now: 0,
      boardTopics: null,
      previous: null,
      favorites,
      ratings: [],
    },
  });
  startLobbyLoad();
  await pressStar(shogi);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  // 押す前に始まった読み直しが、保存のあとに届く。
  await screen.rerender(data([]));
  await expect.element(shogi).toHaveAttribute("aria-pressed", "true");
  // 保存のあとに始まった読み直しは、そのまま反映する（ほかの端末で外した場合など）。
  startLobbyLoad();
  await screen.rerender(data([]));
  await expect.element(shogi).toHaveAttribute("aria-pressed", "false");
});

test("保存に失敗すると確認済みの状態に戻し、次の成功で案内を消す", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(saved()),
  );
  const screen = await lobby(member, null, ["shogi"]);
  const shogi = star(screen, "将棋");
  await pressStar(shogi);
  const status = screen.getByRole("status");
  await expect.element(status).toHaveTextContent("お気に入りを保存できませんでした。");
  await expect.element(shogi).toHaveAttribute("aria-pressed", "true");
  await pressStar(shogi);
  await expect.element(status).toBeEmptyDOMElement();
  await expect.element(shogi).toHaveAttribute("aria-pressed", "false");
});

test("ゲストを作れなければすべて元に戻し、次の押下で作り直す", async () => {
  const first = Promise.withResolvers<Response>();
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(saved());
  vi.stubGlobal("fetch", fetchMock);
  const screen = await lobby({ state: "none" });
  const shogi = star(screen, "将棋");
  const reversi = star(screen, "リバーシ");
  await pressStar(shogi);
  await pressStar(reversi);
  first.reject(new TypeError("network"));
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("お気に入りを保存できませんでした。");
  await expect.element(shogi).toHaveAttribute("aria-pressed", "false");
  await expect.element(reversi).toHaveAttribute("aria-pressed", "false");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await pressStar(reversi);
  await vi.waitFor(() => expect(invalidateAll).toHaveBeenCalledTimes(1));
  expect(fetchMock.mock.calls).toEqual([
    ["/api/session/guest", { method: "POST" }],
    ["/api/session/guest", { method: "POST" }],
    ["/api/account/favorite-games/reversi", { method: "PUT" }],
  ]);
});

test("並べ替え直後のポインターは無視し、キーボードと待った後のポインターは受け付ける", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(100);
  try {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(saved()));
    const screen = await lobby(member);
    const selected = star(screen, "将棋");
    const other = star(screen, "リバーシ");
    const pointer = (button: typeof selected) =>
      button.element().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    pointer(selected);
    await expect.element(selected).toHaveAttribute("aria-pressed", "true");
    pointer(other);
    await expect.element(other).toHaveAttribute("aria-pressed", "false");
    await pressStar(other);
    await expect.element(other).toHaveAttribute("aria-pressed", "true");
    clock.mockReturnValue(500);
    pointer(other);
    await expect.element(other).toHaveAttribute("aria-pressed", "false");
  } finally {
    clock.mockRestore();
  }
});
