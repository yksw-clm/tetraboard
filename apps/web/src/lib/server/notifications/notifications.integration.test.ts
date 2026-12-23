import { env } from "cloudflare:workers";
import type { Cookies } from "@sveltejs/kit";
import { beforeEach, expect, test } from "vitest";
import { accountUnreadStatement, notificationLifetime, readUnread } from "./header.ts";
import { listNotifications } from "./list.ts";
import { markNotificationsSeen } from "./seen.ts";
import { updateNotificationSetting } from "./settings.ts";
import { tournamentResultNotifications } from "./tournament.ts";

const now = notificationLifetime + 10_000;

function browserCookies() {
  const values = new Map<string, string>();
  return {
    get: (name: string) => values.get(name),
    set: (name: string, value: string) => values.set(name, value),
  } satisfies Pick<Cookies, "get" | "set">;
}

const db = env.DB;
const newest = (count: number) =>
  db
    .prepare(`
  WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
  INSERT INTO announcements
    (id, title, body, kind, date, published, first_published_at, version, created_at, updated_at, updated_by)
  SELECT 'article-' || i, '記事', '本文', 'other', '2026-12-01', 1, ?2 + i, 1, 0, 0, 'admin' FROM n
`)
    .bind(count, now - 2000);

beforeEach(async () => {
  await db.batch([
    db.prepare("DELETE FROM announcements"),
    db.prepare("DELETE FROM notifications"),
    db.prepare("DELETE FROM notification_state"),
    db.prepare("DELETE FROM tournaments"),
    db.prepare("INSERT OR REPLACE INTO accounts VALUES ('bell-account', 0), ('bell-disabled', 0)"),
  ]);
});

test("通知が増えてもヘッダーの読み取りは 3 行以下", async () => {
  await db.batch([
    newest(500),
    db.prepare(`
      INSERT INTO notifications (account_id, kind, created_at, tournament_id, rank, tied, units, games, entrants)
      SELECT 'bell-account', 'tournament', first_published_at, id, 1, 0, 12, 1, 2 FROM announcements
    `),
  ]);
  const statement = accountUnreadStatement(db, "bell-account", now);
  for (const state of [null, 1, 0]) {
    if (state !== null) {
      await db
        .prepare(
          "INSERT OR REPLACE INTO notification_state (account_id, seen_at, announcements) VALUES ('bell-account', 0, ?)",
        )
        .bind(state)
        .run();
    }
    const { meta, results } = await statement.all();
    expect(results).toEqual([{ unread: 1 }]);
    expect(meta.rows_read).toBeLessThanOrEqual(state === 0 ? 2 : 3);
  }
});

test("一覧を 90 日と 20 件に絞り、本人なしにはお知らせだけを出す", async () => {
  const cookies = browserCookies();
  await newest(25).run();
  await db
    .prepare("UPDATE announcements SET first_published_at = ? WHERE id = 'article-1'")
    .bind(now - notificationLifetime - 1)
    .run();
  expect(await readUnread(db, null, cookies, now)).toBe(false);
  expect(cookies.get("notice_seen")).toBe(String(now));
  const visitor = await listNotifications(db, null, cookies, now);
  expect(visitor.items).toHaveLength(20);
  expect(visitor.through).toBe(now - 1975);
  expect(visitor.items.every((item) => item.kind === "announcement" && !item.unread)).toBe(true);
  expect((await listNotifications(db, "bell-account", cookies, now)).items[0]).toMatchObject({
    unread: true,
  });

  await db.prepare("DELETE FROM announcements WHERE id NOT IN ('article-1', 'article-2')").run();
  expect((await listNotifications(db, null, cookies, now)).items.map((item) => item.id)).toEqual([
    "announcement-article-2",
  ]);
  await updateNotificationSetting(db, "bell-account", "announcements", false);
  expect((await listNotifications(db, "bell-account", cookies, now)).items).toEqual([]);
});

test("既読時刻を今にそろえ、小さい値で戻さない", async () => {
  const cookies = browserCookies();
  for (const accountId of [null, "bell-account"]) {
    await markNotificationsSeen(db, accountId, cookies, now + 10, now);
    await markNotificationsSeen(db, accountId, cookies, now - 10, now);
  }
  expect(cookies.get("notice_seen")).toBe(String(now));
  expect(
    await db
      .prepare("SELECT seen_at FROM notification_state WHERE account_id = 'bell-account'")
      .first("seen_at"),
  ).toBe(now);
});

test("大会の結果は設定とアカウントを確かめ、同じ大会を重ねない", async () => {
  await db
    .prepare(`
    INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, created_at)
    VALUES ('bell-tournament', 52, 'four-shogi', 'special', 0, 1, '{}', 0)
  `)
    .run();
  await updateNotificationSetting(db, "bell-disabled", "tournaments", false);
  const notify = tournamentResultNotifications(db, {
    tournamentId: "bell-tournament",
    createdAt: now,
    entrants: 41,
    results: ["bell-account", "bell-disabled", "missing"].map((accountId) => ({
      accountId,
      rank: 3,
      tied: true,
      units: 216,
      games: 6,
    })),
  });
  await notify.run();
  expect(await db.prepare("SELECT account_id FROM notifications").raw()).toEqual([]);
  await db
    .prepare("UPDATE tournaments SET finalized_at = ? WHERE id = 'bell-tournament'")
    .bind(now)
    .run();
  await db.batch([notify, notify]);
  expect(await db.prepare("SELECT account_id FROM notifications").raw()).toEqual([
    ["bell-account"],
  ]);
  const cookies = browserCookies();
  expect((await listNotifications(db, "bell-account", cookies, now)).items).toMatchObject([
    { kind: "tournament", number: 52, rank: 3, tied: true, unread: true },
  ]);
  expect((await listNotifications(db, null, cookies, now)).items).toEqual([]);
  await updateNotificationSetting(db, "bell-account", "tournaments", false);
  await notify.run();
  expect(await db.prepare("SELECT account_id FROM notifications").raw()).toEqual([]);
  expect(await updateNotificationSetting(db, "bell-account", "replies", false)).toBe(false);
});
