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

function migrationQueries() {
  const migration = inject("migrations").find(({ name }) => name === "0037_avatar_images_jpeg.sql");
  expect(migration).toBeDefined();
  return migration!.queries;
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

test("JPEG を受ける表に作り直しても、画像の行、参照、索引を保つ", async () => {
  await seedImages();
  const before = await rows();
  expect(before.map((result) => result.length)).toEqual([5, 2, 1]);

  await env.DB.batch(migrationQueries().map((query) => env.DB.prepare(query)));

  expect(await rows()).toEqual(before);
  const objects = await schema();
  expect(
    objects
      .filter(({ type, tbl_name, sql }) => type === "index" && tbl_name === "avatar_images" && sql)
      .map(({ name }) => name),
  ).toEqual(["avatar_images_account", "avatar_images_state"]);
  expect(
    objects.some(
      ({ name, tbl_name, sql }) =>
        name === "avatar_images_new" ||
        tbl_name === "avatar_images_new" ||
        /avatar_images_new/i.test(sql ?? ""),
    ),
  ).toBe(false);

  const insert = env.DB.prepare(`
      INSERT INTO avatar_images (id, account_id, format, state, created_at)
      VALUES (?, 'owner', ?, 'pending', 11)
    `);
  await insert.bind("jpeg", "jpeg").run();
  expect(
    await env.DB.prepare("SELECT format FROM avatar_images WHERE id = 'jpeg'").first("format"),
  ).toBe("jpeg");
  await expect(insert.bind("gif", "gif").run()).rejects.toThrow("CHECK constraint failed");
});

test("表を作り直す途中で D1 の batch が失敗したら、表と行を元に戻す", async () => {
  await seedImages();
  const before = await rows();
  const beforeSchema = await schema();
  const queries = migrationQueries();
  const drop = queries.findIndex((query) => /DROP TABLE avatar_images\b/i.test(query));
  expect(drop).toBeGreaterThan(0);
  const broken = [
    ...queries.slice(0, drop + 1),
    "INSERT INTO avatar_images_new SELECT * FROM avatar_images_new",
    ...queries.slice(drop + 1),
  ];

  await expect(env.DB.batch(broken.map((query) => env.DB.prepare(query)))).rejects.toThrow(
    "UNIQUE constraint failed",
  );
  expect(await rows()).toEqual(before);
  const afterSchema = await schema();
  expect(afterSchema).toEqual(beforeSchema);
  expect(afterSchema.some(({ name }) => name === "avatar_images_new")).toBe(false);
});
