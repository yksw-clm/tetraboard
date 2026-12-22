import { addBanner } from "./banner.ts";
import { htmlHeaders, rejectionMessage, unavailablePage } from "./html.ts";
import { handleOwner, hasOwnerCookie, ownerNotFound, withoutOwnerCookie } from "./owner.ts";
import {
  canRead,
  isAmbiguousPath,
  isGateStage,
  normalizedPath,
  stopsRegistration,
} from "./paths.ts";
import type { GateStage } from "./paths.ts";

type GateEnv = {
  GATE_STAGE?: string;
  GATE_UNTIL?: string;
  GATE_OWNER_KEY?: string;
  GATE_OWNER_RATE_LIMITER: Parameters<typeof handleOwner>[3];
};

type FetchWorker = (request: Request) => Response | Promise<Response>;
type Upstreams = { legacy: FetchWorker; web: FetchWorker; realtime: FetchWorker };

function unavailable(request: Request, path: string, stage: GateStage, until: string | undefined) {
  const headers = new Headers({
    "Retry-After": stage === "maintenance" ? "1800" : "3600",
    "Cache-Control": "no-store",
  });
  if (request.headers.has("Upgrade")) return new Response(null, { status: 503, headers });

  let body: string | null;
  if (path.startsWith("/api/")) {
    headers.set("Content-Type", "application/json; charset=utf-8");
    body = JSON.stringify({ error: "maintenance", message: rejectionMessage(stage) });
  } else {
    for (const [name, value] of Object.entries(htmlHeaders)) headers.set(name, value);
    body = request.method === "HEAD" ? null : unavailablePage(stage, until);
  }
  return new Response(request.method === "HEAD" ? null : body, { status: 503, headers });
}

export async function handleRequest(
  request: Request,
  env: GateEnv,
  upstreams: Upstreams,
  now = Date.now(),
): Promise<Response> {
  const knownStage = isGateStage(env.GATE_STAGE) ? env.GATE_STAGE : undefined;
  const stage = knownStage ?? "maintenance";
  const url = new URL(request.url);
  const path = url.pathname;
  // URL の再解析でバックスラッシュやドットが正規化される前の、Worker に届いたパス。
  const incomingPath = /^[a-z]+:\/\/[^/\\?#]+([/\\][^?#]*)/i.exec(request.url)?.[1] ?? path;
  const until = env.GATE_UNTIL;

  const reject = () => unavailable(request, path, stage, until);
  async function route() {
    const key = env.GATE_OWNER_KEY;
    const ownerEnabled = knownStage && stage !== "stage1" && key && [...key].length >= 32;
    if (stage !== "stage1" && isAmbiguousPath(incomingPath)) return reject();

    if (stage === "stage1") {
      const normalized = normalizedPath(incomingPath);
      if (normalized === null) return reject();
      if (normalized.startsWith("/_gate/")) return ownerNotFound();
      if (stopsRegistration(normalized, request.method)) return reject();
    }
    if (path.startsWith("/_gate/")) {
      return ownerEnabled
        ? handleOwner(request, url, key, env.GATE_OWNER_RATE_LIMITER, now)
        : ownerNotFound();
    }
    if (ownerEnabled && (await hasOwnerCookie(request, key, now))) {
      const next = withoutOwnerCookie(request);
      return path.startsWith("/ws/") ? upstreams.realtime(next) : upstreams.web(next);
    }

    if (stage === "maintenance") return reject();
    if (
      stage === "stage2" &&
      ((request.method !== "GET" && request.method !== "HEAD") ||
        request.headers.has("Upgrade") ||
        !canRead(path, url.searchParams))
    ) {
      return reject();
    }

    return addBanner(request, await upstreams.legacy(request), stage, until);
  }

  const response = await route();
  // 昇格応答の WebSocket は Response のコンストラクターを通さない。
  if (response.status === 101) return response;
  const result = new Response(response.body, response);
  result.headers.set("X-TetraBoard-Gate", stage);
  return result;
}

export default {
  fetch(request, env): Promise<Response> {
    return handleRequest(request, env, {
      legacy: (next) => fetch(next),
      web: (next) => env.WEB.fetch(next),
      realtime: (next) => env.REALTIME.fetch(next),
    });
  },
} satisfies ExportedHandler<Env>;
