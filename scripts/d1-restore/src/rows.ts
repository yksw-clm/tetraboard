import type { DatabaseSync } from "node:sqlite";
import { Buffer } from "node:buffer";
import { batchStatementLimit, sqlByteLimit, type BatchD1 } from "../../legacy-migration/src/d1.ts";
import { violation } from "../../legacy-migration/src/errors.ts";
import {
  applyStatements,
  matchEventStatements,
  matchEventUpsert,
} from "../../legacy-migration/src/sql.ts";
import { key, quote, literal, lookup, inserts, type Row } from "./sql.ts";

const excluded = new Set([
  "d1_migrations",
  "open_rooms",
  "open_room_seats",
  "deleted_accounts",
  "rated_entries",
  "playing_seats",
  "match_tallies",
  "image_switch",
  "guest_cleanup",
  "board_settings",
  "tournament_points",
  "tournament_results",
]);
const editable = new Set([
  "accounts",
  "account_identities",
  "account_merges",
  "profiles",
  "handle_history",
  "legacy_profile_ids",
  "legacy_record_accounts",
  "legacy_tournaments",
  "legacy_tournament_results",
  "reports",
  "moderation_actions",
  "feedback",
  "avatar_images",
  "cover_images",
  "account_favorite_games",
  "premium_customers",
  "premium_subscriptions",
  "account_suspensions",
  "appearance_choices",
  "announcements",
  "board_topics",
  "board_posts",
  "board_posting_bans",
  "notification_state",
  "push_subscriptions",
  "sessions",
  "notifications",
  "tournaments",
]);
const removable = new Set([
  "account_identities",
  "account_favorite_games",
  "appearance_choices",
  "account_suspensions",
  "board_posting_bans",
  "notification_state",
  "push_subscriptions",
  "sessions",
  "premium_customers",
  "premium_subscriptions",
  "announcements",
  "notifications",
]);
const before: Record<string, string[]> = {
  profiles: ["handle_history"],
  board_posts: ["board_topics"],
  notifications: ["board_topics"],
  match_players: ["matches"],
  match_events: ["matches"],
  rating_changes: ["matches"],
};

type Reference = { id: number; table: string; from: string; to: string };
type Table = { name: string; pk: string[]; columns: string[]; references: Reference[][] };
type Plan = Table & {
  add: Row[];
  update: Row[];
  remove: Row[];
  orphan: Row[];
  differs: number;
  kept: number;
};
type Show = (line: unknown) => void;

function schema(source: DatabaseSync, skip: string[], show: Show) {
  const names = source
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name")
    .all()
    .map((row) => String(row.name));
  for (const name of skip)
    if (!names.includes(name)) violation("--skip-tables", 1, `書き出しに表 ${name} がない`);
  const skipRatings = skip.includes("ratings") || skip.includes("rating_changes");
  const tables = new Map<string, Table>();
  for (const name of names) {
    let skipped;
    if (skip.includes(name)) skipped = "--skip-tables";
    else if (skipRatings && (name === "ratings" || name === "rating_changes"))
      skipped = "レートの復旧を除外";
    else if (excluded.has(name) || name.startsWith("sqlite_") || name.startsWith("_cf_"))
      skipped = "復旧対象外";
    if (skipped) {
      show({ table: name, skipped });
      continue;
    }
    const info = source.prepare(`PRAGMA table_info(${quote(name)})`).all() as {
      name: string;
      pk: number;
    }[];
    const pk = info
      .filter((c) => c.pk)
      .toSorted((a, b) => a.pk - b.pk)
      .map((c) => c.name);
    if (!pk.length) violation(name, 1, "主キーがない");
    if (name === "notifications")
      pk.splice(0, pk.length, "kind", "account_id", "topic_id", "tournament_id");
    const columns = info
      .map((c) => c.name)
      .filter(
        (c) =>
          !pk.includes(c) &&
          !(name === "notifications" && c === "id") &&
          !(name === "tournaments" && c === "finalized_at"),
      );
    const refs = source.prepare(`PRAGMA foreign_key_list(${quote(name)})`).all() as Reference[];
    tables.set(name, {
      name,
      pk,
      columns,
      references: [...Map.groupBy(refs, (r) => r.id).values()],
    });
  }
  const ordered: Table[] = [];
  const visiting = new Set<string>();
  function visit(name: string) {
    const table = tables.get(name);
    if (!table) return;
    if (visiting.has(name)) violation(name, 1, "外部キーが循環している");
    visiting.add(name);
    for (const refs of table.references) visit(refs[0]!.table);
    for (const parent of before[name] ?? []) visit(parent);
    tables.delete(name);
    ordered.push(table);
  }
  for (const name of names) visit(name);
  return { ordered, skipRatings };
}

function signature(row: Row, columns: string[]) {
  return JSON.stringify(key(row, columns));
}

