export const boardSwitchStates = ["open", "closed"] as const;
export type BoardSwitchState = (typeof boardSwitchStates)[number];

export const boardIsClosed = "EXISTS (SELECT 1 FROM board_settings WHERE state = 'closed')";

interface BoardSwitchRow {
  state: BoardSwitchState;
  updated_by: string;
  updated_at: number;
}

export async function boardSwitch(db: D1Database) {
  const row = await db
    .prepare("SELECT state, updated_by, updated_at FROM board_settings WHERE id = 1")
    .first<BoardSwitchRow>();
  return row ?? { state: "open" as const, updated_by: null, updated_at: null };
}

export async function setBoardSwitch(
  db: D1Database,
  state: BoardSwitchState,
  adminId: string,
  now: number,
) {
  const current = "COALESCE((SELECT state FROM board_settings WHERE id = 1), 'open')";
  await db.batch([
    db
      .prepare(`
      INSERT INTO moderation_actions (id, admin_id, action, target_kind, target_id, report_count, detail, created_at)
      SELECT ?1, ?2, 'set_board_switch', 'board_settings', 'board', 0, json_object('from', ${current}, 'to', ?3), ?4
      WHERE ${current} <> ?3
    `)
      .bind(crypto.randomUUID(), adminId, state, now),
    db
      .prepare(`
      INSERT INTO board_settings (id, state, updated_by, updated_at)
      SELECT 1, ?1, ?2, ?3 WHERE ${current} <> ?1
      ON CONFLICT(id) DO UPDATE SET state = excluded.state,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at
    `)
      .bind(state, adminId, now),
  ]);
}
