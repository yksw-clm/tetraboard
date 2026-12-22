import { testProfile } from "../../../test/profile.ts";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { goto } from "$app/navigation";
import type { Account } from "#lib/auth.ts";
import type { PreviousMatch } from "#lib/lobby/previous-match.ts";
import Page from "./+page.svelte";

vi.mock("$app/state", () => ({ page: { url: new URL("/", location.origin) } }));

vi.mock("$app/navigation", () => ({
  goto: vi.fn<() => Promise<void>>(),
  invalidate: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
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

function lobby(account: Account, match: PreviousMatch | null = null) {
  return render(Page, { data: { account, previous: match, rooms: [], availableProviders: [] } });
}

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
      previous: null,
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
  const filters = screen.getByRole("group", { name: "人数で絞り込む" });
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
