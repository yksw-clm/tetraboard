import { fourShogi } from "@tetraboard/four-shogi";
import { fourReversi } from "@tetraboard/four-reversi";
import type { TimeControl } from "@tetraboard/game-core";

export const tournamentSettings = new Map<string, (timeControl: TimeControl) => unknown>([
  [
    fourShogi.id,
    (timeControl) => ({
      ...fourShogi.defaultSettings,
      mode: "singles",
      threePlayerAttackProhibited: true,
      timeControl,
    }),
  ],
  [
    fourReversi.id,
    (timeControl) => ({ ...fourReversi.defaultSettings, mode: "singles", timeControl }),
  ],
]);
