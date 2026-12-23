import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach } from "vitest";
import { repository } from "../src/paths.ts";
import { d1LimitViolations } from "./d1-limits.ts";

const directories: string[] = [];
const databases: DatabaseSync[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

export function workspace(): string {
  const path = mkdtempSync(join(tmpdir(), "legacy-migration-"));
  directories.push(path);
  return path;
}

export function emptyDatabase(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  return db;
}

export function database(): DatabaseSync {
  const db = emptyDatabase();
  const directory = join(repository, "apps/web/migrations");
  for (const file of readdirSync(directory).toSorted()) {
    if (file.endsWith(".sql")) db.exec(readFileSync(join(directory, file), "utf8"));
  }
  return db;
}

export const legacyEnv = {
  LEGACY_CF_ACCOUNT_ID: "synthetic-account",
  LEGACY_D1_DATABASE_ID: "synthetic-database",
  LEGACY_D1_TOKEN: "synthetic-token",
};

export function fakeLegacyD1(db: DatabaseSync) {
  const queries: { sql: string; params: (string | number)[] }[] = [];
  const fetcher: typeof fetch = async (_input, request) => {
    const query = JSON.parse(String(request?.body)) as (typeof queries)[number];
    queries.push(query);
    const problems = d1LimitViolations(query.sql, query.params);
    if (problems.length) throw new Error(`本物の D1 の制限に当たる: ${problems.join("、")}`);
    const results = db.prepare(query.sql).all(...query.params);
    return Response.json({ success: true, result: [{ success: true, results }] });
  };
  return { fetcher, queries };
}

export function snapshot(directory: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(directory)
      .toSorted()
      .map((file) => [file, readFileSync(join(directory, file), "utf8")]),
  );
}
