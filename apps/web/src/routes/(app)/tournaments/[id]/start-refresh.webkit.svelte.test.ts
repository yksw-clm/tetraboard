import { invalidate } from "$app/navigation";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import TournamentPlay from "#lib/tournaments/TournamentPlay.svelte";
import type { connectTournamentQueue } from "#lib/tournaments/queue-connection.ts";
import type { PageData } from "./$types";
import Page from "./+page.svelte";

vi.mock("$app/navigation", () => ({
  invalidate: vi.fn<typeof invalidate>(async () => {}),
  goto: vi.fn<() => Promise<void>>(async () => {}),
  replaceState: vi.fn<() => void>(),
}));
vi.mock("#lib/tournaments/queue-connection.ts", () => ({
  connectTournamentQueue: vi.fn<typeof connectTournamentQueue>(),
}));
vi.mock("$app/state", () => ({ page: { url: new URL("https://tetraboard.net/tournaments/49") } }));

const T0 = Date.UTC(2026, 11, 26, 10, 50);
const START = T0 + 60_000;
const CLOSE = START + 115 * 60_000;
const END = START + 120 * 60_000;

function upcoming(now: number) {
  return {
    account: { state: "none" },
    suspension: null,
    bell: { unread: false },
    availableProviders: [],
    version: "current",
    standings: [],
    people: 0,
    champions: [],
    guest: false,
    TournamentPlay: null,
    entryClosesAt: null,
    suspended: false,
    next: null,
    push: false,
    vapidPublicKey: null,
    boardTopic: 12,
    now,
    refreshAt: [START, CLOSE, END],
    event: {
      number: 49,
      title: "第49回 四人将棋大会",
      gameId: "four-shogi",
      kind: "weekly",
      status: "upcoming",
      date: "12月26日(土)",
      start: "20:00",
      end: "22:00",
      lastStart: "21:55",
      clock: "秒読み30秒",
      countdown: "あと 1分",
    },
  } satisfies Extract<PageData, { version: "current" }>;
}

function running(now: number) {
  const data = upcoming(now);
  return {
    ...data,
    TournamentPlay,
    entryClosesAt: CLOSE,
    event: { ...data.event, status: "running" as const, countdown: null },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(T0);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(invalidate).mockClear();
});

test("開始前に開いたページは、開始の時刻を過ぎると読み直して「対局する」を出す", async () => {
  const screen = await render(Page, { data: upcoming(T0) });
  await expect.element(screen.getByRole("button", { name: "対局する" })).not.toBeInTheDocument();
  await vi.advanceTimersByTimeAsync(START - T0);
  expect(invalidate).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3_000);
  expect(invalidate).toHaveBeenCalledExactlyOnceWith("tournament:detail");
  await screen.rerender({ data: running(START + 2_000) });
  await expect.element(screen.getByRole("button", { name: "対局する" })).toBeVisible();
});

test("端末の時計が進んでいても、サーバーの時刻で開始の時刻を待つ", async () => {
  vi.setSystemTime(T0 + 10 * 60_000);
  await render(Page, { data: upcoming(T0) });
  await vi.advanceTimersByTimeAsync(START - T0);
  expect(invalidate).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3_000);
  expect(invalidate).toHaveBeenCalledOnce();
});

test("読み直したページがまだ開始前なら、開始の時刻に合わせ直してもう一度読む", async () => {
  const screen = await render(Page, { data: upcoming(T0) });
  await vi.advanceTimersByTimeAsync(START - T0 + 3_000);
  expect(invalidate).toHaveBeenCalledOnce();
  await screen.rerender({ data: upcoming(START - 500) });
  await vi.advanceTimersByTimeAsync(3_500);
  expect(invalidate).toHaveBeenCalledTimes(2);
});

test("読み直しに失敗したら、間をあけて数回だけやり直す", async () => {
  vi.mocked(invalidate).mockRejectedValue(new Error("offline"));
  await render(Page, { data: upcoming(T0) });
  await vi.advanceTimersByTimeAsync(START - T0 + 3_000);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(invalidate).toHaveBeenCalledTimes(4);
  vi.mocked(invalidate).mockReset();
});

test("眠っていたタブが戻ったとき、開始の時刻を過ぎていれば読み直す", async () => {
  await render(Page, { data: upcoming(T0) });
  // タイマーが止まっていた間に時刻だけ進んだ形にする。
  vi.setSystemTime(START + 5 * 60_000);
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(2_000);
  expect(invalidate).toHaveBeenCalledExactlyOnceWith("tournament:detail");
});
