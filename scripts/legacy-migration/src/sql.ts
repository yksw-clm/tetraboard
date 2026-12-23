import type { BatchD1, D1 } from "./d1.ts";
import { batchStatementLimit, defaultArgumentLimit, sqlByteLimit } from "./d1.ts";
import { MigrationError, violation } from "./errors.ts";
import { invalid } from "./jsonl.ts";
import type { Location } from "./jsonl.ts";
import type { SqlValue } from "./account-tables.ts";

export function literal(value: SqlValue, location: Location): string {
  if (value === null) return "NULL";
  if (typeof value === "number") return String(value);
  if (value.includes("\0") || value.includes("\n") || value.includes("\r")) {
    invalid(location, "SQL の文字列に NUL や改行がないこと");
  }
  return "'" + value.replaceAll("'", "''") + "'";
}

type StatementFile = { name: string; sql: string; line?: number };
const encoder = new TextEncoder();
export const statementLimit = sqlByteLimit;
// SQLite の TEXT の substr と length はどちらも文字数を使う。遅れた先頭の文で続きを消さない。
export const matchEventUpsert =
  " ON CONFLICT (match_id) DO UPDATE SET events = excluded.events" +
  " WHERE substr(match_events.events, 1, length(excluded.events)) <> excluded.events;";
// 列の型や長さなど、SQLite が行に付ける情報にも余裕を残す。
export const matchRowLimit = 1_900_000;

export function matchRowBytes(row: Record<string, SqlValue>): number {
  return Object.values(row).reduce<number>(
    (size, value) => size + (typeof value === "string" ? encoder.encode(value).length : 8),
    0,
  );
}

export function matchEventStatements(
  matchId: string,
  events: string,
  location: Location,
): string[] {
  const id = literal(matchId, location);
  if (/[\0\r\n]/u.test(events)) invalid(location, "SQL の文字列に NUL や改行がないこと");
  const insert = `INSERT INTO match_events (match_id, events) VALUES (${id}, `;
  const upsert = ")" + matchEventUpsert + "\n";
  const update = "UPDATE match_events SET events = events || ";
  // 直前の位置が一致するときだけ足す。同じ UPDATE が再実行されても二重に足さない。
  const where = (offset: number) => ` WHERE match_id = ${id} AND length(events) = ${offset};\n`;
  const output: string[] = [];
  const firstLimit = statementLimit - encoder.encode(insert + "''" + upsert).length;
  const nextLimit = statementLimit - encoder.encode(update + "''" + where(events.length)).length;
  if (Math.min(firstLimit, nextLimit) < 4) invalid(location, "SQL の文は 90 KB 以下");
  let start = 0;
  let offset = 0;
  let startCharacter = 0;
  let characters = 0;
  let bytes = 0;
  let limit = firstLimit;
  for (const char of events) {
    const cp = char.codePointAt(0)!;
    const size = cp < 0x80 ? (char === "'" ? 2 : 1) : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes + size > limit) {
      const part = literal(events.slice(start, offset), location);
      output.push(output.length ? update + part + where(startCharacter) : insert + part + upsert);
      start = offset;
      startCharacter = characters;
      bytes = 0;
      limit = nextLimit;
    }
    offset += char.length;
    characters++;
    bytes += size;
  }
  const part = literal(events.slice(start), location);
  output.push(output.length ? update + part + where(startCharacter) : insert + part + upsert);
  return output;
}

export function statements(
  prefix: string,
  separator: string,
  suffix: string,
  fragments: (Location & { sql: string })[],
): string[] {
  const statementBytes = encoder.encode(prefix + suffix + "\n").length;
  const separatorBytes = encoder.encode(separator).length;
  const output: string[] = [];
  let batch: string[] = [];
  let bytes = statementBytes;
  for (const fragment of fragments) {
    const size = encoder.encode(fragment.sql).length;
    if (statementBytes + size > statementLimit) invalid(fragment, "SQL の文は 90 KB 以下");
    if (batch.length === 100 || bytes + separatorBytes + size > statementLimit) {
      output.push(prefix + batch.join(separator) + suffix + "\n");
      batch = [];
      bytes = statementBytes;
    }
    bytes += (batch.length ? separatorBytes : 0) + size;
    batch.push(fragment.sql);
  }
  if (batch.length) output.push(prefix + batch.join(separator) + suffix + "\n");
  return output;
}

export function applyStatements(d1: D1, files: StatementFile[], replay?: "replay-safe"): void {
  const argumentLimit = d1.argumentLimit ?? defaultArgumentLimit;
  const writeBatch = (d1 as Partial<BatchD1>).batch?.bind(d1);
  const requests: { first: StatementFile; sql: string[]; single: boolean }[] = [];
  let pending: (typeof requests)[number] | undefined;
  let bytes = 2;

  // 後ろの文が引数に収まらないときも、先頭を書き込む前に止める。
  for (const file of files) {
    const sql = file.sql.trimEnd();
    const sqlBytes = encoder.encode(sql).length;
    if (sqlBytes > statementLimit) violation(file.name, file.line ?? 1, "SQL の文は 90 KB 以下");
    if (sqlBytes > argumentLimit)
      violation(file.name, file.line ?? 1, "cf の引数の上限に収まること");
    const size = encoder.encode(JSON.stringify({ sql })).length;
    // JSON で大きくなる文は、元の SQL を単独の引数で渡す。
    if (!writeBatch || size + 2 > argumentLimit) {
      requests.push({ first: file, sql: [sql], single: true });
      pending = undefined;
      continue;
    }
    if (
      !pending ||
      pending.sql.length === batchStatementLimit ||
      bytes + size + 1 > argumentLimit
    ) {
      pending = { first: file, sql: [], single: false };
      requests.push(pending);
      bytes = 2;
    }
    bytes += size + (pending.sql.length ? 1 : 0);
    pending.sql.push(sql);
  }

  for (const { first, sql, single } of requests) {
    try {
      if (single) d1.execute(sql[0]!, replay);
      else writeBatch!(sql, replay);
    } catch (error) {
      violation(
        first.name,
        first.line ?? 1,
        error instanceof MigrationError ? error.message : "SQL の実行に失敗",
      );
    }
  }
}

// 集計と tallied の書き込みは、再試行しても二重にならないようにまとめる。
export function applyTallyBatch(d1: D1, sql: readonly string[]): void {
  const db = d1 as Partial<BatchD1>;
  if (!db.atomic) violation("tallies", 1, "集計には D1 のトランザクションが必要");
  db.atomic(sql, "replay-safe");
}
