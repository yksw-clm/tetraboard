import { clientAddress } from "@tetraboard/client-address";
import { parseFeedbackBody, parseFeedbackKind } from "#lib/feedback/kinds.ts";
import type { Session } from "../account/session";
import { readBody } from "../read-body";
import { cleanupFeedback } from "./retention";

interface FeedbackDeps {
  db: D1Database;
  limiter: { limit(options: { key: string }): Promise<{ success: boolean }> };
  now(): number;
  newId(): string;
}

const NO_STORE = { "Cache-Control": "no-store" };
const HOUR_MS = 3_600_000;

function json(body: object, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

function limited(retryAfter: number): Response {
  return Response.json(
    { error: { code: "feedback_limit" } },
    { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfter) } },
  );
}

function parsePage(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > 200 ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[?#\\\s\p{Cc}]/u.test(value)
  )
    return null;
  return value;
}

function isDimension(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10_000;
}

function parseViewport(value: unknown): string | null {
  if (
    !value ||
    typeof value !== "object" ||
    !("width" in value) ||
    !("height" in value) ||
    !isDimension(value.width) ||
    !isDimension(value.height)
  )
    return null;
  return `${value.width}x${value.height}`;
}

export async function feedbackResponse(
  request: Request,
  session: Session | null,
  { db, limiter, now, newId }: FeedbackDeps,
): Promise<Response> {
  const input = await readBody(request, false);
  const kind = parseFeedbackKind(input?.kind);
  const body = parseFeedbackBody(input?.body);
  if (!kind || !body || (kind === "suspension" && !session?.suspension))
    return json({ error: { code: "invalid_request" } }, 400);
  if (!session) return json({ error: { code: "unauthenticated" } }, 401);

  const { success } = await limiter.limit({
    key: `feedback:${clientAddress(request) ?? "unknown"}`,
  });
  if (!success) return limited(60);

  const createdAt = now();
  const [, inserted, sender] = await db.batch([
    cleanupFeedback(db, createdAt),
    db
      .prepare(`INSERT INTO feedback (id, account_id, kind, body, page, user_agent, viewport, created_at)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
      WHERE EXISTS (SELECT 1 FROM accounts WHERE id = ?2) AND NOT EXISTS (
        SELECT 1 FROM feedback WHERE account_id = ?2 AND created_at > ?9 LIMIT 1 OFFSET 9
      )`)
      .bind(
        newId(),
        session.accountId,
        kind,
        body,
        parsePage(input?.page),
        request.headers.get("User-Agent")?.slice(0, 300) ?? null,
        parseViewport(input?.viewport),
        createdAt,
        createdAt - HOUR_MS,
      ),
    db.prepare("SELECT 1 FROM accounts WHERE id = ?").bind(session.accountId),
  ]);
  if (!sender!.results.length) return json({ error: { code: "unauthenticated" } }, 401);
  return inserted!.meta.changes > 0 ? json({ status: "accepted" }, 201) : limited(3600);
}
