import { expect, test } from "vitest";
import { checkImage } from "#lib/images/check.ts";
import { png, vp8, vp8x, webp, webpChunk } from "#lib/server/images/test-image.ts";
import { avatarSize } from "./avatars";
import { normalizeImageBytes } from "./image-bytes";

test("PNG の追加チャンクだけを取り除く", () => {
  const input = png({ extra: ["iCCP", "pHYs", "tEXt"] });
  expect(checkImage(input, avatarSize)).toBeNull();
  const output = normalizeImageBytes(input)!;
  expect(output).toEqual(png());
  expect(checkImage(output, avatarSize)).toEqual({ format: "png" });
});

test("WebP の追加チャンクと印を除いて透過と RIFF の長さを保つ", () => {
  const alpha = webpChunk("ALPH", Uint8Array.of(0));
  const input = webp(
    vp8x(0x3e),
    webpChunk("ICCP", Uint8Array.of(1)),
    alpha,
    vp8(),
    webpChunk("EXIF"),
    webpChunk("XMP "),
    webpChunk("ANIM"),
  );
  expect(checkImage(input, avatarSize)).toBeNull();
  const output = normalizeImageBytes(input)!;
  expect(output).toEqual(webp(vp8x(0x10), alpha, vp8()));
  expect(checkImage(output, avatarSize)).toEqual({ format: "webp" });
});

test("途中で切れたチャンクは整えられない", () => {
  expect(normalizeImageBytes(png().subarray(0, -1))).toBeNull();
  expect(normalizeImageBytes(webp(vp8()).subarray(0, -1))).toBeNull();
});
