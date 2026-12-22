import { expect, test } from "vitest";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { howToPlayPages, rulesPath } from "./pages.ts";

test("6 ゲームの URL・title・description を公開する", () => {
  expect(howToPlayPages.map(({ gameId }) => gameId).toSorted()).toEqual(
    lobbyGames.map(({ id }) => id).toSorted(),
  );
  for (const game of lobbyGames) {
    const metadata = howToPlayPages.find(({ gameId }) => gameId === game.id)!;
    expect(metadata.path).toBe(`/games/${game.id}/rules`);
    expect(metadata.path).toBe(rulesPath(game.id));
    expect(metadata.title).toMatch(new RegExp(`^${game.name}のルールと遊び方｜.+ \\| TetraBoard$`));
    expect([...metadata.description].length).toBeGreaterThanOrEqual(80);
    expect([...metadata.description].length).toBeLessThanOrEqual(120);
  }
});
