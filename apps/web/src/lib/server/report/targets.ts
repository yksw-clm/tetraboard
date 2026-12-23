import { coverKind } from "#lib/images/kinds.ts";
import type { ReportReason } from "#lib/report/reasons.ts";
import type { ChatMessage, RoomSnapshot } from "@tetraboard/realtime-api";

type RoomTarget =
  | { kind: "room_name"; roomId: string }
  | { kind: "account"; roomId: string; accountId: string }
  | { kind: "chat_message"; roomId: string; messageId: string };

export type Target = RoomTarget | { kind: "board_post"; postId: string };

export type ResolvedTarget = {
  targetId: string;
  targetAccountId: string | null;
  dedupKey: string;
  snapshot: object;
  avatarImage?: string | null;
  coverImage?: string | null;
};

type TargetResolvers = {
  [Kind in RoomTarget["kind"]]: (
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
        ...(body.kind === "text"
          ? { kind: body.kind, text: body.text }
          : { kind: body.kind, stamp: body.stamp }),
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

export async function readBoardReportTarget(db: D1Database, reporterId: string, postId: string) {
  return db
    .prepare(`
    SELECT EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?1) AS member,
      p.author_account_id, p.body, p.created_at, p.seq,
      t.id AS topic_id, t.kind AS topic_kind, t.title, t.game_id
    FROM (SELECT 1)
    LEFT JOIN board_posts p ON p.id = ?2 AND p.deleted_at IS NULL
    LEFT JOIN board_topics t ON t.id = p.topic_id
  `)
    .bind(reporterId, postId)
    .first<{
      member: number;
      author_account_id: string | null;
      body: string;
      created_at: number;
      seq: number;
      topic_id: number;
      topic_kind: string;
      title: string | null;
      game_id: string | null;
    }>();
}
