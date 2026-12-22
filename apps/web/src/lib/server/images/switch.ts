export const imageSwitchStates = ["open", "paused", "hidden"] as const;
export type ImageSwitchState = (typeof imageSwitchStates)[number];

// 全体のスイッチは画像の種類をまたいで 1 つ（ADR 0104）。種類を足したら、その種類の読み書きもこの断片を使う。
export const imageUploadsOpen = "NOT EXISTS (SELECT 1 FROM image_switch WHERE state <> 'open')";
export const imagesVisible = "NOT EXISTS (SELECT 1 FROM image_switch WHERE state = 'hidden')";

interface ImageSwitchRow {
  state: ImageSwitchState;
  updated_by: string;
  updated_at: number;
}

export async function imageSwitch(db: D1Database) {
  const row = await db
    .prepare("SELECT state, updated_by, updated_at FROM image_switch WHERE id = 1")
    .first<ImageSwitchRow>();
  return row ?? { state: "open" as const, updated_by: null, updated_at: null };
}

export async function setImageSwitch(
  db: D1Database,
  state: ImageSwitchState,
  adminId: string,
  now: number,
) {
  const current = "COALESCE((SELECT state FROM image_switch WHERE id = 1), 'open')";
  await db.batch([
    db
      .prepare(`
      INSERT INTO moderation_actions (id, admin_id, action, target_kind, target_id, report_count, detail, created_at)
      SELECT ?1, ?2, 'set_image_switch', 'image_switch', 'images', 0, json_object('from', ${current}, 'to', ?3), ?4
      WHERE ${current} <> ?3
    `)
      .bind(crypto.randomUUID(), adminId, state, now),
    db
      .prepare(`
      INSERT INTO image_switch (id, state, updated_by, updated_at)
      SELECT 1, ?1, ?2, ?3 WHERE ${current} <> ?1
      ON CONFLICT(id) DO UPDATE SET state = excluded.state,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at
    `)
      .bind(state, adminId, now),
  ]);
}
