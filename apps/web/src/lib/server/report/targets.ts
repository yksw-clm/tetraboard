import type { RoomSnapshot } from "@tetraboard/realtime-api";

export type Target =
  | { kind: "room_name"; roomId: string }
  | { kind: "account"; roomId: string; accountId: string };

type ResolvedTarget = {
  targetId: string;
  targetAccountId: string | null;
  dedupKey: string;
  snapshot: object;
};

type TargetResolvers = {
  [Kind in Target["kind"]]: (
    target: Extract<Target, { kind: Kind }>,
    snapshot: RoomSnapshot,
  ) => ResolvedTarget | null;
};

export const resolveTarget: TargetResolvers = {
  room_name({ roomId }, { name, gameId, status, hostId }) {
    return {
      targetId: roomId,
      targetAccountId: null,
      dedupKey: `room_name:${roomId}`,
      snapshot: { name, gameId, status, hostId },
    };
  },
  account({ roomId, accountId }, { seats, name, gameId, status }) {
    const seat = seats.findIndex(
      (occupant) => occupant?.kind === "human" && occupant.playerId === accountId,
    );
    if (seat === -1) return null;
    return {
      targetId: accountId,
      targetAccountId: accountId,
      dedupKey: `account:${roomId}:${accountId}`,
      snapshot: { seat, roomName: name, gameId, status },
    };
  },
};
