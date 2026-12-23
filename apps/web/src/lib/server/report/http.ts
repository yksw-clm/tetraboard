import { isBoardId } from "#lib/board/id.ts";
import { clientAddress } from "@tetraboard/client-address";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { pageReportReasons, parseReportNote, reportReasons } from "#lib/report/reasons.ts";
import { findPublicPlayer, isPublicPlayerOwner } from "#lib/server/profile/public-player.ts";
import { readProfileDetails } from "#lib/server/profile/details.ts";
import { readCover } from "#lib/server/profile/cover.ts";
import { loadOwnProfile } from "#lib/server/profile/players.ts";
import type { Session } from "../account/session";
import { readBody } from "../read-body";
import { isRoomId } from "../room/room-id";
import {
  readBoardReportTarget,
  resolvePageReportTarget,
  resolveTarget,
  type ResolvedTarget,
  type Target,
} from "./targets";

import { cleanupReports, REPORT_RETENTION_MS } from "./retention";

interface ReportDeps {
  db: D1Database;
  rooms: { getByName(name: string): Pick<GameRoomRpc, "snapshot" | "chatMessage"> };
  limiter: { limit(options: { key: string }): Promise<{ success: boolean }> };
  now(): number;
  newId(): string;
}

const NO_STORE = { "Cache-Control": "no-store" };
const HOUR_MS = 3_600_000;
const REPORT_LIMIT = 5;

function json(body: object, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

/** retryAfter は秒。接続元の上限は cloudflare.config.ts の period、アカウントの上限は 1 時間。 */
function limited(retryAfter: number): Response {
  return Response.json(
    { error: { code: "report_limit" } },
    { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfter) } },
  );
}

function parseTarget(input: unknown): Target | null {
  if (
    input &&
    typeof input === "object" &&
    "kind" in input &&
    input.kind === "account" &&
    !("roomId" in input)
  ) {
    return "accountId" in input && typeof input.accountId === "string" && input.accountId !== ""
      ? { kind: input.kind, accountId: input.accountId }
      : null;
  }
  if (input && typeof input === "object" && "kind" in input && input.kind === "board_post") {
    return "postId" in input && isBoardId(input.postId) && !("roomId" in input)
      ? { kind: input.kind, postId: input.postId.toLowerCase() }
      : null;
  }
  if (
    input === null ||
    typeof input !== "object" ||
    !("kind" in input) ||
    !("roomId" in input) ||
    typeof input.roomId !== "string" ||
    !isRoomId(input.roomId)
  ) {
    return null;
  }
  const { kind, roomId } = input;
  if (kind === "room_name") return { kind, roomId };
  if (
    kind === "chat_message" &&
    "messageId" in input &&
    typeof input.messageId === "string" &&
    input.messageId.trim().length > 0 &&
    input.messageId.length <= 64
  ) {
    return { kind, roomId, messageId: input.messageId };
  }
  if (
    kind === "account" &&
    "accountId" in input &&
    typeof input.accountId === "string" &&
    input.accountId !== ""
  ) {
    return { kind, roomId, accountId: input.accountId };
  }
  return null;
}

