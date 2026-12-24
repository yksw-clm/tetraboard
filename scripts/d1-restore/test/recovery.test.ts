import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test, expect, vi } from "vitest";
import { connectSqlite } from "../../legacy-migration/src/d1.ts";
import { database } from "../../legacy-migration/test/work.ts";
import { restoreTournaments } from "../src/tournaments.ts";
import { restoreRows } from "../src/rows.ts";
import { restoreTallies } from "../src/tallies.ts";

function setup() {
  const source = database();
  const restored = database();
  const target = connectSqlite(restored);
  const show = vi.fn<(line: unknown) => void>();
  return { source, restored, target, show };
}

test("大会ごとに確定を戻し、点が足りない大会だけ確定を取り消す", () => {
  const { source, restored, target, show } = setup();
  for (const db of [source, restored]) {
    db.exec(`
 INSERT INTO accounts VALUES ('a',1);
 INSERT INTO tournaments VALUES
 ('a',1,'g','special',1,2,'{}',NULL,NULL,0),
 ('b',2,'g','special',1,2,'{}',NULL,5,0),
 ('c',3,'g','special',1,2,'{}',NULL,NULL,0),
 ('d',4,'g','special',1,2,'{}',NULL,NULL,0);
 `);
  }
  source.exec(`
 INSERT INTO tournaments VALUES ('e',5,'g','special',1,2,'{}',NULL,6,0);
 UPDATE tournaments SET finalized_at=6 WHERE id IN ('a','b');
 INSERT INTO tournament_points SELECT id,'a',id,1,12,NULL FROM tournaments WHERE id<>'d';
 INSERT INTO tournament_results SELECT id,'a',1,12,1,1,NULL,1,0,0,0 FROM tournaments WHERE finalized_at=6;
 INSERT INTO notifications(account_id,kind,created_at,tournament_id,rank,tied,units,games,entrants)
 SELECT 'a','tournament',6,id,1,0,12,1,1 FROM tournaments WHERE finalized_at=6;
 `);
  restored.exec(`
 UPDATE tournaments SET finalized_at=5 WHERE id IN ('c','d');
 INSERT INTO tournament_results SELECT id,'a',1,6,1,1,NULL,1,0,0,0 FROM tournaments WHERE finalized_at=5;
 INSERT INTO notifications(account_id,kind,created_at,topic_id,from_seq) VALUES('a','reply',1,1,1);
 INSERT INTO notifications(account_id,kind,created_at,tournament_id,rank,tied,units,games,entrants)
 SELECT 'a','tournament',5,id,1,0,6,1,1 FROM tournaments WHERE finalized_at=5;
 `);
  restoreTournaments(source, target, false, show);
  expect(show).toHaveBeenCalledWith({
    tournaments: { restore: ["a", "e"], replace: ["b"], unfinalize: ["c"] },
    points: 4,
    results: 3,
    notifications: 3,
  });
  expect(restored.prepare("SELECT * FROM tournament_points").all()).toEqual([]);
  restoreTournaments(source, target, true, show);
  expect(
    restored
      .prepare("SELECT finalized_at FROM tournaments ORDER BY id")
      .all()
      .map((row) => row.finalized_at),
  ).toEqual([6, 6, null, 5, 6]);
  for (const table of ["tournament_results", "notifications"]) {
    expect(
      restored
        .prepare(`SELECT tournament_id,units FROM ${table} ORDER BY tournament_id`)
        .all()
        .filter((row) => row.tournament_id),
    ).toEqual(
      ["a", "b", "d", "e"].map((id) => ({ tournament_id: id, units: id === "d" ? 6 : 12 })),
    );
  }
  expect(restored.prepare("SELECT kind FROM notifications WHERE id=1").get()).toEqual({
    kind: "reply",
  });
  expect(restored.prepare("SELECT * FROM tournament_points ORDER BY match_id").all()).toEqual(
    source.prepare("SELECT * FROM tournament_points ORDER BY match_id").all(),
  );
  restoreTournaments(source, target, true, show);
  expect(show).toHaveBeenLastCalledWith({
    tournaments: { restore: [], replace: [], unfinalize: [] },
    points: 0,
    results: 0,
    notifications: 0,
  });
});

