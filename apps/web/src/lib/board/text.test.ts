import { expect, test } from "vitest";
import { hasDisallowedUrl, parseBoardBody, parseBoardTitle } from "./text";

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
