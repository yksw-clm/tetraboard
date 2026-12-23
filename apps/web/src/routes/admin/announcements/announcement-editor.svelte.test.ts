import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import EditPage from "./[id]/+page.svelte";
import type { PageProps } from "./[id]/$types";

test("入力を見本に反映し、競合したら保存済みの記事と並べる", async () => {
  const now = Date.parse("2026-12-23T00:00:00+09:00");
  const item = {
    id: "article",
    title: "編集中の記事",
    body: "元の本文",
    kind: "other",
    date: "2026-12-23",
    published: 0 as const,
    lobby_until: null,
    first_published_at: null,
    version: 1,
    created_at: now,
    updated_at: now,
    updated_by: "admin",
  };
  const values = {
    title: item.title,
    body: item.body,
    kind: item.kind,
    date: item.date,
    published: "0",
    showInLobby: false,
    lobbyDate: "",
  };
  const data = {
    item,
    values,
    now,
    saved: false,
    openCount: 0,
    newFeedbackCount: 0,
    testErrorEnabled: false,
  } satisfies PageProps["data"];
  const params = { id: item.id };
  const screen = await render(EditPage, { data, params, form: null });
  const title = screen.getByRole("textbox", { name: "タイトル" });
  const body = screen.getByRole("textbox", { name: "本文" });
  await title.fill("見本のタイトル");
  await body.fill("案内（https://example.org/guide）。");
  await expect.element(screen.getByRole("heading", { name: "見本のタイトル" })).toBeVisible();
  const link = screen.getByRole("link", { name: "https://example.org/guide" });
  await expect.element(link).toHaveAttribute("href", "https://example.org/guide");
  await expect.element(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect
    .element(screen.getByText("案内（", { exact: false }))
    .toHaveTextContent("案内（https://example.org/guide）。");

  await screen.rerender({
    data,
    params,
    form: {
      values: { ...values, title: "見本のタイトル", body: "案内（https://example.org/guide）。" },
      now,
      latest: { ...item, version: 2, title: "ほかの管理者の記事" },
      version: 2,
      message: "ほかの管理者が先に保存しました。",
    },
  });
  await expect.element(title).toHaveValue("見本のタイトル");
  await expect
    .element(screen.getByRole("heading", { name: "いま保存されている内容" }))
    .toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "ほかの管理者の記事" })).toBeVisible();
  await expect
    .element(screen.container.querySelector<HTMLInputElement>('input[name="version"]'))
    .toHaveValue("2");
});
