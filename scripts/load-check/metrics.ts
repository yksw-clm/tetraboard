import { appendFileSync } from "node:fs";
import { join } from "node:path";

export type HttpKind = "guest" | "profile" | "create" | "join" | "ticket" | "leave" | "lobby";
export type Event =
  | { kind: "http"; operation: HttpKind; status: number; ms: number }
  | {
      kind:
        | "attempt"
        | "connected"
        | "reconnect"
        | "started"
        | "finished"
        | "save_timeout"
        | "limited";
    }
  | { kind: "failed" | "closed"; reason: string }
  | { kind: "save" | "delivery" | "delivery_all"; ms: number; room: number; connection?: number }
  | { kind: "choose"; game: string; ms: number }
  | { kind: "delivery_incomplete"; missing: number }
  | { kind: "command_rejected"; command: string }
  | { kind: "stop"; reason: string }
  | { kind: "provision_failed"; operation: string };

type Sample = Event & { at: number; stage: string };

export function distribution(values: number[]) {
  if (values.length === 0) return { count: 0, median: null, p95: null, max: null };
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    count: sorted.length,
    median: sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1]!,
    max: sorted.at(-1)!,
  };
}

function counts(values: string[]) {
  const result: Record<string, number> = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return result;
}

function summarize(events: Sample[], byConnection = false) {
  const http = events.filter((event) => event.kind === "http");
  const select = (kind: Event["kind"]) => events.filter((event) => event.kind === kind);
  const timing = (kind: "save" | "delivery" | "delivery_all") =>
    distribution(events.flatMap((event) => (event.kind === kind ? [event.ms] : [])));
  const reasons = (kind: "failed" | "closed") =>
    counts(events.flatMap((event) => (event.kind === kind ? [event.reason] : [])));
  const choice = events.filter((event) => event.kind === "choose");
  const connections = new Map<number, number[]>();
  if (byConnection) {
    for (const event of events) {
      if (event.kind !== "delivery" || event.connection === undefined) continue;
      const values = connections.get(event.connection) ?? [];
      values.push(event.ms);
      connections.set(event.connection, values);
    }
  }
  return {
    http: Object.fromEntries(
      (["guest", "profile", "create", "join", "ticket", "leave", "lobby"] as const).map(
        (operation) => {
          const requests = http.filter((event) => event.operation === operation);
          return [
            operation,
            {
              statuses: counts(requests.map((event) => String(event.status))),
              ...distribution(requests.map((event) => event.ms)),
            },
          ];
        },
      ),
    ),
    httpAll: distribution(http.map((event) => event.ms)),
    serverErrors: http.filter((event) => event.status >= 500 && event.status <= 599).length,
    rateLimited: select("limited").length,
    connections: {
      attempts: select("attempt").length,
      successes: select("connected").length,
      failed: reasons("failed"),
      failures: select("failed").length,
      closed: reasons("closed"),
      reconnects: select("reconnect").length,
    },
    games: {
      started: select("started").length,
      finished: select("finished").length,
      saveMs: timing("save"),
      saveTimeouts: select("save_timeout").length,
    },
    deliveryMs: timing("delivery"),
    deliveryByConnectionMs: Object.fromEntries(
      [...connections].map(([number, values]) => [number, distribution(values)]),
    ),
    deliveryAllMs: timing("delivery_all"),
    deliveryIncomplete: select("delivery_incomplete").length,
    moveChoiceMs: Object.fromEntries(
      Object.keys(counts(choice.map((event) => event.game))).map((game) => [
        game,
        distribution(choice.filter((event) => event.game === game).map((event) => event.ms)),
      ]),
    ),
  };
}

const minute = 60_000;

export class Metrics {
  private events: Sample[] = [];
  private pendingLines: string[] = [];
  private started = performance.now();
  private cpuStart = process.cpuUsage();
  private lastCpu = this.cpuStart;
  private lastCpuAt = this.started;
  private cpuHistory = [{ at: this.started, usage: this.cpuStart }];
  private baseline: number | null = null;
  private baselineMeasured = false;
  private slowDeliveryAt: number | null = null;
  private slowHttpAt: number | null = null;

