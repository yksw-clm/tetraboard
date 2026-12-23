import { shogi, type ShogiEvent } from "../../../packages/shogi/src/index.ts";
import { fourShogi, type FourShogiEvent } from "../../../packages/four-shogi/src/index.ts";
import { positionKey, recordPosition } from "../../../packages/shogi/src/engine/repetition.ts";
import { thirdAttackKifu } from "../../../packages/four-shogi/test/third-attack-moves.ts";
import { knockoutKifu } from "../../../packages/four-shogi/test/knockout-kifu.ts";
import { teamForSide } from "../../../packages/four-shogi/src/engine/types.ts";
import longShogi from "../../../packages/shogi/test/fixtures/cpu-4.json";
import fourLast from "../../../packages/four-shogi/test/fixtures/last_player.json";
import { compareShogiResult } from "../src/convert/shogi.ts";
import { matchEventStatements, matchRowLimit } from "../src/sql.ts";
import { legacyShogi } from "../src/synth-shogi.ts";
import { join } from "node:path";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  fourReversi,
  teamForColor,
  type FourReversiEvent,
  type FourReversiSettings,
} from "../../../packages/four-reversi/src/index.ts";
import {
  fourGomoku,
  teamForColor as gomokuTeam,
  type Color,
} from "../../../packages/four-gomoku/src/index.ts";
import { fixtures, markToColor } from "../../../packages/four-gomoku/test/replay-fixtures.ts";
import { gomoku, SIZE } from "../../../packages/gomoku/src/index.ts";
import { fixedGames } from "../../../packages/gomoku/test/replay-fixtures.ts";
import { replay } from "../../../packages/game-core/src/index.ts";
import {
  reversi,
  type ReversiEvent,
  type ReversiSettings,
} from "../../../packages/reversi/src/index.ts";
import { convertAccounts } from "../src/convert/accounts.ts";
import { convertMatches } from "../src/convert/matches.ts";
import { readObject, readRows, writeRows, type Row } from "../src/jsonl.ts";
import { synth } from "../src/synth.ts";
import { emptyDatabase, snapshot, workspace } from "./work.ts";

const rows = (dir: string, table: string) => readRows(dir, table + ".jsonl").map(({ row }) => row);
const fourId = (key: string) => "synthetic-four-reversi-" + key;
const matchId = (n: number) => "synthetic-match-" + String(n).padStart(2, "0");

async function prepare() {
  const work = workspace();
  const bots = join(work, "bots.txt");
  await synth(work, false, 42, 10);
  await convertAccounts(work, bots, false);
  return { work, bots, source: join(work, "export"), output: join(work, "convert-matches") };
}

test("履歴の内部 ID を残し、今のレートはアカウント自身の最新の行から作る", async () => {
  const { work, bots, source, output } = await prepare();
  const [merge] = rows(join(work, "convert"), "account_merges");
  const guest = merge?.source_account_id;
  const owner = merge?.target_account_id;
  const bot = readFileSync(bots, "utf8").trim();
  const excludedMatch = rows(source, "matches").find(({ id }) => id === matchId(2))!;
  const base = rows(source, "elo_rating_changes").find(({ game }) => game === "reversi")!;
  writeRows(source, "elo_rating_changes.jsonl", [
    ...rows(source, "elo_rating_changes"),
    { ...base, account_id: guest, match_id: matchId(2), rated_games: 3, rating_after: 1575 },
    { ...base, account_id: guest, match_id: "missing", rated_games: 3 },
    { ...base, account_id: "retired", match_id: "missing" },
    {
      ...base,
      game: "shogi",
      account_id: owner,
      match_id: "missing",
      rated_games: 2,
      rating_after: 1510,
    },
    {
      ...base,
      game: "shogi",
      account_id: guest,
      match_id: "missing",
      rated_games: 3,
      rating_after: 1620,
    },
    {
      ...base,
      game: "shogi",
      account_id: guest,
      match_id: "missing",
      rated_games: 4,
      rating_after: 1640,
    },
  ]);
  await convertMatches(work, bots, false);
  expect(rows(output, "matches").some(({ id }) => id === matchId(2))).toBe(false);
  const changes = rows(output, "rating_changes");
  expect(
    changes.filter(({ account_id, game_id }) => account_id === guest && game_id === "reversi"),
  ).toEqual([
    {
      account_id: guest,
      game_id: "reversi",
      match_id: matchId(2),
      games: 3,
      rating_before: 1500,
      rating_after: 1575,
      sigma_before: null,
      sigma_after: null,
      created_at: excludedMatch.ended_at_ms,
    },
  ]);
  const exportedAt = readObject(source, "manifest.json").exportedAt;
  expect(changes.find(({ account_id }) => account_id === "retired")?.created_at).toBe(exportedAt);
  expect(changes.some(({ account_id }) => account_id === bot)).toBe(false);
  const current = rows(output, "ratings");
  // 旧版は統合でレートの行を移さないので、統合先の今のレートは統合先自身の行だけから決まる。
  expect(
    current.find(({ account_id, game_id }) => account_id === owner && game_id === "shogi"),
  ).toEqual({
    account_id: owner,
    game_id: "shogi",
    rating: 1510,
    sigma: null,
    games: 2,
    updated_at: exportedAt,
  });
  // 統合元にしかないリバーシの行からは、統合先の今のレートを作らない。
  expect(
    current.some(({ account_id, game_id }) => account_id === owner && game_id === "reversi"),
  ).toBe(false);
  expect(current.some(({ account_id }) => [guest, bot, "retired"].includes(account_id))).toBe(
    false,
  );
  const [skill] = rows(source, "skill_rating_changes");
  expect(changes).toContainEqual(
    expect.objectContaining({
      game_id: skill?.game,
      account_id: skill?.account_id,
      rating_before: skill?.mu_before,
      rating_after: skill?.mu_after,
      sigma_before: skill?.sigma_before,
      sigma_after: skill?.sigma_after,
    }),
  );
  expect(readObject(output, "manifest.json")).toMatchObject({
    tables: { rating_changes: changes.length, ratings: current.length },
  });
  expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
    ratings: {
      ratings: current.length,
      byGame: {
        reversi: { duplicateGames: 1, gaps: 1, missingMatch: 2, bot: 1, mergedSources: 1 },
        shogi: { mergedSources: 1 },
      },
    },
  });
});

