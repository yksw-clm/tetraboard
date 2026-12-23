import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { jpeg, vp8, vp8x, webp } from "../../../apps/web/src/lib/server/images/test-image.ts";
import { checkBucketTarget, connectBucket } from "../src/avatars/bucket.ts";
import { copyAvatars, copiedAvatars, legacyAvatarReader } from "../src/avatars/copy.ts";
import { cleanupAvatars, loadAvatars, verifyAvatars } from "../src/avatars/database.ts";
import { convertAvatars, exportAvatars } from "../src/avatars/input.ts";
import { pendingGrace, reconcileImages } from "../src/avatars/reconcile.ts";
import { synthAvatars } from "../src/avatars/synth.ts";
import { cleanup } from "../src/cleanup.ts";
import { convertAccounts } from "../src/convert/accounts.ts";
import { connectSqlite } from "../src/d1.ts";
import { databaseFingerprint } from "../src/guards.ts";
import { readObject, readRows } from "../src/jsonl.ts";
import { load } from "../src/load.ts";
import { synth } from "../src/synth.ts";
import { verifyAccounts } from "../src/verify/accounts.ts";
import { database, emptyDatabase, fakeLegacyD1, legacyEnv, workspace } from "./work.ts";

function fakeBucket() {
  const objects = new Map<string, Uint8Array>();
  const types = new Map<string, string>();
  const puts = vi.fn<() => void>();
  const call = (args: string[]) => {
    const option = (name: string) => args[args.indexOf(name) + 1]!;
    expect(args.slice(0, 2)).toEqual(["r2", "objects"]);
    expect(option("--bucket-name")).toBe("synthetic-images");
    expect(args).toContain("--local");
    expect(option("--persist-to")).toMatch(/apps\/web\/\.cloudflare\/state$/);
    const key = args[3]!;
    switch (args[2]) {
      case "list": {
        const after = args.includes("--start-after") ? option("--start-after") : "";
        return JSON.stringify(
          [...objects]
            .toSorted(([a], [b]) => a.localeCompare(b))
            .filter(([id]) => id.startsWith(option("--prefix")) && id > after)
            .slice(0, 2)
            .map(([id, value]) => ({ key: id, size: value.length })),
        );
      }
      case "get":
        return String.fromCharCode(...objects.get(key)!);
      case "put":
        puts();
        objects.set(key, readFileSync(option("--file")));
        types.set(key, option("--content-type"));
        return "";
      case "delete":
        objects.delete(key);
        return "";
      default:
        throw new Error("unexpected cf command");
    }
  };
  const target = { local: true, name: "synthetic-images" };
  return { objects, types, puts, bucket: connectBucket(target, call) };
}

