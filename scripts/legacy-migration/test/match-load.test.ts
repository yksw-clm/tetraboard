import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { readBaseline, tableCounts } from "../src/baseline.ts";
import { cleanup } from "../src/cleanup.ts";
import { convertAccounts } from "../src/convert/accounts.ts";
import { convertMatches } from "../src/convert/matches.ts";
import { connectSqlite } from "../src/d1.ts";
import { json, readObject, readRows, writeRows } from "../src/jsonl.ts";
import { load } from "../src/load.ts";
import { publishFile, repository } from "../src/paths.ts";
import { stageTableNames, tableStageDefinition } from "../src/stages.ts";
import { synth } from "../src/synth.ts";
import { verify } from "../src/verify/index.ts";
import { database, snapshot, workspace } from "./work.ts";

const stage = "matches";
const tables = stageTableNames(tableStageDefinition(stage));

async function fixture() {
  const work = workspace();
  await synth(work, false, 42, 10);
  const bots = join(work, "bots.txt");
  await convertAccounts(work, bots, false);
  const source = join(work, "export");
  const stamp = readObject(source, "manifest.json").exportedAt;
  const account = readRows(join(work, "convert"), "accounts.jsonl")[0]!.row.id;
  const key = "synthetic-tournament";
  writeRows(source, "tournaments.jsonl", [
    {
      key,
      public_id: 7,
      name: "作り物の大会",
      game: "four-shogi",
      starts_at_ms: null,
      ends_at_ms: stamp,
      finalized_at_ms: stamp,
    },
  ]);
  writeRows(source, "tournament_entries.jsonl", [
    {
      id: "synthetic-entry",
      tournament_key: key,
      account_id: account,
      deleted: 0,
    },
  ]);
  writeRows(source, "tournament_scores.jsonl", [
    {
      entry_id: "synthetic-entry",
      tournament_key: key,
      games: 3,
      final_rank: 1,
      points_units: 36,
    },
  ]);
  await convertMatches(work, bots, false);
  const db = database();
  const d1 = connectSqlite(db);
  expect(await load(work, false, () => d1, true)).toBe("ok");
  return { work, db, d1, directory: join(work, "convert-matches") };
}

test("分割した棋譜の途中で止まっても、流し直して検算し、控えの行数に戻せる", async () => {
  const { work, db, d1, directory } = await fixture();
  db.exec("INSERT INTO deleted_accounts VALUES ('別の退会', 1)");
  const before = tableCounts(d1, tables);
  const events = readRows(directory, "match_events.jsonl").map(({ row }) => row);
  const first = events[0]!;
  first.events = JSON.stringify(["棋譜'😀".repeat(20_000)]);
  writeRows(directory, "match_events.jsonl", events);
  const interrupted = (sql: string) => {
    if (sql.startsWith("UPDATE match_events")) throw Error("中断");
    d1.execute(sql);
  };
  await expect(
    load(
      work,
      false,
      () => ({ local: true as const, query: d1.query, execute: interrupted }),
      true,
      stage,
    ),
  ).rejects.toThrow("SQL の実行に失敗");
  expect(readBaseline(work, d1, stage, tables)).toEqual(before);
  const firstEvents = db
    .prepare("SELECT events FROM match_events WHERE match_id = ?")
    .get(String(first.match_id));
  expect(firstEvents?.events).toEqual(expect.any(String));
  expect(firstEvents?.events).not.toBe(first.events);
  expect(verify(work, false, d1, stage)).toBe(false);

  const execute = (sql: string) => {
    d1.execute(sql);
    if (sql.startsWith("UPDATE match_events")) d1.execute(sql);
  };
  expect(
    await load(
      work,
      true,
      () => ({
        ...d1,
        execute,
        batch: (sql: readonly string[]) => sql.forEach(execute),
      }),
      false,
      stage,
    ),
  ).toBe("ok");
  for (const sql of Object.values(snapshot(join(work, "load-matches"))))
    expect(new TextEncoder().encode(sql).length).toBeLessThanOrEqual(90_000);
  expect(verify(work, true, d1, stage)).toBe(true);
  expect(db.prepare("SELECT COUNT(*) AS count FROM matches WHERE tallied = 0").get()).toEqual({
    count: 0,
  });
  expect(db.prepare("SELECT COUNT(*) AS count FROM match_tallies").get()?.count).toBeGreaterThan(0);
  expect(db.prepare("SELECT number FROM legacy_tournaments").all()).toEqual([{ number: 7 }]);
  expect(db.prepare("SELECT rank FROM legacy_tournament_results").all()).toEqual([{ rank: 1 }]);
  db.exec("UPDATE match_events SET events = '[]'");
  expect(verify(work, true, d1, stage)).toBe(false);
  expect(readObject(join(work, "reports"), "verify-matches.json")).toMatchObject({
    match_events: { different: events.length },
    match_events_count: { different: 0 },
  });

  expect(cleanup(work, false, () => d1, stage)).toBe(true);
  expect(readBaseline(work, d1, stage, tables)).toBeUndefined();
  expect(tableCounts(d1, tables)).toEqual(before);
  expect(db.prepare("SELECT COUNT(*) AS count FROM match_tallies").get()).toEqual({ count: 0 });
  expect(
    db.prepare("SELECT account_id FROM deleted_accounts WHERE account_id = '別の退会'").get(),
  ).toBeDefined();
  expect(cleanup(work, false, () => d1)).toBe(true);
});

