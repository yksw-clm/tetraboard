import type { Placement } from "@tetraboard/game-core";
import type { RoomRecord } from "@tetraboard/realtime-api";

export interface ReplayRecord extends RoomRecord {
  publicId: string;
  startedAt: number;
  endedAt: number;
  viewerSeat: number | null;
  /** D1 に保存した席ごとの順位とチーム。再生した結果と照らす。 */
  placements: readonly Placement[];
}
