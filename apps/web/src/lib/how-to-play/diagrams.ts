import type { Side } from "@tetraboard/four-shogi";
import type { BoardStone, Square } from "@tetraboard/stone-ui/colors";
import { pieceAngle, sides, unrotate } from "#lib/games/four-shogi/presentation.ts";
import { pieceAngle as shogiAngle, rotate as rotateShogi } from "#lib/games/shogi/presentation.ts";

export type Diagram =
  | {
      type: "shogi";
      caption: string;
      pieces: readonly Piece[];
      marks?: Square[];
      selected?: Square;
      lastMove?: Square;
      check?: Square;
      compass?: boolean;
      order?: boolean;
      crop?: boolean;
    }
  | {
      type: "reversi";
      caption: string;
      stones: readonly BoardStone[];
      marks?: Square[];
      lastMove?: Square;
    }
  | {
      type: "gomoku";
      caption: string;
      stones: readonly BoardStone[];
      highlights?: Square[];
      forbidden?: Square[];
      lastMove?: Square;
    };

type Kind = "king" | "rook" | "gold" | "silver" | "pawn" | "bishop" | "knight" | "lance";
type Placement = readonly [x: number, y: number, kind: Kind];
type Piece = Square & { kind: Kind; angle: number; promoted?: boolean; eliminated?: boolean };

function fourPiece(side: Side, [x, y, kind]: Placement): Piece {
  return { ...unrotate({ x, y }, side), kind, angle: pieceAngle(side, "south") };
}

const fourSetup: Placement[] = [
  [4, 8, "king"],
  [4, 7, "rook"],
  [3, 8, "gold"],
  [5, 8, "gold"],
  [2, 8, "silver"],
  [6, 8, "silver"],
  [3, 7, "pawn"],
  [5, 7, "pawn"],
  [4, 6, "pawn"],
];
export const fourShogiInitial = sides.flatMap((side) => fourSetup.map((p) => fourPiece(side, p)));

const backRank: Kind[] = [
  "lance",
  "knight",
  "silver",
  "gold",
  "king",
  "gold",
  "silver",
  "knight",
  "lance",
];
const shogiSetup: Placement[] = [
  ...backRank.map((kind, x): Placement => [x, 8, kind]),
  [1, 7, "bishop"],
  [7, 7, "rook"],
  ...backRank.map((_, x): Placement => [x, 6, "pawn"]),
];
export const shogiInitial = (["south", "north"] as const).flatMap((side) =>
  shogiSetup.map(([x, y, kind]) => ({
    ...rotateShogi({ x, y }, side),
    kind,
    angle: shogiAngle(side, "south"),
  })),
);

export const checkFrom = { x: 6, y: 5 };
export const checkTo = { x: 6, y: 4 };
export const eastKing = { x: 8, y: 4 };
export const checkPieces = [
  ...sides.map((side) => fourPiece(side, [4, 8, "king"])),
  fourPiece("west", [4, 6, "pawn"]),
  { ...checkTo, kind: "rook", angle: pieceAngle("south", "south") } as const,
];
export const eliminatedPieces = fourShogiInitial.map((piece) =>
  piece.angle === pieceAngle("east", "south") ? { ...piece, eliminated: true } : piece,
);
export const promotionPieces = [
  ...sides.map((side) => fourPiece(side, [4, 8, "king"])),
  fourPiece("south", [4, 2, "silver"]),
];
export const promotionMarks = Array.from({ length: 27 }, (_, i) => ({
  x: i % 9,
  y: Math.floor(i / 9),
}));

const orthogonal = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
];
const diagonal = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];
const center = { x: 4, y: 4 };
function moveDiagram(
  kind: Kind,
  caption: string,
  steps: number[][],
  rays: number[][] = [],
  promoted = false,
): Diagram {
  const offsets = [
    ...steps,
    ...rays.flatMap(([dx = 0, dy = 0]) => [
      [dx, dy],
      [dx * 2, dy * 2],
    ]),
  ];
  return {
    type: "shogi",
    caption,
    crop: true,
    selected: center,
    pieces: [{ ...center, kind, angle: shogiAngle("south", "south"), promoted }],
    marks: offsets.map(([x = 0, y = 0]) => ({ x: center.x + x, y: center.y + y })),
  };
}
export const fourShogiMoves = [
  moveDiagram("king", "王 — 縦・横・斜めに 1 マス", [...orthogonal, ...diagonal]),
  moveDiagram("rook", "飛車 — 縦か横に、駒にぶつかるまで", [], orthogonal),
  moveDiagram("rook", "龍 — 飛車の動きと斜め 1 マス", diagonal, orthogonal, true),
  moveDiagram("gold", "金 — 縦横と斜め前に 1 マス", [...orthogonal, [-1, -1], [1, -1]]),
  moveDiagram("silver", "銀 — 前と斜めに 1 マス", [[0, -1], ...diagonal]),
  moveDiagram("pawn", "歩 — 前に 1 マス", [[0, -1]]),
];
export const shogiMoves = [
  ...fourShogiMoves,
  moveDiagram("bishop", "角 — 斜めに、駒にぶつかるまで", [], diagonal),
  moveDiagram("bishop", "馬 — 角の動きと縦横 1 マス", orthogonal, diagonal, true),
  moveDiagram("knight", "桂 — 前に 2 マス、横に 1 マスの位置へ跳ぶ", [
    [-1, -2],
    [1, -2],
  ]),
  moveDiagram("lance", "香 — 前に、駒にぶつかるまで", [], [[0, -1]]),
];

