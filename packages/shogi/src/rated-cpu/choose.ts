import type { Seat } from "@tetraboard/game-core";
import { decode, encode, SearchPosition } from "../cpu/position.ts";
import type { ShogiAction, ShogiView } from "../rules.ts";
import { resetWork, stopCountingWork, readWork } from "../work.ts";
import { WIN } from "../cpu/evaluate.ts";
import { searchRoot, type Evaluator, type SearchConfig } from "./search.ts";

export type TierConfig = SearchConfig & {
  readonly temperature: number;
};

export type Choice = { action: ShogiAction | null; depth: number; work: number };

export function chooseRated(
  view: ShogiView,
  seat: Seat,
  config: TierConfig,
  evaluate: Evaluator,
  random: () => number,
): Choice {
  resetWork();
  try {
    if (view.status !== "playing" || view.sides?.[seat] !== view.turn) {
      return { action: null, depth: 0, work: 0 };
    }
    if (view.declaration?.eligible && view.declaration.outcome === "win") {
      return { action: { type: "declare" }, depth: 0, work: 0 };
    }
    if (view.legalActions.length === 0) return { action: null, depth: 0, work: 0 };
    if (view.legalActions.length === 1) {
      return { action: view.legalActions[0]!, depth: 0, work: 0 };
    }
    const position = new SearchPosition(view);
    // 4 回目の同じ局面で終わる手は、読まずに結果の点を使う。
    const fixed = new Map(
      view.repetitionActions.map(({ action, outcome }) => [
        encode(action),
        outcome === "win" ? WIN - 1 : outcome === "loss" ? -WIN + 1 : 0,
      ]),
    );
    const { scores, depth } = searchRoot(
      position,
      view.legalActions.map(encode),
      config,
      evaluate,
      view.moveNumber,
      fixed,
    );
    const work = readWork();
    const best = scores[0]!;
    const weighted = scores
      .filter(({ score }) => score >= best.score - config.margin)
      .map(({ move, score }) => ({
        move,
        weight: Math.exp((score - best.score) / Math.max(1, config.temperature)),
      }));
    if (weighted.length === 1) return { action: decode(best.move), depth, work };
    let remaining = random() * weighted.reduce((sum, { weight }) => sum + weight, 0);
    for (const { move, weight } of weighted) {
      remaining -= weight;
      if (remaining <= 0) return { action: decode(move), depth, work };
    }
    return { action: decode(best.move), depth, work };
  } finally {
    stopCountingWork();
  }
}
