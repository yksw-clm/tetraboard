import { expect, test } from "vitest";
import { announcementBodyParts } from "./body";

const link = (href: string) => ({ type: "link", href, text: href });

test("日本語に続く URL を切り出し、末尾の句読点や閉じかっこを残す", () => {
  expect(
    announcementBodyParts("案内（https://example.net/a）。\nhttps://example.org/abc,"),
  ).toEqual([
    { type: "text", text: "案内（" },
    link("https://example.net/a"),
    { type: "text", text: "）。\n" },
    link("https://example.org/abc"),
    { type: "text", text: "," },
  ]);
});

test("URL の後ろに空白なしで日本語が続いても、日本語はリンクに含めない", () => {
  expect(announcementBodyParts("「https://example.net」をご覧ください")).toEqual([
    { type: "text", text: "「" },
    link("https://example.net"),
    { type: "text", text: "」をご覧ください" },
  ]);
  expect(announcementBodyParts("詳しくはhttps://example.net/eventsをご覧ください。")).toEqual([
    { type: "text", text: "詳しくは" },
    link("https://example.net/events"),
    { type: "text", text: "をご覧ください。" },
  ]);
  // 日本語のパスは、% の形で書けばリンクになる。
  expect(announcementBodyParts("https://example.net/%E5%A4%A7%E4%BC%9A")).toEqual([
    link("https://example.net/%E5%A4%A7%E4%BC%9A"),
  ]);
});

test("開きかっこが URL の中にある閉じかっこは残す", () => {
  expect(announcementBodyParts("(https://ja.wikipedia.org/wiki/X_(Y))")).toEqual([
    { type: "text", text: "(" },
    link("https://ja.wikipedia.org/wiki/X_(Y)"),
    { type: "text", text: ")" },
  ]);
});

test("https 以外の URL と読めない URL は文字のまま出す", () => {
  const text =
    "http://example.net javascript:alert(1) data:text/plain,hello https://[abc] https://";
  expect(announcementBodyParts(text)).toEqual([{ type: "text", text }]);
});
