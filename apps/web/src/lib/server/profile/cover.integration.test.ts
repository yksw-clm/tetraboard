import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { setImageSwitch } from "#lib/server/images/switch.ts";
import { hasSelectedCover, loadPlayersWithCovers, readCover } from "./cover.ts";

test("表示できるカバーだけを統合先のプロフィールから読む", async () => {
  const owner = "cover-owner";
  const source = "cover-source";
  const image = "selected-cover";
  const db = env.DB;
  await db.batch([
    db.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(owner, source),
    db.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, owner),
    db
      .prepare(`
      INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan,
        current_period_start, current_period_end, cancel_at_period_end, updated_at)
      VALUES (?, ?, 'active', 'month', 0, 100, 1, 0)
    `)
      .bind(owner, owner),
    db.prepare("INSERT INTO profiles (account_id, updated_at) VALUES (?, 0)").bind(owner),
    db
      .prepare("INSERT INTO cover_images VALUES (?, ?, 'webp', 'pending', 0, NULL)")
      .bind(image, owner),
  ]);

  expect(await readCover(db, owner, 99)).toBeNull();
  expect(await hasSelectedCover(db, source)).toBe(false);
  await db
    .prepare("UPDATE profiles SET cover_image = ? WHERE account_id = ?")
    .bind(image, owner)
    .run();
  expect(await readCover(db, owner, 99)).toBeNull();
  await db.prepare("UPDATE cover_images SET state = 'active' WHERE id = ?").bind(image).run();
  expect(await readCover(db, owner, 99)).toBe(image);
  expect(await readCover(db, source, 99)).toBe(image);
  expect(await readCover(db, owner, 100)).toBeNull();
  expect(await hasSelectedCover(db, source)).toBe(true);

  await setImageSwitch(db, "paused", owner, 1);
  expect(await readCover(db, source, 99)).toBe(image);
  await setImageSwitch(db, "hidden", owner, 2);
  expect(await readCover(db, owner, 99)).toBeNull();
  await setImageSwitch(db, "open", owner, 3);
  await db.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(owner).run();
  expect(await readCover(db, source, 99)).toBeNull();
  expect(await readCover(db, owner, 99)).toBeNull();
});

test("プレイヤーごとに統合先のカバーを付け、Premium の期限切れと退会では付けない", async () => {
  const db = env.DB;
  const source = "player-cover-source";
  const owner = "player-cover-owner";
  const expired = "player-cover-expired";
  const deleted = "player-cover-deleted";
  const now = Date.now();
  await db.batch([
    db.prepare("INSERT INTO accounts VALUES (?, 0)").bind(source),
    ...[owner, expired, deleted].flatMap((id) => [
      db.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id),
      db
        .prepare("INSERT INTO cover_images VALUES (?, ?, 'webp', 'active', 0, NULL)")
        .bind(`${id}-image`, id),
      db
        .prepare("INSERT INTO profiles (account_id, cover_image, updated_at) VALUES (?, ?, 0)")
        .bind(id, `${id}-image`),
      db
        .prepare(`
        INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan,
          current_period_start, current_period_end, cancel_at_period_end, updated_at)
        VALUES (?1, ?1, 'active', 'month', 0, ?2, 1, 0)
      `)
        .bind(id, id === expired ? now - 1 : now + 60_000),
    ]),
    db.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, owner),
    db.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(deleted),
  ]);

  const players = await loadPlayersWithCovers(db, [source, expired, deleted]);
  expect(players.size).toBe(3);
  expect(players.get(source)?.coverImage).toBe(`${owner}-image`);
  expect(players.get(expired)?.coverImage).toBeUndefined();
  expect(players.get(deleted)?.coverImage).toBeUndefined();
});
