import { expect, test } from "vitest";
import {
  RESULT_WAIT_MS,
  closingLabel,
  entryPhase,
  nextBoundary,
  pickEntry,
  runningLabel,
  upcomingLabels,
  type EntryTournament,
} from "./entry.ts";

const jst = (text: string) => Date.parse(`${text}+09:00`);
const shogi: EntryTournament = {
  number: 87,
  gameId: "four-shogi",
  title: "第87回 四人将棋大会",
  startsAt: jst("2026-12-26T20:00"),
  endsAt: jst("2026-12-26T22:00"),
  lastStartAt: jst("2026-12-26T21:55"),
  clock: "秒読み30秒",
};
const reversi: EntryTournament = {
  ...shogi,
  number: 88,
  gameId: "four-reversi",
  title: "第88回 四人リバーシ大会",
  startsAt: jst("2026-12-27T20:00"),
  endsAt: jst("2026-12-27T22:00"),
  lastStartAt: jst("2026-12-27T21:55"),
};

test("始まり、最後の開始、終わりから 8 時間を境に、開催前・開催中・結果待ちに分ける", () => {
  expect(entryPhase(shogi, shogi.startsAt - 1)).toBe("upcoming");
  expect(entryPhase(shogi, shogi.startsAt)).toBe("running");
  expect(entryPhase(shogi, shogi.lastStartAt - 1)).toBe("running");
  expect(entryPhase(shogi, shogi.lastStartAt)).toBe("closing");
  expect(entryPhase(shogi, shogi.endsAt + RESULT_WAIT_MS - 1)).toBe("closing");
  expect(entryPhase(shogi, shogi.endsAt + RESULT_WAIT_MS)).toBeNull();
});

test("開催中を先に、次に結果待ち、なければいちばん早い開催前の回を出す", () => {
  expect(pickEntry([shogi, reversi], jst("2026-12-24T12:00"))).toEqual({
    event: shogi,
    phase: "upcoming",
  });
  expect(pickEntry([shogi, reversi], jst("2026-12-26T23:00"))).toEqual({
    event: shogi,
    phase: "closing",
  });
  const special = {
    ...reversi,
    startsAt: jst("2026-12-26T22:30"),
    lastStartAt: jst("2026-12-26T23:55"),
    endsAt: jst("2026-12-27T00:00"),
  };
  expect(pickEntry([shogi, special], jst("2026-12-26T23:00"))).toEqual({
    event: special,
    phase: "running",
  });
  // 確定して読み直すと、結果待ちの回は候補から外れ、次の回を出す。
  expect(pickEntry([reversi], jst("2026-12-26T23:00"))).toEqual({
    event: reversi,
    phase: "upcoming",
  });
  expect(pickEntry([], 0)).toBeNull();
});

test("次の境目は、今より後の始まり・最後の開始・結果待ちの終わりのうち最も早い時刻", () => {
  expect(nextBoundary([shogi, reversi], jst("2026-12-24T12:00"))).toBe(shogi.startsAt);
  expect(nextBoundary([shogi, reversi], shogi.startsAt)).toBe(shogi.lastStartAt);
  expect(nextBoundary([shogi, reversi], shogi.lastStartAt)).toBe(shogi.endsAt + RESULT_WAIT_MS);
  expect(nextBoundary([shogi], shogi.endsAt + RESULT_WAIT_MS)).toBeNull();
});

test("開催前の文は、今日・あす・それより先で変える", () => {
  expect(upcomingLabels(shogi, jst("2026-12-26T15:00"))).toEqual({
    lead: "今日 20:00から・あと 5時間",
    when: "20:00〜22:00",
    soon: true,
  });
  expect(upcomingLabels(reversi, jst("2026-12-26T23:10"))).toEqual({
    lead: "あす 20:00から・あと 20時間",
    when: "20:00〜22:00",
    soon: true,
  });
  expect(upcomingLabels(shogi, jst("2026-12-24T12:00"))).toEqual({
    lead: "次の大会・あと 2日 8時間",
    when: "12月26日(土) 20:00〜22:00",
    soon: false,
  });
  expect(runningLabel(shogi)).toBe("いま開催中・22:00 まで");
  expect(closingLabel(shogi)).toBe("受付は 21:55 まで・結果待ち");
});
