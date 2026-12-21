/**
 * ロビーと OGP の盤の絵（GameArt）の局面を、各ゲームの規則で作る。
 * 初期局面から、種を固定した乱数で CPU どうしに決まった手数を指させ、
 * 毎手 `decide` が受け付けることを確かめる。結果を `src/lib/lobby/game-art-positions.ts` に書き出す。
 * 使い方: `bun run --filter @tetraboard/web game-art`
 */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import { gomoku } from "@tetraboard/gomoku";
import { reversi } from "@tetraboard/reversi";
import { shogi } from "@tetraboard/shogi";

type AnyGame = GameDefinition<GameTypes>;

/** mulberry32。種が同じなら同じ列を返す。 */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Played {
  readonly view: unknown;
  readonly actions: readonly { seat: number; action: unknown }[];
}

/** 初期局面から `plies` 手を指す。どの手も規則（decide）が受け付けなければ例外を投げる。 */
export function play(
  game: AnyGame,
  seatCount: number,
  plies: number,
  seed: number,
  levelIndex = 0,
): Played {
  const random = seeded(seed);
  const ctx = { now: 0, random };
  let state = game.initialState(game.defaultSettings, seatCount);
  for (const event of game.setup(state, ctx)) state = game.apply(state, event);
  const actions: { seat: number; action: unknown }[] = [];
  for (let ply = 0; ply < plies; ply++) {
    if (game.outcome(state) !== null) throw new Error(`${game.id}: ${ply} 手目で終局した`);
    const seat = game.pendingSeats(state)[0];
    if (seat === undefined) throw new Error(`${game.id}: ${ply} 手目で手番がない`);
    const level = game.cpu!.levels[levelIndex];
    const action = game.cpu!.choose(game.view(state, { kind: "seat", seat }), seat, level, random);
    if (action === null) throw new Error(`${game.id}: ${ply} 手目で CPU が手を返さない`);
    const decision = game.decide(state, seat, action, ctx);
    if (!decision.ok) throw new Error(`${game.id}: ${ply} 手目を規則が断った`);
    for (const event of decision.events) state = game.apply(state, event);
    actions.push({ seat, action });
  }
  if (game.outcome(state) !== null) throw new Error(`${game.id}: 終局した局面は使わない`);
  return { view: game.view(state, { kind: "spectator" }), actions };
}

const sides = ["south", "west", "north", "east"] as const;

type ShogiPiece = { side: string; kind: string; promoted: boolean } | null;

function shogiPieces(board: readonly (readonly ShogiPiece[])[], angle: (side: string) => number) {
  return board.flatMap((row, y) =>
    row.flatMap((piece, x) =>
      piece
        ? [
            {
              x,
              y,
              kind: piece.kind,
              ...(piece.promoted ? { promoted: true } : {}),
              angle: angle(piece.side),
            },
          ]
        : [],
    ),
  );
}

function stones(board: readonly (number | null)[], size: number, color: (seat: number) => string) {
  return board.flatMap((seat, index) =>
    seat === null ? [] : [{ x: index % size, y: Math.floor(index / size), color: color(seat) }],
  );
}

/** 盤の手数と種。見栄えのする中盤になるように選び、変えたら絵が変わる。 */
export const recipes = {
  "four-shogi": { game: fourShogi as unknown as AnyGame, seats: 4, plies: 24, seed: 1, level: 0 },
  shogi: { game: shogi as unknown as AnyGame, seats: 2, plies: 16, seed: 1, level: 0 },
  "four-reversi": {
    game: fourReversi as unknown as AnyGame,
    seats: 4,
    plies: 16,
    seed: 1,
    level: 0,
  },
  reversi: { game: reversi as unknown as AnyGame, seats: 2, plies: 14, seed: 1, level: 0 },
  // 五目並べは弱い CPU だと石が散るので、強めの CPU で対局らしい形にする。
  "four-gomoku": { game: fourGomoku as unknown as AnyGame, seats: 4, plies: 20, seed: 1, level: 2 },
  gomoku: { game: gomoku as unknown as AnyGame, seats: 2, plies: 16, seed: 1, level: 1 },
} as const;

function run(id: keyof typeof recipes) {
  const { game, seats, plies, seed, level } = recipes[id];
  return play(game, seats, plies, seed, level).view as Record<string, unknown>;
}

export function positions() {
  const fs = run("four-shogi") as { board: ShogiPiece[][] };
  const sg = run("shogi") as { board: ShogiPiece[][] };
  const fr = run("four-reversi") as { board: (number | null)[]; colors: string[] };
  const rv = run("reversi") as { board: (number | null)[]; black: number };
  const fg = run("four-gomoku") as { board: (number | null)[]; colors: string[] };
  const gm = run("gomoku") as { board: (number | null)[]; black: number };
  return {
    "four-shogi": shogiPieces(fs.board, (side) => sides.indexOf(side as never) * 90),
    shogi: shogiPieces(sg.board, (side) => (side === "south" ? 0 : 180)),
    "four-reversi": stones(fr.board, 8, (seat) => fr.colors[seat]!),
    reversi: stones(rv.board, 8, (seat) => (seat === rv.black ? "black" : "white")),
    "four-gomoku": stones(fg.board, 15, (seat) => fg.colors[seat]!),
    gomoku: stones(gm.board, 15, (seat) => (seat === gm.black ? "black" : "white")),
  };
}

const sizes = {
  "four-shogi": 9,
  shogi: 9,
  "four-reversi": 8,
  reversi: 8,
  "four-gomoku": 15,
  gomoku: 15,
} as const;

/** 駒や石の重心（盤の幅を 1 とした 0〜1）。ロビーの札の切り抜きをここに合わせる。 */
export function focus(placed: ReturnType<typeof positions>) {
  return Object.fromEntries(
    Object.entries(placed).map(([id, list]) => {
      const size = sizes[id as keyof typeof sizes];
      const mean = (pick: (p: { x: number; y: number }) => number) =>
        Math.round((list.reduce((sum, p) => sum + pick(p) + 0.5, 0) / list.length / size) * 1000) /
        1000;
      return [id, { x: mean((p) => p.x), y: mean((p) => p.y) }];
    }),
  ) as Record<keyof typeof sizes, { x: number; y: number }>;
}

export function render() {
  const placed = positions();
  return `// このファイルは scripts/game-art.ts が作る。手で直さない。\n// 各ゲームの規則で初期局面から CPU どうしに指させた実際の局面（ADR 0076）。\nexport const gameArtPositions = ${JSON.stringify(placed, null, 2)} as const;\n\n/** 駒や石の重心。ロビーの札の切り抜きの中心にする。 */\nexport const gameArtFocus = ${JSON.stringify(focus(placed), null, 2)} as const;\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = new URL("../src/lib/lobby/game-art-positions.ts", import.meta.url);
  const body = render();
  await writeFile(output, body);
  execFileSync("bunx", ["oxfmt", fileURLToPath(output)], { stdio: "inherit" });
  console.log("game-art-positions.ts を書き出しました。");
}
