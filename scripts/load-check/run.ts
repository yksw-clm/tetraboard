import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { isShortId } from "@tetraboard/short-id";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { avatarPresets } from "../../apps/web/src/lib/profile/avatars.ts";
import { parseDisplayName } from "../../apps/web/src/lib/profile/rules.ts";
import { gameIds, label, limits, options, originFor, type Stage } from "./config.ts";
import { cache, controlPath, lock, pidPath, readJson, statusPath, writeJson } from "./files.ts";
import { Metrics } from "./metrics.ts";
import { Network } from "./network.ts";
import { Peer, Room, type Guest } from "./room.ts";

type Plan = ReturnType<typeof options>;
const cleanupMs = 60_000;
// 片付けて終えるとき（finish）は、席のある人の退室を access の速さで通すので長めに取る。
const finishMs = 12 * 60_000;
// 退室の API を呼ぶ終わり方。ほかの止め方（stop・シグナル・自動の停止）は投了して閉じるだけにし、
// 問題が起きているときに要求を増やさない。席の人は切断の猶予のあと、ルームが片付ける（ADR 0044）。
const finishReasons = new Set(["control_finish", "time_limit"]);

class Run {
  private readonly normal = new AbortController();
  private readonly cleanup = new AbortController();
  private readonly guests: Guest[] = [];
  private readonly rooms: Room[] = [];
  private readonly metrics: Metrics;
  private readonly network: Network;
  private readonly deadline: number;
  private guestAttempts = 0;
  private connections = 0;
  private stageIndex = 0;
  private provision: Promise<void> | undefined;
  private lobby: Promise<unknown> | undefined;
  private nextLobby = 0;
  private lastStatus = 0;
  private lastCheck = 0;
  private stopReason: string | undefined;
  private cleanupLeft = 0;
  private cleanupFailed = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  // 片付けて終える途中も、すぐ止める理由（制御ファイルの stop と自分で止まる条件）を見る。
  private finishWatch: ReturnType<typeof setInterval> | undefined;
  private finishing = false;

  constructor(
    private readonly plan: Plan,
    private readonly out: string,
  ) {
    this.metrics = new Metrics(out, this.stage.name);
    this.network = new Network(originFor(plan.target), this.metrics, () => {
      if (this.metrics.stopReason(performance.now()) === "429_5min") this.stop("429_5min");
    });
    this.deadline = performance.now() + plan.minutes * 60_000;
  }

  private get stage() {
    return this.plan.stages[this.stageIndex]!;
  }

  private async allocate(roomGuests: Set<Guest>): Promise<Guest | null> {
    if (this.normal.signal.aborted) return null;
    const existing = this.guests
      .filter((guest) => !roomGuests.has(guest))
      .toSorted((a, b) => a.connections - b.connections)[0];
    if (existing?.connections === 0) return existing;
    if (this.guestAttempts >= limits.guests) return existing ?? null;
    const number = ++this.guestAttempts;
    const guest = await this.network.request("guest", this.normal.signal);
    if (!guest?.cookie) return null;
    const name = parseDisplayName(label(number));
    if (name === null || !name.startsWith("負荷確認")) throw new Error("invalid generated name");
    const profile = await this.network.request(
      "profile",
      this.normal.signal,
      undefined,
      guest.cookie,
      {
        name,
        avatar: avatarPresets[0].id,
      },
    );
    if (profile?.status !== 200) return null;
    const account = { cookie: guest.cookie, connections: 0 };
    this.guests.push(account);
    return account;
  }

  private peer(room: Room, guest: Guest, seated: boolean) {
    if (this.connections >= limits.connections || room.peers.some((peer) => peer.guest === guest)) {
      throw new Error("peer limit");
    }
    room.guests.add(guest);
    guest.connections++;
    room.peers.push(
      new Peer(
        ++this.connections,
        room,
        guest,
        seated,
        this.network,
        this.metrics,
        this.normal.signal,
      ),
    );
  }

  private async addRoom() {
    const index = this.rooms.length;
    const game = gameIds[index % gameIds.length]!;
    const seatCount = game.startsWith("four-") ? 4 : 2;
    const percent = this.plan.cpuPercent / 100;
    const cpuRoom = Math.floor((index + 1) * percent) > Math.floor(index * percent);
    const humanCount = cpuRoom ? seatCount / 2 : seatCount;
    const cpus = Array.from({ length: seatCount - humanCount }, (_, i) => ({
      seat: humanCount + i,
      level: 1 + ((Math.floor(index * percent) + i) % 3),
    }));
    const owner = await this.allocate(new Set());
    if (!owner) return false;
    const created = await this.network.request(
      "create",
      this.normal.signal,
      undefined,
      owner.cookie,
      {
        name: label(index + 1),
        gameId: game,
        seatCount,
        cpus,
        seat: 0,
      },
    );
    const result = created?.value as { roomId?: unknown } | null;
    if (
      created?.status !== 201 ||
      typeof result?.roomId !== "string" ||
      !isShortId(result.roomId)
    ) {
      return false;
    }
    const room = new Room(
      result.roomId,
      index + 1,
      game,
      this.metrics,
      this.plan.movesMin,
      this.plan.movesMax,
    );
    this.rooms.push(room);
    this.peer(room, owner, true);

    for (let seat = 1; seat < humanCount; seat++) {
      const guest = await this.allocate(room.guests);
      if (!guest) return false;
      const joined = await this.network.request("join", this.normal.signal, room.id, guest.cookie, {
        seat,
      });
      if (joined?.status !== 200) return false;
      this.peer(room, guest, true);
    }
    return true;
  }