test("作り物の画像の変換、再コピー、SQL、投入、検算、後片付け", async () => {
  const work = workspace();
  const db = database();
  const d1 = connectSqlite(db);
  const { bucket, objects, types, puts } = fakeBucket();
  await synth(work, false, 17, 50);
  await convertAccounts(work, join(work, "bots.txt"), false);
  await synthAvatars(work, false, 23);
  const old = readRows(join(work, "export-avatars"), "user.jsonl");
  const sourceKey = (index: number) => String(old[index]!.row.avatarKey);
  const account = (index: number) => String(old[index]!.row.id);
  await convertAvatars(work, false);
  expect(readObject(join(work, "reports"), "convert-avatars.json")).toEqual({
    invalid_key: 0,
    excluded_account: 1,
    guest: 1,
    blocked_key: 2,
  });
  expect(await load(work, false, () => d1, true)).toBe("ok");
  expect(verifyAccounts(work, false, d1)).toBe(true);
  const from = join(work, "legacy-avatars");
  writeFileSync(join(from, sourceKey(3)), jpeg());
  await copyAvatars(work, bucket, {}, from);
  const forbidden = { ...d1, remoteName: "tetraboard-staging", remoteId: "fictional-target" };
  const batch = vi.spyOn(forbidden, "batch");
  expect(() => loadAvatars(work, false, forbidden)).toThrow("書き込み先は");
  await expect(cleanupAvatars(work, false, { d1: forbidden, bucket })).rejects.toThrow(
    "書き込み先は",
  );
  expect(() => reconcileImages(work, forbidden, bucket, true)).toThrow("書き込み先は");
  expect(batch).not.toHaveBeenCalled();
  const { rows, exportedAt } = copiedAvatars(work);
  expect(rows.map(({ key }) => key)).toEqual([0, 1, 11, 12].map(sourceKey));
  expect(readObject(join(work, "reports"), "copy-avatars.json")).toEqual({
    missing: 1,
    wrong_format: 1,
    wrong_size: 1,
    too_large: 1,
    unreadable: 2,
  });
  expect(new Uint8Array(objects.get(sourceKey(1))!)).toEqual(webp(vp8x(0), vp8()));
  expect([...types.values()]).toEqual(rows.map(() => "image/webp"));
  puts.mockClear();
  await copyAvatars(work, bucket, {}, from);
  expect(puts).not.toHaveBeenCalled();

  const profile = (index: number) =>
    db.prepare("SELECT * FROM profiles WHERE account_id = ?").get(account(index));
  const prior = [profile(0), profile(11), profile(12)];
  expect(prior[0]).toMatchObject({
    avatar_preset: expect.any(String),
    message: "よろしくお願いします",
    favorite_games: '["four-reversi"]',
  });
  expect(prior[1]).toBeUndefined();
  expect(prior[2]?.avatar_preset).toBeNull();
  expect(loadAvatars(work, false)).toBe(true);
  const sql = readFileSync(join(work, "load-avatars/load.sql"), "utf8");
  expect(sql).toContain("created_at, origin");
  expect(sql).toContain("DO UPDATE SET avatar_image = excluded.avatar_image");
  db.prepare(
    "UPDATE profiles SET avatar_image = 'preexisting-other-image' WHERE account_id = ?",
  ).run(account(0));
  expect(loadAvatars(work, false, d1)).toBe(false);
  expect(readObject(join(work, "reports"), "preflight-avatars.json")).toMatchObject({
    profile_collision: 1,
  });
  db.prepare("UPDATE profiles SET avatar_image = NULL WHERE account_id = ?").run(account(0));
  expect(loadAvatars(work, false, d1)).toBe(true);
  expect(loadAvatars(work, false, d1)).toBe(true);
  expect(profile(0)).toEqual({ ...prior[0], avatar_image: rows[0]!.id });
  expect(profile(11)).toMatchObject({
    display_name: null,
    handle: null,
    avatar_preset: null,
    updated_at: exportedAt,
    avatar_image: rows[2]!.id,
  });
  expect(profile(12)).toEqual({ ...prior[2], avatar_image: rows[3]!.id });
  await expect(load(work, true, () => d1)).rejects.toThrow("後ろの段");
  expect(() => verifyAccounts(work, true, d1)).toThrow("後ろの段");
  expect(() => cleanup(work, true, () => d1)).toThrow("後ろの段");
  expect(verifyAvatars(work, d1, bucket)).toBe(true);
  const key = sourceKey(0);
  const original = objects.get(key)!;
  objects.set(key, Uint8Array.of(7));
  expect(verifyAvatars(work, d1, bucket)).toBe(false);
  expect(readObject(join(work, "reports"), "verify-avatars.json")).toMatchObject({
    success: false,
    wrong_length: 1,
  });
  objects.set(key, original);
  // 画像だけで作った行でも、あとでプロフィールを編集したら行を消さない。
  await cleanupAvatars(work, false);
  const rollback = readFileSync(join(work, "load-avatars/cleanup.sql"), "utf8");
  for (const [column, value] of [
    ["message", "よろしく"],
    ["favorite_games", '["shogi"]'],
  ] as const) {
    db.exec("SAVEPOINT edited_profile");
    try {
      db.prepare(`UPDATE profiles SET ${column} = ? WHERE account_id = ?`).run(value, account(11));
      db.exec(rollback);
      expect(profile(11)).toHaveProperty(column, value);
    } finally {
      db.exec("ROLLBACK TO edited_profile; RELEASE edited_profile");
    }
  }
  objects.set("avatars/unrelated.webp", Uint8Array.of(1));
  expect(await cleanupAvatars(work, false, { d1, bucket })).toBe(true);
  expect([...objects.keys()]).toEqual(["avatars/unrelated.webp"]);
  expect([profile(0), profile(11), profile(12)]).toEqual(prior);
  expect(cleanup(work, false, () => d1)).toBe(true);
});

