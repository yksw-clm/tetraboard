import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 管理画面と同じトークンを使う。
import "@tetraboard/ui/tokens.css";
import { avatarPresets } from "#lib/profile/avatars.ts";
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
    suspension: null,
    boardBan: null,
  };
  const screen = await render(Reports, { data, params: {}, form: null });
  await expect
    .element(screen.getByRole("link", { name: /通報された名前/ }))
    .toHaveAttribute("href", "/admin/reports?status=open&target=room_name%3A0000000001");
  await expect.element(screen.getByText("一覧から対象を選んでください")).toBeVisible();

  const selected = {
    ...item,
    currentAvatar: undefined,
    currentCover: null,
    boardPost: null,
    boardAuthorId: null,
    reports: [],
    actions: [],
  };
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

  const accountItem = {
    ...selected,
    kind: "account" as const,
    snapshot: { ...selected.snapshot, avatarImage: "reported" },
  };
  await screen.rerender({
    data: {
      ...data,
      list: [accountItem],
      selected: {
        ...accountItem,
        currentAvatar: { kind: "image", id: "current", fallback: avatarPresets[0].id },
        currentCover: "replacement-cover",
        reports: [
          {
            id: "new",
            accountId: "viewer",
            member: true,
            deleted: false,
            reason: "inappropriate_avatar",
            note: null,
            name: accountItem.name,
            avatarImage: "reported",
            coverImage: "unrelated-cover",
            createdAt: 1,
          },
          {
            id: "old",
            accountId: "other-viewer",
            member: true,
            deleted: false,
            reason: "inappropriate_cover",
            note: null,
            name: accountItem.name,
            avatarImage: "previous",
            coverImage: "cover",
            createdAt: 0,
          },
        ],
      },
    },
  });
  const detail = screen.getByRole("region", { name: "通報の詳細" });
  await expect
    .element(detail.getByAltText("今のアイコン"))
    .toHaveAttribute("src", "/admin/images/avatars/current");
  expect(
    detail
      .getByAltText("通報の時点のアイコン")
      .elements()
      .map((image) => image.getAttribute("src")),
  ).toEqual(["/admin/images/avatars/reported", "/admin/images/avatars/previous"]);
  expect(
    screen.getByRole("region", { name: "通報の対象" }).element().querySelector("img"),
  ).toBeNull();
  await expect
    .element(detail.getByAltText("今のカバー画像"))
    .toHaveAttribute("src", "/admin/images/covers/replacement-cover");
  expect(
    detail.element().querySelector('img[src="/admin/images/covers/unrelated-cover"]'),
  ).toBeNull();
  await screen.getByRole("button", { name: "アイコンを戻す" }).click();
  await expect
    .element(screen.getByRole("dialog").getByRole("button", { name: "アイコンを戻す" }))
    .toBeVisible();

  await expect
    .element(detail.getByAltText("通報の時点のカバー画像"))
    .toHaveAttribute("src", "/admin/images/covers/cover");
  await screen.getByRole("dialog").getByRole("button", { name: "戻る" }).click();
  await screen.getByRole("button", { name: "カバー画像を外す" }).click();
  await expect
    .element(screen.getByRole("dialog").getByRole("button", { name: "カバー画像を外す" }))
    .toHaveAttribute("formaction", "?/resetCover&status=open&target=account%3A0000000001");

  await screen.rerender({ data: { ...data, status: "resolved", selected } });
  await expect
    .element(screen.getByRole("button", { name: "対応済みにする" }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("heading", { name: "対応の記録" })).toBeVisible();
});

test("書き込みの写しと運営の操作を表示する", async () => {
  const item = {
    kind: "board_post",
    id: "00000000-0000-4000-8000-000000000001",
    roomId: null,
    gameId: null,
    name: "書いた人の名前",
    playerId: undefined,
    currentName: undefined,
    snapshot: {
      body: "一行目\n二行目",
      topicId: 42,
      topicKind: "free",
      seq: 2,
      createdAt: 0,
      status: "waiting",
    },
    members: 1,
    guests: 0,
    createdAt: 0,
  } as const;
  const selected = {
    ...item,
    currentAvatar: undefined,
    currentCover: null,
    boardPost: { deleted_by: null, title: "今の題", topic_deleted_at: null },
    boardAuthorId: "writer",
    reports: [],
    actions: [],
  };
  const data: PageData = {
    openCount: 1,
    testErrorEnabled: false,
    newFeedbackCount: 0,
    status: "open",
    list: [item],
    selected,
    suspension: null,
    boardBan: {
      id: "writer",
      name: item.name,
      handle: "writer",
      state: { active: null, blocked: null, count: 0, lastMemo: null, now: 0 },
    },
  };
  const screen = await render(Reports, { data, params: {}, form: null });
  await expect.element(screen.getByRole("link", { name: /書いた人の名前.*一行目/ })).toBeVisible();
  const detail = screen.getByRole("region", { name: "通報の詳細" });
  await expect.element(detail.getByText("話題の題 今の題")).toBeVisible();
  await expect.element(detail.getByText("今の状態 残っている")).toBeVisible();
  const body = detail.getByText(/一行目/).element();
  expect(body.textContent).toBe("一行目\n二行目");
  expect(getComputedStyle(body).whiteSpace).toBe("pre-wrap");
  await detail.getByRole("button", { name: "書き込みを消す…" }).click();
  await expect.element(screen.getByRole("dialog").getByLabelText(/運営メモ/)).toBeVisible();
  await screen.getByRole("dialog").getByRole("button", { name: "戻る" }).click();
  await detail.getByRole("button", { name: "掲示板の投稿を止める…" }).click();
  await expect
    .element(screen.getByRole("dialog").getByRole("button", { name: "7 日止める" }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("dialog").getByText(/理由（本人に見せます）/))
    .not.toBeInTheDocument();
});
