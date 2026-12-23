import { expect, test } from "vitest";
import { notificationText, notificationTime } from "./text.ts";

const base = { id: "n", createdAt: 0, unread: true };

test("通知の種類に合わせて文、補足、行き先を作る", () => {
  expect(
    notificationText({
      ...base,
      kind: "announcement",
      announcementId: "news",
      title: "お知らせの題",
    }),
  ).toEqual({ text: "お知らせの題", href: "/updates/news" });
  expect(
    notificationText({
      ...base,
      kind: "tournament",
      number: 52,
      gameId: "four-shogi",
      rank: 3,
      tied: false,
      units: 216,
      games: 6,
      entrants: 41,
    }),
  ).toEqual({
    text: "第 52 回 四人将棋大会 3 位（18 点）",
    sub: "参加 41 人・6 局",
    href: "/tournaments/52",
  });
  expect(
    notificationText({
      ...base,
      kind: "tournament",
      number: 52,
      gameId: "four-shogi",
      rank: 1,
      tied: true,
      units: 216,
      games: 6,
      entrants: 41,
    }).text,
  ).toContain("優勝（同率）（18 点）");

  const reply = {
    ...base,
    kind: "reply",
    topicId: 4,
    firstSeq: 7,
    title: "題",
    author: "花子",
  } as const;
  expect(notificationText({ ...reply, authors: 1, count: 1 }).text).toBe(
    "花子さんが『題』に返信しました",
  );
  expect(notificationText({ ...reply, authors: 1, count: 3 }).text).toBe(
    "花子さんが『題』に 3 件返信しました",
  );
  expect(notificationText({ ...reply, authors: 3, count: 5 })).toEqual({
    text: "花子さんほか 2 人が『題』に返信しました",
    sub: "新しい返信 5 件",
    href: "/board/4#post-7",
  });
});

test("日時は日本時間で今日と昨日を分ける", () => {
  const now = Date.parse("2026-12-23T11:00:00+09:00");
  expect(notificationTime(now - 180_000, now)).toBe("3分前");
  expect(notificationTime(now - 7_200_000, now)).toBe("2時間前");
  expect(notificationTime(Date.parse("2026-12-22T23:59:59+09:00"), now)).toBe("昨日");
  expect(notificationTime(Date.parse("2026-12-19T23:59:59+09:00"), now)).toBe("12/19");
});
