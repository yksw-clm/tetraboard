import { lstatSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ImageFormat } from "../../../../apps/web/src/lib/images/kinds.ts";
import {
  checkStageOrder,
  finishCleanup,
  readBaseline,
  saveBaseline,
  tableCounts,
} from "../baseline.ts";
import type { BatchD1, D1 } from "../d1.ts";
import { violation } from "../errors.ts";
import { checkCleanup, checkWriteTarget, isLocalD1 } from "../guards.ts";
import { json, readObject, readRows, stringField } from "../jsonl.ts";
import { publishFile, stagePath } from "../paths.ts";
import { literal } from "../sql.ts";
import { avatarsStage } from "../stages.ts";
import type { Bucket } from "./bucket.ts";
import { checkBucketTarget } from "./bucket.ts";
import { checkCopiedTarget, copiedAvatars, sha256 } from "./copy.ts";
import type { CopiedAvatar } from "./copy.ts";
import { avatarManifest, report } from "./input.ts";

const tables = ["avatar_images", "profiles"];
type Copy = ReturnType<typeof copiedAvatars>;
type Image = {
  id: string;
  account_id: string;
  format: ImageFormat;
  state: string;
  created_at: number;
  retired_at: number | null;
  origin: string;
};
type Profile = {
  account_id: string;
  avatar_image: string | null;
  updated_at: number;
  display_name: string | null;
  handle: string | null;
  avatar_preset: string | null;
};

export function quote(value: string) {
  return literal(value, { file: "avatars", line: 1 });
}

function readPages<T>(
  d1: D1,
  table: string,
  fields: string,
  key: keyof T & string,
  filter?: string,
) {
  const rows = new Map<string, T>();
  let after: string | undefined;
  for (;;) {
    const conditions = [filter, after === undefined ? undefined : `${key} > ?`].filter(Boolean);
    const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
    const page = d1.query<T>(
      `SELECT ${fields} FROM ${table}${where} ORDER BY ${key} LIMIT 500`,
      after === undefined ? [] : [after],
    );
    for (const row of page) {
      const id = row[key];
      if (typeof id !== "string" || rows.has(id)) violation("D1", 1, "一覧のキーは一意");
      rows.set(id, row);
      after = id;
    }
    if (page.length < 500) return rows;
  }
}

export function images(d1: D1) {
  return readPages<Image>(
    d1,
    "avatar_images",
    "id, account_id, format, state, created_at, retired_at, origin",
    "id",
  );
}

export function profiles(d1: D1, assignedOnly = false) {
  return readPages<Profile>(
    d1,
    "profiles",
    "account_id, avatar_image, updated_at, display_name, handle, avatar_preset",
    "account_id",
    assignedOnly ? "avatar_image IS NOT NULL" : undefined,
  );
}

export function applyBatches(d1: BatchD1, groups: string[][]) {
  // 画像とプロフィールの対を切らずに、batch の大きさを抑える。
  for (let index = 0; index < groups.length; index += 20) {
    d1.batch(groups.slice(index, index + 20).flat());
  }
}

function sameImage(row: CopiedAvatar, image: Image | undefined, time: number) {
  return (
    image?.account_id === row.account_id &&
    image.format === row.format &&
    image.state === "active" &&
    image.created_at === time &&
    image.retired_at === null &&
    image.origin === "legacy"
  );
}

function journalName(d1: D1) {
  return `profiles-${encodeURIComponent(d1.remoteName ?? "local")}-${encodeURIComponent(d1.remoteId ?? "local")}.json`;
}

type Journal = {
  existingProfiles: Set<string>;
  existingImages: Set<string>;
  existingLinks: Set<string>;
};

function readJournal(work: string, d1: D1, copy: Copy): Journal | undefined {
  const directory = stagePath(work, "load-avatars");
  const file = journalName(d1);
  if (!lstatSync(join(directory, file), { throwIfNoEntry: false })) return undefined;
  const row = readObject(directory, file);
  if (
    row.exportedAt !== copy.exportedAt ||
    JSON.stringify(row.images) !== JSON.stringify(copy.rows.map(({ id }) => id))
  )
    violation(file, 1, "同じ書き出しのプロフィールの控えが必要");
  function ids(field: keyof Journal) {
    const values = row[field];
    if (!Array.isArray(values) || !values.every((value) => typeof value === "string"))
      violation(file, 1, "投入前の行と参照の控えが必要");
    return new Set<string>(values);
  }
  return {
    existingProfiles: ids("existingProfiles"),
    existingImages: ids("existingImages"),
    existingLinks: ids("existingLinks"),
  };
}

