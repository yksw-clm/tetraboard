import type { RatedRoomInfo } from "@tetraboard/realtime-api";
import { expect, test } from "vitest";
import { ratedSeatResult, resultStanding, signedDelta } from "./rated-result";

const rated: RatedRoomInfo = {
  startDeadline: null,
  aborted: false,
  saved: false,
  seats: [
    { rating: 1500, games: 5 },
    { rating: 1510, games: 4 },
    { rating: 1500, games: 2 },
    { rating: 1500, games: null },
  ],
  result: {
    excluded: false,
    changes: [
      { rating: 1510, games: 6 },
      { rating: 1503, games: 5 },
      { rating: 1497, games: 3 },
      null,
    ],
  },
};

test("公開レートの差を出し、CPU と除外局には増減がない", () => {
  expect(ratedSeatResult(rated, 0)).toEqual({
    before: 1500,
    after: 1510,
    delta: 10,
    games: 6,
    placement: false,
    remaining: 0,
  });
  expect([10, -7, 0].map(signedDelta)).toEqual(["+10", "−7", "±0"]);
  expect(ratedSeatResult(rated, 3)).toBeNull();
  expect(ratedSeatResult({ ...rated, result: { excluded: true } }, 0)).toBeNull();
});

test("認定 5 局目は新しい順位だけを出し、それより前は順位を出さない", () => {
  const fifth = ratedSeatResult(rated, 1)!;
  const third = ratedSeatResult(rated, 2)!;
  expect(fifth).toMatchObject({ placement: true, games: 5, remaining: 0 });
  expect(third).toMatchObject({ placement: true, games: 3, remaining: 2 });
  const standing = { saved: true, rank: 12, beforeRank: null } as const;
  expect(resultStanding(fifth, standing)).toEqual({ before: null, after: 12 });
  expect(resultStanding(third, standing)).toBeNull();
});

test("保存され、ランキングに載るときだけ順位を出す", () => {
  const result = ratedSeatResult(rated, 0)!;
  const standing = { saved: true, rank: 12, beforeRank: 15 } as const;
  expect(resultStanding(result, { saved: false })).toBeNull();
  expect(resultStanding(result, { ...standing, rank: null, beforeRank: null })).toBeNull();
  expect(resultStanding(result, standing)).toEqual({ before: 15, after: 12 });
});
