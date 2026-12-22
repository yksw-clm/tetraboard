import type { DescribeStep } from "#lib/replay/moves.ts";
import { forfeitLabel } from "../shared/move-label";
import { describeShogiMove } from "../shared/shogi-move-label";
import type { CpuLevels, Position, ShogiEvent, ShogiView, Side } from "@tetraboard/shogi";
import { impassePoints, MOVE_LIMIT } from "@tetraboard/shogi/adjudication";
import type { GameEntry, GameView, SeatNote } from "#lib/room/game-view.ts";
import {
  waitingSeats,
  cpuOptions as optionsForLevels,
  forfeitCopy,
  winText,
} from "../shared/presentation";

export const shape = {
  title: "将棋",
  seatCount: 2,
  panel: true,
  layoutClass: "shogi-pair-layout",
  icon: ["var(--c-wood)", "var(--c-wood-dark)", "var(--c-piece)"],
} satisfies GameEntry["shape"];
export const cpuOptions = optionsForLevels([1, 2, 3] satisfies CpuLevels);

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

export function pieceName(kind: keyof typeof pieceNames, side: Side | undefined) {
  return kind === "king" && side === "south" ? "玉" : pieceNames[kind];
}

export function orderSeats(sides: readonly Side[] | null, ownSeat: number | null) {
  if (!sides) return waitingSeats(shape.seatCount, ownSeat);
  const near = ownSeat ?? sides.indexOf("south");
  return [near, 1 - near];
}

export function rotate(position: Position, viewer: Side): Position {
  return viewer === "north" ? { x: 8 - position.x, y: 8 - position.y } : position;
}

export function pieceAngle(side: Side, viewer: Side) {
  return side === viewer ? 0 : 180;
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
      if (entry) return { kind: "out", ...eliminationCopy[entry.reason] };
      if (game.status === "playing" && game.drawProposals.includes(side))
        return { kind: "info", label: "持将棋を提案" };
      return undefined;
    }) ?? []
  );
}

export function describeResult(
  game: ShogiView,
  notes: readonly (SeatNote | undefined)[],
): GameView["result"] {
  if (!game.result) return undefined;
  const { reason, winner } = game.result;
  const draw = winner === null;
  const winnerSeat = winner === null ? -1 : (game.sides?.indexOf(winner) ?? -1);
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
    move_limit: `${MOVE_LIMIT} 手に達したため、引き分けです。`,
  };
  const winCauses: Record<typeof reason, string | undefined> = {
    resigned: forfeitCopy.resigned.winCause,
    timeout: forfeitCopy.timeout.winCause,
    left: forfeitCopy.left.winCause,
    disconnected: forfeitCopy.disconnected.winCause,
    checkmate: "詰みで",
    no_legal_actions: "相手の合法手がなくなったため",
    perpetual_check: "連続王手の千日手で",
    repetition: undefined,
    impasse: "持将棋の点数差で",
    declaration: "入玉宣言で",
    invalid_declaration: "相手の入玉宣言が条件を満たさなかったため",
    move_limit: undefined,
  };
  const stats =
    reason === "declaration" && winner !== null && winnerSeat >= 0
      ? new Map([[winnerSeat, `${impassePoints(game, winner, true)} 点`]])
      : reason === "impasse" && !draw && game.sides
        ? new Map(game.sides.map((side, seat) => [seat, `${impassePoints(game, side)} 点`]))
        : undefined;
  return {
    reason: (seatName) => {
      const name = winnerSeat < 0 ? undefined : seatName(winnerSeat);
      const cause = winCauses[reason];
      return name && cause ? winText(cause, name) : reasons[reason];
    },
    draw,
    notes: new Map(
      notes.flatMap((note, seat) => (note?.kind === "out" ? [[seat, note.label]] : [])),
    ),
    stats,
  };
}

// 終局の詳細は着手・引き分けの提案・宣言などの出来事に含まれる。
export function isAutomaticEvent(_event: { type: string }): boolean {
  return false;
}

export const describeStep: DescribeStep<ShogiEvent, ShogiView> = ({ events: [event], before }) => {
  if (!event || event.type === "started") throw new Error("手の出来事が正しくありません");
  const side = before.sides?.[event.seat];
  if (!side) throw new Error("席に方角が割り当てられていません");
  const mark = side === "south" ? "▲" : "△";
  const markLabel = side === "south" ? "先手" : "後手";
  switch (event.type) {
    case "played":
      return { mark, markLabel, text: describeShogiMove(event.action, before, side), move: true };
    case "drawProposal": {
      const text = !event.proposed
        ? "持将棋の提案の取り消し"
        : before.drawProposals.some((proposer) => proposer !== side)
          ? "持将棋に同意"
          : "持将棋の提案";
      return { mark, markLabel, text, move: false };
    }
    case "declared":
      return { mark, markLabel, text: "入玉宣言", move: false };
    case "forfeited":
      return { mark, markLabel, text: forfeitLabel(event.reason), move: false };
  }
};
