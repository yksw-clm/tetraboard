import { logError } from "@tetraboard/error-log";
import type { Outcome } from "@tetraboard/game-core";
import type { SeatOccupant } from "@tetraboard/realtime-api";
import { matchPoints, type SeatPoints } from "@tetraboard/tournament";

import { tournamentGames } from "./games.ts";

export interface TournamentPoint extends SeatPoints {
  readonly accountId: string;
}

export function tournamentPoints(
  matchId: string,
  gameId: string,
  players: readonly SeatOccupant[],
  outcome: Outcome<unknown>,
): TournamentPoint[] {
  try {
    const game = tournamentGames.get(gameId);
    if (game === undefined) throw new Error("大会のゲームが不明");
    const forfeits = game.forfeits(outcome.detail);
    const points = matchPoints(
      outcome.placements.map(({ seat, rank }) => ({
        seat,
        rank,
        forfeit: forfeits.get(seat) ?? null,
      })),
    );
    return points.flatMap((point) => {
      const player = players[point.seat];
      return player?.kind === "human" ? [{ ...point, accountId: player.playerId }] : [];
    });
  } catch {
    logError("tournament_points_error", { matchId, gameId });
    return [];
  }
}
