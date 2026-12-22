import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import { WEEK_MS, type NumbersWeek } from "#lib/admin/numbers.ts";
import NumbersPage from "./+page.svelte";

// 画面のための例の数。古い週から。2026-12-21 は月曜。
const monday = Date.parse("2026-12-20T15:00:00Z");
const weeks: NumbersWeek[] = Array.from({ length: 8 }, (_, index) => ({
  start: monday - (7 - index) * WEEK_MS,
  partial: index === 7,
  visits: null,
  players: 10 + index,
  cpuOnly: 20 + index,
  humans: 30 + index,
  logins: index < 5 ? null : index,
  retention: index === 0 ? null : 0.25,
}));

const cells = (row: Element | undefined) =>
  [...(row?.querySelectorAll("td") ?? [])].map((cell) => cell.textContent);

function data(view: "table" | "chart", usage: "ok" | "off" | "error" = "ok") {
  return {
    openCount: 0,
    newFeedbackCount: 0,
    testErrorEnabled: false,
    view,
    numbers: { weeks, usage },
  };
}

test("表は新しい週から並べ、数え始める前の週は — にする", async () => {
  const screen = await render(NumbersPage, { data: data("table"), form: undefined, params: {} });
  await expect
    .element(screen.getByRole("link", { name: "表" }))
    .toHaveAttribute("aria-current", "page");
  await expect
    .element(screen.getByRole("link", { name: "グラフ" }))
    .toHaveAttribute("href", "?view=chart");
  const rows = screen.getByRole("row").elements().slice(1);
  expect(rows.map((row) => row.querySelector("th")?.textContent?.replace(/\s+/g, ""))).toEqual([
    "12/21〜途中",
    "12/14〜",
    "12/7〜",
    "11/30〜",
    "11/23〜",
    "11/16〜",
    "11/9〜",
    "11/2〜",
  ]);
  expect(cells(rows[0])).toEqual(["—", "17", "27", "37", "7", "25%"]);
  expect(cells(rows[7])).toEqual(["—", "10", "20", "30", "—", "—"]);
  await expect.element(screen.getByText("訪問（おおよそ）")).toBeVisible();
});

test("グラフは数字ごとに 1 つずつ描き、最新の週の値を文字でも出す", async () => {
  const screen = await render(NumbersPage, {
    data: data("chart", "error"),
    form: undefined,
    params: {},
  });
  await expect
    .element(screen.getByRole("link", { name: "グラフ" }))
    .toHaveAttribute("aria-current", "page");
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("訪問とログインを読めませんでした。少し待って読み込み直してください。");
  const charts = screen.getByRole("img").elements();
  expect(charts.map((chart) => chart.getAttribute("aria-label"))).toEqual([
    "訪問（おおよそ）の週ごとの線グラフ。訪問はまだありません。数字は表のタブで読めます。",
    "遊んだ人の週ごとの線グラフ。遊んだ人は 12/14 の週に 16。数字は表のタブで読めます。",
    "対局の週ごとの線グラフ。人間 2 人以上は 12/14 の週に 36。CPU 戦だけは 12/14 の週に 26。数字は表のタブで読めます。",
    "ログインの週ごとの線グラフ。ログインは 12/14 の週に 6。数字は表のタブで読めます。",
    "続けて来た割合の週ごとの線グラフ。続けて来た割合は 12/14 の週に 25%。数字は表のタブで読めます。",
  ]);
  // ログインは数え始める前の週に点を打たない。今週の点は白抜き。
  const login = charts[3];
  expect(login?.querySelectorAll("circle")).toHaveLength(3);
  expect(login?.querySelector("circle:last-of-type")?.getAttribute("fill")).toBe(
    "var(--c-surface)",
  );
});