test("バケットの書き先を synthetic と接続先で制限する", () => {
  const staging = { local: false, name: "tetraboard-staging-images" };
  const prod = { local: false, name: "tetraboard-prod-images" };
  const other = { local: false, name: "other-images" };
  expect(() => checkBucketTarget(true, staging, undefined)).not.toThrow();
  expect(() => checkBucketTarget(false, prod, "fictional-legacy")).not.toThrow();
  expect(() => checkBucketTarget(false, staging, undefined)).toThrow("書き込み先は");
  expect(() => checkBucketTarget(true, prod, undefined)).toThrow("書き込み先は");
  for (const synthetic of [false, true]) {
    expect(() => checkBucketTarget(synthetic, other, undefined)).toThrow("書き込み先は");
    expect(() => checkBucketTarget(synthetic, { ...other, local: true }, undefined)).not.toThrow();
  }
  expect(() => checkBucketTarget(false, prod, "tetraboard-prod-images")).toThrow(
    "旧版の読み取り元のバケット",
  );
});

test("本番のバケットへの書き込みは書き込み用のトークンでだけ行う", () => {
  const calls: { args: string[] }[] = [];
  try {
    vi.stubEnv("AVATAR_R2_WRITE_TOKEN", undefined);
    const bucket = connectBucket({ local: false, name: "tetraboard-prod-images" }, (args) => {
      calls.push({ args });
      return "[]";
    });
    expect(bucket.list().size).toBe(0);
    expect(() => bucket.put("avatars/fictional.webp", "file", "image/webp")).toThrow(
      "AVATAR_R2_WRITE_TOKEN",
    );
    expect(() => bucket.delete("avatars/fictional.webp")).toThrow("AVATAR_R2_WRITE_TOKEN");
    expect(calls.map(({ args }) => args[2])).toEqual(["list"]);
    vi.stubEnv("AVATAR_R2_WRITE_TOKEN", "fictional-token");
    bucket.put("avatars/fictional.webp", "file", "image/webp");
    expect(calls.map(({ args }) => args[2])).toEqual(["list", "put"]);
  } finally {
    vi.unstubAllEnvs();
  }
});

