import { expect, test } from "vitest";
import { sameOriginPath, scrubMessage, stackFrames } from "./scrub";

const origin = "https://tetraboard.example";

test("メッセージの値を伏せ、受け口で繰り返しても同じになる", () => {
  const message = scrubMessage(
    "日本語 \"Jane\" \x60chat\x60 'chat text' 'foo' 'abcdefghijklmnopqrstabcdefghijklmnopqrstu' me@example.com 1234 abcdefg1",
    origin,
  );
  expect(message).toBe("<text> \"…\" \x60…\x60 '…' 'foo' '…' <email> <n> <id>");
  expect(scrubMessage(message, origin)).toBe(message);
  expect(scrubMessage("x".repeat(201), origin)).toHaveLength(200);
  // 古い端末で JS を読めないときの手がかり（記号だけの引用）は残す。
  expect(scrubMessage("Unexpected token '?'. Expected ')'", origin)).toBe(
    "Unexpected token '?'. Expected ')'",
  );
});

test("URL は同じ origin のパスだけを残す", () => {
  expect(sameOriginPath(origin + "/chunk.js?secret#hash", origin)).toBe("/chunk.js");
  expect(sameOriginPath("https://other.example/chunk.js", origin)).toBeNull();
  expect(sameOriginPath("blob:" + origin + "/secret", origin)).toBeNull();
  expect(sameOriginPath("undefined", origin)).toBeNull();
  expect(sameOriginPath("/chunk.js", origin)).toBeNull();
  expect(sameOriginPath("//tetraboard.example/chunk.js", origin)).toBeNull();
  expect(sameOriginPath(origin + ".invalid/chunk.js", origin)).toBeNull();
  expect(scrubMessage(origin + "/chunk.js?secret#hash https://other.example/data", origin)).toBe(
    "/chunk.js <url>",
  );
});

test("ビルド済みのファイル名を残し、それ以外のパスは伏せる", () => {
  const asset = "/_app/immutable/chunks/D1zGj9Z9-1234.js";
  const input =
    "Failed to fetch dynamically imported module: " +
    origin +
    asset +
    "?secret#hash " +
    origin +
    "/rooms/abcd1234ef";
  const expected = "Failed to fetch dynamically imported module: " + asset + " /rooms/<id>";
  expect(scrubMessage(input, origin)).toBe(expected);
  expect(scrubMessage(expected, origin)).toBe(expected);
});

test("各ブラウザのスタックから /_app/ の下の位置を 5 件まで取る", () => {
  const file = origin + "/_app/chunk.js?secret#hash";
  expect(
    stackFrames(
      [
        "TypeError: message",
        "at fn (" + file + ":1:2)",
        "at " + file + ":3:4",
        "function@" + file + ":5:6",
        "@https://other.example/chunk.js:7:8",
        "at https://other.example/chunk.js:7:8",
        "at /chunk.js:7:8",
        // ページの中のスクリプトは、最初に開いたページの URL（ID を含む）がファイル名になるので取らない。
        "at " + origin + "/rooms/abcd1234ef:7:8",
        "@" + origin + "/users/@someone:7:8",
        "function@undefined:7:8",
        "@" + file + ":9:10",
        "@" + file + ":11:12",
        "@" + file + ":13:14",
      ].join("\n"),
      origin,
    ),
  ).toEqual([
    "/_app/chunk.js:1:2",
    "/_app/chunk.js:3:4",
    "/_app/chunk.js:5:6",
    "/_app/chunk.js:9:10",
    "/_app/chunk.js:11:12",
  ]);
});
