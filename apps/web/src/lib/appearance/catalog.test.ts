import { expect, test } from "vitest";
import {
  appearanceCatalog,
  appearanceFamilies,
  appearanceFamily,
  usableChoice,
  type AppearanceFamily,
} from "./catalog";

test("各仲間の先頭は無料の標準で、ID は重ならない", () => {
  for (const family of appearanceFamilies) {
    const entries = appearanceCatalog[family];
    expect(entries[0]).toMatchObject({ id: "standard", tier: "free" });
    expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
  }
});

test("将棋と四人将棋は同じ組を共有する", () => {
  expect(appearanceFamily("shogi")).toBe("shogi");
  expect(appearanceFamily("four-shogi")).toBe("shogi");
  expect(appearanceFamily("reversi")).toBeUndefined();
  expect(appearanceFamily("unknown")).toBeUndefined();
});

test("一覧と資格から使える組を決める", () => {
  expect(usableChoice("unknown" as AppearanceFamily, "clear", true)).toBe("standard");
  expect(usableChoice("shogi", "unknown", true)).toBe("standard");
  expect(usableChoice("shogi", undefined, true)).toBe("standard");
  expect(usableChoice("shogi", "dark", false)).toBe("standard");
  expect(usableChoice("shogi", "dark", true)).toBe("dark");
  expect(usableChoice("shogi", "clear", false)).toBe("clear");
  expect(usableChoice("shogi", "clear", true)).toBe("clear");
});