function loadSql(copy: Copy) {
  return copy.rows.map(({ id, account_id, format }) => [
    `INSERT INTO avatar_images (id, account_id, format, state, created_at, origin)
SELECT ${quote(id)}, ${quote(account_id)}, ${quote(format)}, 'active', ${copy.exportedAt}, 'legacy'
WHERE EXISTS (SELECT 1 FROM account_identities WHERE account_id = ${quote(account_id)})
AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ${quote(account_id)})
ON CONFLICT (id) DO NOTHING`,
    `INSERT INTO profiles (account_id, display_name, handle, avatar_preset, updated_at, avatar_image)
SELECT account_id, NULL, NULL, NULL, created_at, id FROM avatar_images
WHERE id = ${quote(id)} AND account_id = ${quote(account_id)} AND format = ${quote(format)}
AND state = 'active' AND origin = 'legacy' AND created_at = ${copy.exportedAt}
ON CONFLICT (account_id) DO UPDATE SET avatar_image = excluded.avatar_image WHERE profiles.avatar_image IS NULL`,
  ]);
}

function outputSql(work: string, name: string, groups: string[][], force: boolean) {
  publishFile(
    work,
    "load-avatars",
    name,
    groups
      .flat()
      .map((sql) => sql + ";\n")
      .join(""),
    force,
  );
}

export function loadAvatars(work: string, force: boolean, d1?: BatchD1) {
  const copy = copiedAvatars(work);
  if (d1) checkWriteTarget(copy, d1);
  const groups = loadSql(copy);
  outputSql(work, "load.sql", groups, force || d1 !== undefined);
  if (!d1) return true;
  if (copy.target.local !== isLocalD1(d1))
    violation("load-avatars", 1, "D1 とバケットの local または remote をそろえる");
  checkStageOrder(work, d1, avatarsStage);
  const actualImages = images(d1);
  const actualProfiles = profiles(d1);
  const eligible = readPages<{ id: string }>(
    d1,
    "accounts",
    "id",
    "id",
    "EXISTS (SELECT 1 FROM account_identities WHERE account_id = accounts.id) " +
      "AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = accounts.id)",
  );
  const before = readBaseline(work, d1, avatarsStage, tables);
  const journal = readJournal(work, d1, copy);
  if (before && !journal) violation("load-avatars", 1, "投入前のプロフィールの控えが必要");
  const counts = { image_collision: 0, profile_collision: 0, missing_login: 0 };
  for (const row of copy.rows) {
    const image = actualImages.get(row.id);
    const profile = actualProfiles.get(row.account_id);
    if (image && !sameImage(row, image, copy.exportedAt)) counts.image_collision++;
    if (
      profile?.avatar_image != null &&
      (profile.avatar_image !== row.id || !sameImage(row, image, copy.exportedAt))
    )
      counts.profile_collision++;
    if (!eligible.has(row.account_id)) counts.missing_login++;
  }
  report(work, "preflight-avatars", counts);
  if (Object.values(counts).some(Boolean)) return false;

  // 控えとプロフィールの区別を、最初の batch より前に残す。
  if (!journal)
    publishFile(
      work,
      "load-avatars",
      journalName(d1),
      json({
        exportedAt: copy.exportedAt,
        images: copy.rows.map(({ id }) => id),
        existingImages: copy.rows.filter(({ id }) => actualImages.has(id)).map(({ id }) => id),
        existingProfiles: copy.rows
          .filter(({ account_id }) => actualProfiles.has(account_id))
          .map(({ account_id }) => account_id),
        existingLinks: copy.rows
          .filter(({ account_id, id }) => actualProfiles.get(account_id)?.avatar_image === id)
          .map(({ id }) => id),
      }),
      false,
    );
  saveBaseline(work, d1, before ?? tableCounts(d1, tables), avatarsStage, tables);
  applyBatches(d1, groups);
  return true;
}

export function verifyAvatars(work: string, d1: D1, bucket: Bucket) {
  const copy = copiedAvatars(work);
  checkCopiedTarget(copy, bucket);
  checkStageOrder(work, d1, avatarsStage);
  const actualImages = images(d1);
  const actualProfiles = profiles(d1, true);
  const objects = bucket.list();
  const counts = {
    image_mismatch: 0,
    profile_mismatch: 0,
    missing_object: 0,
    wrong_length: 0,
    unexpected_image: 0,
  };
  for (const row of copy.rows) {
    if (!sameImage(row, actualImages.get(row.id), copy.exportedAt)) counts.image_mismatch++;
    if (actualProfiles.get(row.account_id)?.avatar_image !== row.id) counts.profile_mismatch++;
    const size = objects.get(row.key);
    if (size === undefined) counts.missing_object++;
    else if (size !== row.size) counts.wrong_length++;
  }
  const expected = new Set(copy.rows.map(({ id }) => id));
  for (const image of actualImages.values())
    if (image.origin === "legacy" && !expected.has(image.id)) counts.unexpected_image++;
  for (const profile of actualProfiles.values()) {
    const image = actualImages.get(profile.avatar_image!);
    if (image?.origin === "legacy" && image.account_id !== profile.account_id)
      counts.profile_mismatch++;
  }
  const success = !Object.values(counts).some(Boolean);
  report(work, "verify-avatars", counts, { success });
  return success;
}

