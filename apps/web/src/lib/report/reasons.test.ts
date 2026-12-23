import { expect, test } from "vitest";
import { pageReportReasons, parseReportNote, reportReasonLabels, reportReasons } from "./reasons";

test("対象ごとに選べる理由と表示の順番を決める", () => {
  expect(reportReasons.room_name.map((reason) => reportReasonLabels[reason])).toEqual([
    "不適切な名前",
    "個人情報",
    "宣伝・スパム",
    "その他",
  ]);
  expect(reportReasons.account.map((reason) => reportReasonLabels[reason])).toEqual([
    "暴言・嫌がらせ",
    "迷惑行為（放置・妨害）",
    "不適切な名前",
    "不適切なアイコン",
    "不適切なカバー画像",
    "不適切なひとこと",
    "その他",
  ]);
});

test("プレイヤーページの通報はプロフィールに関する理由に絞る", () => {
  expect(pageReportReasons).toEqual([
    "inappropriate_name",
    "inappropriate_avatar",
    "inappropriate_cover",
    "inappropriate_message",
    "other",
  ]);
});

test("詳しい内容の前後の空白と改行をそろえ、空なら null にする", () => {
  expect(parseReportNote(undefined)).toBeNull();
  expect(parseReportNote("")).toBeNull();
  expect(parseReportNote(" \r\n　")).toBeNull();
  expect(parseReportNote("　前\r\n中\r後 \n")).toBe("前\n中\n後");
  expect(parseReportNote(" https://example.com ")).toBe("https://example.com");
});

test("文字列以外と、改行以外の制御文字を断る", () => {
  for (const input of [null, 1, {}, "前\u0000後", "\t前", "前\u0085後"]) {
    expect(parseReportNote(input)).toBeUndefined();
  }
});

test.each(["あ", "👩🏽‍💻"])("見た目の文字数で 200 個まで受け付ける（%s）", (grapheme) => {
  const note = grapheme.repeat(200);
  expect(parseReportNote(` ${note} `)).toBe(note);
  expect(parseReportNote(note + grapheme)).toBeUndefined();
});
