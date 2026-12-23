import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { load } from "../../../routes/(app)/board/[number]/+page.server";
import { GET as sitemapIndex } from "../../../routes/sitemap-board.xml/+server";
import { GET as sitemapPage } from "../../../routes/sitemap-board-[page].xml/+server";
import { boardDescription } from "#lib/board/topic.ts";
import { boardSitemapPage } from "./sitemap";

const now = Date.UTC(2026, 11, 23);
const day = 86_400_000;
const cutoff = now - day;
const origin = "https://board&test.example";
const family = "👩‍👩‍👧‍👦";
const short = family.repeat(48) + "\n";
const long = short + family;
const author = "board-seo-author";

afterEach(() => vi.restoreAllMocks());

function insertTopic(
  id: number,
  kind: "free" | "match" | "tournament",
  { age = day, live = 1, deleted = false }: { age?: number; live?: number; deleted?: boolean } = {},
) {
  const tournament = kind === "tournament";
  const listed = now - age;
  return env.DB.prepare(`INSERT INTO board_topics
    (id, kind, game_id, title, author_account_id, request_id, tournament_id,
     created_at, listed_at, sort_at, live_posts, empty_until, deleted_at, match_public_id, match_step)
    VALUES (?1, ?2, 'four-shogi', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`).bind(
    id,
    kind,
    tournament || deleted ? null : "話題の題",
    tournament ? null : author,
    tournament ? null : `topic-${id}`,
    tournament ? `tournament-${id}` : null,
    tournament ? listed - 14 * day : listed,
    listed,
    live ? now : listed,
    live,
    tournament ? listed + 2 * day : null,
    deleted ? now : null,
    kind === "match" ? `match-${id}` : null,
    kind === "match" ? 0 : null,
  );
}

function insertPost(
  topic: number,
  seq: number,
  body: string,
  deletedBy: "admin" | "author" | null = null,
) {
  const id = `post-${topic}-${seq}`;
  return env.DB.prepare(`INSERT INTO board_posts
    (id, topic_id, seq, author_account_id, request_id, body, created_at, deleted_at, deleted_by)
    VALUES (?1, ?2, ?3, ?4, ?1, ?5, ?6, ?7, ?8)`).bind(
    id,
    topic,
    seq,
    author,
    deletedBy ? "" : body,
    seq === 1 ? cutoff : now,
    deletedBy ? now : null,
    deletedBy,
  );
}

function topicPage(number: number) {
  const setHeaders = vi.fn<(headers: Record<string, string>) => void>();
  const result = load({
    params: { number: String(number) },
    url: new URL(`/board/${number}?from=test`, origin),
    locals: { session: null },
    setHeaders,
  } as unknown as Parameters<typeof load>[0]);
  return { result, setHeaders };
}

function index() {
  return sitemapIndex({ url: new URL("/sitemap-board.xml", origin) } as Parameters<
    typeof sitemapIndex
  >[0]);
}

function sitemap(page: string) {
  return sitemapPage({
    url: new URL(`/sitemap-board-${page}.xml`, origin),
    params: { page },
  } as Parameters<typeof sitemapPage>[0]);
}

