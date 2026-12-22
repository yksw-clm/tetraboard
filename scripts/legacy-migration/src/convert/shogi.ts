import { shogi, type ShogiState } from "../../../../packages/shogi/src/index.ts";
import { handPieceKinds, sides } from "../../../../packages/shogi/src/engine/types.ts";
import { object, type Row } from "../jsonl.ts";
import { gomokuClock } from "./gomoku.ts";
import type { ReadGame } from "./matches.ts";
import { readShogiPosition, rebuildShogi, shogiSeats } from "./shogi-replay.ts";

const reasons = [
  "resigned",
  "left",
  "timeout",
  "disconnected",
  "checkmate",
  "no_legal_actions",
  "perpetual_check",
  "impasse",
  "invalid_declaration",
  "repetition",
  "declaration",
  "move_limit",
];

export const readShogi: ReadGame = (record, initial, events, players, at) => {
  const assigned = shogiSeats(sides, players);
  if (!assigned) return "seats";
  const settings =
    object(record.settings) && shogi.parseSettings({ timeControl: gomokuClock(record.settings) });
  if (!settings) return "settings";
  const final = readShogiPosition(record.game, sides, handPieceKinds);
  if (!final) return "result";
  const { reason, winner } = final.result;
  if (
    !reasons.some((value) => value === reason) ||
    (winner !== null && !sides.some((side) => side === winner))
  )
    return "result";
  return rebuildShogi(
    shogi,
    settings,
    assigned,
    players,
    initial,
    final,
    events,
    { type: "started", at, sides: assigned },
    at,
    (state) => compareShogiResult(state, final.result),
    true,
  );
};

export function compareShogiResult(state: ShogiState, { reason, winner }: Row) {
  if (state.result !== null && state.result.reason === reason && state.result.winner === winner)
    return true;
  // 4 回目の局面まで両者が王手を続けた場合だけ、旧版の先手負けを引分に替える。
  return (
    reason === "perpetual_check" &&
    winner === "north" &&
    state.result?.reason === "repetition" &&
    Object.values(state.repetitions).some(
      ({ count, nonChecks }) =>
        count === 4 && sides.every((side) => state.nonChecks[side] === nonChecks[side]),
    ) &&
    "mutual_perpetual_check"
  );
}
