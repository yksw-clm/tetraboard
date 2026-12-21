import { fourGomoku } from "@tetraboard/four-gomoku";
import type { FourGomokuOutcomeDetail } from "@tetraboard/four-gomoku";
import { expect, test } from "vitest";
import {
  describeStep,
  cpuOptions,
  describeResult,
  orderSeats,
  isAutomaticEvent,
} from "./presentation";

test("自分を手前にして色の順に並べ、CPU の強さを 3 つ用意する", () => {
  const colors = ["red", "blue", "white", "black"] as const;
  expect(orderSeats(colors, 0)).toEqual([0, 1, 3, 2]);
  expect(orderSeats(colors, null)).toEqual([3, 2, 0, 1]);
  expect(orderSeats(null, null)).toEqual([0, 1, 2, 3]);
  expect(orderSeats(null, 2)).toEqual([2, 3, 0, 1]);
  expect(cpuOptions.map(({ level }) => level)).toEqual([1, 2, 3]);
});

const placements = [
  { seat: 0, rank: 1 },
  { seat: 1, rank: 2 },
  { seat: 2, rank: 3 },
  { seat: 3, rank: 4 },
];
const detail: FourGomokuOutcomeDetail = {
  mode: "singles",
  reason: "last_player",
  seatReasons: ["last_player", "five", "timeout", "left"],
  lines: [],
};

test("最後の 1 人の名前と、五連・脱落の注記を表示する", () => {
  const result = describeResult({ placements, detail });
  expect(result.reason((seat) => (seat === 0 ? "ゲスト" : undefined))).toBe(
    "最後の 1 人になったため、ゲストさんの勝ちです。",
  );
  expect(result.notes.get(1)).toBe("五連");
  expect(result.notes.get(2)).toBe("時間切れ");
  expect(result.notes.has(0)).toBe(false);
});

test("満盤で同順位のシングルスを引き分けにする", () => {
  const result = describeResult({
    placements: placements.map(({ seat }) => ({ seat, rank: 1 })),
    detail: {
      ...detail,
      reason: "board_full",
      seatReasons: ["board_full", "board_full", "board_full", "board_full"],
    },
  });
  expect(result.reason(() => undefined)).toBe("盤が埋まりました。");
  expect(result.draw).toBe(true);
  expect(result.notes.size).toBe(0);
});

test("満盤までに五連が決まっている場合は、残りの席を引き分けと表示する", () => {
  const result = describeResult({
    placements: placements.map(({ seat }) => ({ seat, rank: seat === 0 ? 1 : 2 })),
    detail: {
      ...detail,
      reason: "board_full",
      seatReasons: ["five", "board_full", "board_full", "board_full"],
    },
  });
  expect(result.draw).toBe(false);
  expect([...result.notes.values()]).toEqual(["五連", "引き分け", "引き分け", "引き分け"]);
});

test.each(["five", "team_eliminated", "board_full"] as const)(
  "ダブルスの %s ではチーム名を表示する",
  (reason) => {
    const result = describeResult({
      placements: placements.map(({ seat }) => ({
        seat,
        team: seat % 2,
        rank: reason === "board_full" ? 1 : (seat % 2) + 1,
      })),
      detail: {
        ...detail,
        mode: "doubles",
        reason,
        seatReasons: [null, reason === "team_eliminated" ? "resigned" : null, null, null],
      },
    });
    expect(result.teams).toEqual(
      new Map([
        [0, { label: "黒・赤" }],
        [1, { label: "白・青" }],
      ]),
    );
    expect(result.stats).toBeUndefined();
    expect(result.notes.get(1)).toBe(reason === "team_eliminated" ? "投了" : undefined);
  },
);

test("規則が自動で追加する出来事を判定する", () => {
  const types = ["started", "placed", "forfeited"];
  expect(types.filter((type) => isAutomaticEvent({ type }))).toEqual([]);
});

test("着手と退室を色で表す", () => {
  const initial = fourGomoku.initialState(fourGomoku.defaultSettings, 4);
  const state = fourGomoku.apply(initial, {
    type: "started",
    at: 0,
    colors: ["blue", "black", "red", "white"],
  });
  const before = fourGomoku.view(state, { kind: "spectator" });
  expect(
    describeStep({
      before,
      events: [{ type: "placed", seat: 1, x: 7, y: 7, at: 1 }],
    }),
  ).toMatchObject({ mark: "黒", text: "H8", move: true });
  expect(
    describeStep({
      before,
      events: [{ type: "forfeited", seat: 1, reason: "left", at: 2 }],
    }),
  ).toMatchObject({ mark: "黒", text: "退室", move: false });
});
