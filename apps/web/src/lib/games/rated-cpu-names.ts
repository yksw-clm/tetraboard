import { ratedCpuNames as fourReversiNames } from "@tetraboard/four-reversi/rated-cpu-names";
import { ratedCpuNames as fourShogiNames } from "@tetraboard/four-shogi/rated-cpu-names";
import { ratedCpuNames as reversiNames } from "@tetraboard/reversi/rated-cpu-names";
import { ratedCpuNames as shogiNames } from "@tetraboard/shogi/rated-cpu-names";

export function ratedCpuName(gameId: string, tierId: string): string | undefined {
  if (gameId === "four-shogi" && Object.hasOwn(fourShogiNames, tierId)) {
    return fourShogiNames[tierId];
  }
  if (gameId === "four-reversi" && Object.hasOwn(fourReversiNames, tierId)) {
    return fourReversiNames[tierId];
  }
  if (gameId === "reversi" && Object.hasOwn(reversiNames, tierId)) {
    return reversiNames[tierId];
  }
  if (gameId === "shogi" && Object.hasOwn(shogiNames, tierId)) {
    return shogiNames[tierId];
  }
}