function compare(
  source: DatabaseSync,
  target: BatchD1,
  table: Table,
  candidates: Set<string>,
): Plan {
  const { name, pk, columns } = table;
  const sqlName = quote(name);
  const rows = source.prepare(`SELECT * FROM ${sqlName}`).all() as Row[];
  const current = new Map<string, Row>();
  // 棋譜は書き換えないので、中身を引かずにキーだけで比べる。
  const select = name === "match_events" ? pk.map((c) => "t." + quote(c)).join(",") : "t.*";
  const keys = rows.map((row) => key(row, pk));
  for (const found of lookup(target, name, pk, keys, select))
    current.set(signature(found, pk), found);
  const count = target.query<{ n: number }>(`SELECT count(*) AS n FROM ${sqlName}`, [])[0]!.n;
  const plan: Plan = {
    ...table,
    add: [],
    update: [],
    remove: [],
    orphan: [],
    differs: 0,
    kept: count - current.size,
  };
  for (const row of rows) {
    const now = current.get(signature(row, pk));
    // 再実行ではすでに非レートで足した対局もたどる。
    if (name === "matches" && row.rated === 1 && (!now || now.rated === 0))
      candidates.add(String(row.id));
    if (!now) plan.add.push(row);
    else if (name !== "match_events" && columns.some((c) => now[c] !== row[c])) {
      const change =
        name === "ratings"
          ? Number(row.games) > Number(now.games)
          : editable.has(name) && (name !== "notifications" || row.kind === "reply");
      if (change) plan.update.push(row);
      else plan.differs++;
    }
  }
  if (plan.kept && removable.has(name)) {
    const exported = new Set(rows.map((row) => signature(row, pk)));
    const filter = name === "notifications" ? " WHERE kind='reply'" : "";
    const targetKeys = target.query<Row>(
      `SELECT ${pk.map(quote).join(",")} FROM ${sqlName}${filter}`,
      [],
    );
    plan.remove = targetKeys.filter((row) => !exported.has(signature(row, pk)));
    plan.kept -= plan.remove.length;
  }
  return plan;
}

function planRatings(
  source: DatabaseSync,
  target: BatchD1,
  plans: Map<string, Plan>,
  skip: boolean,
  candidates: Set<string>,
) {
  const changes = plans.get("rating_changes");
  const matches = plans.get("matches");
  const ratings = plans.get("ratings");
  const pair = ["account_id", "game_id"];
  const conflicts = new Map<string, ReturnType<typeof key>>();
  const unrated = new Set<string>();
  if (changes?.add.length) {
    const pairs = new Map(changes.add.map((row) => [signature(row, pair), key(row, pair)]));
    const exported = source.prepare(
      "SELECT 1 FROM rating_changes WHERE match_id=? AND account_id=?",
    );
    for (const row of lookup(
      target,
      "rating_changes",
      pair,
      [...pairs.values()],
      "t.match_id,t.account_id,t.game_id",
    )) {
      if (!exported.get(String(row.match_id), String(row.account_id)))
        conflicts.set(signature(row, pair), key(row, pair));
    }
    const safe = (row: Row) => !conflicts.has(signature(row, pair));
    // 対局と参加者を交互にたどり、同じ対局の全員に広げる。
    if (conflicts.size) {
      const links = (
        source.prepare("SELECT account_id, game_id, match_id FROM rating_changes").all() as Row[]
      ).filter((row) => candidates.has(String(row.match_id)));
      const byPair = Map.groupBy(links, (row) => signature(row, pair));
      const byMatch = Map.groupBy(links, (row) => String(row.match_id));
      for (const participant of conflicts.keys()) {
        for (const link of byPair.get(participant) ?? []) {
          const id = String(link.match_id);
          if (unrated.has(id)) continue;
          unrated.add(id);
          for (const player of byMatch.get(id)!)
            conflicts.set(signature(player, pair), key(player, pair));
        }
      }
    }
    changes.add = changes.add.filter(safe);
    if (ratings) {
      ratings.add = ratings.add.filter(safe);
      ratings.update = ratings.update.filter((row) => {
        if (safe(row)) return true;
        ratings.differs++;
        return false;
      });
    }
  }
  const added: string[] = [];
  for (const row of matches?.add ?? []) {
    const id = String(row.id);
    if (skip) unrated.add(id);
    if (unrated.has(id)) {
      row.rated = 0;
      added.push(id);
    }
  }
  return { unrated: added, conflicts: [...conflicts.values()] };
}

function checkParents(target: BatchD1, plans: Map<string, Plan>, plan: Plan) {
  for (const refs of plan.references) {
    if (!plan.add.length) break;
    const parent = refs[0]!.table;
    const from = refs.map((r) => r.from);
    const to = refs.map((r) => r.to);
    const present = new Set(plans.get(parent)?.add.map((row) => signature(row, to)));
    const needed = new Map<string, ReturnType<typeof key>>();
    for (const row of plan.add) {
      const values = key(row, from);
      if (!values.includes(null) && !present.has(JSON.stringify(values)))
        needed.set(JSON.stringify(values), values);
    }
    for (const row of lookup(
      target,
      parent,
      to,
      [...needed.values()],
      to.map((c) => "t." + quote(c)).join(","),
    ))
      present.add(signature(row, to));
    plan.add = plan.add.filter((row) => {
      const values = key(row, from);
      if (values.includes(null) || present.has(JSON.stringify(values))) return true;
      plan.orphan.push(row);
      return false;
    });
  }
}

