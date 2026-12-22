import type { RoomSnapshot, ServerMessage } from "@tetraboard/realtime-api";
import type { GameId } from "./config.ts";
import type { Metrics } from "./metrics.ts";
import { chooseMove } from "./moves.ts";
import type { Network } from "./network.ts";

export interface Guest {
  cookie: string;
  connections: number;
}

type Command =
  | { type: "ready"; ready: true }
  | { type: "act"; action: unknown; version: string }
  | { type: "resign" };

const knownCloseReasons = new Set([
  "replaced",
  "room_full",
  "room_closed",
  "rate_limited",
  "account_suspended",
]);
const terminal = new Set(["replaced", "room_full", "room_closed"]);
const heartbeatMs = 20_000;
const silenceMs = 45_000;
const maxDeliveryMs = 15_000;

interface Delivery {
  sender: Peer;
  requestId: string;
  started: number;
  expected: Map<Peer, { version: string; ms?: number; disconnected?: boolean }>;
  accepted: boolean;
}

export class Room {
  readonly peers: Peer[] = [];
  readonly guests = new Set<Guest>();
  private observer: Peer | undefined;
  private status: RoomSnapshot["status"] | undefined;
  private finishAt: number | undefined;
  private moveCount = 0;
  private moveLimit = 0;
  private delivery: Delivery | undefined;

  constructor(
    readonly id: string,
    readonly number: number,
    readonly game: GameId,
    private readonly metrics: Metrics,
    private readonly movesMin: number,
    private readonly movesMax: number,
  ) {}

  snapshot(peer: Peer, snapshot: RoomSnapshot, received: number) {
    const delivery = this.delivery;
    const sample = delivery?.expected.get(peer);
    if (
      delivery &&
      sample &&
      !sample.disconnected &&
      sample.ms === undefined &&
      sample.version !== snapshot.version
    ) {
      sample.ms = received - delivery.started;
      this.collect(false);
    }
    // 1 本の順序で対局を観測する。切断したら次の接続の snapshot で引き継ぐ。
    if (this.observer?.connected !== true) this.observer = peer;
    if (this.observer !== peer) return;
    if (snapshot.status === "playing" && this.status !== "playing") {
      this.moveCount = 0;
      this.moveLimit =
        this.movesMin + Math.floor(Math.random() * (this.movesMax - this.movesMin + 1));
      this.metrics.record({ kind: "started" });
    }
    this.status = snapshot.status;
    if (snapshot.outcome !== null && this.finishAt === undefined) {
      this.finishAt = received;
      this.metrics.record({ kind: "finished" });
    }
    if (snapshot.status === "waiting" && this.finishAt !== undefined) {
      this.metrics.record({ kind: "save", ms: received - this.finishAt, room: this.number });
      this.finishAt = undefined;
    }
  }

  result(peer: Peer, requestId: string | null, ok: boolean) {
    const delivery = this.delivery;
    if (!delivery || delivery.sender !== peer || delivery.requestId !== requestId) return;
    if (!ok) {
      this.delivery = undefined;
      return;
    }
    this.moveCount++;
    delivery.accepted = true;
    this.collect(false);
  }

  disconnected(peer: Peer) {
    const sample = this.delivery?.expected.get(peer);
    if (sample) sample.disconnected = true;
  }

  collect(expired: boolean) {
    const delivery = this.delivery;
    if (!delivery) return;
    const samples = [...delivery.expected];
    const missing = samples.filter(([, value]) => value.ms === undefined).length;
    if (!expired && (!delivery.accepted || missing > 0)) return;
    this.delivery = undefined;
    if (!delivery.accepted) {
      this.metrics.record({ kind: "delivery_incomplete", missing });
      return;
    }
    const received: number[] = [];
    for (const [peer, sample] of samples) {
      if (sample.ms === undefined) continue;
      received.push(sample.ms);
      this.metrics.record({
        kind: "delivery",
        ms: sample.ms,
        room: this.number,
        connection: peer.number,
      });
    }
    if (missing > 0) this.metrics.record({ kind: "delivery_incomplete", missing });
    else
      this.metrics.record({ kind: "delivery_all", ms: Math.max(...received), room: this.number });
  }