export const reversiInitial: BoardStone[] = [
  { x: 3, y: 3, color: "white" },
  { x: 4, y: 3, color: "black" },
  { x: 3, y: 4, color: "black" },
  { x: 4, y: 4, color: "white" },
];
export const reversiMarks = [
  { x: 3, y: 2 },
  { x: 2, y: 3 },
  { x: 5, y: 4 },
  { x: 4, y: 5 },
];
export const reversiMove = { x: 3, y: 2 };
export const reversiAfter: BoardStone[] = [
  { ...reversiMove, color: "black" },
  ...reversiInitial.map((stone): BoardStone =>
    stone.x === 3 ? { ...stone, color: "black" } : stone,
  ),
];

export const fourReversiInitial: BoardStone[] = [
  { x: 3, y: 2, color: "black" },
  { x: 3, y: 3, color: "red" },
  { x: 4, y: 3, color: "black" },
  { x: 5, y: 3, color: "blue" },
  { x: 2, y: 4, color: "red" },
  { x: 3, y: 4, color: "white" },
  { x: 4, y: 4, color: "blue" },
  { x: 4, y: 5, color: "white" },
];
export const fourReversiMove = { x: 4, y: 6 };
export const fourReversiMarks = [
  { x: 2, y: 3 },
  { x: 6, y: 3 },
  { x: 2, y: 5 },
  { x: 3, y: 5 },
  fourReversiMove,
];
export const fourReversiAfter: BoardStone[] = [
  ...fourReversiInitial.map((stone): BoardStone =>
    stone.x === 4 ? { ...stone, color: "black" } : stone,
  ),
  { ...fourReversiMove, color: "black" },
];
export const fourReversiOpeningMove = { x: 2, y: 3 };
export const fourReversiBlocked: BoardStone[] = [
  ...fourReversiInitial.map((stone): BoardStone =>
    stone.x === 3 && stone.y === 3 ? { ...stone, color: "black" } : stone,
  ),
  { ...fourReversiOpeningMove, color: "black" },
];
export const fourReversiForbidden = { x: 1, y: 4 };

export const emptyGomoku: BoardStone[] = [];
export const five = Array.from({ length: 5 }, (_, i): BoardStone => ({
  x: 5 + i,
  y: 7,
  color: "black",
}));
export const six = [...five, { x: 10, y: 7, color: "black" } as const];
export const teamFive = five.map((stone, i): BoardStone => ({
  ...stone,
  color: i % 2 === 0 ? "black" : "red",
}));
const whiteStones: BoardStone[] = [
  { x: 4, y: 3, color: "white" },
  { x: 6, y: 3, color: "white" },
  { x: 7, y: 4, color: "white" },
  { x: 10, y: 4, color: "white" },
  { x: 11, y: 5, color: "white" },
  { x: 11, y: 8, color: "white" },
];
const redStones: BoardStone[] = [
  { x: 3, y: 9, color: "red" },
  { x: 4, y: 10, color: "red" },
  { x: 8, y: 10, color: "red" },
  { x: 11, y: 10, color: "red" },
  { x: 9, y: 11, color: "red" },
];
const blueStones: BoardStone[] = [
  { x: 3, y: 5, color: "blue" },
  { x: 4, y: 6, color: "blue" },
  { x: 10, y: 6, color: "blue" },
  { x: 11, y: 7, color: "blue" },
  { x: 9, y: 9, color: "blue" },
];

export const gomokuFive: Diagram = {
  type: "gomoku",
  stones: [...five, ...whiteStones.slice(0, 4)],
  highlights: five,
  lastMove: five[4],
  caption: "黒が右端に置いて、横にちょうど 5 つつながった例",
};
export const fourGomokuSix: Diagram = {
  type: "gomoku",
  stones: [...six, ...whiteStones.slice(0, 5), ...redStones, ...blueStones],
  highlights: six,
  lastMove: six[5],
  caption: "黒の石が横に 6 つつながって完成した例",
};
export const fourGomokuTeamFive: Diagram = {
  type: "gomoku",
  stones: [...teamFive, ...whiteStones.slice(0, 2), ...blueStones.slice(0, 2)],
  highlights: teamFive,
  lastMove: teamFive[4],
  caption: "黒と赤の石が横に 5 つつながってチームの勝ち",
};
const forbidden = [{ x: 7, y: 7 }];
export const gomokuForbidden: Diagram[] = [
  {
    name: "三三",
    positions: [
      [6, 7],
      [8, 7],
      [7, 6],
      [7, 8],
    ],
  },
  {
    name: "四四",
    positions: [
      [5, 7],
      [6, 7],
      [8, 7],
      [7, 5],
      [7, 6],
      [7, 8],
    ],
  },
  {
    name: "長連",
    positions: [
      [4, 7],
      [5, 7],
      [6, 7],
      [8, 7],
      [9, 7],
    ],
  },
].map(({ name, positions }) => ({
  type: "gomoku",
  caption: `${name} — × の交点は黒の禁手`,
  forbidden,
  stones: [
    ...positions.map(([x = 0, y = 0]): BoardStone => ({ x, y, color: "black" })),
    ...whiteStones.slice(0, positions.length),
  ],
}));
