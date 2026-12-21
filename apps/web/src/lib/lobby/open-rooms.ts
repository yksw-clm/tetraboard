import type { AvatarPresetId } from "#lib/profile/avatars.ts";
import type { TimeControl } from "@tetraboard/game-core";
import type { LobbyMode } from "./catalog";

export const openRoomsDependency = "app:open-rooms";

export interface OpenRoom {
  roomId: string;
  gameId: string;
  name: string;
  status: "waiting" | "playing";
  openSeats: number;
  mine: boolean;
  seats: { kind: "human" | "cpu" | "empty"; host: boolean; avatar?: AvatarPresetId }[];
  mode?: LobbyMode;
  timeControl?: TimeControl;
}
