import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { connectSqlite } from "../../legacy-migration/src/d1.ts";
import { database } from "../../legacy-migration/test/work.ts";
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
    INSERT INTO avatar_images (id, account_id, format, state, created_at, retired_at) VALUES
      ('member-image', 'member', 'png', 'active', 3, NULL),
      ('merged-image', 'merged', 'png', 'pending', 4, NULL);
    INSERT INTO open_room_seats VALUES ('room', 'member');
    INSERT INTO feedback (id, account_id, kind, body, created_at)
      VALUES ('feedback', 'member', 'bug', 'body', 1);
    INSERT INTO reports (id, reporter_id, target_kind, target_id, snapshot, reason, note, dedup_key, created_at)
      VALUES ('report', 'merged', 'account', 'other', '{}', 'other', 'note', 'key', 1);
    INSERT INTO board_topics
      (id, kind, title, author_account_id, request_id, created_at, listed_at, sort_at, live_posts)
      VALUES (1, 'free', '題', 'member', 't1', 1, 1, 3, 3);
    INSERT INTO board_posts (id, topic_id, seq, author_account_id, request_id, body, created_at)
      VALUES ('p1', 1, 1, 'member', 't1', '本文', 1),
        ('p2', 1, 2, 'other', 'r2', '残す返信', 2),
        ('p3', 1, 3, 'merged', 'r3', '消す返信', 3);
  `);

  const show = vi.fn<Parameters<typeof replayDeletions>[3]>();
  replayDeletions(source, target, false, show);
  expect(show).toHaveBeenLastCalledWith({ count: 2, ids: ["member", "merged"] });
  expect(restored.prepare("SELECT * FROM deleted_accounts").all()).toEqual([]);
  expect(replayDeletions(source, target, true, show)).toBe(0);
  expect(restored.prepare("SELECT id FROM accounts").all()).toEqual([{ id: "other" }]);
  expect(restored.prepare("SELECT * FROM account_merges").all()).toEqual([]);
  expect(restored.prepare("SELECT state, retired_at FROM avatar_images").all()).toEqual([
    { state: "retired", retired_at: 20 },
    { state: "retired", retired_at: 20 },
  ]);
  expect(restored.prepare("SELECT * FROM feedback").all()).toEqual([]);
  expect(restored.prepare("SELECT note FROM reports").all()).toEqual([{ note: null }]);
  expect(
    restored.prepare("SELECT title, deleted_at, live_posts, sort_at FROM board_topics").all(),
  ).toEqual([{ title: null, deleted_at: 20, live_posts: 1, sort_at: 2 }]);
  expect(restored.prepare("SELECT body, deleted_by FROM board_posts ORDER BY seq").all()).toEqual([
    { body: "", deleted_by: "account_deleted" },
    { body: "残す返信", deleted_by: null },
    { body: "", deleted_by: "account_deleted" },
  ]);
  expect(replayDeletions(source, target, true, show)).toBe(0);
  expect(show).toHaveBeenLastCalledWith({ count: 0, ids: [] });
  expect(restored.prepare("SELECT * FROM deleted_accounts ORDER BY account_id").all()).toEqual(
    source.prepare("SELECT * FROM deleted_accounts ORDER BY account_id").all(),
  );
});

test("画像と掲示板の表を足す前の書き出しでも退会をやり直す", () => {
  const source = database();
  const restored = database();
  source.exec("DROP TABLE avatar_images; DROP TABLE board_posts; DROP TABLE board_topics");
  source.exec("INSERT INTO deleted_accounts VALUES ('member', 20)");
  restored.exec("DROP TABLE avatar_images; DROP TABLE board_posts; DROP TABLE board_topics");
  restored.exec("INSERT INTO accounts VALUES ('member', 1)");
  expect(replayDeletions(source, connectSqlite(restored), true, () => {})).toBe(0);
  expect(restored.prepare("SELECT * FROM deleted_accounts").all()).toEqual([
    { account_id: "member", deleted_at: 20 },
  ]);
});

function room(db: DatabaseSync, id: string, at: number, seat: string) {
  db.prepare(
    "INSERT INTO open_rooms (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at) VALUES (?, 'reversi', ?, '{}', 'waiting', '[]', ?, 1, 1, ?)",
  ).run(id, seat, seat, at);
  db.prepare("INSERT INTO open_room_seats VALUES (?, ?)").run(id, seat);
}

test("dry-run は変更せず、適用は古い部屋と対応する部屋のない席を消す", () => {
  const restored = database();
  const target = connectSqlite(restored);
  room(restored, "O'Brien", 19, "old");
  room(restored, "boundary", 20, "current");
  room(restored, "new", 21, "current");
  restored.exec("INSERT INTO open_room_seats VALUES ('orphan', 'one'), ('orphan', 'two')");
  const rooms = restored.prepare("SELECT room_id, updated_at FROM open_rooms ORDER BY room_id");
  const seats = restored.prepare("SELECT * FROM open_room_seats ORDER BY room_id, account_id");
  const before = { rooms: rooms.all(), seats: seats.all() };

  const show = vi.fn<Parameters<typeof repairLobby>[3]>();
  repairLobby(target, false, 20, show);
  expect(show).toHaveBeenLastCalledWith({
    remove: ["O'Brien", "orphan"],
    keep: ["boundary", "new"],
  });
  expect({ rooms: rooms.all(), seats: seats.all() }).toEqual(before);

  repairLobby(target, true, 20, show);
  expect(rooms.all()).toEqual([
    { room_id: "boundary", updated_at: 20 },
    { room_id: "new", updated_at: 21 },
  ]);
  expect(seats.all()).toEqual([
    { room_id: "boundary", account_id: "current" },
    { room_id: "new", account_id: "current" },
  ]);
});

test("dry-run のあとに DO が書き直した部屋と席を残す", () => {
  const restored = database();
  const target = connectSqlite(restored);
  room(restored, "before-apply", 10, "old");
  room(restored, "during-apply", 10, "old");
  restored.exec("INSERT INTO open_room_seats VALUES ('orphan', 'old')");

  const show = vi.fn<Parameters<typeof repairLobby>[3]>();
  repairLobby(target, false, 20, show);
  expect(show).toHaveBeenLastCalledWith({
    remove: ["before-apply", "during-apply", "orphan"],
    keep: [],
  });
  restored.exec(`
    UPDATE open_rooms SET updated_at = 21 WHERE room_id = 'before-apply';
    UPDATE open_room_seats SET account_id = 'current' WHERE room_id = 'before-apply';
  `);
  repairLobby(target, true, 20, (plan) => {
    expect(plan).toEqual({ remove: ["during-apply", "orphan"], keep: ["before-apply"] });
    restored.exec(`
      UPDATE open_rooms SET updated_at = 22 WHERE room_id = 'during-apply';
      UPDATE open_room_seats SET account_id = 'current' WHERE room_id = 'during-apply';
      DELETE FROM open_room_seats WHERE room_id = 'orphan';
    `);
    room(restored, "orphan", 22, "current");
  });

  expect(
    restored.prepare("SELECT room_id, updated_at FROM open_rooms ORDER BY room_id").all(),
  ).toEqual([
    { room_id: "before-apply", updated_at: 21 },
    { room_id: "during-apply", updated_at: 22 },
    { room_id: "orphan", updated_at: 22 },
  ]);
  expect(restored.prepare("SELECT * FROM open_room_seats ORDER BY room_id").all()).toEqual([
    { room_id: "before-apply", account_id: "current" },
    { room_id: "during-apply", account_id: "current" },
    { room_id: "orphan", account_id: "current" },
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
  const result = spawnSync("bun", [cli, command, ...flags], { encoding: "utf8" });
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toMatch(/--exported-at/u);
});

test("書き出しの時点で片付けられるゲストだけを違いから外す", () => {
  const { source, restored, target } = exportAndTarget();
  source.exec("INSERT INTO guest_cleanup VALUES (1, 'off', 10, '', 20)");
  restored.exec("INSERT INTO accounts VALUES ('guest', 11)");
  expect(() => checkExport(source, target, 86400011)).not.toThrow();
  expect(() => checkExport(source, target, 86400010)).toThrow(/accounts/u);
  source.exec("UPDATE guest_cleanup SET since = 11");
  expect(() => checkExport(source, target, 86400011)).toThrow(/accounts/u);
  source.exec("UPDATE guest_cleanup SET since = 10");
  restored.exec("INSERT INTO ratings VALUES ('guest', 'reversi', 1500, NULL, 1, 12)");
  expect(() => checkExport(source, target, 86400011)).toThrow(/accounts/u);
});

test("点と結果の表を足す前の書き出しでも、片付けられるゲストを違いから外す", () => {
  const { source, restored, target } = exportAndTarget();
  source.exec(
    "DROP TABLE tournament_points; DROP TABLE tournament_results; INSERT INTO guest_cleanup VALUES (1, 'on', 10, '', 20)",
  );
  restored.exec(
    "DROP TABLE tournament_points; DROP TABLE tournament_results; INSERT INTO accounts VALUES ('guest', 11)",
  );
  expect(() => checkExport(source, target, 86400011)).not.toThrow();
});

test.each([
  [
    "期限切れのセッション",
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device) VALUES ('tok', 'guest', 11, 12, 1, lower(hex(randomblob(16))), NULL)",
  ],
  [
    "書き出しの時刻ちょうどに切れたセッション",
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device) VALUES ('tok', 'guest', 11, 86400011, 1, lower(hex(randomblob(16))), NULL)",
  ],
  ["ルームの席", "INSERT INTO open_room_seats VALUES ('room', 'guest')"],
  ["レート戦の印", "INSERT INTO rated_entries VALUES ('guest', 'reversi', 'room', 11)"],
  [
    "通報",
    "INSERT INTO reports (id, reporter_id, target_kind, target_id, target_account_id, snapshot, reason, dedup_key, created_at) VALUES ('r', 'guest', 'account', 'other', 'other', '{}', 'other', 'key', 11)",
  ],
  [
    "運営の操作",
    "INSERT INTO moderation_actions (id, admin_id, action, target_kind, target_id, report_count, created_at) VALUES ('m', 'admin', 'suspend', 'account', 'guest', 1, 11)",
  ],
  ["利用停止", "INSERT INTO account_suspensions VALUES ('guest', '理由', 11, 12, 'admin')"],
  [
    "フィードバック",
    "INSERT INTO feedback (id, account_id, kind, body, created_at) VALUES ('f', 'guest', 'bug', '本文', 11)",
  ],
])("戻した時点に期限で消える行（%s）が残っていたゲストは違いから外す", (_name, statement) => {
  const { source, restored, target } = exportAndTarget();
  source.exec("INSERT INTO guest_cleanup VALUES (1, 'on', 10, '', 20)");
  restored.exec("INSERT INTO accounts VALUES ('guest', 11)");
  restored.exec(statement);
  expect(() => checkExport(source, target, 86400011)).not.toThrow();
});

test.each([
  [
    "書き出しの時刻に有効なセッション",
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device) VALUES ('tok', 'guest', 11, 86400012, 1, lower(hex(randomblob(16))), NULL)",
  ],
  [
    "対局の記録",
    "INSERT INTO matches (id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail) VALUES ('m', 'reversi', 1, '{}', 2, 11, 12, '{}')",
    "INSERT INTO match_players (match_id, seat, kind, account_id, rank) VALUES ('m', 0, 'human', 'guest', 1)",
  ],
  [
    "レートの変化",
    "INSERT INTO rating_changes VALUES ('m', 'guest', 'reversi', 1, 1500, 1510, NULL, NULL, 11)",
  ],
  [
    "大会の結果",
    "INSERT INTO legacy_tournaments (id, name, game_id, starts_at, ends_at, finalized_at) VALUES ('t', '大会', 'four-shogi', NULL, NULL, 11)",
    "INSERT INTO legacy_tournament_results VALUES ('t', 'guest', 1, 12, 1)",
  ],
  ["大会の点", "INSERT INTO tournament_points VALUES ('m', 'guest', 't', 4, 0, NULL)"],
  [
    "新版の大会の結果",
    "INSERT INTO tournaments VALUES ('t', 1, 'four-shogi', 'special', 1, 2, '{}', NULL, 3, 0)",
    "INSERT INTO tournament_results VALUES ('t', 'guest', 1, 12, 1, 1, NULL, 1, 0, 0, 0)",
  ],
  [
    "画像",
    "INSERT INTO avatar_images (id, account_id, format, state, created_at) VALUES ('i', 'guest', 'png', 'active', 11)",
  ],
  ["ログイン手段", "INSERT INTO account_identities VALUES ('google', 'subject', 'guest', 11)"],
  ["記録だけのアカウント", "INSERT INTO legacy_record_accounts VALUES ('guest', '名前')"],
  ["統合先", "INSERT INTO account_merges VALUES ('source', 'guest', 11)"],
])("期限で消えない行（%s）があるアカウントが書き出しになければ止める", (_name, ...statements) => {
  const { source, restored, target } = exportAndTarget();
  source.exec("INSERT INTO guest_cleanup VALUES (1, 'on', 10, '', 20)");
  restored.exec("INSERT INTO accounts VALUES ('guest', 11)");
  for (const statement of statements) restored.exec(statement);
  expect(() => checkExport(source, target, 86400011)).toThrow(/accounts/u);
});

test.each(["行", "表"])("書き出しに片付けの%sがなければゲストも照合する", (missing) => {
  const { source, restored, target } = exportAndTarget();
  if (missing === "表") source.exec("DROP TABLE guest_cleanup");
  restored.exec("INSERT INTO accounts VALUES ('guest', 11)");
  expect(() => checkExport(source, target, 86400011)).toThrow(/accounts/u);
});
