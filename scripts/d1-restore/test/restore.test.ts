import { expect, test, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { connectSqlite } from "../../legacy-migration/src/d1.ts";
import { database } from "../../legacy-migration/test/work.ts";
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
  room(source, "insert", 20, "O'Brien");
  room(source, "replace", 20, "exported");
  room(source, "keep", 20, "exported");
  room(restored, "replace", 10, "old");
  room(restored, "remove", 20, "old");
  room(restored, "keep", 21, "current");
  room(restored, "new", 21, "current");

  const show = vi.fn<Parameters<typeof repairLobby>[4]>();
  repairLobby(source, target, false, undefined, show);
  expect(show).toHaveBeenLastCalledWith({
    insert: ["insert"],
    replace: ["replace"],
    remove: ["remove"],
  });
  expect(
    restored.prepare("SELECT room_id FROM open_rooms WHERE room_id = 'insert'").get(),
  ).toBeUndefined();
  repairLobby(source, target, true, undefined, show);
  expect(
    restored.prepare("SELECT room_id, name, updated_at FROM open_rooms ORDER BY room_id").all(),
  ).toEqual([
    { room_id: "insert", name: "O'Brien", updated_at: 20 },
    { room_id: "keep", name: "current", updated_at: 21 },
    { room_id: "new", name: "current", updated_at: 21 },
    { room_id: "replace", name: "exported", updated_at: 20 },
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
  repairLobby(source, connectSqlite(restored), true, 21, () => {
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
