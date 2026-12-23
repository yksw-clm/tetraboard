import { clientAddress } from "@tetraboard/client-address";
import { TICKET_PROTOCOL } from "@tetraboard/realtime-api";
import { isQueueTicket } from "./queue/tickets.ts";
import { isQueueOpen } from "./rated/open.ts";
import { START_SWITCH_NAME, START_SWITCH_PAUSE_MS, type StartSwitch } from "./start-switch.ts";
import { readTicket } from "./ticket-request.ts";

type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

interface StartSwitchDeps {
  readonly key: string | undefined;
  readonly limiter: Limiter;
  readonly switches: { getByName(name: string): DurableObjectStub<StartSwitch> };
}

interface RequestDeps {
  readonly limiter: Limiter;
  readonly rooms: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  readonly queues?: RequestDeps["rooms"];
  readonly tournaments?: RequestDeps["rooms"];
  readonly startSwitch?: StartSwitchDeps;
}

export function rateLimitKey(request: Request): string {
  return `ws:${clientAddress(request) ?? "unknown"}`;
}

function notFound(): Response {
  return new Response(null, { status: 404 });
}

function rateLimited(): Response {
  // cloudflare.config.ts の period に合わせる。
  return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
}

async function matchesKey(request: Request, key: string): Promise<boolean> {
  const supplied = /^Bearer +([^\s]+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (supplied === undefined) return false;
  const encoder = new TextEncoder();
  const [expectedHash, suppliedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(key)),
    crypto.subtle.digest("SHA-256", encoder.encode(supplied)),
  ]);
  return crypto.subtle.timingSafeEqual(expectedHash, suppliedHash);
}

async function handleStartSwitch(
  request: Request,
  deps: StartSwitchDeps | undefined,
): Promise<Response> {
  if (deps?.key === undefined || deps.key.length < 32) return notFound();
  const { success } = await deps.limiter.limit({ key: clientAddress(request) ?? "unknown" });
  if (!success) return rateLimited();
  if (!(await matchesKey(request, deps.key))) return notFound();

  const startSwitch = deps.switches.getByName(START_SWITCH_NAME);
  let state: Awaited<ReturnType<StartSwitch["read"]>>;
  if (request.method === "GET") {
    state = await startSwitch.read();
  } else if (request.method === "POST") {
    const body: unknown = await request.json().catch(() => null);
    if (
      body === null ||
      typeof body !== "object" ||
      !("paused" in body) ||
      typeof body.paused !== "boolean"
    ) {
      return new Response(null, { status: 400 });
    }
    state = body.paused
      ? await startSwitch.pause(Date.now() + START_SWITCH_PAUSE_MS)
      : await startSwitch.resume();
  } else {
    return notFound();
  }

  return Response.json(
    { paused: state.pausedUntil !== null, pausedUntil: state.pausedUntil },
    { headers: { "Cache-Control": "no-store" } },
  );
}

async function forwardSocket(
  destination: ReturnType<RequestDeps["rooms"]["getByName"]>,
  request: Request,
  ticket: string | null,
): Promise<Response> {
  // デプロイ後の最大 1 時間は、旧版の Durable Object がクエリだけの要求に 101 を返しうる（ADR 0140、0147）。
  // サブプロトコルを送っていないブラウザーは、応答にサブプロトコルがあると接続を拒む。
  const response = await destination.fetch(request);
  if (!ticket || response.status !== 101) return response;

  const headers = new Headers(response.headers);
  headers.set("Sec-WebSocket-Protocol", TICKET_PROTOCOL);
  return new Response(null, { status: 101, webSocket: response.webSocket, headers });
}

export async function handleRequest(
  request: Request,
  { limiter, rooms, queues, tournaments, startSwitch }: RequestDeps,
): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === "/ws/_start-switch") return handleStartSwitch(request, startSwitch);
  if (!path.startsWith("/ws/")) return notFound();

  const { success } = await limiter.limit({ key: rateLimitKey(request) });
  if (!success) return rateLimited();

  const rated = /^\/ws\/rated\/([^/]+)$/.exec(path)?.[1];
  if (rated !== undefined) {
    // 開いているゲームで、券の形が正しいときだけ待ち行列へ渡す（ADR 0125 決定 3）。
    if (request.method !== "GET" || !queues || !isQueueOpen(rated)) return notFound();
    const ticket = readTicket(request);
    if (!ticket || !isQueueTicket(ticket)) return new Response(null, { status: 401 });
    return forwardSocket(queues.getByName("rated"), request, ticket);
  }
  const tournament =
    /^\/ws\/tournaments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(
      path,
    )?.[1];
  if (tournament !== undefined) {
    if (request.method !== "GET" || !tournaments) return notFound();
    const ticket = readTicket(request);
    if (!ticket || !isQueueTicket(ticket)) return new Response(null, { status: 401 });
    return forwardSocket(tournaments.getByName(tournament), request, ticket);
  }
  const segment = /^\/ws\/rooms\/([^/]+)$/.exec(path)?.[1];
  if (request.method !== "GET" || segment === undefined) {
    return notFound();
  }

  let roomId: string;
  try {
    roomId = decodeURIComponent(segment);
  } catch {
    return notFound();
  }
  return forwardSocket(rooms.getByName(roomId), request, readTicket(request));
}
