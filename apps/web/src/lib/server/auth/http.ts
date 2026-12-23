import { logError } from "@tetraboard/error-log";
import type { EndSessionInput, GameRoomRpc, MatchQueueRpc } from "@tetraboard/realtime-api";
import { clientAddress } from "@tetraboard/client-address";
import { writeUsage, type UsageDataset } from "@tetraboard/usage-events";
import { getAccount } from "../account/account";
import { readCookie, setCookie } from "../account/cookie";
import type { Session } from "../account/session";
import { readAccountSeats } from "../room/account-seats";
import { authRedirect, beginLogin, readLogin } from "./flow";
import { completeLogin } from "./login";
import type { LoginProvider } from "./providers";

export async function startLogin(request: Request, provider: LoginProvider | undefined) {
  if (!provider) return new Response(null, { status: 404 });
  const form = await request.formData().catch(() => null);
  if (!form) return new Response(null, { status: 400 });
  return beginLogin(request, provider, form.get("returnTo"));
}

export async function callback(
  db: D1Database,
  request: Request,
  session: Session | null,
  providerId: string,
  provider: LoginProvider | undefined,
  limiter: { limit(options: { key: string }): Promise<{ success: boolean }> },
  now?: number,
  usage?: UsageDataset,
) {
  const url = new URL(request.url);
  const clear = setCookie(request, "login", "", 0);
  const fail = (reason: string) => authRedirect(`/login?error=${reason}`, [clear]);
  if (url.searchParams.has("error")) return fail("cancelled");
  const flow = readLogin(request, providerId);
  if (!flow || flow.state !== url.searchParams.get("state")) return fail("expired");
  const code = url.searchParams.get("code");
  if (!code || !provider) return fail("failed");
  try {
    const { success } = await limiter.limit({
      key: `login:${clientAddress(request) ?? "unknown"}`,
    });
    if (!success) return fail("rate_limited");
    const subject = await provider.subject({
      code,
      codeVerifier: flow.codeVerifier,
      redirectUri: flow.redirectUri,
    });
    const result = await completeLogin({
      db,
      request,
      session,
      token: readCookie(request, "session"),
      provider: provider.id,
      subject,
      returnTo: flow.returnTo,
      now: now ?? Date.now(),
    });
    if (result.result !== undefined) {
      writeUsage(usage, { name: "login", provider: provider.id, result: result.result });
    }
    return authRedirect(result.location, [clear, ...result.cookies]);
  } catch {
    return fail("failed");
  }
}

interface LogoutSockets {
  rooms: { getByName(name: string): Pick<GameRoomRpc, "endSession"> };
  queues: { getByName(name: string): Pick<MatchQueueRpc, "endSession"> };
  waitUntil(promise: Promise<void>): void;
}

async function closeRoomSessions(
  db: D1Database,
  rooms: LogoutSockets["rooms"],
  input: EndSessionInput,
) {
  let seats: Awaited<ReturnType<typeof readAccountSeats>>;
  try {
    seats = await readAccountSeats(db, input.playerId);
  } catch {
    logError("logout_end_session_failed", { entry: "readAccountSeats" });
    return;
  }
  await Promise.all(
    seats.map(async ({ room_id: roomId }) => {
      try {
        await rooms.getByName(roomId).endSession(input);
      } catch {
        logError("logout_end_session_failed", { roomId });
      }
    }),
  );
}

async function closeQueueSession(queues: LogoutSockets["queues"], input: EndSessionInput) {
  try {
    await queues.getByName("rated").endSession(input);
  } catch {
    logError("logout_end_session_failed", { entry: "MatchQueue.endSession" });
  }
}

export async function logout(
  db: D1Database,
  request: Request,
  session: Session | null,
  { rooms, queues, waitUntil }: LogoutSockets,
) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  const account = await getAccount(db, session);
  if (account.state === "guest") return new Response(null, { status: 403, headers });
  if (account.state === "member") {
    if (session) {
      const { tokenHash } = session;
      await db
        .prepare("DELETE FROM sessions WHERE token_hash = ? AND account_id = ?")
        .bind(tokenHash, account.id)
        .run();
      const input = { playerId: account.id, session: tokenHash };
      waitUntil(closeRoomSessions(db, rooms, input));
      waitUntil(closeQueueSession(queues, input));
    }
    headers.append("Set-Cookie", setCookie(request, "session", "", 0));
    headers.append("Set-Cookie", setCookie(request, "guest-merge", "", 0));
  }
  return new Response(null, { status: 204, headers });
}