test("空でもサイトマップの索引と最初の urlset を出す", async () => {
  expect(await (await index()).text()).toContain(
    "https://board&amp;test.example/sitemap-board-1.xml",
  );
  const response = await sitemap("1");
  expect(response.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
  expect(await response.text()).toMatch(/<urlset[^>]*>\n<\/urlset>/);
  await expect(sitemap("2")).rejects.toMatchObject({ status: 404 });
});

test("話題ページと番号範囲のサイトマップで掲載条件が一致する", async () => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  await env.DB.batch([
    insertTopic(1, "free"),
    insertPost(1, 1, short),
    insertTopic(2, "free"),
    insertPost(2, 1, long),
    insertTopic(3, "free", { age: day - 1 }),
    insertPost(3, 1, long),
    insertTopic(4, "free", { live: 2 }),
    insertPost(4, 1, short),
    insertPost(4, 2, "消した返信", "admin"),
    insertPost(4, 3, "返信"),
    insertTopic(5, "free", { deleted: true }),
    insertPost(5, 1, long, "admin"),
    insertPost(5, 2, "残った返信"),
    insertTopic(6, "free"),
    insertPost(6, 1, short),
    insertPost(6, 2, "消した返信", "author"),
    insertTopic(7, "tournament", { live: 0, age: day + 1 }),
    insertTopic(8, "tournament", { age: day - 1 }),
    insertPost(8, 1, "開始直後"),
    insertTopic(9, "tournament"),
    insertPost(9, 1, "大会\n  の感想"),
    insertTopic(10, "free", { deleted: true, live: 0 }),
    insertPost(10, 1, long, "admin"),
    insertTopic(1000, "tournament", { age: day + 1 }),
    insertPost(1000, 2, "最初に読める書き込み"),
    insertTopic(1001, "match"),
    insertPost(1001, 1, long),
    insertTopic(2001, "tournament", { live: 0 }),
    insertPost(2001, 1, "消した書き込み", "author"),
  ]);

  const pages = await Promise.all(["1", "2", "3"].map(async (n) => (await sitemap(n)).text()));
  const expected = [[2, 4, 9, 1000], [1001], []];
  for (const [i, xml] of pages.entries()) {
    expect(
      [...xml.matchAll(/<loc>https:\/\/board&amp;test\.example\/board\/(\d+)<\/loc>/g)].map(
        (match) => Number(match[1]),
      ),
    ).toEqual(expected[i]);
  }
  expect(pages[0]).toContain(`<lastmod>${new Date(now).toISOString()}</lastmod>`);
  const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 1000, 1001, 2001];
  for (const id of ids) {
    const { result, setHeaders } = topicPage(id);
    const data = await result;
    const indexed = expected.flat().includes(id);
    expect(data.noindex).toBe(!indexed);
    expect(Boolean(data.jsonLd)).toBe(indexed);
    expect(setHeaders.mock.calls).toEqual(indexed ? [] : [[{ "X-Robots-Tag": "noindex" }]]);
  }
  for (const id of [0, 10, 11]) {
    const { result, setHeaders } = topicPage(id);
    await expect(result).rejects.toMatchObject({ status: 404 });
    expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex" });
  }

  expect(await topicPage(5).result).toMatchObject({ description: boardDescription });
  expect(await topicPage(7).result).toMatchObject({ description: boardDescription });
  expect(await topicPage(4).result).toMatchObject({
    jsonLd: {
      text: short,
      datePublished: new Date(cutoff).toISOString(),
      author: { "@type": "Person" },
      interactionStatistic: { userInteractionCount: 1 },
      comment: [{ text: "返信" }],
    },
  });
  expect(await topicPage(9).result).toMatchObject({
    description: "大会 の感想",
    jsonLd: {
      text: "大会 の感想",
      author: { "@type": "Organization", name: "TetraBoard", url: `${origin}/` },
      datePublished: new Date(cutoff).toISOString(),
      comment: [{ text: "大会\n  の感想" }],
    },
  });
  expect(await topicPage(1000).result).toMatchObject({ description: "最初に読める書き込み" });

  const xml = await (await index()).text();
  expect([...xml.matchAll(/sitemap-board-(\d+)\.xml/g)].map((match) => match[1])).toEqual([
    "1",
    "2",
    "3",
  ]);
  expect(xml).toContain("<sitemapindex ");
  expect(xml).not.toContain("<lastmod>");
  for (const page of ["0", "01", "-1", "1.0", "4", "9007199254740992"]) {
    await expect(sitemap(page)).rejects.toMatchObject({ status: 404 });
  }

  const queries: string[] = [];
  const explain = {
    prepare(sql: string) {
      if (!sql.includes("BETWEEN")) return env.DB.prepare(sql);
      return {
        bind: (...bounds: number[]) => ({
          async all() {
            expect(bounds).toEqual([1001, 2000]);
            const plan = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
              .bind(...bounds)
              .all<{ detail: string }>();
            queries.push(...plan.results.map((row) => row.detail));
            return { results: [] };
          },
        }),
      };
    },
  } as D1Database;
  await boardSitemapPage(explain, origin, "2", now);
  expect(queries).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/SEARCH t USING INTEGER PRIMARY KEY \(rowid>\? AND rowid<\?\)/),
      expect.stringMatching(/SEARCH first USING INDEX .* \(topic_id=\? AND seq=\?\)/),
    ]),
  );
});
