import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { parseReportNote, reportReasons } from "#lib/report/reasons.ts";
import type { Session } from "../account/session";
import { readBody } from "../read-body";
import { isRoomId } from "../room/room-id";
import { resolveTarget, type Target } from "./targets";

interface ReportDeps {
  db: D1Database;
  rooms: { getByName(name: string): Pick<GameRoomRpc, "snapshot"> };
  now(): number;
  newId(): string;
}

const NO_STORE = { "Cache-Control": "no-store" };
const HOUR_MS = 3_600_000;
const REPORT_LIMIT = 5;

function json(body: object, status: number): Response {
  const headers = status === 429 ? { ...NO_STORE, "Retry-After": "3600" } : NO_STORE;
  return Response.json(body, { status, headers });
}

function parseTarget(input: unknown): Target | null {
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
  { db, rooms, now, newId }: ReportDeps,
): Promise<Response> {
  const body = await readBody(request, false);
  const target = parseTarget(body?.target);
  const reason = target && reportReasons[target.kind].find((value) => value === body?.reason);
  const note = parseReportNote(body?.note);
  if (!target || !reason || note === undefined) {
    return json({ error: { code: "invalid_request" } }, 400);
  }
  if (session === null) return json({ error: { code: "unauthenticated" } }, 401);

  const reporterId = session.accountId;
  const { roomId, kind } = target;
  if (kind === "account" && target.accountId === reporterId) {
    return json({ error: { code: "cannot_report_self" } }, 400);
  }
  const room = await rooms.getByName(roomId).snapshot({ playerId: reporterId });
  if (!room.ok) return json({ error: { code: "target_not_found" } }, 404);
  const resolved =
    target.kind === "room_name"
      ? resolveTarget.room_name(target, room.value)
      : resolveTarget.account(target, room.value);
  if (resolved === null) return json({ error: { code: "target_not_found" } }, 404);

  const { targetId, targetAccountId, dedupKey, snapshot } = resolved;
  const createdAt = now();
  // 件数の確認と書き込みを同じ SQL にして、同時に送っても上限を超えないようにする。
  // 書かなかったときは、同じ通報があるかで重複と上限を見分ける。
  const [insert, existing] = await db.batch([
    db
      .prepare(
        `INSERT INTO reports (
        id, reporter_id, target_kind, target_id, target_account_id, room_id,
        game_id, snapshot, reason, note, dedup_key, created_at
      )
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12
      WHERE NOT EXISTS (
        SELECT 1 FROM reports WHERE reporter_id = ?2 AND dedup_key = ?11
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
        room.value.gameId,
        JSON.stringify(snapshot),
        reason,
        note,
        dedupKey,
        createdAt,
        createdAt - HOUR_MS,
        REPORT_LIMIT - 1,
      ),
    db
      .prepare("SELECT 1 FROM reports WHERE reporter_id = ? AND dedup_key = ?")
      .bind(reporterId, dedupKey),
  ]);
  if (insert!.meta.changes > 0) return json({ status: "accepted" }, 201);
  if (existing!.results.length > 0) return json({ status: "accepted" }, 200);
  return json({ error: { code: "report_limit" } }, 429);
}