test("親とハンドルを先に足し、変更、ログアウト、親のない行を区別する", () => {
  const { source, restored, target, show } = setup();
  for (const db of [source, restored])
    db.exec(`
 INSERT INTO accounts VALUES('a',1);
 INSERT INTO profiles(account_id,display_name,updated_at) VALUES('a','前',1);
 INSERT INTO reports (id, reporter_id, target_kind, target_id, snapshot, reason, note, dedup_key, created_at)
 VALUES ('r','a','account','b','{}','other','note','key',1);
 `);
  source.exec(`
 INSERT INTO accounts VALUES('b',1);
 INSERT INTO profiles(account_id,handle,updated_at) VALUES('b','bravo',5);
 UPDATE handle_history SET claimed_at=3;
 UPDATE profiles SET display_name='後' WHERE account_id='a';
 UPDATE reports SET status='resolved',note=NULL;
 PRAGMA foreign_keys=OFF;
 INSERT INTO sessions(token_hash,account_id,created_at,expires_at,max_age_ms) VALUES('new','b',1,2,1),('bad','missing',1,2,1);
 INSERT INTO notifications(id,account_id,kind,created_at,topic_id,from_seq) VALUES(1,'a','reply',2,1,4),(2,'a','reply',3,2,1);
 `);
  restored.exec(`
 INSERT INTO sessions(token_hash,account_id,created_at,expires_at,max_age_ms) VALUES('old','a',1,2,1);
 INSERT INTO notifications(id,account_id,kind,created_at,topic_id,from_seq) VALUES(2,'a','reply',1,1,1),(3,'a','reply',2,3,1);
 `);
  restoreRows(source, target, false, [], show);
  expect(show).toHaveBeenCalledWith(
    expect.objectContaining({ table: "sessions", add: 1, remove: 1, orphan: 1 }),
  );
  expect(restored.prepare("SELECT id FROM accounts").all()).toEqual([{ id: "a" }]);
  expect(restoreRows(source, target, true, [], show)).toBe(0);
  expect(show).toHaveBeenLastCalledWith({ after: { add: 0, remove: 0, update: 0 } });
  expect(restored.prepare("SELECT claimed_at FROM handle_history").get()).toEqual({
    claimed_at: 3,
  });
  expect(restored.prepare("SELECT token_hash FROM sessions").all()).toEqual([
    { token_hash: "new" },
  ]);
  expect(restored.prepare("SELECT status,note FROM reports").get()).toEqual({
    status: "resolved",
    note: null,
  });
  expect(restored.prepare("SELECT * FROM profiles ORDER BY account_id").all()).toEqual(
    source.prepare("SELECT * FROM profiles ORDER BY account_id").all(),
  );
  expect(
    restored.prepare("SELECT id,topic_id,from_seq FROM notifications ORDER BY topic_id").all(),
  ).toEqual([
    { id: 2, topic_id: 1, from_seq: 4 },
    { id: 3, topic_id: 2, from_seq: 1 },
  ]);
  show.mockClear();
  restoreRows(source, target, false, [], show);
  const tables = show.mock.calls
    .map(([line]) => line)
    .filter((line) => typeof line === "object" && line !== null && "add" in line);
  expect(tables.length).toBeGreaterThan(0);
  for (const line of tables) expect(line).toMatchObject({ add: 0, remove: 0, update: 0 });
});

const matches = `INSERT INTO matches(id,game_id,rules_version,settings,seat_count,started_at,ended_at,outcome_detail,rated)
 VALUES('first','g',1,'{}',2,1,2,'{}',1),('next','g',1,'{}',2,3,4,'{}',1);`;

test("レートの衝突は相手と次の対局にも広がり、再実行でも履歴を足さない", () => {
  const { source, restored, target, show } = setup();
  for (const db of [source, restored])
    db.exec(`
 INSERT INTO accounts VALUES('a',1),('b',1),('c',1),('d',1),('e',1);
 INSERT INTO ratings SELECT id,'g',1500,NULL,1,1 FROM accounts;
 `);
  source.exec(
    matches +
      `
 INSERT INTO rating_changes VALUES
 ('next','b','g',3,1510,1520,NULL,NULL,4),
 ('next','c','g',2,1500,1490,NULL,NULL,4),
 ('first','a','g',2,1500,1490,NULL,NULL,2),
 ('first','b','g',2,1500,1510,NULL,NULL,2);
 UPDATE ratings SET rating=1510.25,games=CASE account_id WHEN 'e' THEN 1 WHEN 'b' THEN 3 ELSE 2 END;
 `,
  );
  restored.exec("INSERT INTO rating_changes VALUES('other','a','g',2,1500,1510,NULL,NULL,2)");
  expect(restoreRows(source, target, true, [], show)).toBe(0);
  expect(show).toHaveBeenCalledWith({
    rating: {
      unrated: ["first", "next"],
      conflicts: [
        ["a", "g"],
        ["b", "g"],
        ["c", "g"],
      ],
    },
  });
  expect(restored.prepare("SELECT rated FROM matches").all()).toEqual([{ rated: 0 }, { rated: 0 }]);
  expect(restored.prepare("SELECT match_id FROM rating_changes").all()).toEqual([
    { match_id: "other" },
  ]);
  expect(
    restored
      .prepare("SELECT rating FROM ratings ORDER BY account_id")
      .all()
      .map((row) => row.rating),
  ).toEqual([1500, 1500, 1500, 1510.25, 1500]);
});

