import type { Advantage } from "@tetraboard/reversi/advantage";

interface AdvantageGame {
  version: number;
  range: number;
  assess(state: unknown): Advantage | null;
}

const loaders: ReadonlyMap<string, () => Promise<AdvantageGame>> = new Map([
  [
    "reversi",
    async () => {
      const game = await import("@tetraboard/reversi/advantage");
      return {
        version: game.ADVANTAGE_VERSION,
        range: game.ADVANTAGE_RANGE,
        assess: (state) => game.assessReversi(state as Parameters<typeof game.assessReversi>[0]),
      };
    },
  ],
]);

export async function loadAdvantageGame(gameId: string): Promise<AdvantageGame | undefined> {
  return loaders.get(gameId)?.();
}
