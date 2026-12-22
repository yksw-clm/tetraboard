import type { Placement } from "@tetraboard/game-core";
import type { RoomRecord } from "@tetraboard/realtime-api";

import type { PlayerProfile } from "#lib/profile/players.ts";

export interface ReplayRecord extends RoomRecord {
  profiles?: ReadonlyMap<string, PlayerProfile>;
  publicId: string;
  origin: "room" | "legacy";
  startedAt: number;
  endedAt: number;
  viewerSeat: number | null;
  viewerPremium: boolean;
  /** D1 に保存した席ごとの順位とチーム。再生した結果と照らす。 */
  placements: readonly Placement[];
}
