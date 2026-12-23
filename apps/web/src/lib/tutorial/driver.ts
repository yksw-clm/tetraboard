import { gameVersion } from "@tetraboard/realtime-api";
import type { LobbyGame } from "#lib/lobby/catalog.ts";
import {
  actAtSeat,
  practiceSeats,
  practiceSettings,
  seatView,
  snapshotOf,
  type PracticeGame,
  type PracticeMatch,
} from "#lib/practice/match.ts";
import { defaultOptions } from "#lib/practice/options.ts";
import { sameGuideSquare, type GuideSquare } from "#lib/room/game-view.ts";

type Move = { type: "move"; from: GuideSquare; to: GuideSquare; promote: boolean };
type Turn = { seat: number; action: Move };

export type Exercise = {
  prompt: string;
  wrong: string;
  hints: readonly GuideSquare[];
  move: Move;
  selected?: { text: string; hints: readonly GuideSquare[] };
  cpu: readonly Turn[];
  watching?: { text: string; hints: readonly GuideSquare[] };
  done?: string;
};

export type Script = readonly {
  title: string;
  setup: readonly Turn[];
  exercises: readonly Exercise[];
}[];

type State = {
  script: Script;
  initial: PracticeMatch;
  step: number;
  exercise: number;
  phase: "play" | "cpu" | "done";
  match: PracticeMatch;
  wrong: boolean;
  cpuIndex: number;
};

const ctx = { now: 0, random: () => 0 };

function play(match: PracticeMatch, { seat, action }: Turn): PracticeMatch {
  const result = actAtSeat(match, seat, action, gameVersion(seatView(match, seat)), ctx);
  if (!result.ok) throw new Error(`チュートリアルの手が規則に合いません（${result.error.code}）。`);
  return result.value;
}

function atStep(initial: PracticeMatch, script: Script, step: number): State {
  return {
    script,
    initial,
    step,
    exercise: 0,
    phase: "play",
    match: script[step]!.setup.reduce(play, initial),
    wrong: false,
    cpuIndex: 0,
  };
}

export function start(
  game: PracticeGame,
  lobby: LobbyGame,
  script: Script,
  events: readonly unknown[],
) {
  const options = defaultOptions(lobby);
  const settings = game.parseSettings(practiceSettings(lobby, options));
  if (settings === null) throw new Error("チュートリアルの設定が規則に合いません。");
  const seatCount = lobby.seats;
  const initial: PracticeMatch = {
    game,
    gameId: game.id,
    rulesVersion: game.rulesVersion,
    settings,
    seatCount,
    seats: practiceSeats(seatCount, 0, options.level),
    yourSeat: 0,
    options,
    events,
    state: events.reduce(game.apply, game.initialState(settings, seatCount)),
  };
  return atStep(initial, script, 0);
}

export function exerciseOf(state: State) {
  return state.script[state.step]!.exercises[state.exercise]!;
}

function finish(state: State): State {
  return state.exercise + 1 < state.script[state.step]!.exercises.length
    ? { ...state, exercise: state.exercise + 1, phase: "play", cpuIndex: 0 }
    : { ...state, phase: "done" };
}

export function act(state: State, action: unknown): State {
  if (state.phase !== "play") return state;
  const move = state.match.game.parseAction(action) as Partial<Move> | null;
  const exercise = exerciseOf(state);
  const expected = exercise.move;
  if (
    move?.type !== "move" ||
    !sameGuideSquare(move.from, expected.from) ||
    !sameGuideSquare(move.to, expected.to) ||
    move.promote !== expected.promote
  )
    return { ...state, wrong: true };
  const next: State = {
    ...state,
    match: play(state.match, { seat: 0, action: expected }),
    wrong: false,
    phase: "cpu",
  };
  return exercise.cpu.length ? next : finish(next);
}

export function advanceCpu(state: State): State {
  if (state.phase !== "cpu") return state;
  const { cpu } = exerciseOf(state);
  const next = {
    ...state,
    match: play(state.match, cpu[state.cpuIndex]!),
    cpuIndex: state.cpuIndex + 1,
  };
  return next.cpuIndex < cpu.length ? next : finish(next);
}

export function nextStep(state: State): State {
  return state.phase === "done" && state.step + 1 < state.script.length
    ? atStep(state.initial, state.script, state.step + 1)
    : state;
}

export function tutorialSnapshot(state: State) {
  return snapshotOf(state.match);
}
