import { avatarKind, coverKind } from "#lib/images/kinds.ts";
import { expect, test } from "vitest";
import { checkImage, checkImageFormat } from "#lib/images/check.ts";
import { coverJpeg, jpeg, png, vp8, vp8l, vp8x, webp, webpChunk } from "./test-image";

test.each([webp(vp8()), webp(vp8l()), webp(vp8x(), webpChunk("ALPH", Uint8Array.of(0)), vp8())])(
  "WebP の静止画のヘッダーを通す (%#)",
  (image) => {
    expect(checkImage(image, avatarKind)).toEqual({ format: "webp" });
  },
);

test("インターレースのない PNG のヘッダーを通す", () => {
  expect(checkImage(png(), avatarKind)).toEqual({ format: "png" });
});

test.each(["EXIF", "XMP ", "ICCP", "ANIM", "ANMF"])("WebP の %s チャンクを断る", (kind) => {
  expect(checkImage(webp(vp8(), webpChunk(kind)), avatarKind)).toBeNull();
});

test.each([0x20, 0x08, 0x04, 0x02])("VP8X の印 %s を断る", (flag) => {
  expect(checkImage(webp(vp8x(flag), vp8()), avatarKind)).toBeNull();
});

test.each(["eXIf", "tEXt", "iCCP", "acTL"])("PNG の %s チャンクを断る", (kind) => {
  expect(checkImage(png({ extra: [kind] }), avatarKind)).toBeNull();
});

test("指定と違う寸法、インターレース、画像チャンクの過不足を断る", () => {
  for (const image of [
    webp(vp8(255)),
    webp(vp8l(256, 255)),
    webp(vp8x(0, 255), vp8()),
    webp(vp8x(0)),
    webp(vp8(), vp8l()),
    png({ width: 255 }),
    png({ interlace: 1 }),
  ]) {
    expect(checkImage(image, avatarKind)).toBeNull();
  }
  expect(
    checkImage(webp(vp8l(12, 34)), {
      size: { width: 12, height: 34 },
      formats: avatarKind.formats,
    }),
  ).toEqual({ format: "webp" });
});

test("末尾や長さが壊れた画像と、別の形式を断る", () => {
  const pngBytes = png();
  const webpBytes = webp(vp8());
  for (const image of [
    pngBytes.subarray(0, -1),
    Uint8Array.of(...pngBytes, 0),
    webpBytes.subarray(0, -1),
    webp(vp8l().subarray(0, -1)),
    new TextEncoder().encode('<svg width="256" height="256"/>'),
    new TextEncoder().encode("GIF89a000000"),
  ]) {
    expect(checkImage(image, avatarKind)).toBeNull();
  }
});

test("JPEG のベースラインとプログレッシブをカバーで通す", () => {
  for (const image of [coverJpeg(), coverJpeg({ progressive: true })]) {
    expect(checkImage(image, coverKind)).toEqual({ format: "jpeg" });
    expect(checkImage(image, avatarKind)).toBeNull();
  }
});

test("256×256 の JPEG をアイコンで通す", () => {
  expect(checkImage(jpeg(), avatarKind)).toEqual({ format: "jpeg" });
});

test("アイコンで Exif、コメント、寸法違い、12 bit の JPEG を断る", () => {
  const wrongSize = jpeg({ width: 255 });
  for (const image of [
    jpeg({ exif: true }),
    jpeg({ comment: true }),
    wrongSize,
    jpeg({ precision: 12 }),
  ]) {
    expect(checkImage(image, avatarKind)).toBeNull();
  }
  expect(checkImageFormat(wrongSize)).toEqual({ format: "jpeg" });
});

test("JPEG の Exif、寸法違い、切断、重複した SOF、本文を超える長さを断る", () => {
  const badLength = coverJpeg();
  badLength[4] = 0xff;
  for (const image of [
    coverJpeg({ exif: true }),
    coverJpeg({ width: 256 }),
    coverJpeg().subarray(0, -1),
    coverJpeg({ duplicateFrame: true }),
    badLength,
  ]) {
    expect(checkImage(image, coverKind)).toBeNull();
  }
});
