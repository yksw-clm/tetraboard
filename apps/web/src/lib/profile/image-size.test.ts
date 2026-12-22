import { expect, test } from "vitest";
import { readImageSize } from "./image-size";

const dimensions = { width: 8064, height: 6048 };

test.each([0xc0, 0xc2, 0xc3, 0xc5, 0xc9, 0xcf])(
  "長い APP1 を読み飛ばし、JPEG の SOF (%i) から寸法を読む",
  async (marker) => {
    const app1 = new Uint8Array(65535);
    app1.set([0xff, 0xe1, 0xff, 0xfd]);
    const frame = Uint8Array.of(0xff, 0xff, marker, 0, 8, 8, 0x17, 0xa0, 0x1f, 0x80, 0);
    const file = new Blob([Uint8Array.of(0xff, 0xd8), app1, frame]);
    expect(await readImageSize(file)).toEqual(dimensions);
  },
);

test("JPEG のマーカーを読む量には上限がある", async () => {
  const padding = new Uint8Array(5000).fill(0xff);
  const frame = Uint8Array.of(0xc0, 0, 8, 8, 0x17, 0xa0, 0x1f, 0x80, 0);
  expect(await readImageSize(new Blob([Uint8Array.of(0xff, 0xd8), padding, frame]))).toBeNull();
});

test.each([
  [
    "PNG",
    [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 31, 128, 0, 0, 23, 160],
  ],
  ["GIF", [71, 73, 70, 56, 57, 97, 128, 31, 160, 23]],
])("%s のヘッダーから寸法を読む", async (_format, bytes) => {
  expect(await readImageSize(new Blob([Uint8Array.from(bytes)]))).toEqual(dimensions);
});

test.each([
  ["VP8 ", [0, 0, 0, 0x9d, 1, 0x2a, 0x80, 0x1f, 0xa0, 0x17]],
  ["VP8L", [0x2f, 0x7f, 0xdf, 0xe7, 0x05]],
  ["VP8X", [0, 0, 0, 0, 0x7f, 0x1f, 0, 0x9f, 0x17, 0]],
])("WebP の %s から寸法を読む", async (kind, payload) => {
  const header = new Uint8Array(20);
  header.set(new TextEncoder().encode("RIFF"), 0);
  header.set(new TextEncoder().encode("WEBP" + kind), 8);
  const view = new DataView(header.buffer);
  view.setUint32(4, 12 + payload.length + (payload.length % 2), true);
  view.setUint32(16, payload.length, true);
  expect(await readImageSize(new Blob([header, Uint8Array.from(payload)]))).toEqual(dimensions);
});

test.each([
  [0xff, 0xd8, 0xff, 0xc0, 0, 8],
  [0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99],
  [137, 80, 78, 71, 13, 10, 26, 10],
])("寸法を読めないファイルは null を返す (%j)", async (...bytes) => {
  expect(await readImageSize(new Blob([Uint8Array.from(bytes)]))).toBeNull();
});
