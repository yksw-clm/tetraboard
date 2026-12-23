import { expect, test } from "vitest";
import { arrivalTitle, countArrivals, noticeText, roomNotice } from "./arrivals.ts";

test("タブの名前に新しく座った人の数を出す", () => {
  expect(arrivalTitle(1)).toBe("(1) 参加者が来ました");
  expect(arrivalTitle(2)).toBe("(2) 参加者が来ました");
});

test("席の移動、退席、空席や CPU を除き、新しい人を一度だけ数える", () => {
  const baseline = ["host", "left", null, null, null];
  expect(countArrivals(baseline, [null, "host", "new", "new", "another"])).toBe(2);
  expect(countArrivals(baseline, [null, null, "host", null, null])).toBe(0);
});

test("開始、満席、到着の順に優先する", () => {
  const full = { arrivals: 1, filled: 4, seats: 4, status: "waiting", startedWhileHidden: false };
  expect(roomNotice({ ...full, status: "playing", startedWhileHidden: true })).toEqual({
    kind: "started",
  });
  expect(roomNotice(full)).toEqual({ kind: "full", seats: 4 });
  expect(roomNotice({ ...full, filled: 2 })).toEqual({ kind: "arrival", filled: 2, seats: 4 });
  expect(roomNotice({ ...full, arrivals: 0 })).toBeUndefined();
  expect(roomNotice({ ...full, status: "playing" })).toBeUndefined();
});

test("到着、満席、開始の通知文を作る", () => {
  const names = { gameName: "四人将棋", roomName: "ルーム" };
  expect(noticeText({ kind: "arrival", filled: 2, seats: 4 }, names)).toEqual({
    title: "ルームに人が来ました（2/4人）",
    body: "四人将棋「ルーム」",
  });
  expect(noticeText({ kind: "full", seats: 4 }, names)).toEqual({
    title: "4人そろいました",
    body: "準備完了を押すと始まります。",
  });
  expect(noticeText({ kind: "started" }, names)).toEqual({
    title: "対局が始まりました",
    body: "四人将棋「ルーム」。持ち時間が減っています。",
  });
});
