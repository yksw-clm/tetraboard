import { avatarKey, avatarUploadWindow } from "./avatars";
import type { ImageFormat } from "#lib/images/check.ts";

const reportedImageHoldMs = 30 * 86_400_000;

type ImageRow = { id: string; format: ImageFormat };

async function deleteImages(db: D1Database, bucket: R2Bucket, images: ImageRow[]) {
  if (images.length === 0) return;
  await bucket.delete(images.map(({ id, format }) => avatarKey(id, format)));
  await db
    .prepare(
      `DELETE FROM avatar_images WHERE state = 'retired' AND id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(images.map(({ id }) => id)))
    .run();
}

export async function deleteRetiredAccountImages(db: D1Database, bucket: R2Bucket, ids: string[]) {
  while (true) {
    const { results } = await db
      .prepare(`
      SELECT id, format FROM avatar_images WHERE state = 'retired'
        AND account_id IN (SELECT value FROM json_each(?))
      LIMIT 1000
    `)
      .bind(JSON.stringify(ids))
      .all<ImageRow>();
    await deleteImages(db, bucket, results);
    if (results.length < 1000) return;
  }
}

export async function sweepAvatarImages(db: D1Database, bucket: R2Bucket, now: number) {
  // 先に退役させ、R2 を消す途中で選ばれないようにする。
  const { results } = await db
    .prepare(`
    UPDATE avatar_images SET state = 'retired', retired_at = COALESCE(retired_at, ?1)
    WHERE id IN (
      SELECT image.id FROM avatar_images image
      -- アップロードの回数は作ってから 24 時間の行で数えるので、それまでは行を残す。
      -- 移した画像の行は数えない。退役したら通報の保持期間だけを守る。
      -- 退会した人の行は待たずに消す。
      WHERE state = 'retired' AND (
        EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = image.account_id)
        OR ((created_at <= ?2 OR origin = 'legacy') AND NOT EXISTS (
          SELECT 1 FROM reports WHERE avatar_image = image.id
            AND status = 'open' AND reason = 'inappropriate_avatar' AND created_at >= ?3
        ))
      ) OR state = 'pending' AND created_at <= ?2 AND NOT EXISTS (
        SELECT 1 FROM profiles WHERE avatar_image = image.id
      )
      ORDER BY COALESCE(retired_at, created_at), id
      LIMIT 20
    )
    RETURNING id, format
  `)
    .bind(now, now - avatarUploadWindow, now - reportedImageHoldMs)
    .all<ImageRow>();
  await deleteImages(db, bucket, results);
}