test("投入先の別の大会と番号が重なれば、書き込む前に止める", async () => {
  const { work, db, d1 } = await fixture();
  db.exec(
    "INSERT INTO legacy_tournaments (id, name, game_id, finalized_at, number) VALUES ('other', '別の大会', 'four-shogi', 1, 7)",
  );
  const batch = vi.spyOn(d1, "batch");
  const execute = vi.spyOn(d1, "execute");
  expect(await load(work, false, () => d1, false, stage)).toBe("collision");
  expect(batch).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
  expect(readObject(join(work, "reports"), "preflight-matches.json")).toMatchObject({
    legacy_tournaments: { id: 0, number: 1 },
  });
});

function reportMismatches(work: string, ids: string[], unsupported = false, missingDetail = false) {
  const reports = join(work, "reports");
  const file = "convert-matches.json";
  const report = readObject(reports, file) as {
    byGame: Record<
      string,
      { unsupported_game: number; ratingMismatch: { ratedWithoutChanges: number } }
    >;
  };
  const reversi = report.byGame.reversi!;
  reversi.unsupported_game = Number(unsupported);
  reversi.ratingMismatch.ratedWithoutChanges = ids.length + Number(missingDetail);
  publishFile(work, "reports", file, json(report), true);
  if (ids.length)
    writeRows(
      reports,
      "convert-matches-rating-mismatch.jsonl",
      ids.map((id) => ({
        id,
        public_id: "synthetic-public",
        game: "reversi",
        reason: "ratedWithoutChanges",
      })),
    );
}

test("一覧にある食い違いを受け入れ、使わなかった ID は手元の報告に書く", async () => {
  const { work, d1 } = await fixture();
  const path = join(work, "accepted.txt");
  reportMismatches(work, ["synthetic-a", "synthetic-b"]);
  writeFileSync(
    path,
    "# 作り物\r\n\r\nsynthetic-a ratedWithoutChanges\r\nsynthetic-b\tratedWithoutChanges\r\nsynthetic-unused changesWithoutRated\r\n",
  );
  const options = { acceptRatingMismatch: path };
  expect(await load(work, false, () => d1, true, stage, options)).toBe("ok");
  expect(verify(work, false, d1, stage, options)).toBe(true);
  const counts = {
    ratingMismatch_accepted: { matched: 2, different: 0 },
    ratingMismatch_unlisted: { matched: 0, different: 0, ids: [] },
    ratingMismatch_unused: { matched: 1, different: 0, ids: ["synthetic-unused"] },
  };
  const reports = join(work, "reports");
  expect(readObject(reports, "preflight-matches.json")).toMatchObject({ conversion: counts });
  expect(readObject(reports, "verify-matches.json")).toMatchObject(counts);
});

