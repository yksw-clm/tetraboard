import { env } from "cloudflare:workers";
import { afterEach, expect, inject, test } from "vitest";

afterEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM reports WHERE id = 'report'"),
    env.DB.prepare("DELETE FROM profiles WHERE account_id IN ('owner', 'legacy-owner')"),
    env.DB.prepare("DELETE FROM avatar_images WHERE account_id IN ('owner', 'legacy-owner')"),
    env.DB.prepare("DELETE FROM accounts WHERE id IN ('owner', 'legacy-owner')"),
  ]);
});

function queries(name: string) {
  const migration = inject("migrations").find((entry) => entry.name === name);
  expect(migration).toBeDefined();
  return migration!.queries;
}

/** 0036 までを当てたときの avatar_images（0018 で作り、0021 で origin を足した形）に戻す。 */
async function restoreOldTable() {
  const created = queries("0018_avatar_images.sql").filter(
    (query) => !query.startsWith("ALTER TABLE profiles"),
  );
  await env.DB.batch(
    ["DROP TABLE avatar_images", ...created, ...queries("0021_avatar_image_origin.sql")].map(
      (query) => env.DB.prepare(query),
    ),
  );
}

async function seedImages() {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES ('owner', 0), ('legacy-owner', 0)"),
    env.DB.prepare(`
      INSERT INTO avatar_images (id, account_id, format, state, created_at, retired_at)
      VALUES ('active', 'owner', 'png', 'active', 1, NULL),
             ('retired', 'owner', 'webp', 'retired', 2, 3),
             ('pending', 'owner', 'png', 'pending', 4, NULL),
             ('reported', 'owner', 'webp', 'retired', 5, 6)
    `),
    env.DB.prepare(`
      INSERT INTO avatar_images (id, account_id, format, state, created_at, origin)
      VALUES ('legacy', 'legacy-owner', 'webp', 'active', 7, 'legacy')
    `),
    env.DB.prepare(`
      INSERT INTO profiles (account_id, updated_at, avatar_image)
      VALUES ('owner', 8, 'active'), ('legacy-owner', 9, 'legacy')
    `),
    env.DB.prepare(`
      INSERT INTO reports (id, reporter_id, target_kind, target_id, snapshot, reason, status, dedup_key, created_at, avatar_image)
      VALUES ('report', 'viewer', 'account', 'owner', '{}', 'inappropriate_avatar', 'open', 'report', 10, 'reported')
    `),
  ]);
}

async function rows() {
  return (
    await env.DB.batch([
      env.DB.prepare("SELECT * FROM avatar_images ORDER BY id"),
      env.DB.prepare("SELECT * FROM profiles WHERE avatar_image IS NOT NULL ORDER BY account_id"),
      env.DB.prepare("SELECT * FROM reports WHERE avatar_image IS NOT NULL ORDER BY id"),
    ])
  ).map(({ results }) => results);
}

async function schema() {
  return (
    await env.DB.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY name").all<{
      type: string;
      name: string;
      tbl_name: string;
      sql: string | null;
    }>()
  ).results;
}

const insert = (id: string, format: string) =>
  env.DB.prepare(`
    INSERT INTO avatar_images (id, account_id, format, state, created_at)
    VALUES (?, 'owner', ?, 'pending', 11)
  `).bind(id, format);

test("0036 までの表を JPEG を受ける表に作り直しても、画像の行、参照、索引を保つ", async () => {
  await restoreOldTable();
  await seedImages();
  await expect(insert("jpeg", "jpeg").run()).rejects.toThrow("CHECK constraint failed");
  const before = await rows();
  expect(before.map((result) => result.length)).toEqual([5, 2, 1]);
  const others = (await schema()).filter(({ tbl_name }) => tbl_name !== "avatar_images");

  await env.DB.batch(queries("0037_avatar_images_jpeg.sql").map((query) => env.DB.prepare(query)));

  expect(await rows()).toEqual(before);
  const objects = await schema();
  expect(objects.filter(({ tbl_name }) => tbl_name !== "avatar_images")).toEqual(others);
  expect(
    objects
      .filter(({ type, tbl_name, sql }) => type === "index" && tbl_name === "avatar_images" && sql)
      .map(({ name }) => name),
  ).toEqual(["avatar_images_account", "avatar_images_state"]);
  expect(objects.some(({ sql }) => /avatar_images_new/i.test(sql ?? ""))).toBe(false);

  await insert("jpeg", "jpeg").run();
  expect(
    await env.DB.prepare("SELECT format, origin FROM avatar_images WHERE id = 'jpeg'").first(),
  ).toEqual({ format: "jpeg", origin: "upload" });
  await expect(insert("gif", "gif").run()).rejects.toThrow("CHECK constraint failed");
});
