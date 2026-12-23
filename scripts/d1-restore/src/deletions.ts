import type { DatabaseSync } from "node:sqlite";
import { deletionSql } from "@tetraboard/account-deletion";
import type { BatchD1 } from "../../legacy-migration/src/d1.ts";
import { literal } from "./sql.ts";

type Deletion = { account_id: string; deleted_at: number };

export function replayDeletions(
  source: DatabaseSync,
  target: BatchD1,
  apply: boolean,
  show: (plan: { count: number; ids: string[] }) => void,
): number | undefined {
  const exported = source
    .prepare("SELECT account_id, deleted_at FROM deleted_accounts ORDER BY account_id")
    .all() as Deletion[];
  const existing = new Set(
    target
      .query<Pick<Deletion, "account_id">>("SELECT account_id FROM deleted_accounts", [])
      .map(({ account_id }) => account_id),
  );
  const pending = exported.filter(({ account_id }) => !existing.has(account_id));
  show({ count: pending.length, ids: pending.map(({ account_id }) => account_id) });
  if (!apply) return;

  // 書き出しと復元先の移行の履歴は checkExport で照合済み。
  const hasTable = (name: string) =>
    source.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(name) !==
    undefined;
  const statements = deletionSql({
    replay: true,
    avatarImages: hasTable("avatar_images"),
    coverImages: hasTable("cover_images"),
    boardPosts: hasTable("board_posts"),
    notifications: hasTable("notifications"),
  });
  for (const { account_id, deleted_at } of pending) {
    target.batch(
      statements.map((sql) =>
        sql.replace(/\?[12]/gu, (param) => literal(param === "?1" ? account_id : deleted_at)),
      ),
    );
  }

  let remaining = 0;
  for (let offset = 0; offset < exported.length; offset += 100) {
    const ids = exported.slice(offset, offset + 100).map(({ account_id }) => account_id);
    const [result] = target.query<{ count: number }>(
      "SELECT count(*) AS count FROM accounts WHERE id IN (SELECT value FROM json_each(?))",
      [JSON.stringify(ids)],
    );
    if (!result) throw new Error("退会の確認結果がありません");
    remaining += result.count;
  }
  return remaining;
}
