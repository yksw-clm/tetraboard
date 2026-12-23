import { ratedCpuNames as fourShogiNames } from "@tetraboard/four-shogi/rated-cpu-names";

export function ratedCpuName(gameId: string, tierId: string): string | undefined {
  if (gameId === "four-shogi" && Object.hasOwn(fourShogiNames, tierId)) {
    return fourShogiNames[tierId];
  }
}
