import { shogi } from "../src/index.ts";
import { play, type BenchLevel, type Turn } from "./game.ts";

const reasons = ["early", "middle", "late", "widest", "mostInHand", "inCheck"] as const;
type Reason = (typeof reasons)[number];

function handCount({ view }: Turn): number {
  return (
    Object.values(view.hands.south).reduce((a, b) => a + b, 0) +
    Object.values(view.hands.north).reduce((a, b) => a + b, 0)
  );
}

function encodeTurn(turn: Turn): Buffer {
  return Buffer.from(JSON.stringify(turn));
}

function pack(turn: Turn) {
  return {
    data: encodeTurn(turn),
    ply: turn.view.moveNumber,
    legal: turn.view.legalActions.length,
    held: handCount(turn),
    checked: turn.view.turn !== null && turn.view.checks[turn.view.turn],
  };
}

export function buildCorpus(quick: boolean) {
  const initial = shogi.initialState(shogi.defaultSettings, 2);
  const start = shogi.apply(initial, { type: "started", at: 0, sides: ["south", "north"] });
  // 各局面は計測の直前に復元し、局面集全体を JS ヒープに展開しない。
  const corpus = [encodeTurn({ view: shogi.view(start, { kind: "seat", seat: 0 }), seat: 0 })];
  const groups = [
    { name: "random", games: 3, seed: 99, levels: [0, 0] },
    { name: "lv1-lv1", games: 5, seed: 102, levels: [1, 1] },
    { name: "lv3-lv2", games: 12, seed: 200, levels: [3, 2] },
    { name: "lv2-lv2", games: 12, seed: 300, levels: [2, 2] },
  ] as const satisfies ReadonlyArray<{
    name: string;
    games: number;
    seed: number;
    levels: readonly [BenchLevel, BenchLevel];
  }>;

  const summary = groups.map(({ name, games, seed, levels }) => {
    const totalGames = quick ? 1 : games;
    const counts = { early: 0, middle: 0, late: 0, widest: 0, mostInHand: 0, inCheck: 0 };
    let positions = 0;
    let checkedPositions = 0;
    let maxLegal = 0;
    let maxHeld = 0;
    let maxPly = 0;

    for (let index = 0; index < totalGames; index++) {
      const grid: ReturnType<typeof pack>[] = [];
      let widest: Turn | undefined;
      let mostInHand: Turn | undefined;
      let inCheck: Turn | undefined;
      let heldMax = -1;
      for (const turn of play(seed + index, (seat) => levels[(seat + index) % 2]!)) {
        const { view } = turn;
        if (view.moveNumber % 4 === 0 && view.moveNumber > 0) grid.push(pack(turn));
        if (!widest || view.legalActions.length > widest.view.legalActions.length) widest = turn;
        const held = handCount(turn);
        if (held > heldMax) {
          mostInHand = turn;
          heldMax = held;
        }
        if (
          view.turn &&
          view.checks[view.turn] &&
          (!inCheck || view.legalActions.length > inCheck.view.legalActions.length)
        ) {
          inCheck = turn;
        }
      }

      const ranked = (fraction: number) => grid[Math.floor((grid.length - 1) * fraction)];
      const selected: Record<Reason, ReturnType<typeof pack> | undefined> = {
        early: grid[Math.min(5, Math.floor((grid.length - 1) * 0.12))],
        middle: ranked(0.48),
        late: ranked(0.85),
        widest: widest && pack(widest),
        mostInHand: mostInHand && pack(mostInHand),
        inCheck: inCheck && pack(inCheck),
      };
      const seen = new Set([0]);
      for (const reason of reasons) {
        const entry = selected[reason];
        if (!entry || entry.ply === 0) continue;
        counts[reason]++;
        if (seen.has(entry.ply)) continue;
        seen.add(entry.ply);
        corpus.push(entry.data);
        positions++;
        checkedPositions += Number(entry.checked);
        maxLegal = Math.max(maxLegal, entry.legal);
        maxHeld = Math.max(maxHeld, entry.held);
        maxPly = Math.max(maxPly, entry.ply);
      }
    }
    return {
      name,
      games: totalGames,
      seed,
      positions,
      counts,
      checkedPositions,
      maxLegal,
      maxHeld,
      maxPly,
    };
  });
  return { corpus, summary: { initial: 1, groups: summary } };
}