// 除外した表がトリガーで書き換わる行も外す。
function protectSkipped(target: BatchD1, plans: Map<string, Plan>, skip: string[]) {
  const profiles = plans.get("profiles");
  if (skip.includes("handle_history") && profiles) {
    const handles = new Set(
      [...profiles.add, ...profiles.update].flatMap((row) =>
        typeof row.handle === "string" ? [row.handle] : [],
      ),
    );
    const history = new Set(
      lookup(
        target,
        "handle_history",
        ["handle"],
        [...handles].map((handle) => [handle]),
        "t.handle",
      ).map((row) => row.handle),
    );
    const allowed = (row: Row) => row.handle == null || history.has(row.handle);
    profiles.orphan.push(...profiles.add.filter((row) => !allowed(row)));
    profiles.add = profiles.add.filter(allowed);
    profiles.differs += profiles.update.filter((row) => !allowed(row)).length;
    profiles.update = profiles.update.filter(allowed);
  }
  const players = plans.get("match_players");
  if (skip.includes("matches") && players) {
    const ids = new Set(
      players.add.filter((row) => row.kind === "cpu").map((row) => row.match_id!),
    );
    const human = new Set(
      lookup(
        target,
        "matches",
        ["id"],
        [...ids].map((id) => [id]),
        "t.id,t.kind",
      )
        .filter((row) => row.kind === "human")
        .map((row) => row.id),
    );
    players.add = players.add.filter((row) => {
      if (row.kind !== "cpu" || !human.has(row.match_id)) return true;
      players.orphan.push(row);
      return false;
    });
  }
}

function summary(plan: Plan) {
  const sample = (rows: Row[]) => rows.slice(0, 20).map((row) => key(row, plan.pk));
  const { add, update, remove, orphan, differs, kept } = plan;
  return {
    table: plan.name,
    add: add.length,
    update: update.length,
    remove: remove.length,
    differs,
    kept,
    orphan: orphan.length,
    keys: {
      add: sample(add),
      update: sample(update),
      remove: sample(remove),
      orphan: sample(orphan),
    },
  };
}

function write(target: BatchD1, plan: Plan, action: "add" | "update" | "remove") {
  const { name, pk, columns } = plan;
  let additions = plan.add;
  if (action === "add" && name === "match_events") {
    // 長い棋譜は途中まで残さず、1 行ずつまとめて足す。
    additions = [];
    for (const [index, row] of plan.add.entries()) {
      const events = String(row.events);
      if (
        Buffer.byteLength(literal(events)) + Buffer.byteLength(literal(row.match_id!)) + 128 <=
        sqlByteLimit
      ) {
        additions.push(row);
        continue;
      }
      const parts = matchEventStatements(String(row.match_id), events, {
        file: name,
        line: index + 1,
      });
      // 復旧先に対局が増えたら上書きせずに止める。
      const first = parts[0]!.trimEnd();
      if (!first.endsWith(matchEventUpsert)) violation(name, index + 1, "棋譜の INSERT を作れない");
      parts[0] = first.slice(0, -matchEventUpsert.length);
      if (parts.length > batchStatementLimit)
        violation(name, index + 1, "棋譜が一括書き込みの上限を超える");
      try {
        target.batch(parts);
      } catch {
        violation(name, index + 1, "棋譜の一括書き込みに失敗");
      }
    }
  }
  const queries =
    action === "add"
      ? inserts(name, additions)
      : plan[action].map((row) => {
          const where = pk.map((c) => quote(c) + " IS " + literal(row[c]!)).join(" AND ");
          if (action === "remove") return `DELETE FROM ${quote(name)} WHERE ${where}`;
          const set = columns.map((c) => quote(c) + "=" + literal(row[c]!)).join(",");
          return `UPDATE ${quote(name)} SET ${set} WHERE ${where}`;
        });
  applyStatements(
    target,
    queries.map((sql) => ({ name, sql })),
  );
}

export function restoreRows(
  source: DatabaseSync,
  target: BatchD1,
  apply: boolean,
  skip: string[],
  show: Show,
) {
  const { ordered, skipRatings } = schema(source, skip, show);
  function diff() {
    const candidates = new Set<string>();
    const plans = new Map(
      ordered.map((table) => [table.name, compare(source, target, table, candidates)]),
    );
    const rating = planRatings(source, target, plans, skipRatings, candidates);
    for (const plan of plans.values()) checkParents(target, plans, plan);
    protectSkipped(target, plans, skip);
    return { rating, plans: [...plans.values()] };
  }
  const { rating, plans } = diff();
  show({ rating });
  for (const plan of plans) show(summary(plan));
  if (!apply) return 0;
  for (const plan of plans.toReversed()) write(target, plan, "remove");
  for (const plan of plans) write(target, plan, "add");
  for (const plan of plans) write(target, plan, "update");
  const after = { add: 0, update: 0, remove: 0 };
  for (const plan of diff().plans) {
    after.add += plan.add.length;
    after.update += plan.update.length;
    after.remove += plan.remove.length;
  }
  show({ after });
  return after.add + after.update + after.remove === 0 ? 0 : 1;
}
