import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

function avifDimensions(bytes: Buffer): [width: number, height: number] {
  if (bytes.toString("ascii", 4, 12) !== "ftypavif") {
    throw new Error("AVIF のヘッダーがありません。");
  }

  // 画像の寸法は ispe の箱にある。箱の長さと名前、版とフラグの 4 バイトに続いて幅と高さが並ぶ。
  // 色と透明度（α）の画像は同じ ispe を共有するか、同じ寸法の ispe を持つ。
  const sizes = new Set<string>();
  for (let at = bytes.indexOf("ispe"); at !== -1; at = bytes.indexOf("ispe", at + 4)) {
    sizes.add(`${bytes.readUInt32BE(at + 8)}x${bytes.readUInt32BE(at + 12)}`);
  }
  if (sizes.size !== 1) throw new Error("AVIF の寸法を 1 つに決められません。");
  const [width, height] = [...sizes][0].split("x").map(Number);
  return [width, height];
}

test.each(["pieces.avif", "pieces-clear.avif", "pieces-dark.avif", "pieces-futamoji.avif"])(
  "%s は 560 × 296 で 45,000 バイト以下",
  (filename) => {
    const pieces = readFileSync(new URL(`../assets/${filename}`, import.meta.url));
    expect(avifDimensions(pieces)).toEqual([560, 296]);
    expect(pieces.length).toBeLessThanOrEqual(45_000);
  },
);
