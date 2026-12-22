import { colors } from "@tetraboard/four-reversi";
import { colorNames, type StoneColor } from "@tetraboard/stone-ui/colors";
import { directions, sides } from "#lib/games/four-shogi/presentation.ts";

type SeatMark =
  | { kind: "direction"; name: string }
  | { kind: "stone"; name: string; color: StoneColor };

const shogiMarks: SeatMark[] = sides.map((side) => ({ kind: "direction", name: directions[side] }));
const stoneMarks: SeatMark[] = colors.map((color) => ({
  kind: "stone",
  name: colorNames[color],
  color,
}));

export function seatMarks(gameId: string): readonly SeatMark[] | null {
  if (gameId === "four-shogi") return shogiMarks;
  if (gameId === "four-reversi" || gameId === "four-gomoku") return stoneMarks;
  return null;
}
