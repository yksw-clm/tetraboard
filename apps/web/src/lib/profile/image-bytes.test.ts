import { avatarKind, coverKind } from "#lib/images/kinds.ts";
import { expect, test } from "vitest";
import { checkImage } from "#lib/images/check.ts";
import {
  coverJpeg,
  coverWebp,
  jpeg,
  png,
  vp8,
  vp8x,
  webp,
  webpChunk,
} from "#lib/server/images/test-image.ts";
import { avatarMaxBytes, avatarSize } from "./avatars";
import { encodeAvatarPng, encodePalettePng } from "./avatar-png";
import { encodeAvatar, encodeCover, normalizeImageBytes } from "./image-bytes";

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

test("カバー JPEG の付加情報を除き、プログレッシブ走査は残す", () => {
  const inputJpeg = coverJpeg({ exif: true, progressive: true });
  const app0WithThumbnail = Uint8Array.of(
    0xff,
    0xe0,
    0,
    19,
    74,
    70,
    73,
    70,
    0,
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    1,
    1,
    255,
    0,
    0,
  );
  const input = new Uint8Array([
    ...inputJpeg.subarray(0, 2),
    ...app0WithThumbnail,
    ...inputJpeg.subarray(2),
  ]);
  expect(checkImage(input, coverKind)).toBeNull();
  const output = normalizeImageBytes(input)!;
  expect(output).toEqual(coverJpeg({ progressive: true }));
  expect(checkImage(output, coverKind)).toEqual({ format: "jpeg" });
});

test.each([
  { webpSupported: true, alpha: 128, format: "webp", attempts: ["image/webp 0.9"] },
  { webpSupported: false, alpha: 254, format: "png", attempts: ["image/webp 0.9"] },
  {
    webpSupported: false,
    alpha: 255,
    format: "jpeg",
    attempts: ["image/webp 0.9", "image/jpeg 0.9", "image/jpeg 0.8"],
  },
])("アイコンを書き出して $format にする", async ({ webpSupported, alpha, format, attempts }) => {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  data[data.length - 1] = alpha;
  const withMetadata = jpeg({ exif: true, comment: true });
  expect(checkImage(withMetadata, avatarKind)).toBeNull();
  const oversized = new Uint8Array(avatarMaxBytes + withMetadata.length);
  oversized.set(withMetadata.subarray(0, -2));
  oversized.set(withMetadata.subarray(-2), oversized.length - 2);
  expect(normalizeImageBytes(oversized)!.length).toBeGreaterThan(avatarMaxBytes);
  const calls: string[] = [];
  const canvas = {
    width,
    height,
    getContext: () => ({
      getImageData: () => {
        expect(webpSupported).toBe(false);
        return { data, width, height, colorSpace: "srgb" };
      },
    }),
    toBlob(callback: BlobCallback, type: string, quality: number) {
      calls.push(`${type} ${quality}`);
      if (type === "image/webp") {
        callback(
          webpSupported ? new Blob([webp(vp8())], { type }) : new Blob([], { type: "image/png" }),
        );
      } else {
        callback(new Blob([quality === 0.9 ? oversized : withMetadata], { type }));
      }
    },
    toDataURL: (type: string) => `data:${type};base64,`,
  } as unknown as HTMLCanvasElement;
  const result = await encodeAvatar(canvas);
  expect(calls).toEqual(attempts);
  if (typeof result === "string") throw new Error(result);
  expect(result.preview).toBe("data:image/png;base64,");
  expect(result.blob.type).toBe(`image/${format}`);
  expect(result.blob.size).toBeLessThanOrEqual(avatarMaxBytes);
  const bytes = new Uint8Array(await result.blob.arrayBuffer());
  expect(checkImage(bytes, avatarKind)).toEqual({ format });
  expect(normalizeImageBytes(bytes)).toEqual(bytes);
});

test("カバーの WebP が上限を超えると品質を下げて出し直す", async () => {
  const largeFrame = new Uint8Array(coverKind.maxBytes);
  largeFrame.set(vp8(1500, 500).subarray(8));
  const oversized = webp(webpChunk("VP8 ", largeFrame));
  const qualities: number[] = [];
  const context = { save() {}, fillRect() {}, restore() {} };
  const canvas = {
    ...coverKind.size,
    getContext: () => context,
    toBlob(callback: BlobCallback, type: string, quality: number) {
      qualities.push(quality);
      callback(new Blob([quality === 0.9 ? oversized : coverWebp()], { type }));
    },
  } as unknown as HTMLCanvasElement;
  const result = await encodeCover(canvas);
  expect(qualities).toEqual([0.9, 0.8]);
  expect(typeof result === "string" ? result : result.blob.size).toBe(coverWebp().length);
});

test("WebP を作れないカバーは白で不透明にしてから JPEG にする", async () => {
  const operations: Array<string | number[]> = [];
  const context = {
    globalCompositeOperation: "source-over",
    fillStyle: "",
    save() {},
    fillRect(...box: number[]) {
      operations.push(this.globalCompositeOperation, this.fillStyle, box);
    },
    restore() {},
  };
  const canvas = {
    ...coverKind.size,
    getContext: () => context,
    toBlob(callback: BlobCallback, type: string) {
      operations.push(type);
      callback(
        type === "image/webp"
          ? new Blob([], { type: "image/png" })
          : new Blob([coverJpeg({ exif: true })], { type }),
      );
    },
  } as unknown as HTMLCanvasElement;
  const result = await encodeCover(canvas);
  expect(operations).toEqual([
    "destination-over",
    "#fff",
    [0, 0, 1500, 500],
    "image/webp",
    "image/jpeg",
  ]);
  if (typeof result === "string") throw new Error(result);
  expect(result.blob.type).toBe("image/jpeg");
  const bytes = new Uint8Array(await result.blob.arrayBuffer());
  expect(bytes).toEqual(coverJpeg());
  expect(checkImage(bytes, coverKind)).toEqual({ format: "jpeg" });
});
