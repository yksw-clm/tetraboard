import {
  imageKey,
  imageKinds,
  imageUploadWindow,
  type ImageFormat,
  type ImageKind,
} from "#lib/images/kinds.ts";

const reportedImageHoldMs = 30 * 86_400_000;

type ImageRow = { id: string; format: ImageFormat };

async function deleteImages(kind: ImageKind, db: D1Database, bucket: R2Bucket, images: ImageRow[]) {
  if (images.length === 0) return;
  await bucket.delete(images.map(({ id, format }) => imageKey(kind, id, format)));
  await db
    .prepare(
      `DELETE FROM ${kind.table} WHERE state = 'retired' AND id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(images.map(({ id }) => id)))
    .run();
}

export async function deleteRetiredAccountImages(db: D1Database, bucket: R2Bucket, ids: string[]) {
  await Promise.all(imageKinds.map((kind) => deleteRetiredImages(kind, db, bucket, ids)));
}

async function deleteRetiredImages(
  kind: ImageKind,
  db: D1Database,
  bucket: R2Bucket,
  ids: string[],
) {
  while (true) {
    const { results } = await db
      .prepare(`
      SELECT id, format FROM ${kind.table} WHERE state = 'retired'
        AND account_id IN (SELECT value FROM json_each(?))
      LIMIT 1000
    `)
      .bind(JSON.stringify(ids))
      .all<ImageRow>();
    await deleteImages(kind, db, bucket, results);
    if (results.length < 1000) return;
  }
}

export async function sweepImages(kind: ImageKind, db: D1Database, bucket: R2Bucket, now: number) {
  // 先に退役させ、R2 を消す途中で選ばれないようにする。
  const { results } = await db
    .prepare(`
    UPDATE ${kind.table} SET state = 'retired', retired_at = COALESCE(retired_at, ?1)
    WHERE id IN (
      SELECT image.id FROM ${kind.table} image
      -- アップロードの回数は作ってから 24 時間の行で数えるので、それまでは行を残す。
      -- 移した画像の行は数えない。退役したら通報の保持期間だけを守る。
      -- 退会した人の行は、退役させ損ねた行も含めて待たずに消す。
      WHERE EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = image.account_id)
      OR state = 'retired' AND (
        (created_at <= ?2 ${kind.hasLegacy ? "OR origin = 'legacy'" : ""}) AND NOT EXISTS (
          SELECT 1 FROM reports WHERE ${kind.column} = image.id
            AND status = 'open' AND reason = ?4 AND created_at >= ?3
        )
      ) OR state = 'pending' AND created_at <= ?2 AND NOT EXISTS (
        SELECT 1 FROM profiles WHERE ${kind.column} = image.id
      )
      ORDER BY COALESCE(retired_at, created_at), id
      LIMIT 20
    )
    RETURNING id, format
  `)
    .bind(now, now - imageUploadWindow, now - reportedImageHoldMs, kind.reportReason)
    .all<ImageRow>();
  await deleteImages(kind, db, bucket, results);
}
