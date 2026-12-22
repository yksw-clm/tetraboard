import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { connectSqlite } from "../../legacy-migration/src/d1.ts";
import { database, workspace } from "../../legacy-migration/test/work.ts";
import { checkExport } from "../src/check.ts";
import { replayDeletions } from "../src/deletions.ts";
import { repairLobby } from "../src/lobby.ts";

test("退会を本人と統合元にやり直し、再実行で変更しない", () => {
  const source = database();
  const restored = database();
  const target = connectSqlite(restored);
  source.exec("INSERT INTO deleted_accounts VALUES ('member', 20), ('merged', 20)");
  restored.exec(`
    INSERT INTO accounts VALUES ('member', 1), ('merged', 1), ('other', 1);
    INSERT INTO account_merges VALUES ('merged', 'member', 2);
    INSERT INTO open_room_seats VALUES ('room', 'member');
    INSERT INTO feedback (id, account_id, kind, body, created_at)
      VALUES ('feedback', 'member', 'bug', 'body', 1);
    INSERT INTO reports (id, reporter_id, target_kind, target_id, snapshot, reason, note, dedup_key, created_at)
      VALUES ('report', 'merged', 'account', 'other', '{}', 'other', 'note', 'key', 1);
  `);

  const show = vi.fn<Parameters<typeof replayDeletions>[3]>();
  replayDeletions(source, target, false, show);
  expect(show).toHaveBeenLastCalledWith({ count: 2, ids: ["member", "merged"] });
  expect(restored.prepare("SELECT * FROM deleted_accounts").all()).toEqual([]);
  expect(replayDeletions(source, target, true, show)).toBe(0);
  expect(restored.prepare("SELECT id FROM accounts").all()).toEqual([{ id: "other" }]);
  expect(restored.prepare("SELECT * FROM account_merges").all()).toEqual([]);
  expect(restored.prepare("SELECT * FROM feedback").all()).toEqual([]);
  expect(restored.prepare("SELECT note FROM reports").all()).toEqual([{ note: null }]);
  expect(replayDeletions(source, target, true, show)).toBe(0);
  expect(show).toHaveBeenLastCalledWith({ count: 0, ids: [] });
  expect(restored.prepare("SELECT * FROM deleted_accounts ORDER BY account_id").all()).toEqual(
    source.prepare("SELECT * FROM deleted_accounts ORDER BY account_id").all(),
  );
});

function room(db: DatabaseSync, id: string, at: number, seat: string) {
  db.prepare(
    "INSERT INTO open_rooms VALUES (?, 'reversi', ?, '{}', 'waiting', '[]', ?, 1, 1, ?)",
  ).run(id, seat, seat, at);
  db.prepare("INSERT INTO open_room_seats VALUES (?, ?)").run(id, seat);
}

test("ロビーを入れ直し、書き出しより新しい部屋と席を残す", () => {
  const source = database();
  const restored = database();
  const target = connectSqlite(restored);
  room(source, "insert", 19, "O'Brien");
  room(source, "replace", 19, "exported");
  room(source, "keep", 19, "exported");
  room(restored, "replace", 10, "old");
  room(restored, "remove", 20, "old");
  room(restored, "keep", 21, "current");
  room(restored, "new", 21, "current");

  room(source, "closed", 19, "exported");
  room(restored, "closed", 10, "old");

  const file = join(workspace(), "rooms.json");
  const show = vi.fn<Parameters<typeof repairLobby>[5]>();
  expect(() => repairLobby(source, target, true, 20, file, show)).toThrow(/--rooms-file/u);
  expect(lstatSync(file, { throwIfNoEntry: false })).toBeUndefined();
  expect(show).not.toHaveBeenCalled();

  repairLobby(source, target, false, 20, file, show);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual([
    "closed",
    "keep",
    "new",
    "remove",
    "replace",
  ]);
  expect(show).toHaveBeenLastCalledWith({
    insert: ["insert"],
    replace: ["closed", "replace"],
    remove: ["remove"],
    skipped: [],
  });
  expect(
    restored.prepare("SELECT room_id FROM open_rooms WHERE room_id = 'insert'").get(),
  ).toBeUndefined();
  restored.exec(`
    DELETE FROM open_room_seats WHERE room_id = 'closed';
    DELETE FROM open_rooms WHERE room_id = 'closed';
  `);
  repairLobby(source, target, true, 20, file, show);
  expect(show).toHaveBeenLastCalledWith({
    insert: ["insert"],
    replace: ["replace"],
    remove: ["remove"],
    skipped: ["closed"],
  });
  expect(
    restored.prepare("SELECT room_id, name, updated_at FROM open_rooms ORDER BY room_id").all(),
  ).toEqual([
    { room_id: "insert", name: "O'Brien", updated_at: 19 },
    { room_id: "keep", name: "current", updated_at: 21 },
    { room_id: "new", name: "current", updated_at: 21 },
    { room_id: "replace", name: "exported", updated_at: 19 },
  ]);
  expect(restored.prepare("SELECT * FROM open_room_seats ORDER BY room_id").all()).toEqual([
    { room_id: "insert", account_id: "O'Brien" },
    { room_id: "keep", account_id: "current" },
    { room_id: "new", account_id: "current" },
    { room_id: "replace", account_id: "exported" },
  ]);
});