test.each([undefined, "keep-target", "skip"] as const)(
  "大会の結果を選択に従って移す（%s）",
  async (choice) => {
    const { work, bots, source, output } = await prepare();
    const [merge] = rows(join(work, "convert"), "account_merges");
    const guest = merge?.source_account_id;
    const owner = merge?.target_account_id;
    const bot = readFileSync(bots, "utf8").trim();
    const stamp = readObject(source, "manifest.json").exportedAt;
    const key = "00000000-0000-4000-8000-000000000001";
    const other = "00000000-0000-4000-8000-000000000002";
    const tournament = {
      key,
      public_id: 10,
      name: "作り物の大会",
      game: "four-shogi",
      starts_at_ms: null,
      ends_at_ms: stamp,
      finalized_at_ms: stamp,
    };
    writeRows(source, "tournaments.jsonl", [
      tournament,
      { ...tournament, key: other, public_id: 7, game: "four-gomoku" },
      { ...tournament, key: "draft", public_id: 12, finalized_at_ms: null },
      { ...tournament, key: "unsupported", public_id: 11, game: "shogi" },
      { ...tournament, key: "earlier-draft", public_id: 5, finalized_at_ms: null },
    ]);
    const entries = [
      [key, guest, 0],
      [key, owner, 0],
      [key, bot, 0],
      [key, "retired", 0],
      [other, guest, 0],
      [other, owner, 1],
      ["draft", owner, 0],
      ["unsupported", owner, 0],
      [other, null, 0],
      [other, owner, 0],
      [other, owner, 0],
    ].map(([tournament_key, account_id, deleted], i) => ({
      id: "entry-" + i,
      tournament_key,
      account_id,
      deleted,
    }));
    writeRows(source, "tournament_entries.jsonl", entries);
    writeRows(
      source,
      "tournament_scores.jsonl",
      entries.map(({ id, tournament_key }, i) => ({
        entry_id: id,
        tournament_key,
        games: i === 9 ? 0 : 3,
        final_rank: i === 10 ? null : i + 1,
        points_units: 36,
      })),
    );
    const path = join(work, "choices.txt");
    if (choice) writeFileSync(path, `# 大会の選択\n\n${key} ${choice}\n${other} keep-target\n`);
    await convertMatches(work, bots, false, choice && path);
    const skip = choice === "skip";
    const results = rows(output, "legacy_tournament_results");
    const tournaments = rows(output, "legacy_tournaments");
    const result = { account_id: owner, rank: 5, points_units: 36, games: 3 };
    expect(results).toEqual([
      ...(skip ? [] : [{ ...result, tournament_id: key, rank: 2 }]),
      { ...result, tournament_id: other },
    ]);
    expect(tournaments.map(({ id }) => id)).toEqual(skip ? [other] : [key, other]);
    expect(tournaments.at(-1)).toEqual({
      id: other,
      number: 7,
      name: tournament.name,
      game_id: "four-gomoku",
      starts_at: null,
      ends_at: stamp,
      finalized_at: stamp,
    });
    expect(readObject(output, "manifest.json")).toMatchObject({
      tables: { legacy_tournaments: tournaments.length, legacy_tournament_results: results.length },
    });
    expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
      tournaments: {
        tournaments: tournaments.length,
        results: results.length,
        skippedTournaments: Number(skip),
        numbersAboveMoved: skip ? [10, 11, 12] : [11, 12],
        choicesWithoutOverlap: Number(choice !== undefined),
        overlaps: { [key]: 1 },
        excluded: {
          merged_duplicate: Number(!skip),
          skipped_tournament: skip ? 2 : 0,
          bot: 1,
          unknown_account: 1,
          not_eligible: 4,
          unfinalized_tournament: 1,
          unsupported_game: 1,
        },
      },
    });
    for (const [content, error] of [
      [`${key} keep-target extra`, "keep-target または"],
      ["unknown skip", "書き出しにある大会のキー"],
      [`${key} skip\n${key} keep-target`, "選択は 1 行"],
    ] as const) {
      writeFileSync(path, content);
      await expect(convertMatches(work, bots, true, path)).rejects.toThrow(error);
    }
  },
);

test.each([
  [null, "four-shogi", 1, false, "大会の番号（public_id）は 1 以上の整数"],
  [0, "four-shogi", null, false, "大会の番号（public_id）は 1 以上の整数"],
  [1.5, "shogi", 1, false, "大会の番号（public_id）は 1 以上の整数"],
  ["2", "four-shogi", 1, true, "大会の番号（public_id）は 1 以上の整数"],
  [1, "four-shogi", null, false, "大会の番号は大会ごとに別"],
] as const)(
  "大会の番号 %s が不正なら書き出しの 2 行目で止まる",
  async (number, game, finalized_at_ms, skip, error) => {
    const { work, bots, source } = await prepare();
    writeRows(source, "tournaments.jsonl", [
      { key: "z", public_id: 1, game: "four-shogi", finalized_at_ms: 1 },
      { key: "a", public_id: number, game, finalized_at_ms },
    ]);
    const path = join(work, "choices.txt");
    if (skip) writeFileSync(path, "a skip\n");
    await expect(convertMatches(work, bots, false, skip ? path : undefined)).rejects.toThrow(
      `tournaments.jsonl:2: ${error}`,
    );
  },
);

test("移した大会がなければ移さなかった番号をすべて報告する", async () => {
  const { work, bots, source } = await prepare();
  writeRows(source, "tournaments.jsonl", [
    { key: "draft", public_id: 7, game: "four-shogi", finalized_at_ms: null },
    { key: "unsupported", public_id: 3, game: "shogi", finalized_at_ms: 1 },
  ]);
  await convertMatches(work, bots, false);
  expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
    tournaments: { tournaments: 0, numbersAboveMoved: [3, 7] },
  });
});

