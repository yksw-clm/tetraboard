import { expect, test } from "vitest";
import {
  graphemeLength,
  GRAPHEME_MAX_MARKS,
  GRAPHEME_MAX_UNITS,
  parseMultilineText,
  parsePlainText,
  textSkeleton,
} from "../src/index.ts";

test("複数行は改行をそろえて書記素に数える", () => {
  expect(parseMultilineText("  👩‍💻\r\n\r\r次  ", 4)).toBe("👩‍💻\n\n次");
  expect(parseMultilineText("👩‍💻\n\n次", 3)).toBeNull();
  expect(parseMultilineText("https://example.com", 100)).toBe("https://example.com");
});

test.each(["\ta", "a\u2028", "a\u2029", "\uFEFFa", "a\n\u200B", "a\n\uD800", "\r\n "])(
  "複数行でも制御文字などと空の文を断る（%s）",
  (input) => expect(parseMultilineText(input, 100)).toBeNull(),
);

test.each([
  "すずめ",
  "Abc123",
  "한글",
  "한글".normalize("NFD"),
  "العربية",
  "می\u200Cروم",
  "क्ष्म्य",
  "a\u0302\u0301",
  "😀",
  "👨‍👩‍👧‍👦",
  "👩🏽‍❤️‍💋‍👨🏿",
  "🇯🇵",
  "🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}",
  "1️⃣",
  "❤️",
  "葛\u{E0100}",
  "ශ්\u200Dරී",
  "ක්\u200Dය",
  "पर्\u200Dया",
  "র\u200D্যাব",
  "क्\u200Dष",
  "ന്\u200D",
  "क्\u200Cष",
  "എന്\u200C",
  "می\u200C",
])("使える文字を入力どおりに返す（%s）", (name) => {
  expect(parsePlainText(`　${name} `, 10)).toBe(name);
});

test("書記素の数と大きさは上限まで通す", () => {
  const emoji = "👩🏽‍❤️‍💋‍👨🏿";
  expect(graphemeLength(` ${emoji.repeat(10)}　`)).toBe(10);
  expect(parsePlainText(emoji.repeat(10), 10)).toBe(emoji.repeat(10));
  expect(parsePlainText(emoji.repeat(11), 10)).toBeNull();

  const withMarks = "a" + "\u0301".repeat(GRAPHEME_MAX_MARKS) + "\uFE0F";
  expect(parsePlainText(withMarks, 1)).toBe(withMarks);
  expect(parsePlainText(withMarks + "\u0301", 1)).toBeNull();

  const longEmoji = "😀‍".repeat(7) + "😀\uFE0F";
  expect(longEmoji.length).toBe(GRAPHEME_MAX_UNITS);
  expect(parsePlainText(longEmoji, 1)).toBe(longEmoji);
  expect(parsePlainText(longEmoji + "\uFE0F", 1)).toBeNull();
});

test("空の入力、使えない文字、URL を断る", () => {
  for (const input of [
    null,
    42,
    "",
    "　",
    "あ\u200Bい",
    "あ\u2060い",
    "\uFEFFあ",
    "あ\u00ADい",
    "あ\u202Eい",
    "あ\u200Eい",
    "\u3164",
    "\uFFA0",
    "\u115F",
    "\u1160",
    "あ\u034F",
    "ゲスト\u200Dabcd",
    "\uFE0Fあ",
    "a\u200Db",
    "ශ\u200Dර",
    "\u200Cمی",
    "😀\u{E0067}",
    "\uD800",
    "\uDC00",
    "\n名前",
    "名前\r",
    "\t名前",
    "a\u0000b",
    "a\u0085b",
    "名前\u2028",
    "名前\u2029",
    "http://a",
    "ｗｗｗ．例",
    "example.jp",
    "ex\u200Bample.jp",
    "ex\uFE0Fample.jp",
  ]) {
    expect(parsePlainText(input, 100)).toBeNull();
  }
});

test("判定用の文字列は NFKC にそろえ、見えない文字と前後の空白を除く", () => {
  expect(textSkeleton("　Ａｂ１２\u200B\u200D㍻葛\u{E0100}　")).toBe("Ab12平成葛");
});
