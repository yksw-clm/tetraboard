import type { AvatarRef } from "#lib/profile/avatars.ts";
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
  rated?: true;
  seats: { kind: "human" | "cpu" | "empty"; host: boolean; avatar?: AvatarRef; premium?: true }[];
  mode?: LobbyMode;
  threePlayerAttackProhibited?: boolean;
  timeControl?: TimeControl;
}

/**
 * 退室したばかりのルーム。公開ルームの索引はルームがあとから書くので、退室の直後に読んだ一覧では、
 * 出たルームがまだ「自分のルーム」に見えることがある。60 秒の間、そのルームを一覧から外す（ADR 0162）。
 */
const leftRooms = new Map<string, number>();

export const rememberLeftRoom = (roomId: string, now = Date.now()) => leftRooms.set(roomId, now);

/** 同じルームの席に戻ったら、外すのをやめる。 */
export const forgetLeftRoom = (roomId: string) => leftRooms.delete(roomId);

export const withoutLeftRooms = <T extends Pick<OpenRoom, "roomId" | "mine">>(
  rooms: T[],
  now = Date.now(),
): T[] =>
  rooms.filter((room) => !(room.mine && now - (leftRooms.get(room.roomId) ?? -1e15) < 60_000));
