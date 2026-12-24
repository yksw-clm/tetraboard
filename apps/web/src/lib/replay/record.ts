import type { Placement } from "@tetraboard/game-core";
import type { RoomRecord } from "@tetraboard/realtime-api";

import type { PlayerProfile } from "#lib/profile/players.ts";

/** 公開レート。games はこの局を数えたあとの局数。 */
export type ReplaySeatRating =
  | { kind: "change"; before: number; after: number; games: number }
  | { kind: "cpu"; rating: number };

export interface ReplayRated {
  /** 数字を出さない局（旧版から移した局、レート戦を開いていないゲーム）は null。 */
  seats: readonly (ReplaySeatRating | null)[] | null;
  /** レートに入らなかった局。seats が null でないときだけ真になりうる。 */
  excluded: boolean;
}

export interface ReplayRecord extends RoomRecord {
  profiles?: ReadonlyMap<string, PlayerProfile>;
  publicId: string;
  origin: "room" | "legacy";
  startedAt: number;
  endedAt: number;
  viewerSeat: number | null;
  viewerPremium: boolean;
  rated: ReplayRated | null;
  /** D1 に保存した席ごとの順位とチーム。再生した結果と照らす。 */
  placements: readonly Placement[];
}
