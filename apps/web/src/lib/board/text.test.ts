import { expect, test } from "vitest";
import { boardBodyParts, hasDisallowedUrl, parseBoardBody, parseBoardTitle } from "./text";

const origin = "https://preview.example";
test("本文と題の書記素の上限と改行", () => {
  expect(parseBoardTitle("👩‍💻".repeat(40))).not.toBeNull();
  expect(parseBoardTitle("👩‍💻".repeat(41))).toBeNull();
  expect(parseBoardTitle("題\n次")).toBeNull();
  expect(parseBoardBody("👩‍💻".repeat(1000))).not.toBeNull();
  expect(parseBoardBody("👩‍💻".repeat(1001))).toBeNull();
  expect(parseBoardBody("  本文\r\n\r\r次  ")).toBe("本文\n\n次");
});

test.each([
  "（https://tetraboard.net/matches/0000000001?step=0）",
  "https://tetraboard.net/tournaments/12",
  "https://tetraboard.net/rooms/0000000001?invite=abc&watch=1",
  "https://tetraboard.net/rooms/0000000001?watch=1",
  "https://preview.example/board/9",
])("許可する URL（%s）", (url) => {
  expect(hasDisallowedUrl(`本文 ${url} 次`, origin)).toBe(false);
  expect(hasDisallowedUrl(`${url} www.example.org`, origin)).toBe(true);
});

test.each([
  ["", "https://tetraboard.net/board/12", "を見て", origin],
  ["", "https://tetraboard.net/board/12", ".", origin],
  ["", "https://tetraboard.net/board/12", ", 次", origin],
  ["（", "https://tetraboard.net/matches/0000000001?step=3", "）", origin],
  ["", "http://localhost:5173/board/12", "を見て", "http://localhost:5173"],
])("本文の URL の前後を分ける（%s%s%s）", (before, href, after, localOrigin) => {
  const body = before + href + after;
  expect(boardBodyParts(body, localOrigin)).toEqual([
    ...(before ? [{ type: "text", text: before }] : []),
    { type: "link", href, text: href },
    { type: "text", text: after },
  ]);
  expect(hasDisallowedUrl(body, localOrigin)).toBe(false);
});

test("リンクにしない URL は前後の文字とつなげる", () => {
  const body = "前 https://example.com 次";
  expect(boardBodyParts(body, origin)).toEqual([{ type: "text", text: body }]);
});

test.each([
  "https://example.com",
  "example.com",
  "https://tetraboard.net/admin",
  "http://localhost:5173/board/12",
  "https://other.example/board/9",
  "https://tetraboard.net.evil.example/board/9",
  "https://tetraboard.net@evil.example/board/9",
  "https://tetraboard.net/board/9#fragment",
  "https://tetraboard.net/matches/0000000001?step=-1",
  "https://tetraboard.net/rooms/0000000001?invite=abc&other=1",
  "https://tetraboard.net/account",
  "ｈｔｔｐｓ：／／ｔｅｔｒａｂｏａｒｄ．ｎｅｔ／ｂｏａｒｄ／９",
])("断る URL（%s）", (url) => {
  expect(hasDisallowedUrl(url, origin)).toBe(true);
});
