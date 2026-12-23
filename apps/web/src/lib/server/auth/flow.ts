import { readCookie, setCookie } from "../account/cookie";
import { isSessionToken, randomToken } from "../account/session";
import { isRoomId } from "../room/room-id";
import type { LoginProvider } from "./providers";

export function safeReturnTo(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    /[\\\s]/u.test(value) ||
    value.startsWith("//")
  ) {
    return "/";
  }
  const url = new URL(value, "https://example.invalid");
  return url.pathname.startsWith("//") ? "/" : url.pathname + url.search + url.hash;
}

/**
 * 引き継ぎの確かめのあとに戻すルームのパス。同じサイトの `/rooms/{ルームの ID}` だけを受け、ほかは null を返す。
 */
export function roomReturnTo(value: unknown): string | null {
  const path = safeReturnTo(value);
  const roomId = /^\/rooms\/([^/?#]+)$/u.exec(path)?.[1];
  return roomId !== undefined && isRoomId(roomId) ? path : null;
}

export function redirectUri(request: Request, provider: string): string {
  return `${new URL(request.url).origin}/api/auth/callback/${provider}`;
}

export function beginLogin(request: Request, provider: LoginProvider, returnTo: unknown) {
  return beginAuthorization(request, provider, "login", encodeURIComponent(safeReturnTo(returnTo)));
}

export async function beginAuthorization(
  request: Request,
  provider: LoginProvider,
  cookie: "login" | "link",
  context: string,
) {
  const state = randomToken();
  const verifier = randomToken();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const codeChallenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const location = provider.authorizationUrl({
    redirectUri: redirectUri(request, provider.id),
    state,
    codeChallenge,
  });
  const value = [provider.id, state, verifier, context].join(".");
  return authRedirect(location.href, [setCookie(request, cookie, value, 600)]);
}

export function readLogin(request: Request, provider: string) {
  const parts = readCookie(request, "login")?.split(".");
  if (!parts) return null;
  const [id, state, codeVerifier, ...path] = parts;
  if (
    id !== provider ||
    !isSessionToken(state) ||
    !isSessionToken(codeVerifier) ||
    path.length === 0
  )
    return null;
  try {
    return {
      state,
      codeVerifier,
      returnTo: safeReturnTo(decodeURIComponent(path.join("."))),
      redirectUri: redirectUri(request, id),
    };
  } catch {
    return null;
  }
}

export function authRedirect(location: string, cookies: string[]) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}
