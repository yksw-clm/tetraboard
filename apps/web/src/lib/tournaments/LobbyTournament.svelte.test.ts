import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import LobbyTournament from "./LobbyTournament.svelte";
import type { EntryTournament } from "./entry.ts";

const jst = (text: string) => Date.parse(`${text}+09:00`);
const shogi: EntryTournament = {
  number: 87,
  gameId: "four-shogi",
  title: "第87回 四人将棋大会",
  startsAt: jst("2026-12-26T20:00"),
  endsAt: jst("2026-12-26T22:00"),
  lastStartAt: jst("2026-12-26T21:55"),
  clock: "秒読み30秒",
};

afterEach(() => {
  vi.useRealTimers();
});

test("開いたままでも、始まりと最後の開始の時刻で札が替わる", async () => {
  const now = jst("2026-12-26T19:59:30");
  vi.useFakeTimers({ now, toFake: ["Date", "setTimeout", "clearTimeout"] });
  const screen = await render(LobbyTournament, { props: { events: [shogi], now } });
  const link = screen.getByRole("link", { name: /第87回 四人将棋大会/ });
  await expect.element(link).toHaveAttribute("href", "/tournaments/87");
  await expect.element(screen.getByText("今日 20:00から・あと 1分")).toBeVisible();
  await expect.element(screen.getByText("20:00〜22:00")).toBeVisible();
  await expect.element(screen.getByText("秒読み30秒")).toBeVisible();

  await vi.advanceTimersByTimeAsync(31_000);
  await expect.element(screen.getByText("いま開催中・22:00 まで")).toBeVisible();
  await expect.element(screen.getByText("対局する")).toBeVisible();

  // 次の読み直しは 1 分以内に来る。
  vi.setSystemTime(jst("2026-12-26T21:54:59"));
  await vi.advanceTimersByTimeAsync(61_000);
  await expect.element(screen.getByText("受付は 21:55 まで・結果待ち")).toBeVisible();
  await expect.element(screen.getByText("順位を見る")).toBeVisible();
});

test("数日先の回は日付と残りの時間を出し、出す回がなければ何も出さない", async () => {
  const now = jst("2026-12-24T12:00");
  vi.useFakeTimers({ now, toFake: ["Date", "setTimeout", "clearTimeout"] });
  const screen = await render(LobbyTournament, { props: { events: [shogi], now } });
  await expect.element(screen.getByText("次の大会・あと 2日 8時間")).toBeVisible();
  await expect.element(screen.getByText("12月26日(土) 20:00〜22:00")).toBeVisible();

  await screen.rerender({ events: [] });
  await expect.element(screen.getByRole("link")).not.toBeInTheDocument();
});
