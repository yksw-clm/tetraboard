import { boardTopicNumber } from "#lib/board/topic.ts";
import { isBoardTopicIndexable, type BoardIndexingRow } from "./seo";

const pageSize = 1000;

async function pageCount(db: D1Database) {
  const max = await db
    .prepare("SELECT MAX(id) AS max_id FROM board_topics")
    .first<number>("max_id");
  return Math.max(1, Math.ceil((max ?? 0) / pageSize));
}

function sitemapXml(kind: "sitemapindex" | "urlset", entries: string[]) {
  return new Response(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<${kind} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
      ...entries,
      `</${kind}>`,
      "",
    ].join("\n"),
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
}

export async function boardSitemapIndex(db: D1Database, origin: string) {
  const escapedOrigin = origin.replaceAll("&", "&amp;");
  return sitemapXml(
    "sitemapindex",
    Array.from(
      { length: await pageCount(db) },
      (_, index) =>
        `  <sitemap><loc>${escapedOrigin}/sitemap-board-${index + 1}.xml</loc></sitemap>`,
    ),
  );
}

export async function boardSitemapPage(db: D1Database, origin: string, value: string, now: number) {
  const page = boardTopicNumber(value);
  if (page === null || page > (await pageCount(db))) return null;

  const { results } = await db
    .prepare(`SELECT t.id, t.kind, t.live_posts, t.deleted_at, t.created_at, t.listed_at,
        t.sort_at, first.body AS first_body
      FROM board_topics t
      LEFT JOIN board_posts first ON first.topic_id = t.id AND first.seq = 1
        AND first.deleted_at IS NULL AND t.kind <> 'tournament'
      WHERE t.id BETWEEN ?1 AND ?2 ORDER BY t.id`)
    .bind((page - 1) * pageSize + 1, page * pageSize)
    .all<BoardIndexingRow & { id: number; sort_at: number }>();
  const escapedOrigin = origin.replaceAll("&", "&amp;");
  return sitemapXml(
    "urlset",
    results
      .filter((row) => isBoardTopicIndexable(row, now))
      .map(
        ({ id, sort_at }) =>
          `  <url><loc>${escapedOrigin}/board/${id}</loc><lastmod>${new Date(sort_at).toISOString()}</lastmod></url>`,
      ),
  );
}