  tick(now: number) {
    if (this.delivery && now - this.delivery.started >= maxDeliveryMs) this.collect(true);
    if (this.finishAt !== undefined && now - this.finishAt >= 60_000) {
      this.metrics.record({ kind: "save_timeout" });
      return false;
    }
    return true;
  }

  play(peer: Peer, snapshot: RoomSnapshot) {
    if (this.delivery) return;
    if (this.moveCount >= this.moveLimit) {
      peer.send({ type: "resign" });
      return;
    }
    const start = performance.now();
    const action = chooseMove(this.game, snapshot);
    this.metrics.record({ kind: "choose", game: this.game, ms: performance.now() - start });
    if (action === null) return;
    const expected: Delivery["expected"] = new Map();
    for (const other of this.peers) {
      if (other.connected && other.snapshot)
        expected.set(other, { version: other.snapshot.version });
    }
    const started = performance.now();
    const requestId = peer.send({ type: "act", action, version: snapshot.version });
    if (requestId) this.delivery = { sender: peer, requestId, started, expected, accepted: false };
  }
}

export class Peer {
  private socket: WebSocket | undefined;
  private retryAt = 0;
  private delay = 1000;
  private lastReceived = 0;
  private pingAt = 0;
  private playingAt = 0;
  private readyAt = 0;
  private stopped = false;
  private opening = false;
  private attempts = 0;
  private handshakeAt = 0;
  private failure = "handshake";
  private commands = new Map<string, { type: Command["type"]; sentAt: number }>();
  snapshot: RoomSnapshot | undefined;

  constructor(
    readonly number: number,
    readonly room: Room,
    readonly guest: Guest,
    readonly seated: boolean,
    private readonly network: Network,
    private readonly metrics: Metrics,
    private readonly signal: AbortSignal,
  ) {}

  get connected() {
    return this.socket?.readyState === WebSocket.OPEN && this.snapshot !== undefined;
  }

  get closed() {
    return !this.socket || this.socket.readyState === WebSocket.CLOSED;
  }

  private failed(reason: string) {
    this.metrics.record({ kind: "failed", reason });
    this.retryAt = performance.now() + (reason === "rate_limited" ? 10_000 : this.delay);
    this.delay = Math.min(this.delay * 2, 10_000);
  }

