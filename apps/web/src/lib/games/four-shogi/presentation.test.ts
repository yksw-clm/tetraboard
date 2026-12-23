import { resultText } from "../shared/result-text";
import { assert, expect, test } from "vitest";
import { fourShogi, type Side } from "@tetraboard/four-shogi";
import {
  describeResult,
  describeStep,
  orderSeats,
  pieceAngle,
  rotate,
  unrotate,
  sides,
  isAutomaticEvent,
} from "./presentation";

test("待合せも対局も自分を下にして左・上・右の順に並べ、観戦では南を下にする", () => {
  const assigned = ["west", "south", "east", "north"] as const;
  expect(orderSeats(null, 3)).toEqual([3, 0, 1, 2]);
  expect(orderSeats(assigned, 3)).toEqual([3, 2, 1, 0]);
  expect(orderSeats(assigned, null)).toEqual([1, 0, 3, 2]);
});

test("自陣の王が手前に来て、座標と駒の向きが対応する", () => {
  const kings: Record<Side, { x: number; y: number }> = {
    south: { x: 4, y: 8 },
    west: { x: 0, y: 4 },
    north: { x: 4, y: 0 },
    east: { x: 8, y: 4 },
  };
  for (const viewer of sides) {
    expect(rotate(kings[viewer], viewer)).toEqual({ x: 4, y: 8 });
    expect(pieceAngle(viewer, viewer)).toBe(0);
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 9; x++) {
        expect(unrotate(rotate({ x, y }, viewer), viewer)).toEqual({ x, y });
      }
  }
  expect(sides.map((side) => pieceAngle(side, "south"))).toEqual([0, 90, 180, 270]);
});

test("規則が自動で追加する出来事を判定する", () => {
  const types = ["started", "played", "drawProposal", "forfeited", "legacyEnded"];
  expect(types.filter((type) => isAutomaticEvent({ type }))).toEqual([]);
});

test("旧版の終局理由を結果と手の一覧に表示し、同率 1 位を引き分けにしない", () => {
  const initial = fourShogi.initialState(fourShogi.defaultSettings, 4);
  const state = fourShogi.apply(initial, { type: "started", at: 0, sides });
  const event = { type: "legacyEnded", at: 1, reason: "no_humans" } as const;
  const outcome = fourShogi.outcome(fourShogi.apply(state, event));
  assert(outcome !== null);
  const result = describeResult(outcome, sides);
  const text = "人間のプレイヤーがいなくなったため終局しました。";
  expect(result.summary).toEqual({ kind: "neutral", text });
  expect(resultText(result.summary, () => undefined, null)).toBe(text);
  expect(result.draw).toBe(false);
  expect(
    describeStep({ before: fourShogi.view(state, { kind: "spectator" }), events: [event] }),
  ).toEqual({ mark: "", text, move: false });
});

test("南の着手に自動の脱落を添え、西の引き分け提案を表示する", () => {
  const initial = fourShogi.initialState(fourShogi.defaultSettings, 4);
  const state = fourShogi.apply(initial, { type: "started", at: 0, sides });
  const before = fourShogi.view(state, { kind: "spectator" });
  const action = before.legalActions.find(
    (entry) => entry.type === "move" && before.board[entry.from.y]?.[entry.from.x]?.kind === "pawn",
  );
  assert(action);
  expect(
    describeStep({
      before,
      events: [
        {
          type: "played",
          seat: 0,
          at: 1,
          action,
          eliminated: [
            { seat: 1, reason: "checkmate" },
            { seat: 3, reason: "no_legal_actions" },
          ],
        },
      ],
    }),
  ).toMatchObject({
    mark: "南",
    text: expect.stringMatching(/^[1-9][一二三四五六七八九]歩$/),
    move: true,
    note: "西が詰み・東が合法手なし",
  });
  expect(
    describeStep({
      before,
      events: [{ type: "drawProposal", seat: 1, at: 2, proposed: true }],
    }),
  ).toEqual({ mark: "西", text: "引き分けの提案", move: false });
});

test.each([
  { drawProposals: ["west"] as const, proposed: true, text: "引き分けの提案" },
  { drawProposals: ["south"] as const, proposed: true, text: "引き分けに同意" },
  { drawProposals: ["west", "south"] as const, proposed: false, text: "引き分けの提案の取り消し" },
])("西の引分操作を「$text」と表示する", ({ drawProposals, proposed, text }) => {
  const initial = fourShogi.initialState(fourShogi.defaultSettings, 4);
  const state = fourShogi.apply(initial, { type: "started", at: 0, sides });
  const before = { ...fourShogi.view(state, { kind: "spectator" }), drawProposals };
  expect(
    describeStep({ before, events: [{ type: "drawProposal", seat: 1, at: 2, proposed }] }),
  ).toEqual({ mark: "西", text, move: false });
});

test.each([
  ["no_survivors", "全員が脱落しました。", false],
  ["repetition", "千日手で引き分けです。", true],
  ["agreement", "合意により引き分けです。", true],
  ["simultaneous_mate", "両チームが同時に詰みました。", true],
] as const)("四人将棋の %s は立場に依存しない", (reason, text, draw) => {
  const result = describeResult({ placements: [], detail: { reason, eliminations: [] } }, sides);
  expect(result.summary).toEqual({ kind: "neutral", text });
  expect(result.draw).toBe(draw);
});

test("最後まで残った席を勝者にする", () => {
  const result = describeResult(
    {
      placements: [{ seat: 3, rank: 1 }],
      detail: { reason: "last_player", eliminations: [] },
    },
    sides,
  );
  expect(result.summary).toMatchObject({ kind: "win", cause: "last_player", winner: { seat: 3 } });
});

test.each([
  ["checkmate", 0, "南・北", [1, 2]],
  ["no_legal_actions", 1, "西・東", [0, 3]],
  ["resigned", 0, "南・北", [1, 2]],
] as const)("ダブルスの %s は脱落した席と勝ったチームを表す", (cause, loser, team, seats) => {
  const result = describeResult(
    {
      placements: sides.map((_, seat) => ({
        seat,
        rank: seats.some((winner) => winner === seat) ? 1 : 2,
      })),
      detail: {
        reason: "team_eliminated",
        mode: "doubles",
        eliminations: [{ seat: loser, reason: cause }],
      },
    },
    ["east", "north", "south", "west"],
  );
  expect(result.summary).toMatchObject({ kind: "loss", cause, loser, winner: { team, seats } });
});
