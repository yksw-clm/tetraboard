import { gameVersion } from "@tetraboard/realtime-api";
import type { LobbyGame } from "#lib/lobby/catalog.ts";
import {
  practiceSeats,
  practiceSettings,
  snapshotOf,
  type PracticeGame,
  type PracticeMatch,
} from "./match";
import { parseOptions, type PracticeOptions } from "./options";

const saveVersion = 1;
export type SavedCpuTurn = { seat: number; version: string; since: number; failed: boolean };
export const invalidSave = "前の対局を続けられなかったため、新しい対局を始めました。";
export const unavailableSave = "このブラウザでは、再読み込みすると対局を続けられません。";

function key(gameId: string) {
  return `tetraboard:practice:${gameId}`;
}

function requestKey(gameId: string) {
  return `${key(gameId)}:start`;
}

// 保存が使えないブラウザでも、画面を移る一度だけ値を渡せるようにする。
let pendingRequest: { gameId: string; options: PracticeOptions } | undefined;

export function requestStart(gameId: string, options: PracticeOptions) {
  try {
    sessionStorage.setItem(requestKey(gameId), JSON.stringify(options));
    pendingRequest = undefined;
  } catch {
    pendingRequest = { gameId, options };
  }
}

export function encodeMatch(
  { gameId, rulesVersion, settings, seatCount, seats, yourSeat, options, events }: PracticeMatch,
  cpuTurns: readonly SavedCpuTurn[] = [],
) {
  return JSON.stringify({
    version: saveVersion,
    gameId,
    rulesVersion,
    settings,
    seatCount,
    seats,
    yourSeat,
    options,
    events,
    cpuTurns,
  });
}

export function decodeMatch(
  json: string,
  game: PracticeGame,
  lobby: LobbyGame,
): { match: PracticeMatch; cpuTurns: readonly SavedCpuTurn[] } | null {
  try {
    const saved = JSON.parse(json);
    if (
      saved?.version !== saveVersion ||
      saved.gameId !== game.id ||
      saved.rulesVersion !== game.rulesVersion ||
      saved.seatCount !== lobby.seats ||
      !Number.isInteger(saved.yourSeat) ||
      saved.yourSeat < 0 ||
      saved.yourSeat >= saved.seatCount ||
      !Array.isArray(saved.events) ||
      saved.events.length === 0
    )
      return null;
    const options = parseOptions(saved.options, lobby);
    const settings = game.parseSettings(saved.settings);
    if (
      !options ||
      settings === null ||
      gameVersion(settings) !== gameVersion(game.parseSettings(practiceSettings(lobby, options)))
    )
      return null;
    const seats = practiceSeats(lobby.seats, saved.yourSeat, options.level);
    if (gameVersion(saved.seats) !== gameVersion(seats)) return null;
    const events: unknown[] = saved.events;
    const state = events.reduce(game.apply, game.initialState(settings, lobby.seats));
    const match: PracticeMatch = {
      game,
      gameId: game.id,
      rulesVersion: game.rulesVersion,
      settings,
      seatCount: lobby.seats,
      seats,
      yourSeat: saved.yourSeat,
      options,
      events,
      state,
    };
    snapshotOf(match);
    const cpuTurns = Array.isArray(saved.cpuTurns)
      ? saved.cpuTurns.filter(
          (turn: unknown): turn is SavedCpuTurn =>
            !!turn &&
            typeof turn === "object" &&
            "seat" in turn &&
            typeof turn.seat === "number" &&
            Number.isInteger(turn.seat) &&
            seats[turn.seat]?.kind === "cpu" &&
            "version" in turn &&
            typeof turn.version === "string" &&
            "since" in turn &&
            Number.isFinite(turn.since) &&
            "failed" in turn &&
            typeof turn.failed === "boolean",
        )
      : [];
    return { match, cpuTurns };
  } catch {
    return null;
  }
}

export function readPractice(
  game: PracticeGame,
  lobby: LobbyGame,
):
  | { match: PracticeMatch; cpuTurns: readonly SavedCpuTurn[] }
  | { options?: PracticeOptions; notice?: string } {
  if (pendingRequest?.gameId === game.id) {
    const { options } = pendingRequest;
    pendingRequest = undefined;
    return { options };
  }
  try {
    const request = sessionStorage.getItem(requestKey(game.id));
    if (request !== null) {
      sessionStorage.removeItem(requestKey(game.id));
      try {
        const options = parseOptions(JSON.parse(request), lobby);
        return options ? { options } : { notice: invalidSave };
      } catch {
        return { notice: invalidSave };
      }
    }
    const json = sessionStorage.getItem(key(game.id));
    if (json === null) return {};
    return decodeMatch(json, game, lobby) ?? { notice: invalidSave };
  } catch {
    return { notice: unavailableSave };
  }
}

export function savePractice(match: PracticeMatch, cpuTurns: readonly SavedCpuTurn[]): boolean {
  try {
    sessionStorage.setItem(key(match.gameId), encodeMatch(match, cpuTurns));
    return true;
  } catch {
    return false;
  }
}

export function hasSavedPractice(gameId: string) {
  try {
    return sessionStorage.getItem(key(gameId)) !== null;
  } catch {
    return false;
  }
}

export function clearPractice(gameId: string, { keepStart = false } = {}) {
  if (!keepStart && pendingRequest?.gameId === gameId) pendingRequest = undefined;
  try {
    sessionStorage.removeItem(key(gameId));
    if (!keepStart) sessionStorage.removeItem(requestKey(gameId));
  } catch {
    // 保存に触れられないときも画面を離れられる。
  }
}
