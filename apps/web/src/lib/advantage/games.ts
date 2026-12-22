import type { Advantage } from "./protocol";

interface AdvantageGame {
  assess(
    states: readonly unknown[],
    from: number,
    previousExact: boolean,
  ): Iterable<Advantage | null>;
}

const loaders: ReadonlyMap<string, () => Promise<AdvantageGame>> = new Map([
  [
    "reversi",
    async () => {
      const game = await import("@tetraboard/reversi/advantage");
      return {
        assess: (states, from, previousExact) =>
          game.assessReversiSequence(
            states as Parameters<typeof game.assessReversiSequence>[0],
            from,
            previousExact,
          ),
      };
    },
  ],
]);

export const loadedAdvantageGameIds = [...loaders.keys()];

export async function loadAdvantageGame(gameId: string): Promise<AdvantageGame | undefined> {
  return loaders.get(gameId)?.();
}
