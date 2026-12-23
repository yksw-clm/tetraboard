import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render } from "vitest-browser-svelte";
import TournamentPlay from "./TournamentPlay.svelte";
import type { QueueState } from "./queue-state";

const { connect, cancel, goto, replaceState, rejected, page } = vi.hoisted(() => ({
  connect:
    vi.fn<
      (number: number, events: { state: (state: QueueState) => void }) => { cancel: () => void }
    >(),
  cancel: vi.fn<() => void>(),
  goto: vi.fn<(href: string) => Promise<void>>().mockResolvedValue(undefined),
  replaceState: vi.fn<(url: URL, state: App.PageState) => void>(),
  rejected: vi.fn<(title: string) => void>(),
  page: { url: new URL("https://example.test/tournaments/49"), state: {} },
}));

vi.mock("./queue-connection", () => ({ connectTournamentQueue: connect }));
vi.mock("$app/navigation", () => ({ goto, replaceState }));
vi.mock("$app/state", () => ({ page }));
vi.mock("#lib/suspension/context.ts", () => ({ useSuspensionNotice: () => ({ rejected }) }));

function mount(options: { entryClosesAt?: number; suspended?: boolean } = {}) {
  connect.mockReturnValue({ cancel });
  return render(TournamentPlay, {
    number: 49,
    account: { state: "none" },
    entryClosesAt: Date.now() + 60 * 60_000,
    suspended: false,
    ...options,
  });
}

function emit(state: QueueState) {
  connect.mock.lastCall![1].state(state);
}

const departure = Date.UTC(2026, 11, 26, 11, 15);
const waiting = {
  type: "waiting",
  people: 3,
  nextDepartureAt: departure,
  lastDepartureAt: departure + 50 * 60_000,
  paused: false,
  waitingRoom: true,
} as const;

afterEach(async () => {
  await cleanup();
  vi.clearAllMocks();
  page.url = new URL("https://example.test/tournaments/49");
});

test("「対局する」で並び、待機の文と席を表示して取り消せる", async () => {
  const screen = await mount();
  await expect
    .element(screen.getByText("5分ごとに始まります。4人そろえば、すぐ始まります。"))
    .toBeVisible();
  expect(connect).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "対局する" }).click();
  emit({ ...waiting, clockOffset: departure - 130_000 - Date.now() });
  await expect.element(screen.getByRole("timer")).toHaveTextContent("次の開始まで 2:10 · いま 3人");
  await expect.element(screen.getByText("このページを離れると、待つのをやめます。")).toBeVisible();
  await expect.element(screen.getByText("組めると、待っているルームの席は外れます")).toBeVisible();
  expect(screen.container.querySelectorAll(".seats .avatar")).toHaveLength(4);
  await screen.getByRole("button", { name: "やめる" }).click();
  expect(cancel).toHaveBeenCalledOnce();
  await expect.element(screen.getByRole("button", { name: "対局する" })).toBeVisible();
});

test("1 人のとき次の開始を日本時間で示し、組めたらルームへ移る", async () => {
  const screen = await mount();
  await screen.getByRole("button", { name: "対局する" }).click();
  emit({ ...waiting, people: 1, clockOffset: departure - 130_000 - Date.now() });
  await expect
    .element(
      screen.getByText(
        "ほかの人が来なければ、20:15 に CPU 3人と始まります。4人そろえば、すぐ始まります。",
      ),
    )
    .toBeVisible();
  emit({ type: "room", roomId: "room-id" });
  await expect.element(screen.getByText("組めました")).toBeVisible();
  expect(goto).toHaveBeenCalledWith("/rooms/room-id");
});

test("ほかの対局を指しているときルームに戻れる", async () => {
  const screen = await mount();
  await screen.getByRole("button", { name: "対局する" }).click();
  emit({ type: "playing", roomId: "other-room" });
  await expect.element(screen.getByText("ほかの対局を指しています")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "対局へ戻る" }))
    .toHaveAttribute("href", "/rooms/other-room");
});

test.each(["initial", "queued"])("受け付けを閉じたらボタンを出さない（%s）", async (when) => {
  const screen = await mount(when === "initial" ? { entryClosesAt: Date.now() - 1000 } : {});
  if (when === "queued") {
    await screen.getByRole("button", { name: "対局する" }).click();
    emit({ type: "closed" });
  }
  await expect.element(screen.getByText("このあとは対局を始めません")).toBeVisible();
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});

test.each([true, false])("利用停止中は並べない（読み込み時に判明=%s）", async (suspended) => {
  const screen = await mount({ suspended });
  if (!suspended) {
    await screen.getByRole("button", { name: "対局する" }).click();
    emit({ type: "suspended" });
  }
  expect(rejected.mock.calls).toEqual(suspended ? [] : [["大会に参加できません"]]);
  await expect
    .element(screen.getByText("利用を止めている間は、大会に参加できません。"))
    .toBeVisible();
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});

test("play=1 なら待ち始めて URL から印を消し、pagehide で取り消す", async () => {
  page.url.search = "?play=1&keep=1";
  await mount();
  expect(connect).toHaveBeenCalledOnce();
  expect(replaceState).toHaveBeenCalledWith(
    new URL("https://example.test/tournaments/49?keep=1"),
    {},
  );
  window.dispatchEvent(new Event("pagehide"));
  expect(cancel).toHaveBeenCalledOnce();
});
