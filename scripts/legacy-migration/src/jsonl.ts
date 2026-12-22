import { createReadStream, readFileSync, readSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { violation } from "./errors.ts";

export type Row = Record<string, unknown>;
export type Location = { file: string; line: number };
export type InputRow = Location & { row: Row };

export function object(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readText(directory: string, file: string): string {
  try {
    return readFileSync(join(directory, file), "utf8");
  } catch {
    violation(file, 1, "ファイルを読めること");
  }
}

function parse(content: string, file: string, line: number): Row {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    violation(file, line, "JSON のオブジェクト");
  }
  if (!object(value)) violation(file, line, "JSON のオブジェクト");
  return value;
}

export function readRows(directory: string, file: string): InputRow[] {
  const content = readText(directory, file);
  if (content === "") return [];
  const lines = content.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines.map((value, index) => ({
    file,
    line: index + 1,
    row: parse(value, file, index + 1),
  }));
}

export type RowRange = { offset: number; size: number; line: number };

export async function* scanRows(directory: string, file: string) {
  const encoder = new TextEncoder();
  let offset = 0;
  let line = 1;
  let pending = "";
  for await (const block of createReadStream(join(directory, file), { encoding: "utf8" })) {
    const lines = (pending + block).split("\n");
    pending = lines.pop()!;
    for (const value of lines) {
      const size = encoder.encode(value).length + 1;
      yield { file, line, offset, size, row: parse(value, file, line) };
      offset += size;
      line++;
    }
  }
  if (pending)
    yield {
      file,
      line,
      offset,
      size: encoder.encode(pending).length,
      row: parse(pending, file, line),
    };
}

export function readRange(fd: number, file: string, { offset, size, line }: RowRange): Row[] {
  const bytes = new Uint8Array(size);
  for (let n = 0; n < size;) {
    const read = readSync(fd, bytes, n, size - n, offset + n);
    if (read === 0) violation(file, line, "書き出しの行を読めること");
    n += read;
  }
  const lines = new TextDecoder().decode(bytes).split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines.map((value, i) => parse(value, file, line + i));
}

export function invalid(location: Location, rule: string): never {
  violation(location.file, location.line, rule);
}

export function stringField(input: InputRow, field: string): string {
  const value = input.row[field];
  if (typeof value !== "string" || value.length === 0) invalid(input, field + " は空でない文字列");
  return value;
}

export function integer(value: unknown, location: Location, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value))
    invalid(location, field + " は安全な整数");
  return value;
}

export function readObject(directory: string, file: string): Row {
  return parse(readText(directory, file), file, 1);
}

export function manifest(directory: string, format = 1) {
  const file = "manifest.json";
  const row = readObject(directory, file);
  if (row.format !== format) violation(file, 1, `format は ${format}`);
  if (typeof row.synthetic !== "boolean") violation(file, 1, "synthetic は真偽値");
  const fingerprint = row.sourceD1Fingerprint;
  if (
    fingerprint !== undefined &&
    (typeof fingerprint !== "string" || !/^[0-9a-f]{64}$/u.test(fingerprint))
  )
    violation(file, 1, "読み取り元の D1 の指紋は SHA-256 の十六進表記");
  return {
    exportedAt: integer(row.exportedAt, { file, line: 1 }, "exportedAt"),
    synthetic: row.synthetic,
    ...(fingerprint === undefined ? {} : { sourceD1Fingerprint: fingerprint }),
  };
}

export function writeRows(directory: string, file: string, rows: Row[], append = false): void {
  writeFileSync(join(directory, file), rows.map((row) => JSON.stringify(row) + "\n").join(""), {
    mode: 0o600,
    flag: append ? "a" : "w",
  });
}

export function json(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}

export function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