test("分類、棋譜、席とアカウントを変換し、同じファイルを作り直す", async () => {
  const { work, bots, source, output } = await prepare();
  await convertMatches(work, bots, false);
  const report = readObject(join(work, "reports"), "convert-matches.json");
  expect(report).toMatchObject({
    byGame: {
      shogi: {
        moved: 4,
        unsupported_game: 0,
        ratingMismatch: { ratedWithoutChanges: 0, changesWithoutRated: 0 },
      },
      "four-shogi": {
        moved: 2,
        unsupported_game: 0,
        details: { exceptions: { no_humans: 1 } },
        ratingMismatch: { ratedWithoutChanges: 0, changesWithoutRated: 0 },
      },
      reversi: {
        moved: 8,
        unknown_shape: 1,
        cpu_game: 2,
        replay_mismatch: 1,
        details: { unknown_shape: { chunks: 1 }, replay_mismatch: { result: 1 } },
        ratingMismatch: { ratedWithoutChanges: 0, changesWithoutRated: 0 },
      },
      "four-reversi": {
        moved: 3,
        unknown_shape: 0,
        cpu_game: 0,
        replay_mismatch: 1,
        details: { replay_mismatch: { auto_events_after_forfeit: 1 } },
        ratingMismatch: { ratedWithoutChanges: 0, changesWithoutRated: 0 },
      },
    },
    recordAccounts: 1,
    retiredSeats: 1,
    maxMatchesPerAccount: 21,
  });
  const matches = rows(output, "matches");
  expect(matches[0]).toMatchObject({ public_id: "tr1dm5jkxc", room_id: null, origin: "legacy" });
  const old = rows(source, "matches");
  const players = rows(output, "match_players");
  const events = rows(output, "match_events");
  const seats = (id: number) => players.filter((row) => row.match_id === matchId(id));
  for (const match of matches.filter(({ game_id }) => game_id === "reversi")) {
    const record = JSON.parse(String(old.find(({ id }) => id === match.id)?.record_json));
    const kifu = JSON.parse(
      String(events.find(({ match_id }) => match_id === match.id)?.events),
    ) as ReversiEvent[];
    expect(match.moves).toBe(kifu.filter(({ type }) => type !== "passed").length - 1);
    expect(kifu.every(({ at }) => at === match.started_at)).toBe(true);
    const state = replay(reversi, {
      gameId: "reversi",
      rulesVersion: 1,
      seatCount: 2,
      events: kifu,
      settings: JSON.parse(String(match.settings)) as ReversiSettings,
    });
    expect(
      state.board.map((seat) => (seat === null ? null : record.participants[seat].color)),
    ).toEqual(record.game.board.flat());
    expect(
      players.filter(({ match_id }) => match_id === match.id).map(({ turn_order }) => turn_order),
    ).toEqual(reversi.turnOrder?.(state));
    const outcome = reversi.outcome(state)!;
    expect(JSON.parse(String(match.outcome_detail))).toEqual(outcome.detail);
    expect(players.filter(({ match_id }) => match_id === match.id).map(({ rank }) => rank)).toEqual(
      outcome.placements.map(({ rank }) => rank),
    );
  }
  expect(matches.find(({ id }) => id === matchId(1))).toMatchObject({
    rated: 1,
    rating_exclusion: "cpu_error",
  });
  expect(seats(1)[1]).toMatchObject({ kind: "cpu", cpu_level: '{"legacy":"2"}' });
  expect(seats(3)[1]).toMatchObject({ kind: "cpu", cpu_level: '{"legacy":"bot"}' });
  const [merge] = rows(join(work, "convert"), "account_merges");
  expect(seats(4)[0]?.account_id).toBe(merge?.source_account_id);
  expect(seats(6)[1]?.account_id).toBe(rows(source, "match_participant_accounts")[0]?.account_id);
  expect(rows(output, "accounts")).toEqual([
    { id: "synthetic-record-guest", created_at: old[5]?.started_at_ms },
  ]);
  expect(rows(output, "legacy_record_accounts")).toEqual([
    { account_id: "synthetic-record-guest", display_name: "長".repeat(31) },
  ]);
  expect(rows(output, "deleted_accounts")).toEqual([
    { account_id: "synthetic-retired", deleted_at: readObject(source, "manifest.json").exportedAt },
  ]);
  const broken = rows(source, "match_event_chunks")
    .filter(({ match_id }) => match_id === fourId("old-passes"))
    .flatMap(({ events_json }) => JSON.parse(String(events_json)) as Row[]);
  expect(broken.at(-2)?.passedColors).toHaveLength(2);
  expect(broken.at(-1)).toMatchObject({ type: "eliminate", passedColors: [expect.any(String)] });
  expect(matches.some(({ id }) => id === fourId("old-passes"))).toBe(false);
  const ratedRecord = JSON.parse(String(old.find(({ id }) => id === fourId("rated"))?.record_json));
  expect(ratedRecord.fourReversiRating.usedFallback).toBe(true);
  expect(ratedRecord).not.toHaveProperty("aiFallback");
  for (const key of ["singles", "rated", "team-eliminated"]) {
    const id = fourId(key);
    const match = matches.find((candidate) => candidate.id === id)!;
    expect(match).toMatchObject({
      game_id: "four-reversi",
      rules_version: 1,
      seat_count: 4,
      rated: key === "team-eliminated" ? 0 : 1,
      rating_exclusion: key === "rated" ? "cpu_error" : null,
    });
    const record = JSON.parse(String(old.find((row) => row.id === id)?.record_json));
    const kifu = JSON.parse(
      String(events.find(({ match_id }) => match_id === id)?.events),
    ) as FourReversiEvent[];
    expect(kifu.every(({ at }) => at === match.started_at)).toBe(true);
    const assigned = record.participants.map(
      (p: { color: keyof typeof teamForColor }) => p.color,
    ) as (keyof typeof teamForColor)[];
    expect(kifu[0]).toMatchObject({ type: "started", colors: assigned });
    const state = replay(fourReversi, {
      gameId: "four-reversi",
      rulesVersion: 1,
      seatCount: 4,
      settings: JSON.parse(String(match.settings)) as FourReversiSettings,
      events: kifu,
    });
    expect(state.board.map((seat) => (seat === null ? null : assigned[seat]))).toEqual(
      record.game.board.flat(),
    );
    const outcome = fourReversi.outcome(state)!;
    expect(JSON.parse(String(match.outcome_detail))).toEqual(outcome.detail);
    expect(outcome.detail.reason).toBe(record.game.result.reason);
    const ranks = assigned.map((color) => {
      if (record.game.result.mode === "singles")
        return record.game.result.standings.find((s: Row) => s.color === color).rank;
      const team = teamForColor[color] === 0 ? "black-red" : "white-blue";
      const winner = record.game.result.winner;
      return winner === null || winner === team ? 1 : 2;
    });
    expect(outcome.placements.map(({ rank }) => rank)).toEqual(ranks);
    expect(players.filter(({ match_id }) => match_id === id).map(({ rank }) => rank)).toEqual(
      ranks,
    );
    expect(key !== "singles" || kifu.some(({ type }) => type === "passed")).toBe(true);
    expect(kifu.at(-1)?.type === "forfeited").toBe(key === "team-eliminated");
  }
  const before = snapshot(output);
  await convertMatches(work, bots, true);
  expect(snapshot(output)).toEqual(before);
  expect(readObject(join(work, "reports"), "convert-matches.json")).toEqual(report);
});

