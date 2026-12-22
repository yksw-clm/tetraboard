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

export function statements(
  prefix: string,
  separator: string,
  suffix: string,
  fragments: (Location & { sql: string })[],
): string[] {
  const statementBytes = encoder.encode(prefix + suffix + "\n").length;
  const separatorBytes = encoder.encode(separator).length;
  const limit = 90_000;
  const output: string[] = [];
  let batch: string[] = [];
  let bytes = statementBytes;
  for (const fragment of fragments) {
    const size = encoder.encode(fragment.sql).length;
    if (statementBytes + size > limit) invalid(fragment, "SQL の文は 90 KB 以下");
    if (batch.length === 100 || bytes + separatorBytes + size > limit) {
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
