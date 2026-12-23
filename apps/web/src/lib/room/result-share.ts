import type { Outcome, Seat } from "@tetraboard/game-core";
import type { SeatOccupant } from "@tetraboard/realtime-api";

export function resultShareText(input: {
  gameName: string;
  outcome: Outcome<unknown>;
  players: readonly SeatOccupant[];
  yourSeat: Seat | null;
  rated: boolean;
  tournament: boolean;
}): string {
  const {
    gameName,
    outcome: { placements },
    players,
    yourSeat,
    rated,
    tournament,
  } = input;
  const teams = placements.some((p) => p.team !== undefined);
  const place = tournament
    ? gameName + "の大会"
    : rated
      ? gameName + "のレート戦"
      : teams
        ? gameName + "（ダブルス）"
        : gameName;
  const own = placements.find((p) => p.seat === yourSeat);
  if (!own) return place + "の対局を観戦しました。棋譜で振り返れます。";
  const cpu =
    !rated &&
    !tournament &&
    players.every((player, seat) => seat === yourSeat || player.kind === "cpu");
  const prefix = place + (cpu ? "で CPU と対局して" : "で");
  const everyoneDrew = placements.every((p) => p.rank === own.rank);
  if (!teams && players.length > 2 && !everyoneDrew)
    return prefix + (own.rank === 1 ? "1位になりました！🏆" : own.rank + "位でした。");
  if (own.rank !== 1) return prefix + "負けました。次こそ！";
  const draw =
    everyoneDrew ||
    placements.some((p) => p.rank === 1 && (teams ? p.team !== own.team : p.seat !== own.seat));
  return prefix + (draw ? "引き分けでした。" : "勝ちました！🏆");
}
