import { join } from "node:path";
import { expect, test } from "vitest";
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
    byGame: { reversi: { moved: 8, unknown_shape: 1, cpu_game: 2, replay_mismatch: 1 } },
    recordAccounts: 1,
    retiredSeats: 1,
    maxMatchesPerAccount: 8,
  });
  const matches = rows(output, "matches");
  expect(matches[0]).toMatchObject({ public_id: "tr1dm5jkxc", room_id: null, origin: "legacy" });
  const old = rows(source, "matches");
  const players = rows(output, "match_players");
  const events = rows(output, "match_events");
  const seats = (id: number) => players.filter((row) => row.match_id === matchId(id));
  for (const match of matches) {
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
      gomoku: { unsupported_game: 1, unknown_shape: 1 },
      reversi: { cpu_game: 1, unknown_shape: 1, replay_mismatch: 1 },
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
});

test("アカウントの段の変換が先に要る", async () => {
  const work = workspace();
  await synth(work, false, 42, 10);
  await expect(convertMatches(work, join(work, "bots.txt"), false)).rejects.toThrow(
    "manifest.json",
  );
});
