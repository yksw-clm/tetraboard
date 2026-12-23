import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { restoredGuest } from "@tetraboard/account-deletion";
import type { D1 } from "../../legacy-migration/src/d1.ts";
import { violation } from "../../legacy-migration/src/errors.ts";
import { repository } from "../../legacy-migration/src/paths.ts";

type Migration = { name: string };
type Deletion = { account_id: string; deleted_at: number };

export function checkExport(source: DatabaseSync, target: D1, exportedAt: number): void {
  const migrationsSql = "SELECT name FROM d1_migrations";
  let installed: Migration[];
  try {
    installed = target.query<Migration>(migrationsSql, []);
  } catch {
    violation("d1_migrations", 1, "新版の D1 ではない（移行履歴を読めない）");
  }
  let exported: Migration[];
  try {
    exported = source.prepare(migrationsSql).all() as Migration[];
  } catch {
    violation("d1_migrations", 1, "書き出しの移行履歴を読めない");
  }
  const files = new Set(
    readdirSync(join(repository, "apps/web/migrations")).filter((name) => name.endsWith(".sql")),
  );
  const installedNames = installed.map(({ name }) => name).toSorted();
  const exportedNames = exported.map(({ name }) => name).toSorted();
  if (
    !installedNames.includes("0001_accounts.sql") ||
    installedNames.some((name) => !files.has(name)) ||
    installedNames.length !== exportedNames.length ||
    installedNames.some((name, index) => name !== exportedNames[index])
  ) {
    violation("d1_migrations", 1, "新版の D1 ではないか、書き出しと移行履歴が異なる");
  }

  const deletionsSql = "SELECT account_id, deleted_at FROM deleted_accounts";
  const deletions = source.prepare(deletionsSql).all() as Deletion[];
  const exportedDeletions = new Map(
    deletions.map(({ account_id, deleted_at }) => [account_id, deleted_at]),
  );
  if (
    target
      .query<Deletion>(deletionsSql, [])
      .some(({ account_id, deleted_at }) => exportedDeletions.get(account_id) !== deleted_at)
  ) {
    violation("deleted_accounts", 1, "今の退会の記録が書き出しと合わない");
  }

  const accounts = source
    .prepare("SELECT id FROM accounts UNION ALL SELECT account_id AS id FROM deleted_accounts")
    .all() as { id: string }[];
  const exportedAccounts = new Set(accounts.map(({ id }) => id));
  // 戻した時点より後に片付けたかもしれないゲストは、期限で消える行を見ない緩い条件で外す（ADR 0157 決定 5）。
  const hasCleanup = source
    .prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'guest_cleanup'")
    .get();
  const cleanup =
    hasCleanup && source.prepare("SELECT since FROM guest_cleanup WHERE id = 1").get();
  let sql = "SELECT id FROM accounts WHERE created_at <= CAST(? AS INTEGER)";
  const params = [String(exportedAt)];
  if (cleanup) {
    // 大会の点や結果の表を足す前の書き出しは、同じ版の D1 に戻す。
    const table = source.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?");
    const hasTournamentPoints = table.get("tournament_points") !== undefined;
    const hasTournamentResults = table.get("tournament_results") !== undefined;
    sql = `SELECT id FROM accounts
      CROSS JOIN (SELECT CAST(? AS INTEGER) AS exported_at, CAST(? AS INTEGER) AS since) AS cleanup
      WHERE created_at <= cleanup.exported_at
        AND NOT (${restoredGuest("accounts", "cleanup.exported_at", "cleanup.since", hasTournamentPoints, hasTournamentResults)})`;
    params.push(String(cleanup.since));
  }
  if (target.query<{ id: string }>(sql, params).some(({ id }) => !exportedAccounts.has(id))) {
    violation("accounts", 1, "書き出しの時刻までに作ったアカウントが書き出しにない");
  }
}
