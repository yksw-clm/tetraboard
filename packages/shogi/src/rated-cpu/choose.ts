import type { Seat } from "@tetraboard/game-core";
import { decode, encode, SearchPosition } from "../cpu/position.ts";
import type { ShogiAction, ShogiView } from "../rules.ts";
import { resetWork, stopCountingWork, readWork } from "../work.ts";
import { WIN } from "../cpu/evaluate.ts";
import { bookMove } from "./book.ts";
import { searchRoot, type Evaluator, type SearchConfig } from "./search.ts";

export type TierConfig = SearchConfig & {
  readonly temperature: number;
  /** この手数（0 始まりの手の番号）より前は、定跡の手を選ぶ。 */
  readonly bookPlies: number;
  /** この手数より前は、最善からの幅と温度を広げて、序盤の手を散らす。 */
  readonly openingPlies: number;
  readonly openingMargin: number;
  readonly openingTemperature: number;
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
    const legal = view.legalActions.map(encode);
    if (view.moveNumber < config.bookPlies && view.repetitionActions.length === 0) {
      const move = bookMove(position.hash, position.checkHash, new Set(legal), random);
      if (move !== null) return { action: decode(move), depth: 0, work: 0 };
    }
    const opening = view.moveNumber < config.openingPlies;
    const margin = opening ? Math.max(config.margin, config.openingMargin) : config.margin;
    const temperature = opening
      ? Math.max(config.temperature, config.openingTemperature)
      : config.temperature;
    // 4 回目の同じ局面で終わる手は、読まずに結果の点を使う。
    const repetitionScores = new Map(
      view.repetitionActions.map(({ action, outcome }) => [
        encode(action),
        outcome === "win" ? WIN - 1 : outcome === "loss" ? -WIN + 1 : 0,
      ]),
    );
    const { scores, depth } = searchRoot(
      position,
      legal,
      { ...config, margin },
      evaluate,
      view.moveNumber,
      repetitionScores,
    );
    const work = readWork();
    const best = scores[0]!;
    const weighted = scores
      .filter(({ score }) => score >= best.score - margin)
      .map(({ move, score }) => ({
        move,
        weight: Math.exp((score - best.score) / Math.max(1, temperature)),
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