  private async populate(stage: Stage) {
    if (stage.rooms > limits.rooms) throw new Error("room limit");
    while (!this.normal.signal.aborted && this.rooms.length < stage.rooms) {
      if (!(await this.addRoom())) {
        if (this.normal.signal.aborted) return;
        this.metrics.record({ kind: "provision_failed", operation: "room" });
        // 部分的に作ったルームも、通常の停止処理で退室する。
        this.stop("provision_failed");
        return;
      }
    }
    const addSpectator = async (room: Room) => {
      const guest = await this.allocate(room.guests);
      if (!guest || this.normal.signal.aborted) return false;
      this.peer(room, guest, false);
      return true;
    };
    const spectatorCount = this.rooms.reduce(
      (sum, room) => sum + room.peers.filter((peer) => !peer.seated).length,
      0,
    );
    for (let i = spectatorCount; i < stage.spectators && !this.normal.signal.aborted; i++) {
      if (!(await addSpectator(this.rooms[i % this.rooms.length]!))) {
        if (!this.normal.signal.aborted) this.stop("provision_failed");
        return;
      }
    }
    const first = this.rooms[0]!;
    for (let i = 0; i < (stage.concentrated ?? 0) && !this.normal.signal.aborted; i++) {
      if (!(await addSpectator(first))) {
        if (!this.normal.signal.aborted) this.stop("provision_failed");
        return;
      }
    }
  }

  private beginStage() {
    this.provision = this.populate(this.stage)
      .catch(() => this.stop("provision_error"))
      .finally(() => {
        this.provision = undefined;
      });
  }

  private status(now: number) {
    const peers = this.rooms.flatMap((room) => room.peers);
    return {
      target: this.plan.target,
      stage: this.stage.name,
      time: new Date().toISOString(),
      out: this.out,
      desired: this.stage,
      rooms: this.rooms.length,
      guests: this.guests.length,
      guestAttempts: this.guestAttempts,
      connections: peers.filter((peer) => peer.connected).length,
      spectators: peers.filter((peer) => !peer.seated && peer.connected).length,
      configuredConnections: peers.length,
      sockets: peers.filter((peer) => !peer.closed).length,
      provisioning: this.provision !== undefined,
      stopReason: this.stopReason ?? null,
      cleanup: { left: this.cleanupLeft, failed: this.cleanupFailed, total: peers.length },
      ...this.metrics.status(now),
    };
  }

  private publish(now: number, summarize = false) {
    this.metrics.flush();
    const status = this.status(now);
    writeJson(statusPath, status);
    if (summarize) writeJson(join(this.out, `${this.stage.name}.json`), status);
  }

  private tick() {
    const now = performance.now();
    if (now >= this.deadline - finishMs) {
      this.stop("time_limit");
      return;
    }
    for (const room of this.rooms) {
      if (!room.tick(now)) {
        this.stop("save_timeout");
        return;
      }
      for (const peer of room.peers) peer.tick(now);
    }
    if (now - this.lastCheck >= 1000) {
      this.lastCheck = now;
      this.metrics.flush();
      const reason = this.metrics.stopReason(now);
      if (reason) {
        this.stop(reason);
        return;
      }
      const control = readJson(controlPath) as { command?: unknown } | string | undefined;
      const command = typeof control === "string" ? control : control?.command;
      if (command === "stop") {
        this.stop("control_stop");
        return;
      }
      if (command === "finish") {
        this.stop("control_finish");
        return;
      }
      if (command === "advance" && !this.provision) {
        writeJson(controlPath, {});
        if (this.stageIndex + 1 < this.plan.stages.length) {
          this.publish(now, true);
          this.stageIndex++;
          this.metrics.next(this.stage.name);
          this.beginStage();
          this.publish(now);
        }
      }
      const guest = this.guests[0];
      if (this.stage.lobby && guest && now >= this.nextLobby && !this.lobby) {
        this.nextLobby = now + 5000;
        this.lobby = this.network
          .request("lobby", this.normal.signal, undefined, guest.cookie)
          .finally(() => {
            this.lobby = undefined;
          });
      }
    }
    if (now - this.lastStatus >= 10_000) {
      this.lastStatus = now;
      this.publish(now);
    }
  }

  start() {
    this.beginStage();
    this.publish(performance.now());
    this.timer = setInterval(() => this.tick(), 100);
  }

