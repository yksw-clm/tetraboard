import { coverKind } from "#lib/images/kinds.ts";
import type { ReportReason } from "#lib/report/reasons.ts";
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
  coverImage?: string | null;
};

type TargetResolvers = {
  [Kind in Target["kind"]]: (
    target: Extract<Target, { kind: Kind }>,
    snapshot: RoomSnapshot,
    ...details: Kind extends "chat_message"
      ? [message: ChatMessage, playerName: string]
      : Kind extends "account"
        ? [
            playerName: string,
            avatarImage: string | null,
            coverImage: string | null,
            reason: ReportReason,
          ]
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
  account(
    { roomId, accountId },
    { seats, name, gameId, status },
    playerName,
    avatarImage,
    coverImage,
    reason,
  ) {
    const seat = seats.findIndex(
      (occupant) => occupant?.kind === "human" && occupant.playerId === accountId,
    );
    if (seat === -1 || (reason === coverKind.reportReason && !coverImage)) return null;
    const accountKey = `account:${roomId}:${accountId}:${playerName}:${avatarImage ?? ""}`;
    // カバー画像の理由は旧版にないため、その理由にだけ別の鍵を使う（ADR 0140）。
    const dedupKey =
      reason === coverKind.reportReason ? `${reason}:${coverImage}:${accountKey}` : accountKey;
    return {
      targetId: accountId,
      targetAccountId: accountId,
      dedupKey,
      coverImage,
      avatarImage,
      snapshot: { name: playerName, avatarImage, seat, roomName: name, gameId, status },
    };
  },
};
