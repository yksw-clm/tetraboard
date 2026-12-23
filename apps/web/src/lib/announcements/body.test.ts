import { expect, test } from "vitest";
import { announcementBodyParts } from "./body";

test("日本語に続くURLを切り出し、末尾の句読点や閉じかっこを残す", () => {
  expect(
    announcementBodyParts("案内（https://example.net/大会）。\nhttps://example.org/abc,"),
  ).toEqual([
    { type: "text", text: "案内（" },
    { type: "link", href: "https://example.net/大会", text: "https://example.net/大会" },
    { type: "text", text: "）。\n" },
    { type: "link", href: "https://example.org/abc", text: "https://example.org/abc" },
    { type: "text", text: "," },
  ]);
});

test("https以外のURLと読めないURLは文字のまま出す", () => {
  const text =
    "http://example.net javascript:alert(1) data:text/plain,hello https://[abc] https://";
  expect(announcementBodyParts(text)).toEqual([{ type: "text", text }]);
});
