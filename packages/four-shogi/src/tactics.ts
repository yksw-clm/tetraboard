// 四人将棋の 16 戦法を、盤の駒の並びで見分ける。規則は docs/rules/four-shogi.md の「戦法の判定」にある。
// 対局の画面の JS を増やさないよう、index からは出さず `@tetraboard/four-shogi/tactics` で出す。
import { positionForSide } from "./engine/board.ts";
import { handPieceKinds, sides, type PieceKind, type Position, type Side } from "./engine/types.ts";
import {
  fourShogi,
  type FourShogiEvent,
  type FourShogiSettings,
  type FourShogiState,
} from "./game.ts";

// 南を手前に見たときの駒の並びです。
const definitions = [
  {
    id: "tenshukaku",
    name: "天守閣玉",
    king: "E7",
    rook: "E8",
    gold: ["D9", "F9"],
    silver: ["C9", "G9"],
    pawn: ["D7", "E6", "F7"],
  },
  {
    id: "right-king",
    name: "右玉",
    king: "I9",
    rook: "E8",
    gold: ["D9", "H9"],
    silver: ["C9", "I8"],
    pawn: ["D8", "E7", "F7"],
  },
  {
    id: "e-shape",
    name: "エの字",
    king: "E9",
    rook: "E8",
    gold: ["D9", "F9"],
    silver: ["C9", "G9"],
    pawn: ["D7", "E7", "F7"],
  },
  {
    id: "riggtosfar",
    name: "リッグトスファー",
    king: "E8",
    rook: "F9",
    gold: ["D9", "G8"],
    silver: ["D8", "G9"],
    pawn: ["D7", "E7", "F6"],
  },
  {
    id: "floating-rook",
    name: "浮き飛車",
    king: "F8",
    rook: "E7",
    gold: ["C8", "F9"],
    silver: ["C9", "G9"],
    pawn: ["D8", "E6", "F7"],
  },
  {
    id: "tenshukaku-subway",
    name: "天守閣地下鉄",
    king: "E7",
    rook: "E9",
    gold: ["D9", "G8"],
    silver: ["C9", "G9"],
    pawn: ["D7", "E6", "F7"],
  },
  {
    id: "tenshukaku-ship",
    name: "天守閣シップ",
    king: "E7",
    rook: "E8",
    gold: ["E9", "F9"],
    silver: ["D8", "G9"],
    pawn: ["D7", "E6", "F7"],
  },
  {
    id: "batto-silver",
    name: "抜刀銀",
    king: "E7",
    rook: "E8",
    gold: ["D9", "F9"],
    silver: ["C9", "D8"],
    pawn: ["D7", "E6", "F7"],
  },
  {
    id: "lower-gold",
    name: "地下鉄飛車・下段金寄せ",
    king: "F8",
    rook: "E9",
    gold: ["F9", "G8"],
    silver: ["C9", "G9"],
    pawn: ["D8", "E7", "F7"],
  },
  {
    id: "yuzuu-muge",
    name: "地下鉄飛車・融通無碍",
    king: "F9",
    rook: "E9",
    gold: ["C8", "H8"],
    silver: ["D8", "G9"],
    pawn: ["D7", "E6", "F7"],
  },
  {
    id: "one-watch-rook",
    name: "１見飛車",
    king: "E9",
    rook: "A8",
    gold: ["D9", "F9"],
    silver: ["C9", "G9"],
    pawn: ["D7", "E7", "F7"],
  },
  {
    id: "king-58",
    name: "５八玉型",
    king: "E8",
    rook: "E9",
    gold: ["D9", "F9"],
    silver: ["C9", "G9"],
    pawn: ["D8", "E7", "F7"],
  },
  {
    id: "teni-muho",
    name: "天衣無縫",
    king: "E9",
    rook: "E8",
    gold: ["D9", "G9"],
    silver: ["C9", "H9"],
    pawn: ["D7", "E7", "F7"],
  },
  {
    id: "tempo-riggtosfar",
    name: "１手得リッグトスファー",
    king: "E8",
    rook: "F8",
    gold: ["D9", "G8"],
    silver: ["C9", "G9"],
    pawn: ["D8", "E7", "F6"],
  },
  {
    id: "silver-28-quick-attack",
    name: "２八銀早仕掛け",
    king: "F9",
    rook: "E8",
    gold: ["D9", "G8"],
    silver: ["C9", "H8"],
    pawn: ["D8", "E7", "F7"],
  },
  {
    id: "five",
    name: "ファイブ",
    king: "E9",
    rook: [],
    gold: ["D9", "F9"],
    silver: ["C9", "E8", "G9"],
    pawn: ["D7", "E6", "F7"],
  },
] as const;

export type TacticId = (typeof definitions)[number]["id"];

export interface TacticPiece {
  readonly kind: PieceKind;
  /** 南を手前に見た座標です。 */
  readonly square: Position;
}

export interface Tactic {
  readonly id: TacticId;
  readonly name: string;
  readonly pieces: readonly TacticPiece[];
}

// 判定条件や表を変えたら、保存済みの記録を作り直せるように版を上げます。
export const tacticsVersion = 1;

const pieceKinds = ["king", ...handPieceKinds] as const;

export const tactics: readonly Tactic[] = definitions.map(({ id, name, ...definition }) => ({
  id,
  name,
  pieces: pieceKinds.flatMap((kind) => {
    const squares = definition[kind];
    return (typeof squares === "string" ? [squares] : squares).map((square) => ({
      kind,
      square: { x: square.charCodeAt(0) - 65, y: Number(square[1]) - 1 },
    }));
  }),
}));

// 着手のたびに座標を回さずに済むよう、方向ごとの並びを先に作ります。
const tacticsBySide = new Map(
  sides.map((side) => [
    side,
    tactics.map(({ id, pieces }) => ({
      id,
      pieces: pieces.map(({ kind, square }) => ({ kind, square: positionForSide(square, side) })),
    })),
  ]),
);

type TacticState = Pick<FourShogiState, "board" | "eliminations" | "sides">;

function tacticsForSide({ board, eliminations }: TacticState, side: Side): TacticId[] {
  const matches: TacticId[] = [];
  if (eliminations.some((entry) => entry.side === side)) return matches;
  for (const { id, pieces } of tacticsBySide.get(side)!) {
    if (
      pieces.every(({ kind, square: { x, y } }) => {
        const piece = board[y]![x];
        return piece?.side === side && piece.kind === kind && !piece.promoted;
      })
    )
      matches.push(id);
  }
  return matches;
}

export function currentTactics(state: TacticState): TacticId[][] {
  return sides.map((_, seat) => {
    const side = state.sides?.[seat];
    return side === undefined ? [] : tacticsForSide(state, side);
  });
}

export function usedTactics(record: {
  readonly settings: FourShogiSettings;
  readonly events: readonly FourShogiEvent[];
}): TacticId[][] {
  let state = fourShogi.initialState(record.settings, sides.length);
  const used = sides.map(() => new Set<TacticId>());
  for (const event of record.events) {
    state = fourShogi.apply(state, event);
    // 確定着手の直後に、指した席の戦法だけを数えます。
    if (event.type === "played") {
      const side = state.sides![event.seat]!;
      for (const id of tacticsForSide(state, side)) used[event.seat]!.add(id);
    }
  }
  return used.map((ids) => tactics.filter(({ id }) => ids.has(id)).map(({ id }) => id));
}
