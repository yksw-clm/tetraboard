// ルームで起きた利用状況の出来事を組み立てる（docs/measurement.md）。ID は出来事に入れない。
import type { PlayerId, SeatOccupant } from "@tetraboard/realtime-api";
import { usageGame, type UsageEvent } from "@tetraboard/usage-events";
import { activeSeatOf, type LoadedRoom } from "./room.ts";

/** ルームの KV に置く印。作ったときと、対局を一度でも始めたときに付ける。 */
export const createdKey = "usage:created";
export const startedKey = "usage:started";

function counts(players: readonly SeatOccupant[]) {
  const humans = players.filter((player) => player.kind === "human").length;
  return { humans, cpus: players.length - humans };
}

export function roomCreated(room: LoadedRoom): UsageEvent {
  return {
    name: "room_created",
    gameId: usageGame(room.values.gameId),
    seatCount: room.values.seatCount,
  };
}

/** 席に着いていなかった人間が席に着いたときだけ数える。席を移っただけなら数えない。 */
export function roomSeated(
  previous: LoadedRoom | null,
  room: LoadedRoom,
  occupant: SeatOccupant | null,
): UsageEvent | null {
  if (occupant?.kind !== "human") return null;
  const playerId: PlayerId = occupant.playerId;
  if (previous !== null && activeSeatOf(previous, playerId) !== null) return null;
  return {
    name: "room_seated",
    gameId: usageGame(room.values.gameId),
    seatCount: room.values.seatCount,
  };
}

/** firstMatch は、計測を入れたあとに作ったルームで最初の対局か（作ったときの印があり、始めた印がない）。 */
export function matchStarted(room: LoadedRoom, firstMatch: boolean): UsageEvent {
  return {
    name: "match_started",
    gameId: usageGame(room.values.gameId),
    seatCount: room.values.seatCount,
    ...counts(room.matchPlayers),
    firstMatch,
    rated: room.rated !== null,
  };
}

/**
 * 終局を D1 に保存できたときに 1 度だけ数える。退室と切断は、対局の途中で抜けた人間の数。
 * 切断で脱落したあとに退室した人は、切断に数える。
 */
export function matchEnded(room: LoadedRoom, startedAt: number, endedAt: number): UsageEvent {
  const humanSeats = room.matchPlayers.flatMap((player, seat) =>
    player.kind === "human" ? [seat] : [],
  );
  return {
    name: "match_ended",
    gameId: usageGame(room.values.gameId),
    seatCount: room.values.seatCount,
    ...counts(room.matchPlayers),
    durationMs: endedAt - startedAt,
    rated: room.rated !== null,
    left: humanSeats.filter((seat) => room.leftSeats.has(seat) && !room.droppedSeats.has(seat))
      .length,
    dropped: humanSeats.filter((seat) => room.droppedSeats.has(seat)).length,
  };
}

export function roomClosedUnstarted(room: LoadedRoom, createdAt: number, now: number): UsageEvent {
  return {
    name: "room_closed_unstarted",
    gameId: usageGame(room.values.gameId),
    seatCount: room.values.seatCount,
    durationMs: now - createdAt,
  };
}