test("形、未対応、CPU 戦、再生の順に分類する", async () => {
  const { work, bots, source } = await prepare();
  const inputs = rows(source, "matches");
  for (const i of [0, 2, 9]) {
    const row = inputs[i]!;
    const record = JSON.parse(String(row.record_json));
    if (i !== 2) record.settings.game = row.game = "unknown";
    else record.game.result.winner = record.game.result.winner === "black" ? "white" : "black";
    if (i === 0) Object.assign(record.participants[1], { kind: "cpu", level: 1 });
    row.record_json = JSON.stringify(record);
  }
  const chunks = rows(source, "match_event_chunks");
  const cpu = chunks.find(({ match_id }) => match_id === matchId(11))!;
  const events = JSON.parse(String(cpu.events_json)) as Row[];
  events[0]!.type = "unknown";
  cpu.events_json = JSON.stringify(events);
  writeRows(source, "matches.jsonl", inputs);
  writeRows(source, "match_event_chunks.jsonl", chunks);
  await convertMatches(work, bots, false);
  expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
    byGame: {
      unknown: { unsupported_game: 1, unknown_shape: 1, details: { unknown_shape: { chunks: 1 } } },
      reversi: {
        cpu_game: 1,
        unknown_shape: 1,
        replay_mismatch: 1,
        details: { unknown_shape: { event: 1 } },
      },
    },
  });
});

test("統合先と重なる記録だけのアカウントの ID を断る", async () => {
  const { work, bots, source, output } = await prepare();
  await convertMatches(work, bots, false);
  const saved = snapshot(output);
  const reports = join(work, "reports");
  const savedReport = readObject(reports, "convert-matches.json");
  const [merge] = rows(join(work, "convert"), "account_merges");
  const inputs = rows(source, "matches");
  const row = inputs[5]!;
  const record = JSON.parse(String(row.record_json));
  record.participants[1].id = merge?.target_account_id;
  const original = row.record_json;
  row.record_json = JSON.stringify(record);
  writeRows(source, "matches.jsonl", inputs);
  await expect(convertMatches(work, bots, true)).rejects.toThrow("参加者 ID が重ならないこと");
  expect(snapshot(output)).toEqual(saved);
  expect(readObject(reports, "convert-matches.json")).toEqual(savedReport);
  expect(readObject(join(work, "reports"), "convert-matches-stopped.json")).toEqual({
    id: matchId(5),
    public_id: expect.any(String),
    reason: "duplicate_participant_id",
  });
  row.record_json = original;
  writeRows(source, "matches.jsonl", inputs);
  await convertMatches(work, bots, true);
  expect(
    lstatSync(join(work, "reports", "convert-matches-stopped.json"), { throwIfNoEntry: false }),
  ).toBeUndefined();
});

test("対局のレポートを用意できなければ前の出力を残す", async () => {
  const { work, bots, source, output } = await prepare();
  await convertMatches(work, bots, false);
  const saved = snapshot(output);
  const reports = join(work, "reports");
  const savedReport = readObject(reports, "convert-matches.json");
  writeRows(source, "matches.jsonl", []);
  mkdirSync(join(reports, "convert-matches-too-large.jsonl"));
  await expect(convertMatches(work, bots, true)).rejects.toThrow("ファイルに書けること");
  expect(snapshot(output)).toEqual(saved);
  expect(readObject(reports, "convert-matches.json")).toEqual(savedReport);
});

test.each(["設定がダブルス", "結果がダブルス", "持ち時間がレート戦の対象外"])(
  "四人リバーシのレート戦の形を調べる（%s）",
  async (kind) => {
    const { work, bots, source } = await prepare();
    const inputs = rows(source, "matches");
    const row = inputs.find(({ id }) => id === fourId("rated"))!;
    const record = JSON.parse(String(row.record_json));
    if (kind === "設定がダブルス") record.settings.mode = "doubles";
    else if (kind === "結果がダブルス") record.game.result.mode = "doubles";
    else record.settings.timeControl = { mainTimeMs: 300_000, byoyomiMs: 0 };
    row.record_json = JSON.stringify(record);
    writeRows(source, "matches.jsonl", inputs);
    await convertMatches(work, bots, false);
    expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
      byGame: {
        "four-reversi": {
          moved: 2,
          unknown_shape: 1,
          details: { unknown_shape: { rated_settings: 1 } },
        },
      },
    });
  },
);

test("レートの変化との食い違いを移す局ごとに数える", async () => {
  const { work, bots, source } = await prepare();
  for (const [table, game, fallback, excluded] of [
    ["elo_rating_changes", "reversi", matchId(1), matchId(2)],
    ["skill_rating_changes", "four-reversi", fourId("rated"), fourId("old-passes")],
  ] as const) {
    const changes = rows(source, table);
    writeRows(source, table + ".jsonl", [
      ...changes.map((row) => (row.game === game ? { ...row, match_id: fallback } : row)),
      { ...changes.find((row) => row.game === game), match_id: excluded },
    ]);
  }
  await convertMatches(work, bots, false);
  const ratingMismatch = { ratedWithoutChanges: 1, changesWithoutRated: 1 };
  expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
    byGame: { reversi: { ratingMismatch }, "four-reversi": { ratingMismatch } },
  });
  const reports = join(work, "reports");
  const details = rows(reports, "convert-matches-rating-mismatch");
  const moves = rows(join(work, "convert-matches"), "matches");
  expect(details).toEqual(
    [
      [matchId(1), "reversi", "changesWithoutRated"],
      [matchId(3), "reversi", "ratedWithoutChanges"],
      [fourId("singles"), "four-reversi", "ratedWithoutChanges"],
      [fourId("rated"), "four-reversi", "changesWithoutRated"],
    ].map(([id, game, reason]) => ({
      id,
      public_id: moves.find((row) => row.id === id)?.public_id,
      game,
      reason,
    })),
  );
});

