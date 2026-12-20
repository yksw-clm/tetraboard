import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import { gomoku } from "@tetraboard/gomoku";
import { reversi } from "@tetraboard/reversi";
import { shogi } from "@tetraboard/shogi";
import { expect, test } from "vitest";
import { findGame } from "../src/games.ts";

test.each([fourGomoku, fourReversi, fourShogi, gomoku, shogi])(
  "$id の CPU の強さは規則の定義と一致する",
  (game) => {
    const registered = findGame(game.id);
    expect(registered).not.toBeNull();
    expect(registered?.cpu?.levels).toEqual(game.cpu?.levels);
  },
);

test("リバーシは規則に CPU があり、ルームの登録では外している", () => {
  expect(reversi.cpu).toBeDefined();
  const registered = findGame(reversi.id);
  expect(registered).not.toBeNull();
  expect(registered).not.toHaveProperty("cpu");
});
