import { env } from "cloudflare:workers";
import { beforeEach, expect, test } from "vitest";
import {
  lobbyAnnouncement,
  lobbyAnnouncementStatement,
  publishedAnnouncement,
  publishedAnnouncements,
} from "./reads";

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM announcements").run();
});

const until = 1000;

function row(
  id: string,
  date: string,
  createdAt: number,
  published: 0 | 1 = 1,
  lobbyUntil: number | null = until,
) {
  return env.DB.prepare(`INSERT INTO announcements
    (id, title, body, kind, date, published, lobby_until, first_published_at, version, created_at, updated_at, updated_by)
    VALUES (?, '記事', '本文', 'other', ?, ?, ?, ?, 1, ?, ?, 'admin')`).bind(
    id,
    date,
    published,
    lobbyUntil,
    published ? createdAt : null,
    createdAt,
    createdAt,
  );
}

test("公開中の記事だけを日付、作成時刻、IDの順で読み、ページを分ける", async () => {
  await env.DB.batch([
    row("draft", "2026-12-31", 10, 0),
    row("older-date", "2026-12-25", 10),
    row("older-time", "2026-12-26", 1),
    row("a", "2026-12-26", 2),
    row("b", "2026-12-26", 2),
  ]);
  const first = await publishedAnnouncements(env.DB, 2, 1);
  expect(first.items.map(({ id }) => id)).toEqual(["b", "a"]);
  expect(first.hasNext).toBe(true);
  const second = await publishedAnnouncements(env.DB, 2, 2);
  expect(second.items.map(({ id }) => id)).toEqual(["older-time", "older-date"]);
  expect(second.hasNext).toBe(false);
  expect(await publishedAnnouncement(env.DB, "a")).toMatchObject({ id: "a" });
  expect(await publishedAnnouncement(env.DB, "draft")).toBeNull();
  expect(await publishedAnnouncement(env.DB, "missing")).toBeNull();
});

test("ロビーには期限内の公開記事の先頭だけを出す", async () => {
  await env.DB.batch([
    row("draft", "2026-12-31", 1, 0, until + 1),
    row("no-lobby", "2026-12-30", 1, 1, null),
    row("first", "2026-12-29", 1),
    row("second", "2026-12-28", 2),
  ]);
  expect(await lobbyAnnouncement(env.DB, until - 1)).toMatchObject({ id: "first" });
  expect(await lobbyAnnouncement(env.DB, until)).toBeNull();
  expect(await publishedAnnouncement(env.DB, "first")).toMatchObject({ id: "first" });
});

test("ロビーの 1 件は、期限切れやロビーに出さない記事が増えても読む行が増えない", async () => {
  // 期限内の記事がないときに、公開中の記事を全部読まないことを確かめる（ADR 0145 と同じ考え方）。
  const insert = env.DB
    .prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
    INSERT INTO announcements
      (id, title, body, kind, date, published, lobby_until, first_published_at, version, created_at, updated_at, updated_by)
    SELECT ?2 || i, '記事', '本文', 'other', '2026-12-01', 1, CASE WHEN i % 2 = 0 THEN NULL ELSE ?3 END, i, 1, i, i, 'admin'
    FROM n`);
  await env.DB.batch([
    row("live", "2026-11-01", 1, 1, until + 10),
    insert.bind(10, "small-", until),
  ]);
  const before = await lobbyAnnouncementStatement(env.DB, until).all();
  expect(before.results.map(({ id }) => id)).toEqual(["live"]);

  await insert.bind(500, "large-", until).run();
  const after = await lobbyAnnouncementStatement(env.DB, until).all();
  expect(after.results).toEqual(before.results);
  expect(after.meta.rows_read).toBeLessThanOrEqual(before.meta.rows_read);
});
