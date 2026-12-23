import { resultText } from "../shared/result-text";
import { fourReversi } from "@tetraboard/four-reversi";
import type { Color, FourReversiOutcomeDetail } from "@tetraboard/four-reversi";
import { expect, test } from "vitest";
import { describeStep, describeResult, orderSeats, isAutomaticEvent } from "./presentation";

test("自分か黒の席を手前にして黒・白・赤・青の順に並べる", () => {
  const colors: Color[] = ["red", "blue", "white", "black"];
  expect(orderSeats(colors, 0)).toEqual([0, 1, 3, 2]);
  expect(orderSeats(colors, 1)).toEqual([1, 3, 2, 0]);
  expect(orderSeats(colors, null)).toEqual([3, 2, 0, 1]);
  expect(orderSeats(null, null)).toEqual([0, 1, 2, 3]);
  expect(orderSeats(null, 2)).toEqual([2, 3, 0, 1]);
});

const ranks = [
  { seat: 0, rank: 1 },
  { seat: 1, rank: 4 },
  { seat: 2, rank: 2 },
  { seat: 3, rank: 3 },
];
const detail: FourReversiOutcomeDetail = {
  mode: "singles",
  reason: "board_full",
  stones: [24, null, 20, 15],
  eliminations: [{ seat: 1, reason: "timeout" }],
};

test.each([
  ["board_full", "盤が埋まりました。石の多い順に順位が決まります。"],
  ["all_passed", "全員が置けなくなりました。石の多い順に順位が決まります。"],
  ["last_player", "最後まで残ったゲストさんの勝ちです。"],
] as const)("シングルスの終局理由 %s と石の数を表示する", (reason, message) => {
  const result = describeResult({ placements: ranks, detail: { ...detail, reason } });
  const expected =
    reason === "last_player"
      ? { kind: "win", cause: reason, winner: { seat: 0 } }
      : { kind: "neutral", text: message };
  expect(result.summary).toMatchObject(expected);
  expect(resultText(result.summary, () => "ゲスト", null)).toBe(message);
  expect(result.notes).toEqual(new Map([[1, "時間切れ"]]));
  expect(result.stats).toEqual(
    new Map([
      [0, "24 石"],
      [2, "20 石"],
      [3, "15 石"],
    ]),
  );
  expect(result.teams).toBeUndefined();
  expect(result.draw).toBe(false);
});

test.each([
  ["board_full", "盤が埋まりました。チームの石の合計で勝ち負けが決まります。"],
  ["all_passed", "全員が置けなくなりました。チームの石の合計で勝ち負けが決まります。"],
] as const)("ダブルスの終局理由 %s とチームの合計を表示する", (reason, message) => {
  const result = describeResult({
    detail: { ...detail, mode: "doubles", reason },
    placements: ranks.map(({ seat }) => ({ seat, team: seat % 2, rank: (seat % 2) + 1 })),
  });
  expect(result.summary).toEqual({ kind: "neutral", text: message });
  expect(result.stats?.get(0)).toBe("24 石");
  expect(result.teams).toEqual(
    new Map([
      [0, { label: "黒・赤", stat: "44 石" }],
      [1, { label: "白・青", stat: "15 石" }],
    ]),
  );
  expect(result.draw).toBe(false);
});

test("ダブルスでチームが脱落したときは石の数を表示しない", () => {
  const result = describeResult({
    detail: {
      mode: "doubles",
      reason: "team_eliminated",
      stones: [24, null, 20, null],
      eliminations: [
        { seat: 1, reason: "timeout" },
        { seat: 3, reason: "resigned" },
      ],
    } satisfies FourReversiOutcomeDetail,
    placements: ranks.map(({ seat }) => ({ seat, team: seat % 2, rank: (seat % 2) + 1 })),
  });
  expect(result.summary).toMatchObject({
    kind: "loss",
    cause: "timeout",
    loser: 1,
    winner: { team: "黒・赤", seats: [0, 2] },
  });
  expect(result.stats).toBeUndefined();
  expect(result.teams).toEqual(
    new Map([
      [0, { label: "黒・赤" }],
      [1, { label: "白・青" }],
    ]),
  );
  expect(result.notes).toEqual(
    new Map([
      [1, "時間切れ"],
      [3, "投了"],
    ]),
  );
});

test("全員が同じ順位なら引分とする", () => {
  const result = describeResult({
    detail: { ...detail, stones: [16, 16, 16, 16], eliminations: [] },
    placements: ranks.map(({ seat }) => ({ seat, rank: 1 })),
  });
  expect(result.draw).toBe(true);
});

test("規則が自動で追加する出来事を判定する", () => {
  const types = ["started", "placed", "passed", "forfeited"];
  expect(types.filter((type) => isAutomaticEvent({ type }))).toEqual(["passed"]);
});

test("着手と退室を色で表し、自動の出来事を添える", () => {
  const initial = fourReversi.initialState(fourReversi.defaultSettings, 4);
  const state = fourReversi.apply(initial, {
    type: "started",
    at: 0,
    colors: ["blue", "black", "red", "white"],
  });
  const before = fourReversi.view(state, { kind: "spectator" });
  expect(
    describeStep({
      before,
      events: [
        { type: "placed", seat: 1, x: 3, y: 2, at: 1 },
        { type: "passed", seat: 2, at: 1 },
        { type: "passed", seat: 0, at: 1 },
      ],
    }),
  ).toMatchObject({ mark: "黒", text: "D3", move: true, note: "赤パス・青パス" });
  expect(
    describeStep({
      before,
      events: [
        { type: "forfeited", seat: 1, reason: "left", at: 2 },
        { type: "passed", seat: 2, at: 2 },
      ],
    }),
  ).toMatchObject({ mark: "黒", text: "退室", move: false, note: "赤パス" });
});
