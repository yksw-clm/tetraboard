import { expect, test } from "vitest";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { badgeCountCaps, badgeNoticeEligible, badgeRaises, type BadgeDelta } from "./notice.ts";

const counts: BadgeDelta = { games: 0, wins: 0, knockouts: 0, perfect: 0, tournaments: 0 };

test("対局数は 5、20、100 局で段が上がり、それ以降は出さない", () => {
  for (const [games, tier, next] of [
    [5, 1, 20],
    [20, 2, 100],
    [100, 3, null],
  ] as const) {
    expect(badgeRaises("four-shogi", { ...counts, games }, { ...counts, games: 1 })).toEqual([
      expect.objectContaining({ count: games, tier, next }),
    ]);
  }
  const delta = { ...counts, games: 1 };
  expect(badgeCountCaps("four-shogi", delta)).toEqual({ games: 101 });
  expect(badgeRaises("four-shogi", { ...counts, games: 101 }, delta)).toEqual([]);
});

test("撃破が複数増えたときは、またいだ目標の段を一度だけ出す", () => {
  const delta = { ...counts, knockouts: 3 };
  expect(badgeCountCaps("four-shogi", delta)).toEqual({ knockouts: 53 });
  for (const [knockouts, tier] of [
    [5, 1],
    [16, 2],
  ] as const) {
    expect(badgeRaises("four-shogi", { ...counts, knockouts }, delta)).toEqual([
      expect.objectContaining({ count: knockouts, tier }),
    ]);
  }
  expect(badgeRaises("four-shogi", { ...counts, knockouts: 53 }, delta)).toEqual([]);
});

test("大会参加は四人将棋と四人リバーシだけで、1・5・20 回で上がる", () => {
  const delta = { ...counts, tournaments: 1 };
  expect(badgeCountCaps("four-reversi", delta)).toEqual({ tournaments: 21 });
  expect(badgeCountCaps("reversi", delta)).toEqual({});
  expect(badgeRaises("four-shogi", { ...counts, tournaments: 5 }, delta)).toEqual([
    expect.objectContaining({ count: 5, tier: 2 }),
  ]);
  expect(badgeRaises("four-shogi", { ...counts, tournaments: 6 }, delta)).toEqual([]);
});

test("4 人のゲームの優勝と 2 人のゲームの勝利で目標が違う", () => {
  const delta = { ...counts, wins: 1 };
  expect(badgeCountCaps("reversi", delta)).toEqual({ wins: 101 });
  expect(badgeCountCaps("four-reversi", delta)).toEqual({ wins: 51 });
  expect(badgeRaises("reversi", { ...counts, wins: 3 }, delta)).toEqual([]);
  expect(badgeRaises("four-reversi", { ...counts, wins: 3 }, delta)).toEqual([
    expect.objectContaining({ tier: 1 }),
  ]);
});

const snapshot: RoomSnapshot = {
  name: "ルーム",
  gameId: "reversi",
  settings: null,
  hostId: null,
  rated: null,
  tournament: null,
  seatCount: 2,
  seats: [{ kind: "human", playerId: "self" }, null],
  status: "finished",
  readySeats: [],
  startsAt: null,
  leftSeats: [],
  lastMatch: null,
  disconnectedSeats: [],
  yourSeat: 0,
  pendingSeats: [],
  game: null,
  version: "v",
  outcome: {
    detail: null,
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 2 },
    ],
  },
};

test("本人のシングルスの終局で、対人戦・レート戦・大会なら読む", () => {
  const seats = [snapshot.seats[0]!, { kind: "cpu", level: 1 } as const];
  expect(badgeNoticeEligible(snapshot)).toBe(true);
  expect(badgeNoticeEligible({ ...snapshot, yourSeat: null })).toBe(false);
  expect(badgeNoticeEligible({ ...snapshot, outcome: null })).toBe(false);
  expect(
    badgeNoticeEligible({
      ...snapshot,
      outcome: {
        detail: null,
        placements: [{ seat: 0, rank: 1, team: 0 }],
      },
    }),
  ).toBe(false);
  expect(badgeNoticeEligible({ ...snapshot, seats })).toBe(false);
  expect(
    badgeNoticeEligible({
      ...snapshot,
      seats,
      rated: {
        startDeadline: null,
        aborted: false,
        saved: true,
        seats: [],
        result: null,
      },
    }),
  ).toBe(true);
  expect(
    badgeNoticeEligible({
      ...snapshot,
      seats,
      tournament: {
        tournamentId: "winter",
        endsAt: 0,
        startDeadline: null,
        aborted: false,
        saved: true,
        youReplaced: false,
      },
    }),
  ).toBe(true);
});
