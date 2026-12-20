import type { RoomRecord } from "@tetraboard/realtime-api";

export interface ReplayRecord extends RoomRecord {
  publicId: string;
  startedAt: number;
  endedAt: number;
  viewerSeat: number | null;
}