test.each(["aiFallback", "rating.usedFallback"] as const)(
  "リバーシの代わりの手の印を読む（%s）",
  async (field) => {
    const { work, bots, source, output } = await prepare();
    const inputs = rows(source, "matches");
    const row = inputs.find(({ id }) => id === matchId(1))!;
    const record = JSON.parse(String(row.record_json));
    if (field === "aiFallback") delete record.rating.usedFallback;
    else delete record.aiFallback;
    row.record_json = JSON.stringify(record);
    writeRows(source, "matches.jsonl", inputs);
    await convertMatches(work, bots, false);
    expect(rows(output, "matches").find(({ id }) => id === matchId(1))).toMatchObject({
      rated: 1,
      rating_exclusion: "cpu_error",
    });
  },
);

test("アカウントの段の変換が先に要る", async () => {
  const work = workspace();
  await synth(work, false, 42, 10);
  await expect(convertMatches(work, join(work, "bots.txt"), false)).rejects.toThrow(
    "manifest.json",
  );
});

test.each(["record", "applied"] as const)(
  "移す席の存在しないアカウントを断る（%s）",
  async (kind) => {
    const { work, bots, source, output } = await prepare();
    await convertMatches(work, bots, false);
    const id = matchId(kind === "applied" ? 6 : 0);
    const public_id = rows(output, "matches").find((row) => row.id === id)?.public_id;
    const missing = "synthetic-missing-account";
    if (kind === "applied") {
      const links = rows(source, "match_participant_accounts");
      links[0]!.account_id = missing;
      writeRows(source, "match_participant_accounts.jsonl", links);
    } else {
      const inputs = rows(source, "matches");
      const row = inputs[0]!;
      const record = JSON.parse(String(row.record_json));
      record.participants[1].accountId = missing;
      row.record_json = JSON.stringify(record);
      writeRows(source, "matches.jsonl", inputs);
    }
    await expect(convertMatches(work, bots, true)).rejects.toThrow(
      new Error(
        `convert-matches:${kind === "applied" ? 7 : 1}: 人間の席のアカウントがアカウントの変換結果にあること`,
      ),
    );
    expect(readObject(join(work, "reports"), "convert-matches-stopped.json")).toEqual({
      id,
      public_id,
      reason: "missing_account",
    });
  },
);

test("除く局のアカウントは照合しない", async () => {
  const { work, bots, source } = await prepare();
  const inputs = rows(source, "matches");
  for (const id of [matchId(2), fourId("old-passes")]) {
    const row = inputs.find((candidate) => candidate.id === id)!;
    const record = JSON.parse(String(row.record_json));
    record.participants[0].accountId = "synthetic-missing-account";
    row.record_json = JSON.stringify(record);
  }
  writeRows(source, "matches.jsonl", inputs);
  await convertMatches(work, bots, false);
  expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
    byGame: { reversi: { cpu_game: 2 }, "four-reversi": { replay_mismatch: 1 } },
  });
});

type MatchDraft = {
  id?: string;
  participants: { color: string }[];
  replay: { version: number; initial: { board: (string | null)[][] } };
  settings: { mode: string };
  game: { board: (string | null)[][]; result: unknown };
};

test.each([
  [
    "unknown_shape",
    "record",
    (record: MatchDraft) => {
      delete record.id;
    },
  ],
  [
    "unknown_shape",
    "participants",
    (record: MatchDraft) => {
      record.participants = [];
    },
  ],
  [
    "unknown_shape",
    "replay_format",
    (record: MatchDraft) => {
      record.replay.version = 2;
    },
  ],
  [
    "unknown_shape",
    "seats",
    (record: MatchDraft) => {
      record.participants[0]!.color = "unknown";
    },
  ],
  [
    "unknown_shape",
    "settings",
    (record: MatchDraft) => {
      record.settings.mode = "unknown";
    },
  ],
  [
    "unknown_shape",
    "initial",
    (record: MatchDraft) => {
      record.replay.initial.board = [];
    },
  ],
  [
    "unknown_shape",
    "result",
    (record: MatchDraft) => {
      record.game.result = null;
    },
  ],
  [
    "replay_mismatch",
    "initial_board",
    (record: MatchDraft) => {
      record.replay.initial.board[0]![0] = "red";
    },
  ],
  [
    "replay_mismatch",
    "final_board",
    (record: MatchDraft) => {
      record.game.board[0]![0] = record.game.board[0]![0] === null ? "red" : null;
    },
  ],
] as const)("四人リバーシを %s の %s に数える", async (reason, detail, mutate) => {
  const { work, bots, source } = await prepare();
  const inputs = rows(source, "matches");
  const row = inputs.find(({ id }) => id === fourId("singles"))!;
  const record = JSON.parse(String(row.record_json));
  delete record.fourReversiRating;
  mutate(record);
  row.record_json = JSON.stringify(record);
  writeRows(source, "matches.jsonl", inputs);
  await convertMatches(work, bots, false);
  expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
    byGame: { "four-reversi": { moved: 2, details: { [reason]: { [detail]: 1 } } } },
  });
});

test.each(["rejected", "not_finished", "auto_events"] as const)(
  "手順が通らない局を %s に数える",
  async (detail) => {
    const { work, bots, source } = await prepare();
    const id = fourId("team-eliminated");
    const chunks = rows(source, "match_event_chunks");
    const chunk = chunks.find(({ match_id }) => match_id === id)!;
    const events = JSON.parse(String(chunk.events_json)) as Row[];
    if (detail === "rejected") {
      events[0]!.color = events[1]!.color;
    } else if (detail === "auto_events") {
      events[0]!.passedColors = ["black"];
    } else {
      events.pop();
      chunk.event_count = events.length;
      const inputs = rows(source, "matches");
      const row = inputs.find((candidate) => candidate.id === id)!;
      const record = JSON.parse(String(row.record_json));
      record.replay.eventCount = events.length;
      row.record_json = JSON.stringify(record);
      writeRows(source, "matches.jsonl", inputs);
    }
    chunk.events_json = JSON.stringify(events);
    writeRows(source, "match_event_chunks.jsonl", chunks);
    await convertMatches(work, bots, false);
    expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
      byGame: { "four-reversi": { moved: 2, details: { replay_mismatch: { [detail]: 1 } } } },
    });
  },
);

const emptyGomokuBoard = () => Array.from({ length: SIZE }, () => Array<null>(SIZE).fill(null));

