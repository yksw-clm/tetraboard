import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import { ratedCpuProblems } from "@tetraboard/game-core";
import { gomoku } from "@tetraboard/gomoku";
import { reversi } from "@tetraboard/reversi";
import { shogi } from "@tetraboard/shogi";
import { expect, test } from "vitest";
import { findGame, listGames } from "../src/games.ts";

test.each([fourGomoku, fourReversi, fourShogi, gomoku, reversi, shogi])(
  "$id の CPU の強さは規則の定義と一致する",
  (game) => {
    const registered = findGame(game.id);
    expect(registered).not.toBeNull();
    expect(registered?.cpu?.levels).toEqual(game.cpu?.levels);
  },
);

test.each(listGames())("$id のレート戦 CPU の段の表に問題がない", (game) => {
  expect(ratedCpuProblems(game)).toEqual([]);
});

test("登録した四人将棋にレート戦 CPU の段がある", () => {
  expect(findGame(fourShogi.id)?.ratedCpu?.tiers.length).toBeGreaterThan(0);
});

test("登録したリバーシにレート戦 CPU の 7 段がある", () => {
  expect(findGame(reversi.id)?.ratedCpu?.tiers).toHaveLength(7);
});

test("パッケージのゲーム定義にレート戦 CPU が含まれない", () => {
  expect(fourShogi).not.toHaveProperty("ratedCpu");
  expect(fourReversi).not.toHaveProperty("ratedCpu");
  expect(reversi).not.toHaveProperty("ratedCpu");
});
