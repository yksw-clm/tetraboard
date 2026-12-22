import type { ChatMessage, RoomSnapshot } from "@tetraboard/realtime-api";

export type Target =
  | { kind: "room_name"; roomId: string }
  | { kind: "account"; roomId: string; accountId: string }
  | { kind: "chat_message"; roomId: string; messageId: string };

type ResolvedTarget = {
  targetId: string;
  targetAccountId: string | null;
  dedupKey: string;
  snapshot: object;
  avatarImage?: string | null;
};

type TargetResolvers = {
  [Kind in Target["kind"]]: (
    target: Extract<Target, { kind: Kind }>,
    snapshot: RoomSnapshot,
    ...details: Kind extends "chat_message"
      ? [message: ChatMessage, playerName: string]
      : Kind extends "account"
        ? [playerName: string, avatarImage: string | null]
        : []
  ) => ResolvedTarget | null;
};

export const resolveTarget: TargetResolvers = {
  chat_message(
    { roomId },
    { name, gameId, status },
    { id, playerId, seat, sentAt, ...body },
    playerName,
  ) {
    return {
      targetId: id,
      targetAccountId: playerId,
      dedupKey: `chat_message:${roomId}:${id}`,
      snapshot: {
        name: playerName,
        messageId: id,
        playerId,
        seat,
        ...body,
        sentAt,
        roomName: name,
        gameId,
        status,
      },
    };
  },
  room_name({ roomId }, { name, gameId, status, hostId }) {
    return {
      targetId: roomId,
      targetAccountId: null,
      dedupKey: `room_name:${roomId}`,
      snapshot: { name, gameId, status, hostId },
    };
  },
  account({ roomId, accountId }, { seats, name, gameId, status }, playerName, avatarImage) {
    const seat = seats.findIndex(
      (occupant) => occupant?.kind === "human" && occupant.playerId === accountId,
    );
    if (seat === -1) return null;
    return {
      targetId: accountId,
      targetAccountId: accountId,
      dedupKey: `account:${roomId}:${accountId}:${playerName}:${avatarImage ?? ""}`,
      avatarImage,
      snapshot: { name: playerName, avatarImage, seat, roomName: name, gameId, status },
    };
  },
};
