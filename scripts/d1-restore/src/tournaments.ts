import type { DatabaseSync } from "node:sqlite";
import type { BatchD1 } from "../../legacy-migration/src/d1.ts";
import { violation } from "../../legacy-migration/src/errors.ts";
import { inserts, key, literal, lookup, type Row } from "./sql.ts";

type Tournament = Row & { id: string; finalized_at: number | null };
type Plan = {
  tournaments: { restore: string[]; replace: string[]; unfinalize: string[] };
  points: number;
  results: number;
  notifications: number;
};

export function restoreTournaments(
  source: DatabaseSync,
  target: BatchD1,
  apply: boolean,
  show: (plan: Plan) => void,
) {
  const plan: Plan = {
    tournaments: { restore: [], replace: [], unfinalize: [] },
    points: 0,
    results: 0,
    notifications: 0,
  };
  const batches = new Map<string, string[]>();
  const pk = ["match_id", "account_id"];
  const points = source.prepare("SELECT * FROM tournament_points").all() as Row[];
  const existing = new Set(
    lookup(
      target,
      "tournament_points",
      pk,
      points.map((row) => key(row, pk)),
      "t.match_id,t.account_id",
    ).map((row) => JSON.stringify(key(row, pk))),
  );
  const missing = new Map<string, Row[]>();
  for (const row of points) {
    if (existing.has(JSON.stringify(key(row, pk)))) continue;
    const id = String(row.tournament_id);
    const group = missing.get(id) ?? [];
    group.push(row);
    missing.set(id, group);
    plan.points++;
  }
  for (const [id, rows] of missing) {
    batches.set(
      id,
      inserts(
        "tournament_points",
        rows,
        "NOT EXISTS (SELECT 1 FROM tournament_points WHERE match_id=i.match_id AND account_id=i.account_id)",
      ),
    );
  }

  const current = new Map(
    target
      .query<Tournament>("SELECT id, finalized_at FROM tournaments", [])
      .map((row) => [row.id, row.finalized_at]),
  );
  const results = source.prepare("SELECT * FROM tournament_results WHERE tournament_id=?");
  const notices = source.prepare(
    "SELECT * FROM notifications WHERE kind='tournament' AND tournament_id=?",
  );
  for (const row of source.prepare("SELECT * FROM tournaments ORDER BY id").all() as Tournament[]) {
    const { id, finalized_at } = row;
    const now = current.get(id);
    if (now === finalized_at) continue;
    const pointsSql = batches.get(id) ?? [];
    const value = literal(id);
    const clear = [
      `DELETE FROM tournament_results WHERE tournament_id=${value}`,
      `DELETE FROM notifications WHERE kind='tournament' AND tournament_id=${value}`,
    ];
    const update = `UPDATE tournaments SET finalized_at=${literal(finalized_at)} WHERE id=${value}`;
    if (finalized_at === null) {
      if (now !== undefined && pointsSql.length) {
        plan.tournaments.unfinalize.push(id);
        batches.set(id, [...pointsSql, ...clear, update]);
      }
      continue;
    }
    if (now === undefined || now === null) plan.tournaments.restore.push(id);
    else plan.tournaments.replace.push(id);
    const scores = results.all(id) as Row[];
    const notifications = notices.all(id) as Row[];
    const accounts = new Set(
      lookup(
        target,
        "accounts",
        ["id"],
        notifications.map((n) => [n.account_id!]),
        "t.id",
      ).map((a) => a.id),
    );
    plan.results += scores.length;
    plan.notifications += notifications.filter((n) => accounts.has(n.account_id)).length;
    batches.set(id, [
      ...(now === undefined ? inserts("tournaments", [row]) : []),
      ...clear,
      ...pointsSql,
      update,
      ...inserts("tournament_results", scores),
      ...inserts(
        "notifications",
        notifications,
        `EXISTS (SELECT 1 FROM accounts WHERE id=i.account_id)
       AND NOT EXISTS (SELECT 1 FROM notifications WHERE kind='tournament' AND account_id=i.account_id AND tournament_id=i.tournament_id)`,
      ),
    ]);
  }
  show(plan);
  if (apply)
    for (const [id, batch] of batches) {
      try {
        target.batch(batch);
      } catch {
        violation("tournaments", 1, `大会 ${id} の復旧に失敗`);
      }
    }
}
