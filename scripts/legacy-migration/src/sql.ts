import type { BatchD1, D1 } from "./d1.ts";
import { violation } from "./errors.ts";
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

// JSON にした引数を 120 KB に抑え、macOS の ARG_MAX と Linux の単一引数の上限に余裕を残す。
const batchByteLimit = 120_000;
// 一度の書き込みで保持する文の数も抑え、途中で止まっても小さな単位で流し直せるようにする。
const batchStatementLimit = 20;
type StatementFile = { name: string; sql: string; line?: number };
const encoder = new TextEncoder();
export const statementLimit = 90_000;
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
  const upsert = ") ON CONFLICT (match_id) DO UPDATE SET events = excluded.events;\n";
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

export function applyStatements(d1: D1, files: StatementFile[]): void {
  const execute = ({ name, sql, line = 1 }: StatementFile) => {
    try {
      d1.execute(sql.trimEnd());
    } catch {
      violation(name, line, "SQL の実行に失敗");
    }
  };
  const writeBatch = (d1 as Partial<BatchD1>).batch?.bind(d1);
  if (!writeBatch) {
    for (const file of files) execute(file);
    return;
  }
  let batch: string[] = [];
  let bytes = 2;
  let first: StatementFile | undefined;
  const flush = () => {
    if (!first) return;
    try {
      // D1 の batch は順に実行する。別の束にまたがって止まっても各文は流し直せる。
      writeBatch(batch);
    } catch {
      violation(first.name, first.line ?? 1, "SQL の実行に失敗");
    }
    batch = [];
    bytes = 2;
    first = undefined;
  };

  for (const file of files) {
    const sql = file.sql.trimEnd();
    const size = encoder.encode(JSON.stringify({ sql })).length;
    if (batch.length === batchStatementLimit || bytes + size + 1 > batchByteLimit) flush();
    // JSON で大きくなる文も、元の SQL は 90 KB 以下なので単独の引数で渡せる。
    if (size + 2 > batchByteLimit) {
      execute(file);
      continue;
    }
    first ??= file;
    bytes += size + (batch.length ? 1 : 0);
    batch.push(sql);
  }
  flush();
}
