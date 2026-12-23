import type { StoneColor } from "@tetraboard/stone-ui/colors";
import type { LobbyGame } from "#lib/lobby/catalog.ts";

type Piece = { side: string; kind: string; promoted: boolean } | null;
type ShogiView = {
  board: readonly (readonly Piece[])[];
  eliminations?: readonly { side: string }[];
};
type StoneView = {
  board: readonly (number | null)[];
  colors?: readonly StoneColor[] | null;
  black?: number | null;
};

const sides = ["south", "west", "north", "east"];

function shogiPieces({ board, eliminations }: ShogiView, four: boolean) {
  return board.flatMap((row, y) =>
    row.flatMap((piece, x) =>
      piece
        ? [
            {
              x,
              y,
              kind: piece.kind,
              ...(piece.promoted ? { promoted: true } : {}),
              angle: four ? sides.indexOf(piece.side) * 90 : piece.side === "south" ? 0 : 180,
              ...(eliminations?.some(({ side }) => side === piece.side)
                ? { eliminated: true }
                : {}),
            },
          ]
        : [],
    ),
  );
}

function stones({ board, colors, black }: StoneView, size: number) {
  return board.flatMap((seat, index) => {
    if (seat === null) return [];
    const color = colors?.[seat] ?? (seat === black ? "black" : "white");
    return [{ x: index % size, y: Math.floor(index / size), color }];
  });
}

export type Position =
  | { kind: "shogi"; pieces: ReturnType<typeof shogiPieces> }
  | { kind: "reversi" | "gomoku"; pieces: ReturnType<typeof stones> };

/** 規則が返した観戦用の盤から、絵を描く駒と石を作る。 */
export function boardPosition(game: LobbyGame["id"], view: unknown): Position {
  switch (game) {
    case "four-shogi":
    case "shogi":
      return { kind: "shogi", pieces: shogiPieces(view as ShogiView, game === "four-shogi") };
    case "four-reversi":
    case "reversi":
      return { kind: "reversi", pieces: stones(view as StoneView, 8) };
    case "four-gomoku":
    case "gomoku":
      return { kind: "gomoku", pieces: stones(view as StoneView, 15) };
  }
}
