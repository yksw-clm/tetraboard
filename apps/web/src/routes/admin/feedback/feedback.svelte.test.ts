import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import Feedback from "./+page.svelte";

vi.mock("$app/forms", () => ({ enhance: () => {} }));

test("星評価だけに集計と星のリンクを出し、詳細を開くときも絞り込みを保つ", async () => {
  const item = {
    id: "one",
    kind: "rating",
    body: "",
    created_at: 0,
    rating: 4,
    game_id: "shogi",
    match_kind: "practice",
    with_cpu: 1,
  } as const;
  const data = {
    openCount: 0,
    newFeedbackCount: 1,
    testErrorEnabled: false,
    status: "new",
    kind: "rating",
    stars: 4,
    summary: { count: 2, average: 4 },
    list: [item],
    selected: null,
  } as const;
  const screen = await render(Feedback, {
    data: { ...data, list: [item] },
    params: {},
    form: null,
  });
  await expect.element(screen.getByText("この 30 日: 2 件・平均 4.0")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "星 4", exact: true }))
    .toHaveAttribute("aria-current", "page");
  await expect
    .element(screen.getByRole("link", { name: /ひとことなし/ }))
    .toHaveAttribute("href", "/admin/feedback?status=new&kind=rating&stars=4&id=one");
  await expect.element(screen.getByText("将棋・練習・CPU 入り")).toBeVisible();
  await screen.rerender({
    data: { ...data, kind: undefined, stars: undefined, summary: null, list: [item] },
  });
  await expect.element(screen.getByRole("navigation", { name: "星の数" })).not.toBeInTheDocument();
});