function gomokuFixtures() {
  const timeControl = { mainTimeMs: 300_000, byoyomiMs: 30_000 };
  return [
    ...fixedGames.map(({ name, moves, forbiddenRules, whiteRow, blackLength }, i) => {
      const assigned = i === 0 ? ["black", "white"] : ["white", "black"];
      const board: (string | null)[][] = emptyGomokuBoard();
      board[0] = Array.from(whiteRow, (mark) => (mark === "W" ? "white" : null));
      board[7] = Array.from({ length: SIZE }, (_, x) => (x < blackLength ? "black" : null));
      return {
        id: "synthetic-gomoku-fixture-" + name,
        assigned,
        settings: { game: "gomoku", forbiddenRules, timeControl },
        initial: { board: emptyGomokuBoard(), forbiddenRules },
        game: {
          board,
          forbiddenRules,
          result: {
            reason: "five",
            winner: "black",
            stoneCounts: { black: blackLength, white: blackLength - 1 },
            winningLines: [Array.from({ length: blackLength }, (_, x) => ({ x, y: 7 }))],
          },
        },
        actions: moves.map(([x, y], move) => ({
          type: "place",
          color: move % 2 === 0 ? "black" : "white",
          position: { x, y },
        })),
      };
    }),
    ...fixtures.map(
      ({ name, mode, colors, actions, board, reason, standings, winners, lines }) => ({
        id: "synthetic-four-gomoku-fixture-" + name,
        assigned: colors,
        settings: { game: "four-gomoku", mode, timeControl },
        initial: { board: emptyGomokuBoard(), mode },
        game: {
          board: board.map((row) =>
            Array.from(row, (mark) => markToColor[mark as keyof typeof markToColor] ?? null),
          ),
          mode,
          winningLines: lines,
          result:
            mode === "singles"
              ? {
                  mode,
                  reason,
                  standings: standings
                    .map(({ seat, ...entry }) => ({ color: colors[seat], ...entry }))
                    .toReversed(),
                }
              : {
                  mode,
                  reason,
                  winner: gomokuTeam[colors[winners[0]!]!] === 0 ? "black-red" : "white-blue",
                },
        },
        actions: actions.map(([mark, x, y]) =>
          typeof x === "string"
            ? { type: "eliminate", color: markToColor[mark], reason: x }
            : { type: "place", color: markToColor[mark], position: { x, y } },
        ),
      }),
    ),
  ];
}

test("五目並べと四人五目並べの合成局と旧版の棋譜を変換する", async () => {
  const { work, bots, source, output } = await prepare();
  const inputs = rows(source, "matches");
  const chunks = rows(source, "match_event_chunks");
  const at = Number(inputs[0]!.started_at_ms);
  for (const { id, assigned, settings, initial, game, actions } of gomokuFixtures()) {
    inputs.push({
      id,
      game: settings.game,
      started_at_ms: at,
      ended_at_ms: at + 1000,
      record_json: JSON.stringify({
        id,
        settings,
        participants: assigned.map((color, seat) => ({
          seat,
          color,
          id: id + "-" + seat,
          name: color,
          kind: "human",
        })),
        game: { ...game, status: "finished", turn: null, rulesVersion: 1 },
        replay: {
          id,
          format: "events",
          version: 1,
          eventCount: actions.length,
          initial: { ...initial, status: "playing", turn: "black", result: null, rulesVersion: 1 },
        },
      }),
    });
    for (let start = 0; start < actions.length; start += 7) {
      const part = actions.slice(start, start + 7);
      chunks.push({
        match_id: id,
        chunk_index: start / 7,
        start_index: start,
        event_count: part.length,
        events_json: JSON.stringify(part),
      });
    }
  }
  writeRows(source, "matches.jsonl", inputs);
  writeRows(source, "match_event_chunks.jsonl", chunks);
  await convertMatches(work, bots, false);
  const matches = rows(output, "matches");
  const seats = rows(output, "match_players");
  const events = rows(output, "match_events");
  const records = inputs.filter(({ game }) => game === "gomoku" || game === "four-gomoku");
  expect(records).toHaveLength(11);
  for (const input of records) {
    const match = matches.find(({ id }) => id === input.id);
    expect(match).toMatchObject({
      rated: 0,
      rules_version: 1,
      game_id: input.game,
    });
    const record = JSON.parse(String(input.record_json));
    const kifu = JSON.parse(String(events.find(({ match_id }) => match_id === input.id)?.events));
    expect(kifu.every((event: Row) => event.at === input.started_at_ms)).toBe(true);
    const assigned: Color[] = record.participants.map(({ color }: { color: Color }) => color);
    const saved = record.game.result;
    const settings = JSON.parse(String(match!.settings));
    const common = { rulesVersion: 1, settings, events: kifu };
    const state =
      input.game === "gomoku"
        ? replay(gomoku, { ...common, gameId: "gomoku", seatCount: 2 })
        : replay(fourGomoku, { ...common, gameId: "four-gomoku", seatCount: 4 });
    expect(state.board.map((seat) => (seat === null ? null : assigned[seat]))).toEqual(
      record.game.board.flat(),
    );
    expect(state.end?.reason).toBe(saved.reason);
    const standings = saved.standings as
      | { color: Color; rank: number; reason: string }[]
      | undefined;
    const ranks = assigned.map((color) => {
      if (standings) return standings.find((entry) => entry.color === color)!.rank;
      const side =
        saved.mode === "doubles" ? ["black-red", "white-blue"][gomokuTeam[color]] : color;
      return saved.winner === null || saved.winner === side ? 1 : 2;
    });
    expect(seats.filter(({ match_id }) => match_id === input.id).map(({ rank }) => rank)).toEqual(
      ranks,
    );
    const replayedStandings =
      "standings" in state
        ? state.standings.map(({ seat, ...entry }) => ({ color: assigned[seat], ...entry }))
        : [];
    expect(replayedStandings).toEqual(expect.arrayContaining(standings ?? []));
    expect(kifu.at(-1)?.type === "blocked").toBe(saved.reason === "no_legal_moves");
  }
});

type GomokuDraft = {
  settings: { forbiddenRules?: boolean };
  replay: {
    eventCount: number;
    initial: { board: (Color | null)[][] };
    omittedLastMoves?: number[];
  };
  game: { board: (Color | null)[][]; result: { reason: string; standings: { reason: string }[] } };
};

