import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 管理画面と同じトークンを使う。
import "@tetraboard/ui/tokens.css";
import Reports from "./+page.svelte";
import type { PageData } from "./$types";

test("対象へのリンクを出し、未対応のルーム名にだけ戻す操作を出す", async () => {
  const item = {
    kind: "room_name",
    id: "0000000001",
    roomId: "0000000001",
    gameId: "four-reversi",
    name: "通報された名前",
    playerId: undefined,
    currentName: undefined,
    snapshot: { name: "通報された名前", status: "waiting", hostId: "test-host" },
    members: 1,
    guests: 0,
    createdAt: 0,
  } as const;
  const data: PageData = {
    openCount: 1,
    testErrorEnabled: false,
    newFeedbackCount: 0,
    status: "open",
    list: [item],
    selected: null,
  };
  const screen = await render(Reports, { data, params: {}, form: null });
  await expect
    .element(screen.getByRole("link", { name: /通報された名前/ }))
    .toHaveAttribute("href", "/admin/reports?status=open&target=room_name%3A0000000001");
  await expect.element(screen.getByText("一覧から対象を選んでください")).toBeVisible();

  const selected = { ...item, reports: [], actions: [] };
  await screen.rerender({ data: { ...data, selected } });
  await expect.element(screen.getByRole("heading", { name: "通報された名前" })).toBeVisible();
  await screen.getByRole("button", { name: "ルーム名を戻す" }).click();
  const dialog = screen.getByRole("dialog");
  await expect
    .element(dialog.getByText("ルーム名を「四人リバーシの部屋」に戻しますか？"))
    .toBeVisible();
  await dialog.getByRole("button", { name: "戻る", exact: true }).click();

  await screen.rerender({ data: { ...data, selected: { ...selected, kind: "account" } } });
  await expect.element(screen.getByRole("button", { name: "対応済みにする" })).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "ルーム名を戻す" }))
    .not.toBeInTheDocument();

  await screen.rerender({ data: { ...data, status: "resolved", selected } });
  await expect
    .element(screen.getByRole("button", { name: "対応済みにする" }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("heading", { name: "対応の記録" })).toBeVisible();
});
