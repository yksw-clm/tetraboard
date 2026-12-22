import { afterEach, beforeEach, expect, test, vi } from "vitest";

function png(width: number, height: number) {
  const bytes = new Uint8Array(33);
  const view = new DataView(bytes.buffer);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return new File([bytes], "image.png", { type: "image/png" });
}

function unknown(size: number) {
  return new File([new Uint8Array(size)], "image.heic");
}

/** 古い Safari のように、`imageOrientation` を付けると例外を投げる。 */
function legacySafari() {
  return vi.fn<(source: unknown, options?: ImageBitmapOptions) => Promise<ImageBitmap>>(
    async (_source, options) => {
      if (options?.imageOrientation) throw new TypeError("unknown option");
      const width = options?.resizeWidth ?? 2;
      return { width, height: width, close() {} } as ImageBitmap;
    },
  );
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("ImageData", function ImageData() {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("向きの指定を知らないブラウザでは、付けずに開き直し、縮めて開ける", async () => {
  const create = legacySafari();
  vi.stubGlobal("createImageBitmap", create);
  const { openAvatarSource, supportsAvatarResize } = await import("./avatar-source");
  expect(await supportsAvatarResize()).toBe(true);
  const bitmap = await openAvatarSource(png(8064, 6048));
  expect(bitmap).toMatchObject({ width: 2730 });
  expect(create).toHaveBeenLastCalledWith(expect.any(File), {
    resizeWidth: 2730,
    resizeQuality: "high",
  });
});

test("5000 万画素を超える画像は開かずに断る", async () => {
  const create = legacySafari();
  vi.stubGlobal("createImageBitmap", create);
  const { openAvatarSource } = await import("./avatar-source");
  expect(await openAvatarSource(png(9000, 6000))).toBe("dimensions");
  expect(await openAvatarSource(png(8064, 6048))).not.toBe("dimensions");
});

test("寸法を読めない形式は、小さいファイルだけを開く", async () => {
  const create = legacySafari();
  vi.stubGlobal("createImageBitmap", create);
  const { avatarSourceLimits, openAvatarSource } = await import("./avatar-source");
  expect(await openAvatarSource(unknown(avatarSourceLimits.unknownBytes + 1))).toBe("file_size");
  expect(create).not.toHaveBeenCalled();
  expect(await openAvatarSource(unknown(1024))).toMatchObject({ width: 2 });
});
