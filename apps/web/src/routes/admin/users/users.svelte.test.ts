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
