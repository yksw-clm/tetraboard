import { ratedCpuRatings as fourShogiRatings } from "@tetraboard/four-shogi/rated-cpu-ratings";

export function ratedCpuRating(gameId: string, tierId: string): number | undefined {
  if (gameId === "four-shogi" && Object.hasOwn(fourShogiRatings, tierId)) {
    return fourShogiRatings[tierId];
  }
}