function cleanupSql(copy: Copy, journal: Journal) {
  return copy.rows.map(({ account_id, id, format }) => {
    const profile = `account_id = ${quote(account_id)} AND avatar_image = ${quote(id)}`;
    const created = `display_name IS NULL AND handle IS NULL AND avatar_preset IS NULL AND message IS NULL AND favorite_games IS NULL AND updated_at = ${copy.exportedAt}`;
    const clear = `UPDATE profiles SET avatar_image = NULL WHERE ${profile}`;
    const remove = `DELETE FROM profiles WHERE ${profile} AND ${created}`;
    const statements: string[] = [];
    if (!journal.existingLinks.has(id))
      statements.push(journal.existingProfiles.has(account_id) ? clear : remove);
    if (!journal.existingImages.has(id))
      statements.push(
        `DELETE FROM avatar_images WHERE id = ${quote(id)} AND account_id = ${quote(account_id)}
AND format = ${quote(format)} AND origin = 'legacy' AND state = 'active'
AND created_at = ${copy.exportedAt} AND NOT EXISTS (SELECT 1 FROM profiles WHERE avatar_image = ${quote(id)})`,
      );
    return statements;
  });
}

export async function cleanupAvatars(
  work: string,
  force: boolean,
  destination?: { d1: BatchD1; bucket: Bucket },
) {
  const copy = copiedAvatars(work);
  checkCleanup(copy.synthetic);
  if (!destination) {
    const converted = avatarManifest(work, "convert").source;
    const existingProfiles = new Set(
      readRows(converted, "profiles.jsonl").map((input) => stringField(input, "account_id")),
    );
    outputSql(
      work,
      "cleanup.sql",
      cleanupSql(copy, {
        existingProfiles,
        existingImages: new Set(),
        existingLinks: new Set(),
      }),
      force,
    );
    return true;
  }
  const { d1, bucket } = destination;
  checkWriteTarget(copy, d1);
  checkBucketTarget(copy.synthetic, bucket.target);
  checkCopiedTarget(copy, bucket);
  checkStageOrder(work, d1, avatarsStage);
  const before = readBaseline(work, d1, avatarsStage, tables);
  const journal = readJournal(work, d1, copy);
  if (!before || !journal) violation("cleanup-avatars", 1, "投入前の控えが必要");
  const actualImages = images(d1);
  const actualProfiles = profiles(d1, true);
  const copiedOwners = new Map(copy.rows.map((row) => [row.id, row.account_id]));
  for (const profile of actualProfiles.values()) {
    const owner = copiedOwners.get(profile.avatar_image!);
    if (owner !== undefined && owner !== profile.account_id)
      violation("cleanup-avatars", 1, "別のプロフィールが移した画像を参照している");
  }
  const objects = bucket.list();
  for (const row of copy.rows) {
    const image = actualImages.get(row.id);
    if (image && !sameImage(row, image, copy.exportedAt))
      violation("cleanup-avatars", 1, "移した行と異なる画像の行がある");
    const size = objects.get(row.key);
    if (
      size !== undefined &&
      (size !== row.size || (await sha256(bucket.get(row.key))) !== row.sha256)
    )
      violation("cleanup-avatars", 1, "移した中身と異なる画像がある");
  }
  const groups = cleanupSql(copy, journal).filter((statements) => statements.length > 0);
  outputSql(work, "cleanup.sql", groups, true);
  applyBatches(d1, groups);
  const remaining = images(d1);
  for (const row of copy.rows) {
    if (journal.existingImages.has(row.id)) continue;
    if (remaining.has(row.id)) violation("cleanup-avatars", 1, "画像の行をすべて戻すこと");
    if (objects.has(row.key)) bucket.delete(row.key);
  }
  if (!finishCleanup(work, d1, before, avatarsStage, tables)) return false;
  rmSync(join(stagePath(work, "load-avatars"), journalName(d1)), { force: true });
  return true;
}
