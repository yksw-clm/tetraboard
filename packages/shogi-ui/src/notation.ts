type Position = { x: number; y: number };
type Side = "south" | "west" | "north" | "east";
type Piece = { kind: keyof typeof pieceNames; promoted: boolean };
type PlayAction =
  | { type: "move"; from: Position; to: Position; promote: boolean }
  | { type: "drop"; piece: Exclude<Piece["kind"], "king">; to: Position };

function samePosition(a: Position, b: Position) {
  return a.x === b.x && a.y === b.y;
}

function displayPosition({ x, y }: Position, side: Side): Position {
  switch (side) {
    case "south":
      return { x, y };
    case "west":
      return { x: y, y: 8 - x };
    case "north":
      return { x: 8 - x, y: 8 - y };
    case "east":
      return { x: 8 - y, y: x };
  }
}

export type NotationMove = {
  action: Extract<PlayAction, { type: "move" }>;
  piece: Piece;
};
const pieceNames = {
  king: "王",
  rook: "飛",
  bishop: "角",
  gold: "金",
  silver: "銀",
  knight: "桂",
  lance: "香",
  pawn: "歩",
} as const;
const promotedNames = {
  rook: "龍",
  bishop: "馬",
  silver: "成銀",
  knight: "成桂",
  lance: "成香",
  pawn: "と",
} as const;

function shogiNotationFile(x: number): string {
  return String(9 - x);
}

function shogiNotationRank(y: number): string {
  return "一二三四五六七八九"[y];
}

function shogiNotationSquare(position: Position): string {
  return `${shogiNotationFile(position.x)}${shogiNotationRank(position.y)}`;
}

function shogiNotationPiece(piece: Piece): string {
  return piece.promoted && piece.kind in promotedNames
    ? promotedNames[piece.kind as keyof typeof promotedNames]
    : pieceNames[piece.kind];
}

/** 候補は着手前の合法手。成りの二択を同じ移動元として扱う。 */
export function shogiMoveNotation({
  action,
  piece,
  legalMoves,
  previousDestination,
  side,
  allowDragonStraight = false,
}: {
  action: PlayAction;
  piece?: Piece;
  legalMoves: readonly NotationMove[];
  previousDestination: Position | null;
  side: Side;
  allowDragonStraight?: boolean;
}): string {
  const destination =
    previousDestination && samePosition(previousDestination, action.to)
      ? "同"
      : shogiNotationSquare(action.to);
  if (action.type === "drop") return `${destination}${pieceNames[action.piece]}打`;
  if (!piece) throw new Error("移動元に駒がありません");
  const name = shogiNotationPiece(piece);
  const matching = legalMoves.filter(
    (move) => samePosition(move.action.to, action.to) && shogiNotationPiece(move.piece) === name,
  );
  const candidates = matching.filter(
    (move, index) =>
      matching.findIndex((other) => samePosition(other.action.from, move.action.from)) === index,
  );
  const promotion = action.promote
    ? "成"
    : matching.some((move) => move.action.promote && samePosition(move.action.from, action.from))
      ? "不成"
      : "";
  const direction =
    candidates.length > 1 ? disambiguate(action, piece, candidates, side, allowDragonStraight) : "";
  return `${destination}${name}${direction}${promotion}`;
}

function disambiguate(
  action: NotationMove["action"],
  piece: NotationMove["piece"],
  candidates: readonly NotationMove[],
  side: Side,
  allowDragonStraight: boolean,
) {
  const to = displayPosition(action.to, side);
  const origins = candidates.map((move) => displayPosition(move.action.from, side));
  const from = displayPosition(action.from, side);
  const motion = (origin: Position) => (origin.y > to.y ? "上" : origin.y < to.y ? "引" : "寄");
  const isStraight = (origin: Position) => origin.x === to.x && origin.y > to.y;
  const goldLike =
    piece.kind === "gold" ||
    piece.kind === "silver" ||
    (piece.promoted &&
      (piece.kind === "pawn" || piece.kind === "knight" || piece.kind === "lance"));
  const sliding = piece.kind === "rook" || piece.kind === "bishop";
  const horizontal = (origin: Position): string => {
    if (origin.x < to.x) return "左";
    if (origin.x > to.x) return "右";
    // 龍・馬などの縦移動には「直」を使わず、他候補との位置関係で識別する。
    if (sliding) {
      const others = origins.filter((other) => !samePosition(other, origin));
      if (others.every((other) => other.x < origin.x)) return "右";
      if (others.every((other) => other.x > origin.x)) return "左";
    }
    return "";
  };
  const unique = (value: string, describe: (origin: Position) => string) =>
    value !== "" && origins.filter((origin) => describe(origin) === value).length === 1;
  let direction = "";
  if (unique(motion(from), motion)) direction = motion(from);
  else if (goldLike && isStraight(from)) direction = "直";
  else if (unique(horizontal(from), horizontal)) direction = horizontal(from);
  else {
    const combined = (origin: Position) =>
      horizontal(origin) ? `${horizontal(origin)}${motion(origin)}` : "";
    if (unique(combined(from), combined)) direction = combined(from);
  }
  // 四人将棋は龍を3枚以上持てる。通常の補助語で区別できない縦移動だけ「直」を使う。
  if (
    !direction &&
    allowDragonStraight &&
    piece.kind === "rook" &&
    piece.promoted &&
    from.x === to.x
  ) {
    const straight = (origin: Position) => (origin.x === to.x ? "直" : "");
    const combined = (origin: Position) =>
      straight(origin) ? `${straight(origin)}${motion(origin)}` : "";
    if (unique("直", straight)) direction = "直";
    else if (unique(combined(from), combined)) direction = combined(from);
  }
  if (!direction) throw new Error("将棋の移動元を区別できません");
  return direction;
}
