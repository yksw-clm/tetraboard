import { page, userEvent } from "vitest/browser";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { goto } from "$app/navigation";
import type { Account } from "#lib/auth.ts";
import type { PreviousMatch } from "#lib/lobby/previous-match.ts";
import Page from "./+page.svelte";

vi.mock("$app/navigation", () => ({ goto: vi.fn<() => Promise<void>>() }));

const guest = { state: "guest", id: "guest" } satisfies Account;
const member = { state: "member", id: "member", providers: ["google"] } satisfies Account;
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
  return render(Page, { data: { account, previous: match, availableProviders: [] } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test.each([
  [{ state: "none" }, "TetraBoard へようこそ"],
  [guest, "おかえりなさい、ゲストさん"],
  [member, "おかえりなさい、プレイヤーさん"],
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

test("準備中のゲームも人数で絞り込み、押せるカードにはしない", async () => {
  const screen = await lobby({ state: "none" });
  await expect.element(screen.getByRole("listitem")).toHaveLength(6);
  await expect.element(screen.getByText("準備中", { exact: true })).toHaveLength(4);
  const filters = screen.getByRole("group", { name: "人数で絞り込む" });
  await filters.getByRole("button", { name: "2人", exact: true }).click();
  await expect
    .element(filters.getByRole("button", { name: "2人" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByRole("listitem")).toHaveLength(3);
  await expect.element(screen.getByText("五目並べ", { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("list").getByRole("button")).not.toBeInTheDocument();
  await filters.getByRole("button", { name: "4人", exact: true }).click();
  await expect.element(screen.getByRole("listitem")).toHaveLength(3);
  await expect.element(screen.getByRole("list").getByRole("button")).toHaveLength(2);
});

test("キーボードでシートを開き、既定値から両方なしは選べない", async () => {
  await page.viewport(375, 548);
  const screen = await lobby(guest);
  (screen.getByRole("button", { name: /四人将棋/ }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const dialog = page.getByRole("dialog", { name: "ルームを作る" });
  await expect.element(dialog).toBeVisible();
  const sheet = dialog.element();
  expect(sheet.getBoundingClientRect().bottom).toBe(548);
  expect(sheet.scrollHeight).toBeLessThanOrEqual(sheet.clientHeight);
  const mode = dialog.getByRole("radio", { name: "シングルス" });
  await expect.element(mode).toHaveFocus();
  await expect.element(mode).toBeChecked();
  await expect.element(dialog.getByRole("radio", { name: "5分" })).toBeChecked();
  await expect.element(dialog.getByRole("radio", { name: "30秒" })).toBeChecked();
  const noMain = dialog
    .getByRole("group", { name: "持ち時間" })
    .getByRole("radio", { name: "なし" });
  const noByoyomi = dialog
    .getByRole("group", { name: "秒読み" })
    .getByRole("radio", { name: "なし" });
  await noMain.click();
  await expect.element(noByoyomi).toBeDisabled();
  await dialog.getByRole("radio", { name: "1分" }).click();
  await noByoyomi.click();
  await expect.element(noMain).toBeDisabled();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
});

test("ダブルスでゲストを作成してからルームに入る", async () => {
  await page.viewport(1280, 800);
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ roomId: "room" }));
  vi.stubGlobal("fetch", fetchMock);
  const screen = await lobby({ state: "none" });
  await screen.getByRole("button", { name: /四人将棋/ }).click();
  const dialog = page.getByRole("dialog", { name: "ルームを作る" });
  await expect.element(dialog).toBeVisible();
  expect(dialog.element().getBoundingClientRect().bottom).toBeLessThan(800);
  await dialog.getByRole("radio", { name: "ダブルス" }).click();
  await expect.element(dialog.getByText("2 人ずつのチームで戦います。")).toBeVisible();
  await dialog.getByRole("button", { name: "ルームを作る" }).click();
  await vi.waitFor(() => expect(goto).toHaveBeenCalledWith("/rooms/room"));
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(["/api/session/guest", "/api/rooms"]);
  expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
    gameId: "four-shogi",
    settings: {
      mode: "doubles",
      timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
      threePlayerAttackProhibited: true,
    },
  });
});

test("作成に失敗したときはシートに文を出す", async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", fetchMock);
  const screen = await lobby(guest);
  await screen.getByRole("button", { name: /四人リバーシ/ }).click();
  const dialog = page.getByRole("dialog", { name: "ルームを作る" });
  await dialog.getByRole("button", { name: "ルームを作る" }).click();
  await expect.element(dialog.getByRole("alert")).toHaveTextContent("ルームを作れませんでした。");
  await expect.element(dialog.getByRole("button", { name: "ルームを作る" })).toBeEnabled();
});
