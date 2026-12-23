import { expect, test } from "vitest";
import { badgeArtSrc, badgePlate, badgePlateFontScale } from "./art.ts";

test("絵は段ごとの版付きの URL で、未獲得は★1 の絵を使う", () => {
  expect(badgeArtSrc("four-shogi", "perfect", 2)).toBe("/badges/v1/four-shogi/perfect-star-2.webp");
  expect(badgeArtSrc("gomoku", "wins", 0)).toBe("/badges/v1/gomoku/wins-star-1.webp");
});

test("累計の数は桁が増えるとプレートに収まるよう小さくする", () => {
  const plate = badgePlate("four-shogi", "games");
  const sizes = [1, 2, 3, 4, 5].map((digits) => badgePlateFontScale(plate, digits));
  expect(sizes[0]).toBe(0.15);
  for (let i = 1; i < sizes.length; i++) expect(sizes[i]!).toBeLessThanOrEqual(sizes[i - 1]!);
  // 字の幅を字の高さの 0.65 倍とみて、4 桁でもプレートの幅に収まる。
  expect(sizes[3]! * 4 * 0.65).toBeLessThanOrEqual(plate.width / 100);
});
