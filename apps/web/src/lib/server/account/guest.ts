import { clientAddress } from "@tetraboard/client-address";
import { createGuest, type Session } from "./session";

interface GuestDeps {
  db: D1Database;
  limiter: { limit(options: { key: string }): Promise<{ success: boolean }> };
  now: number;
}

export async function guestResponse(
  request: Request,
  session: Session | null,
  { db, limiter, now }: GuestDeps,
): Promise<Response> {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (session !== null) return Response.json({ account: { id: session.accountId } }, { headers });

  const { success } = await limiter.limit({ key: `guest:${clientAddress(request) ?? "unknown"}` });
  if (!success) {
    // cloudflare.config.ts の period に合わせる。
    headers.set("Retry-After", "60");
    return new Response(null, { status: 429, headers });
  }

  const { accountId, setCookie } = await createGuest(db, request, now);
  headers.append("Set-Cookie", setCookie);
  return Response.json({ account: { id: accountId } }, { status: 201, headers });
}
