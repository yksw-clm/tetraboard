import { expect, test } from "vitest";
import { parseTournamentSettings, tournamentWeek, weeklyTournamentsBetween } from "../src/index.ts";

test.each([
  ["2026-12-25T14:59:59.999Z", -1], // 日本時間の金曜
  ["2026-12-25T15:00:00Z", 0], // 日本時間の土曜
  ["2026-12-26T23:00:00Z", 0], // 日本時間の日曜
  ["2026-12-31T23:00:00Z", 0], // 元日も前の土曜の週
  ["2027-01-01T15:00:00Z", 1],
  ["2027-12-25T11:00:00Z", 52],
  ["2028-01-01T11:00:00Z", 53],
  ["2028-01-08T11:00:00Z", 54],
])("日本時間の週を数える（%s）", (iso, week) => {
  expect(tournamentWeek(Date.parse(iso))).toBe(week);
});

const startsAt = (date: string) => Date.parse(`${date}T11:00:00Z`);

test.each([
  [
    "2026-12-26",
    "2027-01-10",
    ["2026-12-26", "2026-12-27", "2027-01-02", "2027-01-03", "2027-01-09", "2027-01-10"],
  ],
  [
    "2027-12-25",
    "2028-01-09",
    ["2027-12-25", "2027-12-26", "2028-01-01", "2028-01-02", "2028-01-08", "2028-01-09"],
  ],
] as const)("年末年始の両端を含め、週ごとの時計を写す（%s から %s）", (first, last, dates) => {
  const from = startsAt(first);
  const until = startsAt(last);
  const tournaments = weeklyTournamentsBetween(from, until);
  expect(tournaments.map((tournament) => tournament.startsAt)).toEqual(dates.map(startsAt));
  expect(tournaments.map((tournament) => tournament.endsAt)).toEqual(
    dates.map((date) => Date.parse(`${date}T13:00:00Z`)),
  );
  expect(tournaments.map((tournament) => tournament.gameId)).toEqual([
    "four-shogi",
    "four-reversi",
    "four-shogi",
    "four-reversi",
    "four-shogi",
    "four-reversi",
  ]);
  expect(tournaments.map((tournament) => tournament.settings.timeControl)).toEqual([
    { mainMs: 0, byoyomiMs: 30_000 },
    { mainMs: 300_000, byoyomiMs: 30_000 },
    { mainMs: 300_000, byoyomiMs: 0 },
    { mainMs: 180_000, byoyomiMs: 15_000 },
    { mainMs: 300_000, byoyomiMs: 30_000 },
    { mainMs: 0, byoyomiMs: 30_000 },
  ]);
  expect(weeklyTournamentsBetween(from + 1, until - 1)).toEqual(tournaments.slice(1, -1));
});

test("基準より前でも時計が循環する", () => {
  const tournaments = weeklyTournamentsBetween(
    Date.parse("2026-12-19T11:00:00Z"),
    Date.parse("2026-12-20T11:00:00Z"),
  );
  expect(tournaments.map((tournament) => tournament.settings.timeControl)).toEqual([
    { mainMs: 180_000, byoyomiMs: 15_000 },
    { mainMs: 300_000, byoyomiMs: 0 },
  ]);
});

test("D1 の時計の決まりを読む", () => {
  expect(parseTournamentSettings('{"timeControl":{"mainMs":0,"byoyomiMs":30000}}')).toEqual({
    timeControl: { mainMs: 0, byoyomiMs: 30_000 },
  });
});

test.each(["{", "null", "[]", "{}", '{"timeControl":{"mainMs":0,"byoyomiMs":0}}'])(
  "正しくない設定を断る（%s）",
  (json) => expect(parseTournamentSettings(json)).toBeNull(),
);
