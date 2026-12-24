import type { Seat } from "@tetraboard/game-core";
import type { ReversiAction, ReversiView } from "@tetraboard/reversi";
import { engineTierIds, ratedCpu } from "@tetraboard/reversi/rated-cpu";
import { engineRatedCpu, engineWarm, withEngineTiers } from "./engine.ts";

const columns = "abcdefgh";

function canChoose(view: ReversiView, seat: Seat): boolean {
  return (
    view.black !== null && view.end === null && view.turn === seat && view.legalMoves.length > 0
  );
}

export function encodeReversi(view: ReversiView, seat: Seat) {
  if (!canChoose(view, seat)) return null;
  const board = view.board
    .map((cell) => (cell === null ? "-" : cell === view.black ? "X" : "O"))
    .join("");
  return {
    position: { start: `${board} ${seat === view.black ? "X" : "O"}`, moves: [] },
    legalMoves: view.legalMoves.map(({ x, y }) => `${columns[x]}${y + 1}`),
  };
}

export function decodeReversi(move: string, view: ReversiView): ReversiAction | null {
  if (move.length !== 2 || !/^[a-h][1-8]$/.test(move)) return null;
  const x = columns.indexOf(move[0]!);
  const y = Number(move[1]) - 1;
  return view.legalMoves.some((square) => square.x === x && square.y === y)
    ? { type: "place", x, y }
    : null;
}

const engine = engineRatedCpu({
  gameId: "reversi",
  encode: encodeReversi,
  decode: decodeReversi,
});
export const reversiRatedCpu = withEngineTiers<ReversiView, ReversiAction>(
  ratedCpu,
  engineTierIds,
  async (view, seat, tierId, random, context) => {
    if (!canChoose(view, seat)) return null;
    if (view.legalMoves.length === 1) return { type: "place", ...view.legalMoves[0]! };
    return engine(view, seat, tierId, random, context);
  },
  engineWarm({ gameId: "reversi" }),
);