export async function reportResponse(
  request: Request,
  session: Session | null,
  { db, rooms, limiter, now, newId }: ReportDeps,
): Promise<Response> {
  if (session?.suspension) return json({ error: { code: "account_suspended" } }, 403);
  const body = await readBody(request, false);
  const target = parseTarget(body?.target);
  const reasons =
    target?.kind === "account" && target.roomId === undefined
      ? pageReportReasons
      : target && reportReasons[target.kind];
  const reason = reasons?.find((value) => value === body?.reason);
  const note = parseReportNote(body?.note);
  if (!target || !reason || note === undefined) {
    return json({ error: { code: "invalid_request" } }, 400);
  }
  if (session === null) return json({ error: { code: "unauthenticated" } }, 401);

  const reporterId = session.accountId;
  const { kind } = target;
  const roomId = kind === "board_post" ? null : (target.roomId ?? null);
  if (kind === "account" && target.roomId !== undefined && target.accountId === reporterId) {
    return json({ error: { code: "cannot_report_self" } }, 400);
  }
  // ゲストは作り直せるので、アカウントごとの上限の前に、接続元ごとの短い窓の上限をかける。
  const { success } = await limiter.limit({
    key: `report:${clientAddress(request) ?? "unknown"}`,
  });
  if (!success) return limited(60);
  let createdAt: number;
  let resolved: ResolvedTarget | null;
  let gameId: string | null;
  if (target.kind === "board_post") {
    const { postId } = target;
    const post = await readBoardReportTarget(db, reporterId, postId);
    if (!post?.member) return json({ error: { code: "login_required" } }, 403);
    if (!post.author_account_id) return json({ error: { code: "target_not_found" } }, 404);
    if (post.author_account_id === reporterId) {
      return json({ error: { code: "cannot_report_self" } }, 400);
    }
    createdAt = now();
    const { name } = await loadOwnProfile(db, post.author_account_id);
    gameId = post.game_id;
    resolved = {
      targetId: postId,
      targetAccountId: post.author_account_id,
      dedupKey: `board_post:${postId}`,
      snapshot: {
        name,
        body: post.body,
        createdAt: post.created_at,
        topicId: post.topic_id,
        topicKind: post.topic_kind,
        seq: post.seq,
        title: post.seq === 1 && post.topic_kind !== "tournament" ? post.title : null,
      },
    };
  } else if (target.kind === "account" && target.roomId === undefined) {
    const member = await db
      .prepare("SELECT 1 FROM account_identities WHERE account_id = ? LIMIT 1")
      .bind(reporterId)
      .first();
    if (!member) return json({ error: { code: "login_required" } }, 403);
    createdAt = now();
    const player = await findPublicPlayer(db, target.accountId, false, createdAt);
    if (player.kind !== "player") return json({ error: { code: "target_not_found" } }, 404);
    if (await isPublicPlayerOwner(db, reporterId, player.id)) {
      return json({ error: { code: "cannot_report_self" } }, 400);
    }
    gameId = null;
    resolved = resolvePageReportTarget(player, await readCover(db, player.id, createdAt), reason);
  } else {
    const rpc = rooms.getByName(target.roomId);
    const room = await rpc.snapshot({ playerId: reporterId });
    if (!room.ok) return json({ error: { code: "target_not_found" } }, 404);
    createdAt = now();
    gameId = room.value.gameId;
    switch (target.kind) {
      case "room_name":
        resolved = resolveTarget.room_name(target, room.value);
        break;
      case "account": {
        const [{ name, avatar }, coverImage, { message }] = await Promise.all([
          loadOwnProfile(db, target.accountId),
          readCover(db, target.accountId, createdAt),
          readProfileDetails(db, target.accountId),
        ]);
        resolved = resolveTarget.account(
          target,
          room.value,
          name,
          avatar.kind === "image" ? avatar.id : null,
          coverImage,
          reason,
          message,
        );
        break;
      }
      case "chat_message": {
        const message = await rpc.chatMessage({ messageId: target.messageId });
        if (!message.ok) return json({ error: { code: "target_not_found" } }, 404);
        if (message.value.playerId === reporterId) {
          return json({ error: { code: "cannot_report_self" } }, 400);
        }
        resolved = resolveTarget.chat_message(
          target,
          room.value,
          message.value,
          (await loadOwnProfile(db, message.value.playerId)).name,
        );
        break;
      }
    }
  }
  if (resolved === null) return json({ error: { code: "target_not_found" } }, 404);

  const { targetId, targetAccountId, dedupKey, snapshot, avatarImage, coverImage } = resolved;
  // 件数の確認と書き込みを同じ SQL にして、同時に送っても上限を超えないようにする。
  // 書かなかったときは、送り主の有無と通報の重複を同じ batch で確かめる。
  const written = await db.batch([
    ...cleanupReports(db, createdAt, { reporterId, dedupKey }),
    db
      .prepare(
        `INSERT INTO reports (
        id, reporter_id, target_kind, target_id, target_account_id, room_id,
        game_id, snapshot, reason, note, dedup_key, created_at, avatar_image, cover_image
      )
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?16, ?17
      WHERE EXISTS (SELECT 1 FROM accounts WHERE id = ?2) AND NOT EXISTS (
        SELECT 1 FROM reports WHERE reporter_id = ?2 AND dedup_key = ?11 AND created_at >= ?15
      ) AND NOT EXISTS (
        SELECT 1 FROM reports WHERE reporter_id = ?2 AND created_at > ?13
        LIMIT 1 OFFSET ?14
      )
      ON CONFLICT (reporter_id, dedup_key) DO NOTHING`,
      )
      .bind(
        newId(),
        reporterId,
        kind,
        targetId,
        targetAccountId,
        roomId,
        gameId,
        JSON.stringify(snapshot),
        reason,
        note,
        dedupKey,
        createdAt,
        createdAt - HOUR_MS,
        REPORT_LIMIT - 1,
        createdAt - REPORT_RETENTION_MS,
        avatarImage ?? null,
        coverImage ?? null,
      ),
    db
      .prepare("SELECT 1 FROM reports WHERE reporter_id = ? AND dedup_key = ? AND created_at >= ?")
      .bind(reporterId, dedupKey, createdAt - REPORT_RETENTION_MS),
    db.prepare("SELECT 1 FROM accounts WHERE id = ?").bind(reporterId),
  ]);
  const [insert, existing, sender] = written.slice(-3);
  if (!sender!.results.length) return json({ error: { code: "unauthenticated" } }, 401);
  if (insert!.meta.changes > 0) return json({ status: "accepted" }, 201);
  if (existing!.results.length > 0) return json({ status: "accepted" }, 200);
  return limited(3600);
}
