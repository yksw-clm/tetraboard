import { expect, test } from "vitest";
import {
  announcementLength,
  announcementLobbyDate,
  announcementLobbyUntil,
  announcementToday,
  defaultAnnouncementLobbyDate,
  maxAnnouncementLobbyDate,
  parseAnnouncementBody,
  parseAnnouncementDate,
  parseAnnouncementTitle,
} from "./input";

test("タイトルを前後の空白を除いて80書記素まで受け付ける", () => {
  const title = "👩‍🚀é".repeat(40);
  expect(announcementLength(title)).toBe(80);
  expect(parseAnnouncementTitle(" " + title + " ")).toBe(title);
  expect(parseAnnouncementTitle(title + "字")).toBeUndefined();
  for (const bad of ["", "　 ", "見出し\n", "前\r後", "前\u0007後", "前\u2028後"]) {
    expect(parseAnnouncementTitle(bad)).toBeUndefined();
  }
});

test("本文を2000書記素まで受け付け、改行をLFにそろえる", () => {
  const body = "👩‍🚀é".repeat(1000);
  expect(parseAnnouncementBody(" " + body + " ")).toBe(body);
  expect(parseAnnouncementBody(body + "字")).toBeUndefined();
  expect(parseAnnouncementBody("\r\n最初\r\n次\r最後 ")).toBe("最初\n次\n最後");
  for (const bad of ["", " \r\n　", "前\t後", "前\u0085後"]) {
    expect(parseAnnouncementBody(bad)).toBeUndefined();
  }
});

test("実在するYYYY-MM-DDだけを受け付ける", () => {
  expect(parseAnnouncementDate("2024-02-29")).toBe("2024-02-29");
  for (const bad of [
    "2026-02-30",
    "1900-02-29",
    "2026-2-01",
    "2026-13-01",
    "2026-01-01\n",
    "0000-01-01",
  ]) {
    expect(parseAnnouncementDate(bad)).toBeUndefined();
  }
});

test("期限は日本時間の翌日0時に変換し、日付に戻せる", () => {
  const until = announcementLobbyUntil("2026-12-30");
  expect(until).toBe(Date.parse("2026-12-31T00:00:00+09:00"));
  expect(announcementLobbyDate(until)).toBe("2026-12-30");
  expect(announcementToday(until - 1)).toBe("2026-12-30");
  expect(announcementToday(until)).toBe("2026-12-31");
  expect(defaultAnnouncementLobbyDate(until)).toBe("2027-01-07");
  expect(maxAnnouncementLobbyDate(until)).toBe("2027-03-31");
});
