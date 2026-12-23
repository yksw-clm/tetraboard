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

// 退会の流れでだけ走る。その人の行は、状態によらず account_id の索引で消す。
export async function deleteAccountImages(
  db: D1Database,
  bucket: R2Bucket,
  ids: string[],
  now: number,
) {
  await Promise.all(imageKinds.map((kind) => deleteImagesOf(kind, db, bucket, ids, now)));
}

async function deleteImagesOf(
  kind: ImageKind,
  db: D1Database,
  bucket: R2Bucket,
  ids: string[],
  now: number,
) {
  while (true) {
    const { results } = await db
      .prepare(`
      UPDATE ${kind.table} SET state = 'retired', retired_at = COALESCE(retired_at, ?2)
      WHERE id IN (
        SELECT id FROM ${kind.table} WHERE account_id IN (SELECT value FROM json_each(?1))
        LIMIT 1000
      )
      RETURNING id, format
    `)
      .bind(JSON.stringify(ids), now)
      .all<ImageRow>();
    await deleteImages(kind, db, bucket, results);
    if (results.length < 1000) return;
  }
}

// 退会の流れでだけ走る。前に退役させ損ねた、退会した人の行を退役させ、ふだんの片付けで拾えるようにする。
// 表をすべて読むので、プロフィールの保存やアップロードからは呼ばない。
export async function retireOrphanImages(db: D1Database, now: number) {
  await db.batch(
    imageKinds.map((kind) =>
      db
        .prepare(`
        UPDATE ${kind.table} SET state = 'retired', retired_at = COALESCE(retired_at, ?1)
        WHERE id IN (
          SELECT image.id FROM ${kind.table} image
          WHERE state <> 'retired'
            AND EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = image.account_id)
          LIMIT 100
        )
      `)
        .bind(now),
    ),
  );
}

// ふだんの片付けは、プロフィールの保存とアップロードのたびに走るので、state の索引で絞れる形に保つ。
export function sweepStatement(kind: ImageKind, db: D1Database, now: number) {
  // 先に退役させ、R2 を消す途中で選ばれないようにする。
  return db
    .prepare(`
    UPDATE ${kind.table} SET state = 'retired', retired_at = COALESCE(retired_at, ?1)
    WHERE id IN (
      SELECT image.id FROM ${kind.table} image
      -- アップロードの回数は作ってから 24 時間の行で数えるので、それまでは行を残す。
      -- 移した画像の行は数えない。退役したら通報の保持期間だけを守る。
      -- 退会した人の行は待たずに消す。
      WHERE state = 'retired' AND (
        EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = image.account_id)
        OR ((created_at <= ?2 ${kind.hasLegacy ? "OR origin = 'legacy'" : ""}) AND NOT EXISTS (
          SELECT 1 FROM reports WHERE ${kind.column} = image.id
            AND status = 'open' AND reason = ?4 AND created_at >= ?3
        ))
      ) OR state = 'pending' AND created_at <= ?2 AND NOT EXISTS (
        SELECT 1 FROM profiles WHERE ${kind.column} = image.id
      )
      ORDER BY COALESCE(retired_at, created_at), id
      LIMIT 20
    )
    RETURNING id, format
  `)
    .bind(now, now - imageUploadWindow, now - reportedImageHoldMs, kind.reportReason);
}

export async function sweepImages(kind: ImageKind, db: D1Database, bucket: R2Bucket, now: number) {
  const { results } = await sweepStatement(kind, db, now).all<ImageRow>();
  await deleteImages(kind, db, bucket, results);
}