test.each([
  [
    "gomoku-five",
    "settings",
    (record) => {
      delete record.settings.forbiddenRules;
    },
  ],
  [
    "gomoku-five",
    "event",
    (_record, events) => {
      events[0]!.type = "blocked";
    },
  ],
  [
    "gomoku-five",
    "initial_board",
    (record) => {
      record.replay.initial.board[0]![0] = "white";
    },
  ],
  [
    "gomoku-five",
    "rejected",
    (_record, events) => {
      events[0]!.color = "white";
    },
  ],
  [
    "gomoku-five",
    "auto_events",
    (record) => {
      record.game.result.reason = "no_legal_moves";
    },
  ],
  [
    "gomoku-blocked",
    "auto_events",
    (record) => {
      record.game.result.reason = "last_player";
    },
  ],
  [
    "gomoku-five",
    "not_finished",
    (_record, events) => {
      events.splice(1);
    },
  ],
  [
    "gomoku-five",
    "final_board",
    (record) => {
      record.game.board[0]![0] = null;
    },
  ],
  [
    "four-gomoku-singles",
    "initial",
    (record) => {
      record.replay.omittedLastMoves = [-1];
    },
  ],
  [
    "four-gomoku-singles",
    "result",
    (record) => {
      record.game.result.standings[0]!.reason = "timeout";
    },
  ],
] satisfies [string, string, (record: GomokuDraft, events: Row[]) => void][])(
  "五目並べ系の %s を %s に分類する",
  async (key, detail, change) => {
    const { work, bots, source } = await prepare();
    const id = "synthetic-" + key;
    const [row] = rows(source, "matches").filter((candidate) => candidate.id === id);
    const record = JSON.parse(String(row!.record_json));
    const chunks = rows(source, "match_event_chunks").filter(({ match_id }) => match_id === id);
    const actions = chunks.flatMap(({ events_json }) => JSON.parse(String(events_json)) as Row[]);
    change(record, actions);
    record.replay.eventCount = actions.length;
    row!.record_json = JSON.stringify(record);
    writeRows(source, "matches.jsonl", [row!]);
    writeRows(source, "match_event_chunks.jsonl", [
      {
        match_id: id,
        chunk_index: 0,
        start_index: 0,
        event_count: actions.length,
        events_json: JSON.stringify(actions),
      },
    ]);
    await convertMatches(work, bots, false);
    const reason = ["settings", "event", "initial"].includes(detail)
      ? "unknown_shape"
      : "replay_mismatch";
    expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
      byGame: { [String(row!.game)]: { moved: 0, details: { [reason]: { [detail]: 1 } } } },
    });
  },
);

test("将棋の棋譜と四人将棋の棋譜を再生し、旧版の盤・持ち駒・順位と照合する", async () => {
  const { work, bots, source, output } = await prepare();
  const input = rows(source, "matches");
  const chunks = rows(source, "match_event_chunks");
  const thirdAttack = thirdAttackKifu();
  const shogiFixtures = [
    {
      ...legacyShogi(shogi, {
        ...longShogi.record,
        events: longShogi.record.events as ShogiEvent[],
      }),
      expected: longShogi.expected,
      key: "shogi",
    },
    {
      ...legacyShogi(fourShogi, {
        ...fourLast.record,
        settings: fourShogi.parseSettings(fourLast.record.settings)!,
        events: fourLast.record.events as FourShogiEvent[],
      }),
      expected: fourLast.expected,
      key: "four-shogi",
    },
    {
      ...legacyShogi(fourShogi, {
        gameId: fourShogi.id,
        rulesVersion: fourShogi.rulesVersion,
        seatCount: 4,
        ...thirdAttack,
      }),
      expected: {},
      key: "four-shogi-third-attack",
    },
    {
      ...legacyShogi(fourShogi, knockoutKifu()),
      expected: {},
      key: "four-shogi-knockout",
    },
  ];
  for (const { assigned, rules, game, actions, settings, expected, key } of shogiFixtures) {
    const template = input.find((row) => row.game === settings.game)!;
    const record = JSON.parse(String(template.record_json));
    const id = "synthetic-fixture-" + key;
    const participants = record.participants.map((p: Row, seat: number) => ({
      ...p,
      side: assigned[seat],
    }));
    const players = Object.fromEntries(
      participants.map(({ side, id: playerId }: Row) => [side, playerId]),
    );
    input.push({
      ...template,
      id,
      record_json: JSON.stringify({
        ...record,
        id,
        settings,
        participants,
        rating: undefined,
        game: { ...game, ...expected, players },
        replay: { rulesVersion: 1, initial: { ...rules, players }, eventCount: actions.length },
      }),
    });
    chunks.push({
      match_id: id,
      chunk_index: 0,
      start_index: 0,
      event_count: actions.length,
      events_json: JSON.stringify(actions),
    });
  }
  writeRows(source, "matches.jsonl", input);
  writeRows(source, "match_event_chunks.jsonl", chunks);
  await convertMatches(work, bots, false);
  const events = rows(output, "match_events");
  const seats = rows(output, "match_players");
  const matches = rows(output, "matches").filter(
    ({ game_id }) => game_id === "shogi" || game_id === "four-shogi",
  );
  expect(matches).toHaveLength(10);
  const allowed = matches.find(({ id }) => id === "synthetic-fixture-four-shogi-third-attack");
  expect(JSON.parse(String(allowed?.settings))).toMatchObject({
    threePlayerAttackProhibited: false,
  });
  for (const match of matches) {
    const saved = JSON.parse(String(input.find(({ id }) => id === match.id)?.record_json));
    const record = {
      rulesVersion: Number(match.rules_version),
      seatCount: Number(match.seat_count),
      settings: JSON.parse(String(match.settings)),
      events: JSON.parse(String(events.find(({ match_id }) => match_id === match.id)?.events)),
    };
    const state =
      match.game_id === "shogi"
        ? replay(shogi, { ...record, gameId: "shogi" })
        : replay(fourShogi, { ...record, gameId: "four-shogi" });
    const savedKnockouts = seats
      .filter(({ match_id }) => match_id === match.id)
      .map(({ knockouts }) => knockouts);
    const singlesKnockouts =
      match.id === "synthetic-fixture-four-shogi-knockout" ? [1, 0, 0, 0] : [0, 0, 0, 0];
    expect(savedKnockouts).toEqual(
      match.game_id === "four-shogi" && saved.game.result.mode === "singles"
        ? singlesKnockouts
        : Array.from({ length: Number(match.seat_count) }, () => null),
    );
    const masks = match.game_id === "four-shogi" ? fourShogi.tactics?.(record) : null;
    expect(
      seats.filter(({ match_id }) => match_id === match.id).map(({ tactics }) => tactics),
    ).toEqual(masks ?? Array.from({ length: Number(match.seat_count) }, () => null));
    expect(record.events.every(({ at }: { at: number }) => at === match.started_at)).toBe(true);
    expect(state).toMatchObject({
      board: saved.game.board,
      hands: saved.game.hands,
      result: saved.game.result,
    });
    expect(seats.filter(({ match_id }) => match_id === match.id).map(({ rank }) => rank)).toEqual(
      saved.participants.map(({ side }: Row) => {
        const { mode, standings, winner } = saved.game.result;
        if (mode === "singles") return standings.find((s: Row) => s.side === side).rank;
        return winner === null ||
          winner ===
            (mode === "doubles" ? teamForSide(side as Parameters<typeof teamForSide>[0]) : side)
          ? 1
          : 2;
      }),
    );
  }
  const noHumans = events.find(({ match_id }) => match_id === "synthetic-four-shogi-no-humans");
  expect(JSON.parse(String(noHumans?.events)).at(-1)).toMatchObject({
    type: "legacyEnded",
    reason: "no_humans",
  });
  expect(matches.find(({ id }) => id === "synthetic-shogi-mate")).toMatchObject({
    rated: 1,
    rating_exclusion: "cpu_error",
  });
});

