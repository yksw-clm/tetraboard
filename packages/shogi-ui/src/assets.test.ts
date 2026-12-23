import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

function webpDimensions(bytes: Buffer): [width: number, height: number] {
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") {
    throw new Error("WebP のヘッダーがありません。");
  }

  // RIFF ヘッダーと最初のチャンクの FourCC・サイズに続いてデータが始まる。
  switch (bytes.toString("ascii", 12, 16)) {
    case "VP8X":
      return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
    case "VP8L": {
      const dimensions = bytes.readUInt32LE(21);
      return [(dimensions & 0x3fff) + 1, ((dimensions >>> 14) & 0x3fff) + 1];
    }
    case "VP8 ":
      return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
    default:
      throw new Error("WebP の寸法を読めるチャンクがありません。");
  }
}

test.each(["pieces.webp", "pieces-clear.webp", "pieces-dark.webp", "pieces-futamoji.webp"])(
  "%s は 560 × 296 で 80,000 バイト以下",
  (filename) => {
    const pieces = readFileSync(new URL(`../assets/${filename}`, import.meta.url));
    expect(webpDimensions(pieces)).toEqual([560, 296]);
    expect(pieces.length).toBeLessThanOrEqual(80_000);
  },
);
