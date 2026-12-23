import { tournamentCpuMedian } from "@tetraboard/tournament";
import { findGame } from "../games.ts";
import { closestTier } from "../rated/pairing.ts";
import { fourShogi } from "@tetraboard/four-shogi";
import { fourReversi } from "@tetraboard/four-reversi";
import type { ForfeitReason, TimeControl } from "@tetraboard/game-core";

function readForfeits(detail: unknown, shogi: boolean): ReadonlyMap<number, ForfeitReason> {
  const eliminations =
    detail !== null && typeof detail === "object" && "eliminations" in detail
      ? detail.eliminations
      : null;
  if (!Array.isArray(eliminations)) throw new Error("脱落の一覧がない");
  const forfeits = new Map<number, ForfeitReason>();
  for (const entry of eliminations) {
    if (entry === null || typeof entry !== "object") throw new Error("脱落の形が違う");
    const { seat, reason } = entry as { seat: number; reason: unknown };
    if (!Number.isInteger(seat) || seat < 0 || seat > 3) throw new Error("脱落の席が範囲外");
    switch (reason) {
      case "resigned":
      case "left":
      case "timeout":
      case "disconnected":
        forfeits.set(seat, reason);
        break;
      default:
        if (!shogi || (reason !== "checkmate" && reason !== "no_legal_actions")) {
          throw new Error("脱落の理由が不明");
        }
    }
  }
  return forfeits;
}

interface TournamentGame {
  cpuLevel: (mus: number[]) => unknown;
  settings: (timeControl: TimeControl) => unknown;
  forfeits: (detail: unknown) => ReadonlyMap<number, ForfeitReason>;
}

export const tournamentGames = new Map<string, TournamentGame>([
  [
    fourShogi.id,
    {
      settings: (timeControl) => ({
        ...fourShogi.defaultSettings,
        mode: "singles",
        threePlayerAttackProhibited: true,
        timeControl,
      }),
      forfeits: (detail) => readForfeits(detail, true),
      cpuLevel: (mus) => ({
        rated: closestTier(findGame(fourShogi.id)!.ratedCpu!.tiers, tournamentCpuMedian(mus)).id,
      }),
    },
  ],
  [
    fourReversi.id,
    {
      settings: (timeControl) => ({ ...fourReversi.defaultSettings, mode: "singles", timeControl }),
      forfeits: (detail) => readForfeits(detail, false),
      cpuLevel: () => 2,
    },
  ],
]);
