import { TICKET_PROTOCOL, TICKET_PROTOCOL_PREFIX } from "@tetraboard/realtime-api";
import { endpoint } from "./config.ts";
import type { HttpKind, Metrics } from "./metrics.ts";

const minute = 60_000;
// 送る速さ（1 分あたり）。apps/web/cloudflare.config.ts と apps/realtime/cloudflare.config.ts の値の半分以下にする。
const perMinute = { guest: 10, profile: 10, create: 5, access: 30, ws: 30, lobby: 30 };
type BucketKind = keyof typeof perMinute;

class Bucket {
  // 容量 1。まとめて送り出さず、1 枚たまるごとに 1 件送る。
  private nextAt = 0;
  private interval: number;

  constructor(rate: number) {
    this.interval = minute / rate;
  }

  backoff() {
    this.interval *= 2;
    this.nextAt = Math.max(this.nextAt, performance.now() + minute);
  }

  async take(signal: AbortSignal) {
    while (!signal.aborted) {
      const now = performance.now();
      if (now >= this.nextAt) {
        this.nextAt = now + this.interval;
        return true;
      }
      const ready = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", abort);
          resolve(true);
        }, this.nextAt - now);
        function abort() {
          clearTimeout(timer);
          resolve(false);
        }
        signal.addEventListener("abort", abort, { once: true });
      });
      if (!ready) break;
    }
    return false;
  }
}

type Reply = { status: number; value: unknown; cookie?: string };

export class Network {
  private buckets = {
    guest: new Bucket(perMinute.guest),
    profile: new Bucket(perMinute.profile),
    create: new Bucket(perMinute.create),
    access: new Bucket(perMinute.access),
    ws: new Bucket(perMinute.ws),
    lobby: new Bucket(perMinute.lobby),
  };

  constructor(
    private readonly origin: string,
    private readonly metrics: Metrics,
    private readonly onLimit: () => void,
  ) {
    // Bun の fetch は proxy: "" でも環境変数からプロキシを読む。
    for (const key of [
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "ALL_PROXY",
      "http_proxy",
      "https_proxy",
      "all_proxy",
    ]) {
      delete process.env[key];
    }
  }

  limited(kind: BucketKind) {
    this.buckets[kind].backoff();
    this.metrics.record({ kind: "limited" });
    this.onLimit();
  }

  async request(
    operation: HttpKind,
    signal: AbortSignal,
    roomId?: string,
    cookie?: string,
    body?: unknown,
  ): Promise<Reply | null> {
    let response = await this.send(operation, signal, roomId, cookie, body);
    if (operation === "lobby" || operation === "ticket" || operation === "leave") return response;
    while (response?.status === 429) {
      response = await this.send(operation, signal, roomId, cookie, body);
    }
    return response;
  }

  private async send(
    operation: HttpKind,
    signal: AbortSignal,
    roomId?: string,
    cookie?: string,
    body?: unknown,
  ): Promise<Reply | null> {
    const room = `/api/rooms/${encodeURIComponent(roomId ?? "")}`;
    const path = {
      guest: "/api/session/guest",
      profile: "/api/account/profile",
      create: "/api/rooms",
      join: `${room}/join`,
      ticket: `${room}/tickets`,
      leave: `${room}/leave`,
      lobby: "/__data.json",
    }[operation];
    const bucket =
      operation === "join" || operation === "ticket" || operation === "leave"
        ? "access"
        : operation;
    if (!(await this.buckets[bucket].take(signal)) || signal.aborted) return null;

    const headers = new Headers({ Origin: this.origin, "User-Agent": "tetraboard-load-check" });
    if (cookie) headers.set("Cookie", cookie);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const start = performance.now();
    let reply: Reply;
    try {
      const response = await fetch(endpoint(this.origin, path), {
        method: operation === "lobby" ? "GET" : operation === "profile" ? "PUT" : "POST",
        headers,
        redirect: "manual",
        proxy: "",
        // 作成・参加の応答を停止時にも受け取り、作った席を退室の対象に入れる。
        signal: AbortSignal.timeout(10_000),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      reply = { status: response.status, value: null };
      if (operation === "guest" && response.ok) {
        reply.cookie = response.headers
          .getSetCookie()
          .map((part) => part.split(";", 1)[0])
          .join("; ");
      }
      if (
        response.ok &&
        (operation === "create" || operation === "ticket" || operation === "leave")
      ) {
        reply.value = await response.json().catch(() => null);
      } else {
        await response.arrayBuffer().catch(() => null);
      }
    } catch {
      reply = { status: 0, value: null };
    }
    this.metrics.record({
      kind: "http",
      operation,
      status: reply.status,
      ms: performance.now() - start,
    });
    if (reply.status === 429) this.limited(bucket);
    return reply;
  }

  async connect(roomId: string, ticket: string, signal: AbortSignal) {
    if (!(await this.buckets.ws.take(signal)) || signal.aborted) return null;
    return new WebSocket(endpoint(this.origin, `/ws/rooms/${encodeURIComponent(roomId)}`, true), {
      protocols: [TICKET_PROTOCOL, TICKET_PROTOCOL_PREFIX + ticket],
      headers: { Origin: this.origin, "User-Agent": "tetraboard-load-check" },
      proxy: "",
    });
  }
}
