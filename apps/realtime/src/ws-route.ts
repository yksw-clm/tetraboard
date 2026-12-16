interface RequestDeps {
  readonly limiter: { limit(options: { key: string }): Promise<{ success: boolean }> };
  readonly rooms: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
}

export function rateLimitKey(request: Request): string {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return "ws:unknown";
  if (!ip.includes(":") || /[^0-9a-f:.]/i.test(ip)) return `ws:${ip}`;

  // URL の IPv6 パーサーで、IPv4 埋め込みを含む表記を正規化する。
  const address = URL.parse(`http://[${ip}]/`);
  if (address === null) return `ws:${ip}`;

  const [head = "", tail] = address.hostname.slice(1, -1).split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(":") : [];
    groups.push(...Array<string>(8 - groups.length - rest.length).fill("0"), ...rest);
  }
  const [, , , , , , high, low] = groups;
  if (
    groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff" &&
    high !== undefined &&
    low !== undefined
  ) {
    const first = Number.parseInt(high, 16);
    const second = Number.parseInt(low, 16);
    return `ws:${first >>> 8}.${first & 0xff}.${second >>> 8}.${second & 0xff}`;
  }
  return `ws:${groups.slice(0, 4).join(":")}::/64`;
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
