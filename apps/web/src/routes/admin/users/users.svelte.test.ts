import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import UserSearchRow from "./UserSearchRow.svelte";
import UserInfo from "./[id]/UserInfo.svelte";
import UserRecords from "./[id]/UserRecords.svelte";
import { detailUser, searchUser } from "./test-user";

test("一覧行は通報があるときだけ件数を出し、古い @ID と退会の札を出す", async () => {
  const screen = await render(UserSearchRow, { user: searchUser, from: "検索" });
  await expect.element(screen.getByText("受けた通報", { exact: false })).not.toBeInTheDocument();
  await screen.rerender({
    user: {
      ...searchUser,
      deleted: true,
      oldHandle: "old_name",
      receivedCount: 2,
      profile: {
        ...searchUser.profile,
        name: "退会したプレイヤー",
      },
    },
    from: "検索",
  });
  await expect.element(screen.getByText("退会", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("古い @ID @old_name")).toBeVisible();
  await expect
    .element(screen.getByRole("link"))
    .toHaveAttribute(
      "href",
      "/admin/users/" + searchUser.id + "?from=" + encodeURIComponent("検索"),
    );
  await expect.element(screen.getByText("受けた通報 2")).toBeVisible();
});

test("ゲストの基本情報は @ID とログイン手段を省き、日時の時刻は別の要素にする", async () => {
  const screen = await render(UserInfo, { user: detailUser });
  await expect.element(screen.getByRole("heading", { name: "ゲストbeef" })).toBeVisible();
  await expect.element(screen.getByText(/@ID/)).not.toBeInTheDocument();
  await expect.element(screen.getByText("ログイン手段")).not.toBeInTheDocument();
  const time = screen.getByText("09:00", { exact: true }).element();
  expect(time.tagName).toBe("SMALL");
  expect(time.parentElement?.textContent).toContain("1970/01/01");
});

test("今の決まりに合わない名前は、保存された値と未設定として表示していることを出す", async () => {
  const screen = await render(UserInfo, { user: detailUser });
  await expect.element(screen.getByText("保存された名前")).not.toBeInTheDocument();
  await screen.rerender({ user: { ...detailUser, storedName: "名<U+200B>前" } });
  await expect.element(screen.getByText("名<U+200B>前", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByText("今の決まりに合わないため、未設定として表示しています"))
    .toBeVisible();
});

test("選んだ記録のタブだけに aria-current が付く", async () => {
  const screen = await render(UserRecords, {
    user: { ...detailUser, content: { tab: "received", rows: [], before: null } },
    from: "",
    merged: null,
  });
  await expect
    .element(screen.getByRole("link", { name: "受けた通報 0" }))
    .toHaveAttribute("aria-current", "page");
  await expect
    .element(screen.getByRole("link", { name: "対局 0" }))
    .not.toHaveAttribute("aria-current");
});

test("相手と対応の記録の区切りに空白が入らない", async () => {
  const at = Date.UTC(2026, 11, 19, 5, 32);
  const screen = await render(UserRecords, {
    user: {
      ...detailUser,
      content: {
        tab: "matches",
        before: null,
        rows: [
          {
            publicId: "match",
            gameId: "four-reversi",
            mode: "singles",
            rated: false,
            result: 1,
            endedAt: at,
            opponents: [
              { seat: 1, kind: "human", name: "しろくま", accountId: "white" },
              { seat: 2, kind: "human", name: "くま", accountId: "bear" },
              { seat: 3, kind: "cpu", name: "CPU" },
            ],
          },
        ],
      },
    },
    from: "",
    merged: null,
  });
  expect(screen.getByRole("listitem").element().textContent).toContain("しろくま・くま・CPU 1");
  await screen.rerender({
    user: {
      ...detailUser,
      content: {
        tab: "actions",
        before: null,
        rows: [
          {
            id: "action",
            admin_id: "admin",
            adminName: "運営",
            action: "resolve",
            target_kind: "account",
            report_count: 1,
            created_at: at,
            memo: null,
            detail: null,
          },
        ],
      },
    },
    from: "",
    merged: null,
  });
  expect(screen.getByRole("listitem").element().textContent).toContain(
    "12/19 14:32・通報 1 件・管理者 運営",
  );
});

test("基本情報にひとことと好きなゲームを表示する", async () => {
  const screen = await render(UserInfo, {
    user: { ...detailUser, message: "対局募集中", favoriteGames: ["four-shogi", "reversi"] },
  });
  await expect.element(screen.getByText("「対局募集中」")).toBeVisible();
  await expect.element(screen.getByText("好きなゲーム 四人将棋、リバーシ")).toBeVisible();
});
