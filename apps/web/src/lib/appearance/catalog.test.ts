import { stoneLooks } from "@tetraboard/stone-ui/look";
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

test.each(appearanceFamilies)("%s の二人用と四人用は同じ組を共有する", (family) => {
  expect(appearanceFamily(family)).toBe(family);
  expect(appearanceFamily(`four-${family}`)).toBe(family);
});

test("知らないゲームには仲間がない", () => {
  expect(appearanceFamily("unknown")).toBeUndefined();
});

test.each(appearanceFamilies)("%s の一覧と資格から使える組を決める", (family) => {
  expect(usableChoice(family, "unknown", true)).toBe("standard");
  expect(usableChoice(family, undefined, true)).toBe("standard");
  expect(usableChoice(family, "clear", false)).toBe("clear");
  expect(usableChoice(family, "clear", true)).toBe("clear");
  for (const { id, tier } of appearanceCatalog[family]) {
    expect(usableChoice(family, id, true)).toBe(id);
    expect(usableChoice(family, id, false)).toBe(tier === "premium" ? "standard" : id);
  }
});

test("知らない仲間の組は標準にする", () => {
  expect(usableChoice("unknown" as AppearanceFamily, "clear", true)).toBe("standard");
});

test.each(["reversi", "gomoku"] as const)("%s の一覧と描画に使う組の ID が一致する", (family) => {
  expect(new Set(appearanceCatalog[family].map(({ id }) => id))).toEqual(
    new Set(["standard", ...Object.keys(stoneLooks[family])]),
  );
});
