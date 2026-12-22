import { fourShogi } from "../../../../packages/four-shogi/src/index.ts";
import { handPieceKinds, sides } from "../../../../packages/four-shogi/src/engine/types.ts";
import { object, type Row } from "../jsonl.ts";
import { gomokuClock } from "./gomoku.ts";
import type { ReadGame } from "./matches.ts";
import { readShogiPosition, rebuildShogi, shogiSeats } from "./shogi-replay.ts";

export function ratedFourShogi({ fourShogiRating, settings, game }: Row): boolean {
  if (
    fourShogiRating == null ||
    !object(settings) ||
    settings.mode !== "singles" ||
    settings.threePlayerAttackProhibited !== true ||
    !object(game) ||
    !object(game.result) ||
    game.result.mode !== "singles"
  )
    return false;
  // 旧版の eligibleSkillMatch が使うレート戦の持ち時間。
  const clock = settings.timeControl;
  return (
    object(clock) &&
    ((clock.mainTimeMs === 0 && clock.byoyomiMs === 30_000) ||
      (clock.mainTimeMs === 180_000 && clock.byoyomiMs === 0))
  );
}
export const readFourShogi: ReadGame = (record, initial, events, players, at) => {
  const assigned = shogiSeats(sides, players);
  if (!assigned) return "seats";
  const settings =
    object(record.settings) &&
    fourShogi.parseSettings({
      mode: record.settings.mode,
      threePlayerAttackProhibited: record.settings.threePlayerAttackProhibited,
      timeControl: gomokuClock(record.settings),
    });
  if (!settings) return "settings";
  if (record.fourShogiRating != null && !ratedFourShogi(record)) return "rated_settings";
  if (
    initial.mode !== settings.mode ||
    initial.threePlayerAttackProhibited !== settings.threePlayerAttackProhibited
  )
    return "initial";
  const final = readShogiPosition(record.game, sides, handPieceKinds);
  if (
    !final ||
    final.mode !== settings.mode ||
    final.threePlayerAttackProhibited !== settings.threePlayerAttackProhibited ||
    final.result.mode !== settings.mode
  )
    return "result";
  const { reason, standings, winner } = final.result;
  const ranks = new Map<unknown, number>();
  if (settings.mode === "singles") {
    if (
      !["last_player", "no_survivors", "repetition", "agreement", "no_humans"].some(
        (r) => r === reason,
      ) ||
      !Array.isArray(standings) ||
      standings.length !== 4
    )
      return "result";
    for (const entry of standings) {
      if (!object(entry) || ![1, 2, 3, 4].some((rank) => rank === entry.rank)) return "result";
      ranks.set(entry.side, Number(entry.rank));
    }
    if (!sides.every((side) => ranks.has(side))) return "result";
  } else if (
    !["team_eliminated", "simultaneous_mate", "repetition", "agreement"].some(
      (r) => r === reason,
    ) ||
    (winner !== null && winner !== "south-north" && winner !== "west-east")
  )
    return "result";
  return rebuildShogi(
    fourShogi,
    settings,
    assigned,
    players,
    initial,
    final,
    events,
    { type: "started", at, sides: assigned },
    at,
    ({ result }) =>
      result !== null &&
      result.reason === reason &&
      (result.mode === "singles"
        ? result.standings.every(({ side, rank }) => ranks.get(side) === rank)
        : result.winner === winner),
    false,
    reason === "no_humans" ? { type: "legacyEnded", at, reason } : undefined,
  );
};
