import type { D1 } from "./d1.ts";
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

const encoder = new TextEncoder();
const statementLimit = 90_000;
// 列の型や長さなど、SQLite が行に付ける情報にも余裕を残す。
export const matchRowLimit = 1_900_000;

export function exceedsMatchRowLimit(row: Record<string, SqlValue>): boolean {
  return (
    Object.values(row).reduce<number>(
      (size, value) => size + (typeof value === "string" ? encoder.encode(value).length : 8),
      0,
    ) > matchRowLimit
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
  const update = "UPDATE match_events SET events = events || ";
  const where = ` WHERE match_id = ${id};\n`;
  const output: string[] = [];
  const firstLimit = statementLimit - encoder.encode(insert + "'');\n").length;
  const nextLimit = statementLimit - encoder.encode(update + "''" + where).length;
  if (Math.min(firstLimit, nextLimit) < 4) invalid(location, "SQL の文は 90 KB 以下");
  let start = 0;
  let offset = 0;
  let bytes = 0;
  let limit = firstLimit;
  for (const char of events) {
    const cp = char.codePointAt(0)!;
    const size = cp < 0x80 ? (char === "'" ? 2 : 1) : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes + size > limit) {
      const part = literal(events.slice(start, offset), location);
      output.push(output.length ? update + part + where : insert + part + ");\n");
      start = offset;
      bytes = 0;
      limit = nextLimit;
    }
    offset += char.length;
    bytes += size;
  }
  const part = literal(events.slice(start), location);
  output.push(output.length ? update + part + where : insert + part + ");\n");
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

export function applyStatements(
  d1: D1,
  files: { name: string; sql: string; line?: number }[],
): void {
  for (const { name, sql, line = 1 } of files) {
    try {
      d1.execute(sql.trimEnd());
    } catch {
      violation(name, line, "SQL の実行に失敗");
    }
  }
}
