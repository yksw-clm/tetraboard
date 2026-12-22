import { lstatSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { avatarKey } from "../../../../apps/web/src/lib/profile/avatars.ts";
import type { BatchD1 } from "../d1.ts";
import { checkWriteTarget, databaseFingerprint } from "../guards.ts";
import { manifest } from "../jsonl.ts";
import { stagePath } from "../paths.ts";
import type { Bucket } from "./bucket.ts";
import { applyBatches, images, profiles, quote } from "./database.ts";
import { report } from "./input.ts";

/** 上げている途中の画像は、行（pending）を作ってから R2 に置く。この時間より新しい pending は対象にしない。 */
export const pendingGrace = 60 * 60 * 1000;

export function reconcileImages(
  work: string,
  d1: BatchD1,
  bucket: Bucket,
  apply: boolean,
  now = Date.now(),
) {
  if (apply && d1.remoteName !== undefined) {
    const source = stagePath(work, "export");
    const legacyId = process.env.LEGACY_D1_DATABASE_ID;
    const meta = lstatSync(join(source, "manifest.json"), { throwIfNoEntry: false })
      ? manifest(source, 2)
      : // 復旧で単独で使うときは、環境変数で旧版の D1 を指定する。
        {
          synthetic: false,
          ...(legacyId ? { sourceD1Fingerprint: databaseFingerprint(legacyId) } : {}),
        };
    checkWriteTarget(meta, d1);
  }
  // 行を先に読む。active の行は R2 に置いてから作るので、後で取る一覧に必ず中身がある。
  const rows = images(d1);
  const objects = bucket.list();
  const cutoff = now - pendingGrace;
  const expected = new Set<string>();
  const missing = new Set<string>();
  const groups: string[][] = [];
  const counts = { missing_active: 0, missing_pending: 0, invalid_profile: 0, orphan_object: 0 };
  for (const { id, format, state, created_at } of rows.values()) {
    const key = avatarKey(id, format);
    expected.add(key);
    if ((objects.get(key) ?? 0) > 0 || (state !== "active" && state !== "pending")) continue;
    if (state === "pending" && created_at > cutoff) continue;
    missing.add(id);
    if (state === "active") counts.missing_active++;
    else counts.missing_pending++;
    const match = `id = ${quote(id)} AND format = ${quote(format)}
AND (state = 'active' OR (state = 'pending' AND created_at <= ${cutoff}))`;
    groups.push([
      `UPDATE profiles SET avatar_image = NULL WHERE avatar_image = ${quote(id)}
AND EXISTS (SELECT 1 FROM avatar_images WHERE ${match})`,
      `UPDATE avatar_images SET state = 'retired', retired_at = ${now} WHERE ${match}`,
    ]);
  }
  for (const { account_id, avatar_image } of profiles(d1, true).values()) {
    if (avatar_image === null) continue;
    if (rows.get(avatar_image)?.state === "active" && !missing.has(avatar_image)) continue;
    counts.invalid_profile++;
    if (missing.has(avatar_image)) continue; // 画像を退役させる batch で解除する。
    groups.push([
      `UPDATE profiles SET avatar_image = NULL WHERE account_id = ${quote(account_id)}
AND avatar_image = ${quote(avatar_image)}
AND NOT EXISTS (SELECT 1 FROM avatar_images WHERE id = ${quote(avatar_image)} AND state = 'active')`,
    ]);
  }
  const orphanKeys = [...objects.keys()].filter((key) => !expected.has(key));
  counts.orphan_object = orphanKeys.length;
  if (apply) applyBatches(d1, groups);
  report(work, "reconcile-images", counts, { applied: apply, orphan_keys: orphanKeys });
}
