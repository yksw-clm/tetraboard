import { join } from "node:path";
import { expect, test } from "vitest";
import {
  fourReversi,
  teamForColor,
  type FourReversiEvent,
  type FourReversiSettings,
} from "../../../packages/four-reversi/src/index.ts";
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
import { snapshot, workspace } from "./work.ts";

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

test("分類、棋譜、席とアカウントを変換し、同じファイルを作り直す", async () => {
  const { work, bots, source, output } = await prepare();
  await convertMatches(work, bots, false);
  const report = readObject(join(work, "reports"), "convert-matches.json");
  expect(report).toMatchObject({
    byGame: {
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
    maxMatchesPerAccount: 11,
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
    if (i !== 2) record.settings.game = row.game = "gomoku";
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
      gomoku: { unsupported_game: 1, unknown_shape: 1, details: { unknown_shape: { chunks: 1 } } },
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
  const { work, bots, source } = await prepare();
  const [merge] = rows(join(work, "convert"), "account_merges");
  const inputs = rows(source, "matches");
  const row = inputs[5]!;
  const record = JSON.parse(String(row.record_json));
  record.participants[1].id = merge?.target_account_id;
  row.record_json = JSON.stringify(record);
  writeRows(source, "matches.jsonl", inputs);
  await expect(convertMatches(work, bots, false)).rejects.toThrow("参加者 ID が重ならないこと");
  expect(readObject(join(work, "reports"), "convert-matches-stopped.json")).toEqual({
    id: matchId(5),
    public_id: expect.any(String),
    reason: "duplicate_participant_id",
  });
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
        "four-reversi": { moved: 2, unknown_shape: 1, details: { unknown_shape: { settings: 1 } } },
      },
    });
  },
);

test("レートの変化との食い違いを移す局ごとに数える", async () => {
  const { work, bots, source } = await prepare();
  for (const [table, fallback, excluded] of [
    ["elo_rating_changes", matchId(1), matchId(2)],
    ["skill_rating_changes", fourId("rated"), fourId("old-passes")],
  ] as const) {
    const changes = rows(source, table);
    writeRows(source, table + ".jsonl", [
      ...changes.map((row) => ({ ...row, match_id: fallback })),
      { ...changes[0], match_id: excluded },
    ]);
  }
  await convertMatches(work, bots, false);
  const ratingMismatch = { ratedWithoutChanges: 1, changesWithoutRated: 1 };
  expect(readObject(join(work, "reports"), "convert-matches.json")).toMatchObject({
    byGame: { reversi: { ratingMismatch }, "four-reversi": { ratingMismatch } },
  });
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
