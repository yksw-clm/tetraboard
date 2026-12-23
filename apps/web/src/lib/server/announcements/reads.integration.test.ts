import { env } from "cloudflare:workers";
import { beforeEach, expect, test } from "vitest";
import { lobbyAnnouncement, publishedAnnouncement, publishedAnnouncements } from "./reads";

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