  constructor(
    readonly out: string,
    public stage: string,
  ) {}

  record(event: Event) {
    const sample = { ...event, at: performance.now(), stage: this.stage };
    this.events.push(sample);
    this.pendingLines.push(JSON.stringify({ ...sample, time: new Date().toISOString() }) + "\n");
  }

  flush() {
    if (this.pendingLines.length === 0) return;
    appendFileSync(join(this.out, "events.jsonl"), this.pendingLines.join(""));
    this.pendingLines = [];
  }

  next(stage: string) {
    this.stage = stage;
    this.events = this.events.filter((event) => performance.now() - event.at < 15 * minute);
    this.started = performance.now();
    this.cpuStart = process.cpuUsage();
    this.baseline = null;
    this.baselineMeasured = false;
    this.slowDeliveryAt = null;
  }

  private since(at: number) {
    return this.events.slice(this.events.findLastIndex((event) => event.at <= at) + 1);
  }

  status(now: number) {
    const usage = process.cpuUsage();
    this.cpuHistory.push({ at: now, usage });
    while (this.cpuHistory.length > 1 && this.cpuHistory[1]!.at <= now - minute)
      this.cpuHistory.shift();
    const recent = this.cpuHistory[0]!;
    const cpu = (since: typeof usage, elapsed: number) => ({
      userUs: usage.user - since.user,
      systemUs: usage.system - since.system,
      elapsedMs: elapsed,
    });
    const memory = process.memoryUsage();
    const result = {
      recent: {
        ...summarize(this.since(now - minute), true),
        cpu: cpu(recent.usage, now - recent.at),
        memory,
      },
      stageTotals: {
        ...summarize(
          this.events.filter((event) => event.stage === this.stage),
          true,
        ),
        cpu: cpu(this.cpuStart, now - this.started),
        memory,
      },
      process: { cpu: cpu(this.lastCpu, now - this.lastCpuAt), memory },
      baselineDeliveryP95Ms: this.baseline,
    };
    this.lastCpu = usage;
    this.lastCpuAt = now;
    return result;
  }

  stopReason(now: number) {
    if (this.since(now - 5 * minute).filter((event) => event.kind === "limited").length >= 3)
      return "429_5min";
    if (
      this.since(now - 15 * minute).filter(
        (event) => event.kind === "http" && event.status >= 500 && event.status <= 599,
      ).length >= 10
    )
      return "5xx_15min";
    const window = this.since(now - minute);
    const recent = summarize(window);
    if (recent.httpAll.count >= 20 && recent.serverErrors / recent.httpAll.count > 0.01)
      return "5xx_ratio";
    if (
      recent.connections.attempts >= 20 &&
      recent.connections.failures / recent.connections.attempts > 0.05
    )
      return "connection_failure_ratio";

    if (!this.baselineMeasured && now >= this.started + minute) {
      this.baselineMeasured = true;
      this.baseline = summarize(
        this.events.filter(
          (event) => event.stage === this.stage && event.at < this.started + minute,
        ),
      ).deliveryAllMs.p95;
    }
    const delivery = distribution(
      window.flatMap((event) =>
        event.kind === "delivery_all" && event.stage === this.stage ? [event.ms] : [],
      ),
    ).p95;
    const slowDelivery =
      delivery !== null &&
      this.baseline !== null &&
      delivery > 2_000 &&
      delivery > this.baseline * 3;
    this.slowDeliveryAt = slowDelivery ? (this.slowDeliveryAt ?? now) : null;
    this.slowHttpAt = (recent.httpAll.p95 ?? 0) > 1_500 ? (this.slowHttpAt ?? now) : null;
    if (this.slowDeliveryAt !== null && now - this.slowDeliveryAt >= minute) return "slow_delivery";
    if (this.slowHttpAt !== null && now - this.slowHttpAt >= minute) return "slow_http";
    return null;
  }
}