test.each([
  ["一覧なし", undefined, false, false, "ratingMismatch_unlisted", 2],
  ["一覧にない対局", "synthetic-a ratedWithoutChanges", false, false, "ratingMismatch_unlisted", 1],
  [
    "種類の違う対局",
    "synthetic-a ratedWithoutChanges\nsynthetic-b changesWithoutRated",
    false,
    false,
    "ratingMismatch_unlisted",
    1,
  ],
  [
    "対象外のゲーム",
    "synthetic-a ratedWithoutChanges\nsynthetic-b ratedWithoutChanges",
    true,
    false,
    "unsupported_game",
    1,
  ],
  [
    "報告の件数が違う",
    "synthetic-a ratedWithoutChanges\nsynthetic-b ratedWithoutChanges",
    false,
    true,
    "ratingMismatch_report_count",
    1,
  ],
])(
  "%s があれば投入も検算も失敗する",
  async (_label, list, unsupported, missingDetail, item, different) => {
    const { work, d1 } = await fixture();
    await load(work, false, () => d1, true, stage);
    reportMismatches(work, ["synthetic-a", "synthetic-b"], unsupported, missingDetail);
    const path = join(work, "accepted.txt");
    if (list !== undefined) writeFileSync(path, list);
    const options = { acceptRatingMismatch: list === undefined ? undefined : path };
    const batch = vi.spyOn(d1, "batch");
    const execute = vi.spyOn(d1, "execute");
    await expect(load(work, true, () => d1, false, stage, options)).rejects.toThrow(item);
    expect(batch).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(verify(work, false, d1, stage, options)).toBe(false);
    const counts = { [item]: { different } };
    const reports = join(work, "reports");
    expect(readObject(reports, "preflight-matches.json")).toMatchObject({ conversion: counts });
    expect(readObject(reports, "verify-matches.json")).toMatchObject(counts);
  },
);

test("食い違いの明細がなくても報告の件数と突き合わせる", async () => {
  const { work, d1 } = await fixture();
  reportMismatches(work, [], false, true);
  await expect(load(work, false, () => d1, true, stage)).rejects.toThrow(
    "ratingMismatch_report_count",
  );
  expect(verify(work, false, d1, stage)).toBe(false);
});

test("一覧をリポジトリの中に置いた場合と書き方が違う場合は止まる", async () => {
  const { work, d1 } = await fixture();
  const path = join(work, "accepted.txt");
  writeFileSync(path, "synthetic-a synthetic-b\n");
  for (const [file, message] of [
    [join(repository, "CLAUDE.md"), "リポジトリの外"],
    [path, "旧版の対局 ID と食い違いの種類"],
  ] as const) {
    await expect(
      load(work, false, undefined, false, stage, { acceptRatingMismatch: file }),
    ).rejects.toThrow(message);
    expect(() => verify(work, false, d1, stage, { acceptRatingMismatch: file })).toThrow(message);
  }
});

test("一括実行の途中の失敗でその束を取り消し、控えから流し直せる", async () => {
  const { work, db, d1, directory } = await fixture();
  const before = tableCounts(d1, tables);
  const events = readRows(directory, "match_events.jsonl").map(({ row }) => row);
  const first = events[0]!;
  first.events = JSON.stringify(["棋譜'😀".repeat(20_000)]);
  writeRows(directory, "match_events.jsonl", events);
  const size = () =>
    (
      db
        .prepare("SELECT length(events) AS size FROM match_events WHERE match_id = ?")
        .get(String(first.match_id)) as { size: number } | undefined
    )?.size;
  let beforeFailedBatch: number | undefined;
  const batch = vi
    .fn<typeof d1.batch>(d1.batch)
    .mockImplementationOnce(d1.batch)
    .mockImplementationOnce((sqls) => {
      beforeFailedBatch = size();
      d1.batch([sqls[0]!, "INSERT INTO missing_table VALUES (1)", ...sqls.slice(1)]);
    });
  await expect(load(work, false, () => ({ ...d1, batch }), true, stage)).rejects.toThrow(
    "SQL の実行に失敗",
  );
  expect(batch).toHaveBeenCalledTimes(2);
  expect(beforeFailedBatch).toBeGreaterThan(0);
  expect(size()).toBe(beforeFailedBatch);
  expect(readBaseline(work, d1, stage, tables)).toEqual(before);
  expect(await load(work, true, () => d1, false, stage)).toBe("ok");
  expect(verify(work, false, d1, stage)).toBe(true);
  expect(cleanup(work, false, () => d1, stage)).toBe(true);
  expect(tableCounts(d1, tables)).toEqual(before);
});