  private async open() {
    this.opening = true;
    if (this.attempts++) this.metrics.record({ kind: "reconnect" });
    this.metrics.record({ kind: "attempt" });
    try {
      const response = await this.network.request(
        "ticket",
        this.signal,
        this.room.id,
        this.guest.cookie,
      );
      if (this.signal.aborted) return;
      const value = response?.value as { ticket?: string; spectator?: boolean } | null;
      if (typeof value?.ticket !== "string" || value.spectator === true) {
        if (response?.status === 404 || response?.status === 403) this.stopped = true;
        this.failed(response?.status ? `ticket_${response.status}` : "ticket_network");
        return;
      }
      // 券は 60 秒で期限切れになる。WS 枠の待ち時間が長ければ券を取り直す。
      const ticketUsable = AbortSignal.any([this.signal, AbortSignal.timeout(45_000)]);
      const socket = await this.network.connect(this.room.id, value.ticket, ticketUsable);
      if (!socket) return;
      if (this.signal.aborted) {
        socket.close();
        return;
      }
      this.socket = socket;
      this.handshakeAt = performance.now();
      this.failure = "handshake";
      socket.addEventListener("error", (event) => {
        // Bun の error には券入り URL があるため、HTTP の状態コードだけ取り出す。
        const status = /Expected 101 status code: ([1-5][0-9]{2})$/.exec(
          (event as ErrorEvent).message ?? "",
        )?.[1];
        if (status) this.failure = `upgrade_${status}`;
        if (status === "429") this.network.limited("ws");
      });
      socket.addEventListener("close", ({ code, reason }) => {
        if (this.socket !== socket) return;
        this.room.disconnected(this);
        const label = knownCloseReasons.has(reason) ? reason : this.failure;
        if (!this.snapshot && !this.signal.aborted) {
          this.failed(label);
        } else {
          this.retryAt = performance.now() + (reason === "rate_limited" ? 10_000 : this.delay);
          this.delay = Math.min(this.delay * 2, 10_000);
        }
        this.metrics.record({
          kind: "closed",
          reason: `${code}:${knownCloseReasons.has(reason) ? reason : reason ? "other" : "none"}`,
        });
        this.snapshot = undefined;
        this.socket = undefined;
        this.commands.clear();
        this.playingAt = 0;
        this.readyAt = 0;
        if (terminal.has(reason)) this.stopped = true;
      });
      socket.addEventListener("open", () => {
        this.lastReceived = performance.now();
        this.pingAt = this.lastReceived + heartbeatMs;
      });
      socket.addEventListener("message", (event) => {
        if (this.socket !== socket) return;
        const now = performance.now();
        this.lastReceived = now;
        if (event.data === "pong") return;
        let message: ServerMessage;
        try {
          message = JSON.parse(event.data as string) as ServerMessage;
        } catch {
          this.failure = "invalid_message";
          socket.close();
          return;
        }
        if (message.type === "snapshot") {
          if (!this.snapshot) this.metrics.record({ kind: "connected" });
          this.snapshot = message.snapshot;
          this.delay = 1000;
          this.room.snapshot(this, message.snapshot, now);
        } else if (message.type === "result") {
          this.room.result(this, message.requestId, message.result.ok);
          if (message.requestId !== null) {
            const command = this.commands.get(message.requestId);
            this.commands.delete(message.requestId);
            if (command && !message.result.ok)
              this.metrics.record({ kind: "command_rejected", command: command.type });
          }
        }
      });
    } catch {
      if (!this.signal.aborted) this.failed("connect_error");
    } finally {
      this.opening = false;
    }
  }

  send(command: Command) {
    if (!this.connected || !this.socket) return null;
    const requestId = crypto.randomUUID();
    this.socket.send(JSON.stringify({ ...command, requestId }));
    this.commands.set(requestId, { type: command.type, sentAt: performance.now() });
    return requestId;
  }

  close() {
    this.socket?.close(1000);
  }

  tick(now: number) {
    if (this.stopped || this.signal.aborted) return;
    if (!this.socket) {
      if (!this.opening && now >= this.retryAt) void this.open();
      return;
    }
    if (this.socket.readyState === WebSocket.CONNECTING && now - this.handshakeAt >= 10_000) {
      this.failure = "handshake_timeout";
      this.socket.close();
      return;
    }
    if (this.socket.readyState !== WebSocket.OPEN) return;
    if (now - this.lastReceived >= silenceMs) {
      this.failure = "heartbeat_timeout";
      this.socket.close();
      return;
    }
    if (now >= this.pingAt) {
      this.socket.send("ping");
      this.pingAt = now + heartbeatMs;
    }
    for (const [id, command] of this.commands) {
      if (now - command.sentAt > 15_000) this.commands.delete(id);
    }
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.yourSeat === null || !this.seated) return;
    if (
      snapshot.status === "waiting" &&
      !snapshot.readySeats.includes(snapshot.yourSeat) &&
      now >= this.readyAt
    ) {
      this.send({ type: "ready", ready: true });
      this.readyAt = now + 5000;
    }
    if (!snapshot.pendingSeats.includes(snapshot.yourSeat) || snapshot.status !== "playing") {
      this.playingAt = 0;
      return;
    }
    if (this.playingAt === 0) this.playingAt = now + 2000 + Math.random() * 6000;
    else if (now >= this.playingAt) {
      this.playingAt = 0;
      this.room.play(this, snapshot);
    }
  }
}
