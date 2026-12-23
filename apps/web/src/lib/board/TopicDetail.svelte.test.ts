import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";
// oxlint-disable-next-line import/no-unassigned-import -- ルートで読む共通スタイルとトークン。
import "@tetraboard/ui/tokens.css";
// oxlint-disable-next-line import/no-unassigned-import -- 掲示板の見た目で確認する。
import "./board.css";
import TopicDetail from "./TopicDetail.svelte";
import { makePost, makeTopic, now } from "./test-fixtures";
import type { BoardPosting } from "./types";

const origin = "https://tetraboard.test";
const detail = (posting: BoardPosting = "open") => ({
  topic: makeTopic({ replies: 2 }),
  posts: [makePost(1), makePost(2, true), makePost(5)],
  now,
  position: null,
  nextAfter: null,
  posting,
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function show(posting?: BoardPosting, nextAfter: number | null = null) {
  return render(TopicDetail, {
    data: { ...detail(posting), nextAfter },
    origin,
    path: "/board/1",
    refreshAfterOpeningDeletion: vi.fn<() => Promise<void>>(),
  });
}

test("ページをまたぐ欠番を補い、消した返信を同じ行の削除済み表示に替える", async () => {
  const fetchBoard = vi.fn<typeof fetch>(async (input, init) => {
    if (input === "/api/board/topics/1?after=5") {
      return Response.json({
        topic: makeTopic({ replies: 3 }),
        posts: [makePost(7)],
        nextAfter: null,
      });
    }
    if (input === "/api/board/posts/2" && init?.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchBoard);
  const screen = await show("open", 5);
  await expect.element(screen.getByText("#3 この書き込みは削除されました")).toBeVisible();
  await expect.element(screen.getByText("#4 この書き込みは削除されました")).toBeVisible();
  await expect.element(screen.getByText("#1 この書き込みは削除されました")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "続きを読む" }).click();
  await expect.element(screen.getByText("#6 この書き込みは削除されました")).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "返信 3件" })).toBeVisible();

  await screen.getByRole("button", { name: "書き込み #2 の操作" }).click();
  await page.getByRole("button", { name: "消す", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "この書き込みを消しますか？" });
  await dialog.getByRole("button", { name: "消す" }).click();
  await expect.element(screen.getByRole("heading", { name: "返信 2件" })).toBeVisible();
  await expect.element(screen.getByText("#2 この書き込みは削除されました")).toBeVisible();
});

test("本人とほかの人で操作を分け、ゲストにはログインの入口を出す", async () => {
  const screen = await show();
  await screen.getByRole("button", { name: "書き込み #2 の操作" }).click();
  await expect.element(page.getByRole("button", { name: "消す", exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "書き込み #5 の操作" }).click();
  await page.getByRole("button", { name: "通報する" }).click();
  const sheet = page.getByRole("dialog", { name: "書き込みを通報" });
  await expect.element(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "閉じる" }).click();
  await expect.element(sheet).not.toBeInTheDocument();
  await screen.rerender({ data: detail("login_required") });
  await expect.element(screen.getByRole("button", { name: /の操作/ })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("link", { name: "ログインする" }))
    .toHaveAttribute("href", "/login?returnTo=%2Fboard%2F1");
});

test("掲示板の受付停止・利用停止・掲示板だけの停止では、それぞれの案内を返信の欄に出す", async () => {
  const screen = await show("board_closed");
  await expect
    .element(screen.getByText("いまは掲示板の書き込みを受け付けていません。読むことはできます。"))
    .toBeVisible();
  await expect.element(screen.getByRole("textbox", { name: "返信を書く" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "返信する" })).not.toBeInTheDocument();
  await screen.rerender({ data: detail("account_suspended") });
  await expect.element(screen.getByText(/いまは掲示板に書けません。/)).toBeVisible();
  await screen.rerender({ data: detail("board_banned") });
  await expect
    .element(
      screen.getByText(
        "いまは掲示板に書けません。読むことと、自分の書き込みを消すことはできます。",
      ),
    )
    .toBeVisible();
  await expect.element(screen.getByRole("textbox", { name: "返信を書く" })).not.toBeInTheDocument();
});

test("書けないときは、空の大会の話題にも書く口を出さずに案内を出す", async () => {
  const screen = await render(TopicDetail, {
    data: {
      topic: makeTopic({ kind: "tournament", title: null }),
      posts: [],
      now,
      position: null,
      nextAfter: null,
      posting: "board_closed",
    },
    origin,
    path: "/board/1",
    refreshAfterOpeningDeletion: vi.fn<() => Promise<void>>(),
  });
  await expect.element(screen.getByText("まだだれも書いていません")).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "最初に書いてみる" }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByText("いまは掲示板の書き込みを受け付けていません。読むことはできます。"))
    .toBeVisible();
});
