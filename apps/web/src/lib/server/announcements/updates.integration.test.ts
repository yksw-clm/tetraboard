import { env } from "cloudflare:workers";
import { beforeEach, expect, test, vi } from "vitest";
import { load } from "../../../routes/(app)/updates/+page.server";
import { load as loadArticle } from "../../../routes/(app)/updates/[id]/+page.server";

const date = "2026-12-23";
type SetHeaders = Parameters<typeof load>[0]["setHeaders"];

function insert(id: string, created: number, body = "本文", published = 1) {
  return env.DB.prepare(`INSERT INTO announcements
    (id, title, body, kind, date, published, first_published_at, version, created_at, updated_at, updated_by)
    VALUES (?, '記事', ?, 'other', ?, ?, ?, 1, ?, ?, 'admin')`).bind(
    id,
    body,
    date,
    published,
    published ? created : null,
    created,
    created,
  );
}

function list(search = "", setHeaders: SetHeaders = vi.fn<SetHeaders>()) {
  return load({
    url: new URL(`https://example.com/updates${search}`),
    setHeaders,
  } as Parameters<typeof load>[0]);
}

function article(id: string, setHeaders: SetHeaders = vi.fn<SetHeaders>()) {
  return loadArticle({ params: { id }, setHeaders } as Parameters<typeof loadArticle>[0]);
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM announcements").run();
});

test("ページ指定のない空の一覧を表示し、検索から外す", async () => {
  const setHeaders = vi.fn<SetHeaders>();
  expect(await list("", setHeaders)).toEqual({ current: 1, items: [], hasNext: false });
  expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex" });
  await expect(list("?page=2")).rejects.toMatchObject({ status: 404 });
});

test.each(["0", "-1", "abc", "1.5", "", "01", "1000000"])("不正な page=%s は 404", async (page) => {
  await expect(list(`?page=${page}`)).rejects.toMatchObject({ status: 404 });
});

test("一覧は表示用の列だけを 20 件ずつ返す", async () => {
  await env.DB.batch(Array.from({ length: 21 }, (_, i) => insert(String(i), i)));
  const first = await list("?page=1");
  expect(first).toEqual({
    current: 1,
    hasNext: true,
    items: Array.from({ length: 20 }, (_, i) => ({
      id: String(20 - i),
      title: "記事",
      kind: "other",
      date,
    })),
  });
  expect(await list("?page=2")).toEqual({
    current: 2,
    hasNext: false,
    items: [{ id: "0", title: "記事", kind: "other", date }],
  });
  await expect(list("?page=3")).rejects.toMatchObject({ status: 404 });
});

test("公開記事を返し、説明を書記素で切って検索から外す", async () => {
  const emoji = "👩🏽‍💻";
  const body = `冒頭\n\n${emoji.repeat(100)}`;
  await insert("published", 1, body).run();
  const setHeaders = vi.fn<SetHeaders>();
  expect(await article("published", setHeaders)).toEqual({
    item: { title: "記事", kind: "other", date, body },
    description: `冒頭 ${emoji.repeat(97)}`,
  });
  expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex" });
});

test("非公開と存在しない記事は 404", async () => {
  await insert("draft", 1, "本文", 0).run();
  await expect(article("draft")).rejects.toMatchObject({ status: 404 });
  await expect(article("missing")).rejects.toMatchObject({ status: 404 });
});