test.each(["ratings", "rating_changes"])("%s を外すと対局だけ非レートで足す", (skip) => {
  const { source, restored, target, show } = setup();
  source.exec(
    matches + "INSERT INTO rating_changes VALUES('first','a','g',1,1500,1510,NULL,NULL,2)",
  );
  expect(restoreRows(source, target, true, [skip], show)).toBe(0);
  expect(restored.prepare("SELECT rated FROM matches").all()).toEqual([{ rated: 0 }, { rated: 0 }]);
  expect(restored.prepare("SELECT * FROM rating_changes").all()).toEqual([]);
});

test("tallies は全対局から一度に集計を作り直す", () => {
  const { restored, target } = setup();
  restored.exec(
    matches +
      `
 INSERT INTO accounts VALUES('a',1);
 INSERT INTO match_players(match_id,seat,kind,account_id,rank) VALUES('first',0,'human','a',1);
 UPDATE matches SET tallied=1;
 `,
  );
  const atomic = vi.spyOn(target, "atomic");
  expect(restoreTallies(target, false)).toEqual({ matches: 2, tallies: 0 });
  expect(restoreTallies(target, true)).toEqual({ matches: 2, tallies: 2 });
  expect(atomic).toHaveBeenCalledTimes(1);
  expect(restored.prepare("SELECT matches FROM match_tallies WHERE period='all'").get()).toEqual({
    matches: 1,
  });
});

test("知らない表と主キーのない表で止まる", () => {
  const { source, target, show } = setup();
  expect(() => restoreRows(source, target, true, ["unknown"], show)).toThrow(/--skip-tables/u);
  source.exec("CREATE TABLE broken (a TEXT)");
  expect(() => restoreRows(source, target, true, [], show)).toThrow(/broken/u);
});

test.each([
  ["lobby", "--skip-tables", "accounts"],
  ["tournaments", "--skip-tables", "accounts"],
  ["deletions", "--skip-tables", "accounts"],
  ["rows", "--apply"],
  ["tallies", "--apply"],
  ["tallies", "--export", "unused.sql"],
  ["tallies", "--exported-at", "1"],
  ["tallies", "--skip-tables", "accounts"],
])("CLI は %s の %s を拒む", (...args) => {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const result = spawnSync("bun", [cli, ...args, "--local"], { encoding: "utf8" });
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/CLI:1/u);
});

test("長い棋譜を 90 KB 以下に分け、1 行の途中では確定しない", () => {
  const { source, restored, target, show } = setup();
  source.exec(matches);
  const events = "あ'".repeat(30000);
  source.prepare("INSERT INTO match_events VALUES('first',?)").run(events);
  const batch = vi.spyOn(target, "batch");
  expect(restoreRows(source, target, true, [], show)).toBe(0);
  expect(restored.prepare("SELECT events FROM match_events").get()).toEqual({ events });
  const parts = batch.mock.calls.find(([sql]) =>
    sql[0]?.startsWith("INSERT INTO match_events"),
  )![0];
  expect(parts.length).toBeGreaterThan(1);
  for (const sql of parts) expect(new TextEncoder().encode(sql).length).toBeLessThanOrEqual(90000);
});

test("handle_history の除外はプロフィールのトリガーにも効く", () => {
  const { source, restored, target, show } = setup();
  source.exec(
    "INSERT INTO accounts VALUES('a',1); INSERT INTO profiles(account_id,handle,updated_at) VALUES('a','alpha',1)",
  );
  expect(restoreRows(source, target, true, ["handle_history"], show)).toBe(0);
  expect(restored.prepare("SELECT * FROM handle_history").all()).toEqual([]);
  expect(show).toHaveBeenCalledWith(expect.objectContaining({ table: "profiles", orphan: 1 }));
});

test("複合主キーを分けて照合し、制約違反は表名で止めて再開できる", () => {
  const { source, restored, target, show } = setup();
  for (const db of [source, restored])
    db.exec("CREATE TABLE extra(a TEXT,b INTEGER,c TEXT UNIQUE,PRIMARY KEY(b,a)) WITHOUT ROWID");
  source.exec("INSERT INTO extra VALUES('a',1,'same'),('a',2,'two')");
  restored.exec("INSERT INTO extra VALUES('other',3,'same')");
  expect(() => restoreRows(source, target, true, [], show)).toThrow(/extra/u);
  restored.exec("DELETE FROM extra");
  expect(restoreRows(source, target, true, [], show)).toBe(0);
  expect(restored.prepare("SELECT * FROM extra").all()).toEqual(
    source.prepare("SELECT * FROM extra").all(),
  );
});