test("実データを本番のバケットへコピーするには書き込み用のトークンが要る", async () => {
  const work = workspace();
  await synth(work, false, 17, 50);
  await convertAccounts(work, join(work, "bots.txt"), false);
  await synthAvatars(work, false, 23);
  await convertAvatars(work, false);
  for (const stage of ["export", "convert-avatars"]) {
    const meta = readObject(join(work, stage), "manifest.json");
    writeFileSync(
      join(work, stage, "manifest.json"),
      JSON.stringify({
        ...meta,
        synthetic: false,
        sourceD1Fingerprint: databaseFingerprint(legacyEnv.LEGACY_D1_DATABASE_ID),
      }),
    );
  }
  const call = vi.fn<(args: string[]) => string>(() => "[]");
  const prod = connectBucket({ local: false, name: "tetraboard-prod-images" }, call);
  const env = {
    LEGACY_CF_ACCOUNT_ID: "fictional-account",
    LEGACY_R2_BUCKET: "fictional-legacy-images",
    LEGACY_R2_TOKEN: "fictional-token",
  };
  const fetcher = vi.fn<typeof fetch>();
  await expect(copyAvatars(work, prod, env, undefined, fetcher)).rejects.toThrow(
    "AVATAR_R2_WRITE_TOKEN",
  );
  await expect(
    copyAvatars(
      work,
      prod,
      { ...env, LEGACY_R2_BUCKET: "tetraboard-prod-images" },
      undefined,
      fetcher,
    ),
  ).rejects.toThrow("旧版の読み取り元のバケット");
  expect(call).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

test("候補の画像 UUID が重なれば、除外対象のユーザーと重なった場合も止める", async () => {
  const work = workspace();
  await synth(work, false, 17, 50);
  await convertAccounts(work, join(work, "bots.txt"), false);
  await synthAvatars(work, false, 23);
  const directory = join(work, "export-avatars");
  const users = readRows(directory, "user.jsonl").map(({ row }) => row);
  // BOT のキーを通常のユーザーと同じにする。
  users[8]!.avatarKey = users[0]!.avatarKey;
  writeFileSync(
    join(directory, "user.jsonl"),
    users.map((row) => JSON.stringify(row) + "\n").join(""),
  );
  await expect(convertAvatars(work, false)).rejects.toThrow("旧版の画像 UUID は一意");
});

test("旧版の画像は GET だけで読み、エラーの内容や認証情報を返さない", async () => {
  const credential = crypto.randomUUID();
  const env = {
    LEGACY_CF_ACCOUNT_ID: "synthetic-account",
    LEGACY_R2_BUCKET: "synthetic-bucket",
    LEGACY_R2_TOKEN: credential,
  };
  const key = "avatars/aaaaaaaa-bbbb-4000-8000-cccccccccccc.webp";
  const content = webp(vp8());
  const fetcher: typeof fetch = async (url, options) => {
    expect(String(url)).toBe(
      "https://api.cloudflare.com/client/v4/accounts/synthetic-account/r2/buckets/synthetic-bucket/objects/" +
        key,
    );
    expect(options?.method).toBe("GET");
    expect(options?.body).toBeUndefined();
    expect(new Headers(options?.headers).get("Authorization") === `Bearer ${credential}`).toBe(
      true,
    );
    return new Response(content);
  };
  expect(await legacyAvatarReader(env, fetcher)(key)).toEqual(content);
  expect(
    await legacyAvatarReader(env, async () => new Response(credential, { status: 404 }))(key),
  ).toBe("missing");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(
      await legacyAvatarReader(env, async () => {
        throw new Error(credential);
      })(key),
    ).toBe("unreadable");
    expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});

test("旧版の画像の列を SELECT で読み、時刻を引き継ぎ、列がなければ止まる", async () => {
  const work = workspace();
  await synth(work, false, 17, 50);
  const manifestPath = join(work, "export/manifest.json");
  const meta = readObject(join(work, "export"), "manifest.json");
  writeFileSync(
    manifestPath,
    JSON.stringify({
      ...meta,
      synthetic: false,
      sourceD1Fingerprint: databaseFingerprint(legacyEnv.LEGACY_D1_DATABASE_ID),
    }),
  );
  const db = emptyDatabase();
  db.exec(`
    CREATE TABLE user (id TEXT PRIMARY KEY, avatarKey TEXT);
    INSERT INTO user VALUES ('member', 'image'), ('no-image', NULL);
    CREATE TABLE deleted_accounts (avatar_key TEXT);
    INSERT INTO deleted_accounts VALUES ('deleted'), (NULL);
    CREATE TABLE deletion_images (key TEXT);
    INSERT INTO deletion_images VALUES ('blocked');
  `);
  const { fetcher, queries } = fakeLegacyD1(db);
  await expect(
    exportAvatars(
      work,
      false,
      {
        ...legacyEnv,
        LEGACY_D1_DATABASE_ID: "fictional-other-database",
      },
      fetcher,
    ),
  ).rejects.toThrow("同じ D1 から書き出す");
  expect(queries).toHaveLength(0);
  await exportAvatars(work, false, legacyEnv, fetcher);
  expect(queries.every(({ sql }) => sql.startsWith("SELECT "))).toBe(true);
  const output = join(work, "export-avatars");
  expect(readObject(output, "manifest.json")).toMatchObject({
    exportedAt: meta.exportedAt,
    synthetic: false,
    sourceD1Fingerprint: databaseFingerprint(legacyEnv.LEGACY_D1_DATABASE_ID),
  });
  expect(readRows(output, "user.jsonl").map(({ row }) => row)).toEqual([
    { id: "member", avatarKey: "image" },
  ]);
  expect(readRows(output, "deleted_accounts.jsonl").map(({ row }) => row)).toEqual([
    { avatar_key: "deleted" },
  ]);
  expect(readRows(output, "deletion_images.jsonl").map(({ row }) => row)).toEqual([
    { key: "blocked" },
  ]);
  db.exec("ALTER TABLE deletion_images RENAME COLUMN key TO other");
  await expect(exportAvatars(work, true, legacyEnv, fetcher)).rejects.toThrow("列 key");
});

test("突き合わせは退役と参照の解除を同じ batch で行い、余った中身と上げている途中の画像を残す", () => {
  const now = pendingGrace + 123;
  const work = workspace();
  const db = database();
  const d1 = connectSqlite(db);
  const batch = vi.spyOn(d1, "batch");
  const { bucket, objects } = fakeBucket();
  db.exec(`
    INSERT INTO accounts VALUES ('a', 0), ('b', 0), ('c', 0), ('d', 0), ('e', 0), ('f', 0), ('g', 0), ('h', 0);
    INSERT INTO avatar_images (id, account_id, format, state, created_at) VALUES
      ('missing-active', 'a', 'png', 'active', 0),
      ('missing-pending', 'b', 'webp', 'pending', 0),
      ('retired', 'c', 'webp', 'retired', 0),
      ('present', 'e', 'webp', 'active', 0),
      ('present-jpeg', 'h', 'jpeg', 'active', 0),
      ('pending', 'f', 'webp', 'pending', 0),
      ('uploading', 'g', 'webp', 'pending', ${now - 1000});
    INSERT INTO profiles (account_id, avatar_image, updated_at) VALUES
      ('a', 'missing-active', 0), ('b', 'missing-pending', 0), ('c', 'retired', 0),
      ('d', 'no-row', 0), ('e', 'present', 0), ('f', 'pending', 0), ('h', 'present-jpeg', 0);
  `);
  for (const key of [
    "missing-active.webp",
    "pending.webp",
    "present.webp",
    "present-jpeg.jpg",
    "余分.webp",
  ])
    objects.set("avatars/" + key, Uint8Array.of(1));
  objects.set("avatars/missing-pending.webp", new Uint8Array());
  reconcileImages(work, d1, bucket, false, now);
  expect(batch).not.toHaveBeenCalled();
  expect(readObject(join(work, "reports"), "reconcile-images.json")).toEqual({
    missing_active: 1,
    missing_pending: 1,
    invalid_profile: 5,
    orphan_object: 2,
    applied: false,
    orphan_keys: expect.arrayContaining(["avatars/missing-active.webp", "avatars/余分.webp"]),
  });
  reconcileImages(work, d1, bucket, true, now);
  expect(batch).toHaveBeenCalledTimes(1);
  expect(
    db
      .prepare(
        "SELECT id, state, retired_at FROM avatar_images WHERE retired_at IS NOT NULL ORDER BY id",
      )
      .all(),
  ).toEqual([
    { id: "missing-active", state: "retired", retired_at: now },
    { id: "missing-pending", state: "retired", retired_at: now },
  ]);
  expect(db.prepare("SELECT state FROM avatar_images WHERE id = 'uploading'").get()).toEqual({
    state: "pending",
  });
  expect(
    db
      .prepare(
        "SELECT avatar_image FROM profiles WHERE avatar_image IS NOT NULL ORDER BY account_id",
      )
      .all(),
  ).toEqual([{ avatar_image: "present" }, { avatar_image: "present-jpeg" }]);
  expect(objects.has("avatars/余分.webp")).toBe(true);
});

test("画像の突き合わせを単独で適用するには旧版と別の D1 を指定する", () => {
  const work = workspace();
  const { bucket } = fakeBucket();
  const d1 = {
    ...connectSqlite(database()),
    remoteName: "tetraboard-prod",
    remoteId: "fictional-db",
  };
  const query = vi.spyOn(d1, "query");
  try {
    vi.stubEnv("LEGACY_D1_DATABASE_ID", undefined);
    expect(() => reconcileImages(work, d1, bucket, true)).toThrow("読み取り元の D1 の指紋が必要");
    vi.stubEnv("LEGACY_D1_DATABASE_ID", d1.remoteId);
    expect(() => reconcileImages(work, d1, bucket, true)).toThrow("旧版の読み取り元の D1");
    expect(query).not.toHaveBeenCalled();
    vi.stubEnv("LEGACY_D1_DATABASE_ID", "fictional-other-db");
    expect(() => reconcileImages(work, d1, bucket, true)).not.toThrow();
    expect(query).toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});
