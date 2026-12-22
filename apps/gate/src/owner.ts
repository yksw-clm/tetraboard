import { clientAddress } from "@tetraboard/client-address";
import { readBody } from "./body.ts";
import { htmlHeaders, leavePage, ownerPage } from "./html.ts";

export const ownerCookie = "__Host-tb-gate-owner";
const lifetimeSeconds = 10800;
const cookieAttributes = "; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=";
const encoder = new TextEncoder();
const privateHeaders = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

export function ownerNotFound(): Response {
  return new Response(null, { status: 404, headers: privateHeaders });
}

function hash(value: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", encoder.encode(value));
}

export async function matchesOwnerKey(provided: string, expected: string): Promise<boolean> {
  const [left, right] = await Promise.all([hash(provided), hash(expected)]);
  return crypto.subtle.timingSafeEqual(left, right);
}

async function signature(key: string, expiry: string): Promise<string> {
  const hmac = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", hmac, encoder.encode("tb-gate-owner:v1:" + expiry));
  return btoa(String.fromCharCode(...new Uint8Array(mac)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function cookieParts(request: Request): string[] {
  return request.headers.get("Cookie")?.split(";") ?? [];
}

function isOwnerCookie(cookie: string): boolean {
  return cookie.trimStart().startsWith(ownerCookie + "=");
}

export async function hasOwnerCookie(request: Request, key: string, now: number): Promise<boolean> {
  const cookies = cookieParts(request).filter(isOwnerCookie);
  if (cookies.length !== 1) return false;
  const token = cookies[0]!.trim().slice(ownerCookie.length + 1);
  const parts = /^([1-9][0-9]{0,15})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!parts) return false;
  const expiry = parts[1]!;
  const mac = parts[2]!;
  const expiresAt = Number(expiry);
  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= now ||
    expiresAt > now + lifetimeSeconds * 1000
  )
    return false;

  const expected = await signature(key, expiry);
  return crypto.subtle.timingSafeEqual(encoder.encode(mac), encoder.encode(expected));
}

export function withoutOwnerCookie(request: Request): Request {
  const cookies = cookieParts(request).filter((part) => !isOwnerCookie(part));
  const headers = new Headers(request.headers);
  if (cookies.length) headers.set("Cookie", cookies.join(";"));
  else headers.delete("Cookie");
  return new Request(request, { headers });
}

function redirectWithCookie(value: string, maxAge: number): Response {
  return new Response(null, {
    status: 303,
    headers: {
      ...privateHeaders,
      Location: "/",
      "Set-Cookie": ownerCookie + "=" + value + cookieAttributes + maxAge,
    },
  });
}

export async function handleOwner(
  request: Request,
  url: URL,
  key: string,
  limiter: Limiter,
  now: number,
): Promise<Response> {
  const html = { ...htmlHeaders, ...privateHeaders };
  if (request.headers.has("Upgrade")) return ownerNotFound();
  if (url.pathname === "/_gate/owner/leave") {
    if (request.method !== "GET" && request.method !== "POST") return ownerNotFound();
    if (request.method === "GET") return new Response(leavePage(), { headers: html });
    if (request.headers.get("Origin") !== url.origin)
      return new Response(null, { status: 403, headers: privateHeaders });
    return redirectWithCookie("", 0);
  }
  if (url.pathname !== "/_gate/owner") return ownerNotFound();
  if (request.method === "GET") return new Response(ownerPage(false), { headers: html });
  if (request.method !== "POST") return ownerNotFound();

  const { success } = await limiter.limit({ key: clientAddress(request) ?? "unknown" });
  if (!success)
    return new Response(null, { status: 429, headers: { ...privateHeaders, "Retry-After": "60" } });
  if (request.headers.get("Origin") !== url.origin)
    return new Response(null, { status: 403, headers: privateHeaders });
  const failed = () => new Response(ownerPage(true), { status: 403, headers: html });
  const contentType = request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/x-www-form-urlencoded") return failed();

  const body = await readBody(request.body, 1024).catch(() => null);
  if (!body) return failed();
  const params = new URLSearchParams(new TextDecoder().decode(body));
  const keys = params.getAll("key");
  if (keys.length !== 1 || !(await matchesOwnerKey(keys[0]!, key))) return failed();

  const expiry = String(now + lifetimeSeconds * 1000);
  return redirectWithCookie(expiry + "." + (await signature(key, expiry)), lifetimeSeconds);
}
