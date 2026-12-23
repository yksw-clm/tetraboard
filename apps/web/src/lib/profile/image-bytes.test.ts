import { avatarKind } from "#lib/images/kinds.ts";
import { expect, test } from "vitest";
import { checkImage } from "#lib/images/check.ts";
import { png, vp8, vp8x, webp, webpChunk } from "#lib/server/images/test-image.ts";
import { avatarMaxBytes, avatarSize } from "./avatars";
import { encodeAvatarPng, encodePalettePng } from "./avatar-png";
import { normalizeImageBytes } from "./image-bytes";

const { width, height } = avatarSize;

async function checkedPngColorType(blob: Blob) {
  expect(blob.size).toBeLessThanOrEqual(avatarMaxBytes);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect(checkImage(bytes, avatarKind)).toEqual({ format: "png" });
  expect(normalizeImageBytes(bytes)).toEqual(bytes);
  return bytes[25];
}

test.each([
  { alpha: 255, colorType: 2 },
  { alpha: 128, colorType: 6 },
])("アルファが $alpha の画像を色の型 $colorType にする", async ({ alpha, colorType }) => {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  data[3] = alpha;
  expect(
    await checkedPngColorType(await encodeAvatarPng({ data, width, height, colorSpace: "srgb" })),
  ).toBe(colorType);
});

test("乱数の画素でも RGBA とパレットの PNG は上限に収まる", async () => {
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 123456789;
  for (let i = 0; i < data.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    data[i] = seed & 0xff;
  }
  const image: ImageData = { data, width, height, colorSpace: "srgb" };
  expect(await checkedPngColorType(await encodeAvatarPng(image))).toBe(6);
  expect(await checkedPngColorType(await encodePalettePng(image))).toBe(3);
});

test("PNG の追加チャンクだけを取り除く", () => {
  const input = png({ extra: ["iCCP", "pHYs", "tEXt"] });
  expect(checkImage(input, avatarKind)).toBeNull();
  const output = normalizeImageBytes(input)!;
  expect(output).toEqual(png());
  expect(checkImage(output, avatarKind)).toEqual({ format: "png" });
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
  expect(checkImage(input, avatarKind)).toBeNull();
  const output = normalizeImageBytes(input)!;
  expect(output).toEqual(webp(vp8x(0x10), alpha, vp8()));
  expect(checkImage(output, avatarKind)).toEqual({ format: "webp" });
});

test("途中で切れたチャンクは整えられない", () => {
  expect(normalizeImageBytes(png().subarray(0, -1))).toBeNull();
  expect(normalizeImageBytes(webp(vp8()).subarray(0, -1))).toBeNull();
});
