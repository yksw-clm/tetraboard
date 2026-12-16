import { clientAddress } from "@tetraboard/client-address";

interface RequestDeps {
  readonly limiter: { limit(options: { key: string }): Promise<{ success: boolean }> };
  readonly rooms: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
}

export function rateLimitKey(request: Request): string {
  return `ws:${clientAddress(request) ?? "unknown"}`;
}

export async function handleRequest(
  request: Request,
  { limiter, rooms }: RequestDeps,
): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/ws/")) return new Response(null, { status: 404 });

  const { success } = await limiter.limit({ key: rateLimitKey(request) });
  if (success === false) {
    // cloudflare.config.ts の period に合わせる。
    const retryAfter = "60";
    return new Response(null, { status: 429, headers: { "Retry-After": retryAfter } });
  }

  const segment = /^\/ws\/rooms\/([^/]+)$/.exec(path)?.[1];
  if (request.method !== "GET" || segment === undefined) {
    return new Response(null, { status: 404 });
  }

  let roomId: string;
  try {
    roomId = decodeURIComponent(segment);
  } catch {
    return new Response(null, { status: 404 });
  }
  return rooms.getByName(roomId).fetch(request);
}
