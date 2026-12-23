import { expect, test } from "vitest";
import { parseTournamentForm, tournamentTimeRange } from "./tournament-input.ts";

const now = Date.UTC(2026, 11, 23);
const defaultStart = "2026-12-26T20:00";
const defaultEnd = "2026-12-26T22:00";

function parse(startsAt = defaultStart, endsAt = defaultEnd, at = now) {
  const form = new FormData();
  form.set("gameId", "four-shogi");
  form.set("startsAt", startsAt);
  form.set("endsAt", endsAt);
  form.set("timeControl", "2");
  return parseTournamentForm(form, at);
}

test("日時は日本時間で読み、日をまたぐ回には両方の日付を出す", () => {
  const { input } = parse();
  expect(input).toEqual({
    gameId: "four-shogi",
    startsAt: Date.UTC(2026, 11, 26, 11),
    endsAt: Date.UTC(2026, 11, 26, 13),
    timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
  });
  expect(tournamentTimeRange(input!.startsAt, input!.endsAt)).toBe("12/26（土）20:00〜22:00");
  expect(tournamentTimeRange(Date.UTC(2026, 11, 26, 14), Date.UTC(2026, 11, 26, 16))).toBe(
    "12/26（土）23:00〜12/27（日）01:00",
  );
});

test.each([
  "2026-02-29T20:00",
  "2026-04-31T20:00",
  "2026-12-26T24:00",
  "2026-12-26T20:00:00",
  "2026-12-26T20:00Z",
  "2026-12-26 20:00",
])("実在しない日時や形式が違う日時を断る (%s)", (startsAt) => {
  expect(parse(startsAt)).toMatchObject({
    input: null,
    values: { startsAt },
    errors: { startsAt: "実在する日時を入力してください。" },
  });
});

test("うるう年の 2 月 29 日は使える", () => {
  expect(parse("2028-02-29T20:00", "2028-02-29T22:00", Date.UTC(2028, 1, 28)).input).not.toBeNull();
});

test("開始と終わりの分は 5 の倍数にする", () => {
  expect(parse("2026-12-26T20:01", "2026-12-26T22:04")).toMatchObject({
    input: null,
    errors: {
      startsAt: expect.stringContaining("5 の倍数"),
      endsAt: expect.stringContaining("5 の倍数"),
    },
  });
});

test("開始は今より後で 365 日以内にする", () => {
  const start = Date.UTC(2026, 11, 26, 11);
  const year = 365 * 86_400_000;
  expect(parse(defaultStart, defaultEnd, start - 1).input).not.toBeNull();
  expect(parse(defaultStart, defaultEnd, start).input).toBeNull();
  expect(parse(defaultStart, defaultEnd, start + 1).input).toBeNull();
  expect(parse(defaultStart, defaultEnd, start - year).input).not.toBeNull();
  expect(parse(defaultStart, defaultEnd, start - year - 1).input).toBeNull();
});

test.each([
  ["2026-12-26T19:55", false],
  ["2026-12-26T20:00", false],
  ["2026-12-26T20:25", false],
  ["2026-12-26T20:30", true],
  ["2026-12-27T02:00", true],
  ["2026-12-27T02:05", false],
])("長さは 30 分以上 6 時間以下にする (%s)", (endsAt, valid) => {
  const result = parse(defaultStart, endsAt);
  expect(result.input !== null).toBe(valid);
  expect(Boolean(result.errors.endsAt)).toBe(!valid);
});