test("一覧を読んだあとに DO が更新した部屋は変更しない", () => {
  const source = database();
  const restored = database();
  room(source, "replace", 20, "exported");
  room(restored, "replace", 10, "old");
  room(restored, "remove", 20, "old");
  const target = connectSqlite(restored);
  const file = join(workspace(), "rooms.json");
  repairLobby(source, target, false, 21, file, () => {});
  repairLobby(source, target, true, 21, file, () => {
    restored.exec(`
      UPDATE open_rooms SET updated_at = 22, name = 'current';
      UPDATE open_room_seats SET account_id = 'current';
    `);
  });
  expect(restored.prepare("SELECT room_id, name FROM open_rooms ORDER BY room_id").all()).toEqual([
    { room_id: "remove", name: "current" },
    { room_id: "replace", name: "current" },
  ]);
  expect(restored.prepare("SELECT DISTINCT account_id FROM open_room_seats").all()).toEqual([
    { account_id: "current" },
  ]);
});

function exportAndTarget() {
  const source = database();
  const restored = database();
  for (const db of [source, restored]) {
    db.exec(`
      CREATE TABLE d1_migrations (name TEXT NOT NULL);
      INSERT INTO d1_migrations VALUES ('0002_matches.sql'), ('0001_accounts.sql');
    `);
  }
  return { source, restored, target: connectSqlite(restored) };
}

test("移行履歴の表がない D1 を止める", () => {
  const { source, restored, target } = exportAndTarget();
  restored.exec("DROP TABLE d1_migrations");
  expect(() => checkExport(source, target, 20)).toThrow(/新版の D1 ではない/u);
});

test.each([
  ["履歴が一致しない", "DELETE FROM d1_migrations WHERE name = '0002_matches.sql'", false],
  ["リポジトリにない履歴がある", "INSERT INTO d1_migrations VALUES ('old.sql')", true],
  ["accounts の移行がない", "DELETE FROM d1_migrations WHERE name = '0001_accounts.sql'", true],
])("%sときに止める", (_reason, sql, updateSource) => {
  const { source, restored, target } = exportAndTarget();
  restored.exec(sql);
  if (updateSource) source.exec(sql);
  expect(() => checkExport(source, target, 20)).toThrow(/d1_migrations/u);
});

test("今の退会の記録が書き出しと違うときに止める", () => {
  const { source, restored, target } = exportAndTarget();
  restored.exec("INSERT INTO deleted_accounts VALUES ('member', 10)");
  expect(() => checkExport(source, target, 20)).toThrow(/deleted_accounts/u);
  source.exec("INSERT INTO deleted_accounts VALUES ('member', 11)");
  expect(() => checkExport(source, target, 20)).toThrow(/deleted_accounts/u);
});

test("書き出しにない以前のアカウントで止まり、書き出しより後のアカウントは外す", () => {
  const { source, restored, target } = exportAndTarget();
  source.exec(`
    INSERT INTO accounts VALUES ('active', 10);
    INSERT INTO deleted_accounts VALUES ('deleted', 20), ('already-deleted', 8);
  `);
  restored.exec(`
    INSERT INTO accounts VALUES ('active', 10), ('deleted', 10), ('new', 21);
    INSERT INTO deleted_accounts VALUES ('already-deleted', 8);
  `);
  expect(() => checkExport(source, target, 20)).not.toThrow();
  restored.exec("INSERT INTO accounts VALUES ('other-environment', 20)");
  expect(() => checkExport(source, target, 20)).toThrow(/accounts/u);
});

test.each(["deletions", "lobby"])("%s は --exported-at がなければ止める", (command) => {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const flags = ["--export", "unused.sql", "--local"];
  if (command === "lobby") flags.push("--rooms-file", "unused.json");
  const result = spawnSync("bun", [cli, command, ...flags], { encoding: "utf8" });
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toMatch(/--exported-at/u);
});
