import type { Position, ShogiView, Side } from "@tetraboard/shogi";
import type { GameEntry, GameView, SeatNote } from "#lib/room/game-view.ts";
import { forfeitCopy } from "../shared/presentation";

export const shape = {
  title: "将棋",
  seatCount: 2,
  panel: true,
  layoutClass: "shogi-pair-layout",
  icon: ["var(--c-wood)", "var(--c-wood-dark)", "var(--c-piece)"],
} satisfies GameEntry["shape"];
export const cpuOptions: GameView["cpuOptions"] = [];

export const handOrder = ["pawn", "lance", "knight", "silver", "gold", "bishop", "rook"] as const;
export const pieceNames = {
  king: "王",
  pawn: "歩",
  lance: "香",
  knight: "桂",
  silver: "銀",
  gold: "金",
  bishop: "角",
  rook: "飛車",
};

export function orderSeats(sides: readonly Side[] | null, ownSeat: number | null) {
  const near = sides ? (ownSeat ?? sides.indexOf("south")) : 0;
  return [near, 1 - near];
}

export function rotate(position: Position, viewer: Side): Position {
  return viewer === "north" ? { x: 8 - position.x, y: 8 - position.y } : position;
}

export function sameSquare(a: Position, b: Position) {
  return a.x === b.x && a.y === b.y;
}

type EliminationReason = ShogiView["eliminations"][number]["reason"];
const eliminationCopy = {
  ...forfeitCopy,
  checkmate: { label: "詰み", message: "詰みになりました" },
  no_legal_actions: { label: "合法手なし", message: "合法手がなくなりました" },
  perpetual_check: { label: "連続王手の千日手", message: "連続王手の千日手で負けになりました" },
  impasse: { label: "持将棋", message: "持将棋で駒の点数が足りませんでした" },
  invalid_declaration: { label: "宣言の条件不成立", message: "入玉宣言の条件を満たしませんでした" },
} satisfies Record<EliminationReason, { label: string; message: string }>;

export function seatNotes(game: ShogiView | null): readonly (SeatNote | undefined)[] {
  return (
    game?.sides?.map((side) => {
      const entry = game.eliminations.find((item) => item.side === side);
      return entry && { kind: "out", ...eliminationCopy[entry.reason] };
    }) ?? []
  );
}

export function describeResult(
  result: NonNullable<ShogiView["result"]>,
  notes: readonly (SeatNote | undefined)[],
): NonNullable<GameView["result"]> {
  const draw = result.winner === null;
  const { reason } = result;
  const reasons: Record<typeof reason, string> = {
    resigned: forfeitCopy.resigned.message + "。",
    timeout: forfeitCopy.timeout.message + "。",
    left: forfeitCopy.left.message + "。",
    disconnected: forfeitCopy.disconnected.message + "。",
    checkmate: "詰みで決着しました。",
    no_legal_actions: "合法手がなくなり、対局が終わりました。",
    perpetual_check: "連続王手の千日手で、王手を続けた側の負けです。",
    repetition: "千日手で引き分けです。",
    impasse: draw ? "持将棋で引き分けです。" : "持将棋で、駒の点数が足りなかった側の負けです。",
    declaration: draw ? "入玉宣言により引き分けです。" : "入玉宣言により、宣言した側の勝ちです。",
    invalid_declaration: "入玉宣言の条件を満たさなかった側の負けです。",
    move_limit: "500 手に達したため、引き分けです。",
  };
  return {
    reason: () => reasons[reason],
    draw,
    notes: new Map(notes.flatMap((note, seat) => (note ? [[seat, note.label]] : []))),
  };
}
