import { ratedCpuRatings as fourReversiRatings } from "@tetraboard/four-reversi/rated-cpu-ratings";
import { ratedCpuRatings as fourShogiRatings } from "@tetraboard/four-shogi/rated-cpu-ratings";
import { ratedCpuRatings as reversiRatings } from "@tetraboard/reversi/rated-cpu-ratings";
import { ratedCpuRatings as shogiRatings } from "@tetraboard/shogi/rated-cpu-ratings";

export function ratedCpuRating(gameId: string, tierId: string): number | undefined {
  if (gameId === "four-shogi" && Object.hasOwn(fourShogiRatings, tierId)) {
    return fourShogiRatings[tierId];
  }
  if (gameId === "four-reversi" && Object.hasOwn(fourReversiRatings, tierId)) {
    return fourReversiRatings[tierId];
  }
  if (gameId === "reversi" && Object.hasOwn(reversiRatings, tierId)) {
    return reversiRatings[tierId];
  }
  if (gameId === "shogi" && Object.hasOwn(shogiRatings, tierId)) {
    return shogiRatings[tierId];
  }
}
