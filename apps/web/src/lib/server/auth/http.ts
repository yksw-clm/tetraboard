import { logError } from "@tetraboard/error-log";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { clientAddress } from "@tetraboard/client-address";
import { writeUsage, type UsageDataset } from "@tetraboard/usage-events";
import { getAccount } from "../account/account";
import { readCookie, setCookie } from "../account/cookie";
import { legacyGuestHash } from "../account/legacy-guest";
import type { Session } from "../account/session";
import { readBody } from "../read-body";
import { readAccountSeats } from "../room/account-seats";
import { endSessionInBackground, type SessionSockets } from "./end-session";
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
  sockets?: SessionSockets,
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
      ...(sockets === undefined ? {} : { sockets }),
    });
    if (result.result !== undefined) {
      writeUsage(usage, { name: "login", provider: provider.id, result: result.result });
    }
    return authRedirect(result.location, [clear, ...result.cookies]);
  } catch {
    return fail("failed");
  }
}

interface LogoutSockets extends SessionSockets {
  rooms: { getByName(name: string): Pick<GameRoomRpc, "endSession" | "isPlaying"> };
}

const playingCheckMs = 1500;

async function hasPlayingSeat(db: D1Database, rooms: LogoutSockets["rooms"], playerId: string) {
  const result = Promise.withResolvers<boolean>();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    logError("logout_playing_check_failed", { entry: "timeout" });
    result.resolve(false);
  }, playingCheckMs);

  const check = async () => {
    const seats = await readAccountSeats(db, playerId);
    if (timedOut) return;
    await Promise.all(
      seats.map(async ({ room_id: roomId, playerIds }) => {
        await Promise.all(
          playerIds.map(async (seatedPlayerId) => {
            try {
              if (await rooms.getByName(roomId).isPlaying({ playerId: seatedPlayerId })) {
                result.resolve(true);
              }
            } catch {
              logError("logout_playing_check_failed", { entry: "GameRoom.isPlaying" });
            }
          }),
        );
      }),
    );
  };

  void check()
    .catch(() => {
      logError("logout_playing_check_failed", { entry: "readAccountSeats" });
    })
    .then(() => result.resolve(false));
  return result.promise.finally(() => clearTimeout(timer));
}

export async function logout(
  db: D1Database,
  request: Request,
  session: Session | null,
  sockets: LogoutSockets,
) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  const account = await getAccount(db, session);
  if (account.state === "guest") return new Response(null, { status: 403, headers });
  if (account.state === "member") {
    const body = await readBody(request, true);
    if (body?.check === true && (await hasPlayingSeat(db, sockets.rooms, account.id))) {
      return Response.json({ error: { code: "playing" } }, { status: 409, headers });
    }
    if (session) {
      const { tokenHash } = session;
      const deleteSession = db.prepare(
        "DELETE FROM sessions WHERE token_hash = ? AND account_id = ?",
      );
      const current = deleteSession.bind(tokenHash, account.id);
      const legacyHash = await legacyGuestHash(request);
      if (legacyHash === null) {
        await current.run();
      } else {
        await db.batch([current, deleteSession.bind(legacyHash, account.id)]);
      }
      endSessionInBackground(db, sockets, { playerId: account.id, session: tokenHash });
    }
    headers.append("Set-Cookie", setCookie(request, "session", "", 0));
    headers.append("Set-Cookie", setCookie(request, "guest-merge", "", 0));
  }
  return new Response(null, { status: 204, headers });
}
