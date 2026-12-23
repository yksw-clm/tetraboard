import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import SearchPage from "./+page.svelte";
import DetailPage from "./[id]/+page.svelte";
import { detailUser, searchUser } from "./test-user";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";

test("375px では基本情報のラベルが値の上に来て、一覧行が横にはみ出さない", async () => {
  await page.viewport(375, 548);
  const detail = await render(DetailPage, {
    data: {
      user: { ...detailUser, storedName: "a".repeat(100) + "…" },
      from: "",
      merged: null,
      suspension: null,
      boardBan: null,
      seats: [],
      openCount: 0,
      newFeedbackCount: 0,
      testErrorEnabled: false,
    },
    params: { id: detailUser.id },
    form: null,
  });
  // 375px の管理画面の main と同じ左右の余白。
  detail.container.style.paddingInline = "var(--s4)";
  const label = detail.getByText("内部 ID", { exact: true }).element().getBoundingClientRect();
  const value = detail.getByText(detailUser.id, { exact: true }).element().getBoundingClientRect();
  expect(label.bottom).toBeLessThanOrEqual(value.top);
  expect(Math.abs(label.left - value.left)).toBeLessThan(1);
  const stored = detail
    .getByText("a".repeat(100) + "…")
    .element()
    .getBoundingClientRect();
  expect(stored.right).toBeLessThanOrEqual(375);
  expect(document.documentElement.scrollWidth).toBe(375);
  detail.unmount();

  const name = "長い名前もすべて表示";
  const list = await render(SearchPage, {
    data: {
      q: "名前",
      openCount: 0,
      newFeedbackCount: 0,
      testErrorEnabled: false,
      result: {
        kind: "users",
        roomQuery: false,
        room: null,
        limited: false,
        users: [
          {
            ...searchUser,
            member: true,
            receivedCount: 1000,
            oldHandle: "long_old_handle_0123",
            profile: { ...searchUser.profile, name, handle: "long_current_handle" },
          },
        ],
      },
    },
    params: {},
    form: null,
  });
  list.container.style.paddingInline = "var(--s4)";
  const row = list.getByRole("link", { name: new RegExp(name) }).element();
  const badge = list.getByText("受けた通報 1000", { exact: true }).element();
  expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(375);
  expect(badge.getBoundingClientRect().right).toBeLessThanOrEqual(
    row.getBoundingClientRect().right,
  );
  expect(document.documentElement.scrollWidth).toBe(375);
});