  stop(reason: string) {
    if (this.stopReason !== undefined) {
      if (this.finishing && !finishReasons.has(reason)) this.abortCleanup(reason);
      return;
    }
    this.stopReason = reason;
    clearInterval(this.timer);
    this.normal.abort();
    this.finishing = finishReasons.has(reason);
    if (this.finishing) {
      this.finishWatch = setInterval(() => {
        const control = readJson(controlPath) as { command?: unknown } | string | undefined;
        const command = typeof control === "string" ? control : control?.command;
        if (command === "stop") this.stop("control_stop");
        else {
          const automatic = this.metrics.stopReason(performance.now());
          if (automatic) this.stop(automatic);
        }
      }, 1000);
    }
    const statusTimer = setInterval(() => this.publish(performance.now()), 10_000);
    const watchdog = setTimeout(
      () => {
        this.cleanup.abort();
        this.finish(1, "cleanup_timeout");
      },
      Math.max(
        0,
        Math.min(
          finishReasons.has(reason) ? finishMs : cleanupMs,
          this.deadline - performance.now(),
        ),
      ),
    );
    void this.drain()
      .then(() => {
        clearTimeout(watchdog);
        clearInterval(statusTimer);
        this.finish(this.cleanupFailed > 0 ? 1 : 0);
      })
      .catch(() => {
        clearTimeout(watchdog);
        clearInterval(statusTimer);
        this.finish(1, "cleanup_error");
      });
  }

  /** 片付けの途中ですぐ止める。退室を打ち切り、接続を閉じて終える。 */
  private abortCleanup(reason: string) {
    this.finishing = false;
    clearInterval(this.finishWatch);
    this.metrics.record({ kind: "stop", reason });
    this.cleanup.abort();
    const peers = this.rooms.flatMap((room) => room.peers);
    for (const peer of peers) peer.close();
    // 閉じ終わるのを少しだけ待つ。待ちきれなくても、終了で OS が閉じる。
    const until = performance.now() + 2000;
    const wait = setInterval(() => {
      if (peers.some((peer) => !peer.closed) && performance.now() < until) return;
      clearInterval(wait);
      this.finish(1, `cleanup_aborted:${reason}`);
    }, 50);
  }

  private async drain() {
    this.metrics.record({ kind: "stop", reason: this.stopReason! });
    this.publish(performance.now());
    await this.provision;
    const peers = this.rooms.flatMap((room) => room.peers);
    for (const peer of peers) {
      if (peer.seated && peer.snapshot?.status === "playing") peer.send({ type: "resign" });
    }
    if (!finishReasons.has(this.stopReason!)) {
      for (const peer of peers) peer.close();
    } else {
      // 投了が届くのを少し待ってから、席のある人だけ、ゲストとルームの組ごとに 1 回退室する。
      await new Promise((done) => setTimeout(done, 3000));
      const seen = new Set<string>();
      for (const peer of peers.filter((candidate) => candidate.seated)) {
        const key = `${peer.room.id}:${this.guests.indexOf(peer.guest)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const left = await this.network.request(
          "leave",
          this.cleanup.signal,
          peer.room.id,
          peer.guest.cookie,
        );
        const value = left?.value as { snapshot?: RoomSnapshot } | null;
        if (left?.status === 404 || (left?.status === 200 && value?.snapshot?.yourSeat === null)) {
          this.cleanupLeft++;
        } else this.cleanupFailed++;
      }
      for (const peer of peers) peer.close();
    }
    while (peers.some((peer) => !peer.closed)) await new Promise((done) => setTimeout(done, 50));
  }

  private finish(code: number, cleanupReason?: string): never {
    try {
      for (const room of this.rooms) {
        room.collect(true);
        for (const peer of room.peers) peer.close();
      }
      if (cleanupReason) this.metrics.record({ kind: "stop", reason: cleanupReason });
      this.metrics.flush();
      const now = performance.now();
      const status = { ...this.status(now), cleanupReason: cleanupReason ?? null };
      writeJson(statusPath, status);
      writeJson(join(this.out, `${this.stage.name}.json`), status);
    } finally {
      unlinkSync(pidPath);
      console.log(`負荷確認を終了しました (${this.stopReason})`);
      process.exit(code);
    }
  }
}

let plan: Plan;
try {
  plan = options(process.argv.slice(2));
  lock();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

try {
  const out = resolve(
    plan.out ?? join(cache, "runs", new Date().toISOString().replaceAll(":", "-")),
  );
  mkdirSync(out, { recursive: true, mode: 0o700 });
  // 同じ出力先の結果に追記しない。
  writeFileSync(join(out, "events.jsonl"), "", { flag: "wx", mode: 0o600 });
  writeJson(controlPath, {});
  const run = new Run(plan, out);
  process.on("SIGTERM", () => run.stop("SIGTERM"));
  process.on("SIGINT", () => run.stop("SIGINT"));
  process.on("uncaughtException", () => run.stop("uncaught_exception"));
  process.on("unhandledRejection", () => run.stop("unhandled_rejection"));
  run.start();
} catch {
  unlinkSync(pidPath);
  console.error("負荷確認を開始できませんでした。");
  process.exit(1);
}
