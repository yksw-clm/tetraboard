import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach } from "vitest";
import { repository } from "../src/paths.ts";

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

export function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  const directory = join(repository, "apps/web/migrations");
  for (const file of readdirSync(directory).toSorted()) {
    if (file.endsWith(".sql")) db.exec(readFileSync(join(directory, file), "utf8"));
  }
  return db;
}

export function snapshot(directory: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(directory)
      .toSorted()
      .map((file) => [file, readFileSync(join(directory, file), "utf8")]),
  );
}
