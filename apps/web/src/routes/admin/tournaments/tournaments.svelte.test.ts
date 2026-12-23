import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 管理画面と同じトークンを使う。
import "@tetraboard/ui/tokens.css";
import Tournaments from "./+page.svelte";
import type { PageData } from "./$types";

test("開催前の行だけ中止でき、中止を確かめる文を出す", async () => {
  const startsAt = Date.UTC(2026, 11, 26, 11);
  const data: PageData = {
    openCount: 0,
    testErrorEnabled: false,
    newFeedbackCount: 0,
    creationOpen: true,
    created: undefined,
    cancelled: undefined,
    view: "upcoming",
    page: 1,
    hasNext: false,
    items: (["upcoming", "running", "closing", "finished", "cancelled"] as const).map(
      (status, index) => ({
        id: String(index),
        number: index + 1,
        kind: "weekly",
        gameId: "four-shogi",
        startsAt,
        endsAt: startsAt + 7_200_000,
        cancelledAt: status === "cancelled" ? startsAt - 1 : null,
        finalizedAt: status === "finished" ? startsAt + 7_200_000 : null,
        settings: { timeControl: { mainMs: 0, byoyomiMs: 30_000 } },
        status,
      }),
    ),
  };
  const screen = await render(Tournaments, { data, params: {}, form: null });
  const buttons = screen.getByRole("button", { name: "中止する…", exact: true });
  await expect.element(buttons).toBeVisible();
  expect(buttons.elements()).toHaveLength(1);
  await buttons.click();
  const dialog = screen.getByRole("dialog");
  await expect
    .element(
      dialog.getByRole("heading", {
        name: "第 1 回 四人将棋（12/26（土）20:00〜22:00）を中止しますか？",
      }),
    )
    .toBeVisible();
  await expect
    .element(
      dialog.getByText(
        "中止は取り消せません。毎週の回は、中止しても作り直されません。一覧と詳細には「中止」と出ます。",
      ),
    )
    .toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "中止する", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "やめる", exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
});