test("旧版の千日手の先手負けは両者の連続王手を確認できたときだけ引分にする", () => {
  const state = shogi.initialState(shogi.defaultSettings, 2);
  const key = positionKey(state);
  const finished = {
    ...recordPosition({
      ...state,
      repetitions: {
        [key]: { count: 3, nonChecks: state.nonChecks },
      },
    }),
    sides: null,
    clock: state.clock,
  };
  const legacy = { reason: "perpetual_check", winner: "north" };
  expect(compareShogiResult(finished, legacy)).toBe("mutual_perpetual_check");
  expect(compareShogiResult({ ...finished, nonChecks: { north: 1, south: 1 } }, legacy)).toBe(
    false,
  );
  expect(compareShogiResult(finished, { ...legacy, winner: "south" })).toBe(false);
});

test("将棋の規則版、出来事、大きすぎる棋譜と四人将棋のレート戦の設定を区別する", async () => {
  const { work, bots, source } = await prepare();
  const input = rows(source, "matches");
  const chunks = rows(source, "match_event_chunks");
  const row = input.find(({ id }) => id === "synthetic-shogi-resigned")!;
  const record = JSON.parse(String(row.record_json));
  const validActions = chunks
    .filter(({ match_id }) => match_id === row.id)
    .flatMap(({ events_json }) => JSON.parse(String(events_json)) as Row[]);
  for (const [key, rulesVersion, actions] of [
    ["version", 2, []],
    ["event", 1, [{ type: "action", side: "south" }]],
    [
      "large",
      1,
      [
        ...Array.from({ length: 35_000 }, () => ({
          type: "drawProposal",
          side: "south",
          proposed: false,
        })),
        ...validActions,
      ],
    ],
  ] as const) {
    const id = "synthetic-invalid-" + key;
    input.push({
      ...row,
      id,
      record_json: JSON.stringify({
        ...record,
        id,
        rating: undefined,
        replay: { ...record.replay, rulesVersion, eventCount: actions.length },
      }),
    });
    for (let i = 0; i < actions.length; i += 256) {
      const part = actions.slice(i, i + 256);
      chunks.push({
        match_id: id,
        chunk_index: i / 256,
        start_index: i,
        event_count: part.length,
        events_json: JSON.stringify(part),
      });
    }
  }
  const four = input.find(({ id }) => id === "synthetic-four-shogi-no-humans")!;
  const badSettings = JSON.parse(String(four.record_json));
  badSettings.settings.threePlayerAttackProhibited = false;
  four.record_json = JSON.stringify(badSettings);
  writeRows(source, "matches.jsonl", input);
  writeRows(source, "match_event_chunks.jsonl", chunks);
  await convertMatches(work, bots, false);
  expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
    byGame: {
      shogi: {
        unknown_shape: 3,
        details: { unknown_shape: { replay_format: 1, event: 1, too_large: 1 } },
      },
      "four-shogi": { unknown_shape: 1, details: { unknown_shape: { rated_settings: 1 } } },
    },
  });
  const reports = join(work, "reports");
  const file = "convert-matches-too-large";
  expect(rows(reports, file)).toEqual([
    {
      id: "synthetic-invalid-large",
      public_id: expect.stringMatching(/^.{10}$/u),
      game: "shogi",
      matchBytes: expect.any(Number),
      eventBytes: expect.any(Number),
    },
  ]);
  expect(rows(reports, file)[0]?.eventBytes).toBeGreaterThan(matchRowLimit);
  writeRows(
    source,
    "matches.jsonl",
    input.filter(({ id }) => id !== "synthetic-invalid-large"),
  );
  await convertMatches(work, bots, true);
  expect(lstatSync(join(reports, file + ".jsonl"), { throwIfNoEntry: false })).toBeUndefined();
});

test.each([300_000, matchRowLimit - 100])("棋譜 %i バイトを分けて SQLite に入れる", (bytes) => {
  const db = emptyDatabase();
  const id = "synthetic-'棋譜";
  const encoder = new TextEncoder();
  const event = { type: "drawProposal", side: "南𠮷'", proposed: true };
  const eventBytes = encoder.encode(JSON.stringify(event)).length + 1;
  const events = JSON.stringify(
    Array.from({ length: Math.floor((bytes - 1) / eventBytes) }, () => event),
  );
  expect(encoder.encode(events).length).toBeGreaterThan(bytes - eventBytes - 1);
  const location = { file: "match_events.jsonl", line: 1 };
  db.exec("CREATE TABLE match_events (match_id TEXT PRIMARY KEY, events TEXT NOT NULL)");
  for (const sql of matchEventStatements(id, events, location)) {
    expect(encoder.encode(sql).length).toBeLessThanOrEqual(90_000);
    db.exec(sql);
  }
  expect(db.prepare("SELECT events FROM match_events WHERE match_id = ?").get(id)?.events).toBe(
    events,
  );
  expect(() => matchEventStatements(id, "[\n]", location)).toThrow(
    "SQL の文字列に NUL や改行がないこと",
  );
});
