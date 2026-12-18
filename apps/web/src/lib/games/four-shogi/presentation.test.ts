import { expect, test } from "vitest";
import type { Side } from "@tetraboard/four-shogi";
import { pieceAngle, rotate, unrotate, sides } from "./presentation";
test("自陣の王が手前に来て、座標と駒の向きが対応する", () => {
  const kings: Record<Side, { x: number; y: number }> = {
    south: { x: 4, y: 8 },
    west: { x: 0, y: 4 },
    north: { x: 4, y: 0 },
    east: { x: 8, y: 4 },
  };
  for (const viewer of sides) {
    expect(rotate(kings[viewer], viewer)).toEqual({ x: 4, y: 8 });
    expect(pieceAngle(viewer, viewer)).toBe(0);
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 9; x++) {
        expect(unrotate(rotate({ x, y }, viewer), viewer)).toEqual({ x, y });
      }
  }
  expect(sides.map((side) => pieceAngle(side, "south"))).toEqual([0, 90, 180, 270]);
});
