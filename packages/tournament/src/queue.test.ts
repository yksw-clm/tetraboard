import { expect, test } from "vitest";
import {
  departureTimes,
  entryClosesAt,
  entryClosesAtFromEnd,
  formTournamentGroups,
  lastDepartureAt,
  nextDepartureAt,
  tournamentCpuMedian,
  type TournamentCandidate,
} from "./queue.ts";

const interval = 300_000;

function candidates(
  count: number,
  values: (seq: number) => Partial<TournamentCandidate> = () => ({}),
) {
  return Array.from({ length: count }, (_, seq): TournamentCandidate => ({
    accountId: String(seq),
    seq,
    mu: 25,
    addressKey: null,
    previousGroup: null,
    previousHadCpu: false,
    ...values(seq),
  }));
}

test("開始の 5 分後から、終了より前に出発する", () => {
  expect(departureTimes(100, 100 + 3 * interval)).toEqual([100 + interval, 100 + 2 * interval]);
  expect(nextDepartureAt(100, 100 + 3 * interval, 100 + interval)).toBe(100 + 2 * interval);
  expect(nextDepartureAt(100, 100 + interval, 100)).toBeNull();
  expect(lastDepartureAt(100, 100 + interval + 1)).toBe(100 + interval);
  expect(lastDepartureAt(100, 100 + interval)).toBeNull();
  expect(entryClosesAt(100, 100 + 3 * interval, "last_departure")).toBe(100 + 2 * interval);
  expect(entryClosesAt(100, 100 + 3 * interval, "end")).toBe(100 + 3 * interval);
});

test("出発の 5 人は 4 人と 1 人にし、直前に CPU と組んだ人を人間の組に入れる", () => {
  const people = candidates(5, (seq) => ({ previousHadCpu: seq === 4 }));
  expect(formTournamentGroups(people, { departure: true }).groups).toEqual([
    { accountIds: ["0", "1", "2", "4"], cpuCount: 0 },
    { accountIds: ["3"], cpuCount: 3 },
  ]);
  expect(formTournamentGroups(people, { departure: false }).groups).toEqual([
    { accountIds: ["0", "1", "2", "3"], cpuCount: 0 },
  ]);
  expect(formTournamentGroups([], { departure: true }).groups).toEqual([]);
});

test("直前の組、接続元、μ の順に比べる", () => {
  const people = candidates(7, (seq) => ({
    previousGroup: seq < 2 ? "previous" : null,
    addressKey: seq === 0 || seq === 2 ? "same" : null,
    mu: seq === 3 ? 40 : 25,
  }));
  expect(formTournamentGroups(people, { departure: false }).groups[0]?.accountIds).toEqual([
    "0",
    "4",
    "5",
    "6",
  ]);
});

test("起点を進めるたびに続く 15 人から選び直す", () => {
  const people = candidates(20, (seq) => ({ mu: seq === 0 || seq === 4 || seq >= 16 ? 40 : 25 }));
  const { groups } = formTournamentGroups(people, { departure: false });
  expect(groups[0]?.accountIds).toEqual(["0", "1", "2", "3"]);
  expect(groups[1]?.accountIds).toEqual(["4", "16", "17", "18"]);
});

test("CPU の基準には人間の μ の中央値を使う", () => {
  expect(tournamentCpuMedian([42, 19, 24])).toBe(24);
  expect(tournamentCpuMedian([42, 18, 24, 20])).toBe(22);
});

test("ルームが持つ終わりの時刻から受け付けを閉じる時刻を求める", () => {
  const endsAt = 3 * interval;
  expect(entryClosesAtFromEnd(endsAt)).toBe(2 * interval);
  expect(entryClosesAtFromEnd(endsAt, "last_departure")).toBe(2 * interval);
  expect(entryClosesAtFromEnd(endsAt, "end")).toBe(endsAt);
});
