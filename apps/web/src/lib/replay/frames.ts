import type { GameDefinition, GameTypes, Placement } from "@tetraboard/game-core";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { ReplayRecord } from "./record";

type TimedEvent = { type: string; at: number };

/** 1 手の出来事と、当てたあとの状態と時刻。 */
export interface ReplayStep {
  state: unknown;
  events: readonly unknown[];
  serverTime: number;
}

export interface ReplayPosition {
  snapshot: RoomSnapshot;
  serverTime: number;
}

function timedEvent(event: unknown): TimedEvent {
  if (
    !event ||
    typeof event !== "object" ||
    !("type" in event) ||
    typeof event.type !== "string" ||
    !("at" in event) ||
    typeof event.at !== "number" ||
    !Number.isFinite(event.at)
  )
    throw new Error("出来事の形式が正しくありません");
  return { type: event.type, at: event.at };
}

function placementKey(placements: readonly Placement[]) {
  return JSON.stringify(
    placements
      .toSorted((a, b) => a.seat - b.seat)
      .map(({ seat, rank, team }) => [seat, rank, team ?? null]),
  );
}

function samePlacements(replayed: readonly Placement[], saved: readonly Placement[]) {
  return placementKey(replayed) === placementKey(saved);
}

/**
 * 出来事の列を 1 手ずつに区切り、手ごとの状態を作る。終局していない列も区切る（練習の手の一覧、ADR 0061）。
 * 最初が開始の出来事でない列は null。出来事の形が正しくないか、規則が当てはめられなければ例外を投げる。
 */
export function eventSteps<T extends GameTypes>(
  def: GameDefinition<T>,
  isAutomaticEvent: (event: TimedEvent) => boolean,
  { events, settings, seatCount }: Pick<ReplayRecord, "events" | "settings" | "seatCount">,
): ReplayStep[] | null {
  if (events.length === 0) return null;
  const timeline = events.map(timedEvent);
  if (timeline[0]?.type !== "started") return null;
  let state = def.initialState(settings, seatCount);
  const steps: ReplayStep[] = [];
  let start = 0;
  for (const [index, event] of timeline.entries()) {
    state = def.apply(state, events[index]);
    const next = timeline[index + 1];
    if (index > 0 && next && isAutomaticEvent(next)) continue;
    steps.push({ state, serverTime: event.at, events: events.slice(start, index + 1) });
    start = index + 1;
  }
  return steps;
}

/**
 * 棋譜を 1 手ずつの状態の列にする。画面のスナップショットは、見せる手の分だけ replayPosition で作る。
 * 規則の版が違う、規則が受理しない、終局しない、D1 の結果と食い違う棋譜は再生しない（null）。
 */
export function replaySteps<T extends GameTypes>(
  def: GameDefinition<T>,
  isAutomaticEvent: (event: TimedEvent) => boolean,
  record: ReplayRecord,
): ReplayStep[] | null {
  if (def.rulesVersion !== record.rulesVersion) return null;
  try {
    const steps = eventSteps(def, isAutomaticEvent, record);
    if (steps === null) return null;
    const last = steps.at(-1);
    const outcome = last && def.outcome(last.state);
    if (!outcome || !samePlacements(outcome.placements, record.placements)) return null;
    return steps;
  } catch {
    return null;
  }
}

/** 1 手の状態から、対局画面の部品に渡すスナップショットを作る。 */
export function replayPosition<T extends GameTypes>(
  def: GameDefinition<T>,
  record: ReplayRecord,
  step: ReplayStep,
  index: number,
): ReplayPosition {
  const state = step.state as T["state"];
  const outcome = def.outcome(state);
  return {
    serverTime: step.serverTime,
    snapshot: {
      name: "",
      gameId: record.gameId,
      settings: record.settings,
      hostId: "",
      rated: null,
      tournament: null,
      seatCount: record.seatCount,
      seats: record.players,
      status: outcome ? "finished" : "playing",
      leftSeats: [],
      readySeats: [],
      startsAt: null,
      lastMatch: null,
      disconnectedSeats: [],
      yourSeat: record.viewerSeat,
      pendingSeats: def.pendingSeats(state),
      game: def.view(state, { kind: "spectator" }),
      version: String(index),
      outcome,
    },
  };
}

/** 開く手。`?step=` の値を手の範囲に収め、ないか読めなければ最後の手にする。 */
export function initialStep(param: string | null, last: number) {
  if (param === null || !/^\d+$/.test(param)) return last;
  return Math.min(last, Number(param));
}
