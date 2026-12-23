import { CPU_FAST_MOVE_GAP_MS, gameVersion, type RoomSnapshot } from "@tetraboard/realtime-api";
import { practiceCpu } from "./cpu";
import {
  actAtSeat,
  nextDeadline,
  passDeadline,
  playCpuAction,
  resignMatch,
  seatView,
  snapshotOf,
  startMatch,
  type PracticeGame,
  type PracticeMatch,
} from "./match";
import type { LobbyGame } from "#lib/lobby/catalog.ts";
import { readOptions } from "./options";
import { readPractice, savePractice, unavailableSave, type SavedCpuTurn } from "./storage";
import { sendUsage, type UsageMessage } from "#lib/usage/send.ts";

const cpuError = "CPU が手を指せませんでした。";
const context = () => ({ now: Date.now(), random: Math.random });

export function practiceProgress(
  game: PracticeGame,
  lobby: LobbyGame,
  update: (snapshot: RoomSnapshot, events: readonly unknown[]) => void,
  notify: (notice: string) => void,
  send: (message: UsageMessage) => void = sendUsage,
) {
  const cpu = practiceCpu(game);
  let match: PracticeMatch;
  let closed = false;
  let ownOut = false;
  let thinking = false;
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  let cpuTimer: ReturnType<typeof setTimeout> | undefined;
  let answer: { seat: number; turn: SavedCpuTurn; action: unknown } | undefined;
  let saveNotice = "";
  const turns = new Map<number, SavedCpuTurn>();
  // 利用状況の計測（ADR 0107）。このタブで始めた局だけ長さが分かる。続きから開いた局の長さは 0 にする。
  let finished = true;
  let startedAt: number | undefined;
  let level: unknown;

  function reportEnd(result: "finished" | "abandoned", now: number) {
    if (finished) return;
    finished = true;
    send({
      type: "practice_ended",
      gameId: lobby.id,
      level,
      result,
      durationMs: startedAt === undefined ? 0 : now - startedAt,
    });
  }

  function schedule() {
    if (closed) return;
    clearTimeout(deadlineTimer);
    clearTimeout(cpuTimer);
    const deadline = nextDeadline(match);
    if (deadline !== null) {
      deadlineTimer = setTimeout(() => {
        const ctx = context();
        if (!handleDeadline(ctx) && ctx.now < deadline) schedule();
      }, deadline - Date.now());
    }

    if (answer) {
      const { since } = answer.turn;
      const gap = ownOut ? CPU_FAST_MOVE_GAP_MS : 1000;
      cpuTimer = setTimeout(play, Math.max(0, since + gap - Date.now()));
    } else if (!thinking) {
      const pending = [...turns.keys()].toSorted((a, b) => a - b);
      const seat = pending.find((candidate) => !turns.get(candidate)?.failed);
      const turn = seat === undefined ? undefined : turns.get(seat);
      if (seat !== undefined && turn) void choose(seat, turn);
    }
  }

  function save() {
    if (!savePractice(match, [...turns.values()])) saveNotice = unavailableSave;
    const failed = [...turns.values()].some((turn) => turn.failed);
    notify([failed ? cpuError : "", saveNotice].filter(Boolean).join(" "));
  }

  function publish(next: PracticeMatch, now: number) {
    match = next;
    const snapshot = snapshotOf(match);
    const pending = snapshot.pendingSeats.filter((seat) => match.seats[seat]?.kind === "cpu");
    for (const seat of turns.keys()) {
      if (!pending.includes(seat)) turns.delete(seat);
    }
    for (const seat of pending) {
      const version = gameVersion(seatView(match, seat));
      if (turns.get(seat)?.version !== version)
        turns.set(seat, { seat, version, since: now, failed: false });
    }
    if (answer && turns.get(answer.seat) !== answer.turn) answer = undefined;
    if (snapshot.outcome !== null) reportEnd("finished", now);
    save();
    update(snapshot, match.events);
    schedule();
  }

  function handleDeadline(ctx: ReturnType<typeof context>) {
    const next = passDeadline(match, ctx);
    if (next === match) return false;
    publish(next, ctx.now);
    return true;
  }

  async function choose(seat: number, turn: SavedCpuTurn) {
    const occupant = match.seats[seat];
    if (occupant?.kind !== "cpu") return;
    const active = () => !closed && turns.get(seat) === turn;
    thinking = true;
    let action: unknown;
    try {
      action = await cpu.choose(seatView(match, seat), seat, occupant.level, active);
    } catch {
      action = null;
    }
    thinking = false;
    if (closed) return;
    if (active()) answer = { seat, turn, action };
    schedule();
  }

  function play() {
    const ready = answer;
    answer = undefined;
    if (!ready) return;
    const { seat, turn, action } = ready;
    if (turns.get(seat) !== turn) {
      schedule();
      return;
    }
    const ctx = context();
    const result = playCpuAction(match, seat, action, turn.version, ctx);
    if (result.ok && result.value !== match) {
      publish(result.value, ctx.now);
    } else {
      if (result.ok || result.error.code !== "stale") {
        turn.failed = true;
        save();
      }
      schedule();
    }
  }

  function newMatch(options: PracticeMatch["options"]) {
    const ctx = context();
    reportEnd("abandoned", ctx.now);
    turns.clear();
    answer = undefined;
    finished = false;
    startedAt = ctx.now;
    level = options.level;
    send({ type: "practice_started", gameId: lobby.id, level: options.level });
    publish(startMatch(game, lobby, options, ctx), ctx.now);
  }

  return {
    start() {
      if (closed) return;
      void cpu.prepare();
      const saved = readPractice(game, lobby);
      if ("match" in saved) {
        const ctx = context();
        for (const turn of saved.cpuTurns) {
          if (turn.since <= ctx.now) turns.set(turn.seat, turn);
        }
        // 続きから開いた局は、終局していなければ、このタブで終わりを数える。
        finished = snapshotOf(saved.match).outcome !== null;
        level = saved.match.options.level;
        publish(passDeadline(saved.match, ctx), ctx.now);
      } else {
        saveNotice = saved.notice ?? "";
        newMatch(saved.options ?? readOptions(lobby));
      }
    },
    act(action: unknown, version: string) {
      if (closed) return;
      const ctx = context();
      if (handleDeadline(ctx)) return;
      const result = actAtSeat(match, match.yourSeat, action, version, ctx);
      if (result.ok && result.value !== match) publish(result.value, ctx.now);
    },
    resign() {
      if (closed) return;
      const ctx = context();
      if (handleDeadline(ctx)) return;
      const result = resignMatch(match, ctx);
      if (result.ok) publish(result.value, ctx.now);
    },
    rematch() {
      if (closed) return;
      ownOut = false;
      saveNotice = "";
      newMatch(match.options);
    },
    setOwnOut(out: boolean) {
      if (out === ownOut) return;
      ownOut = out;
      schedule();
    },
    /** 退室のボタンで出るとき。終局の前なら、途中でやめたと数える。 */
    leave() {
      reportEnd("abandoned", Date.now());
    },
    close() {
      closed = true;
      clearTimeout(deadlineTimer);
      clearTimeout(cpuTimer);
      cpu.close();
    },
  };
}
