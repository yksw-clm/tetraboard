import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { shogi, type ShogiState } from "@tetraboard/shogi";

export const waiting: RoomSnapshot = {
  name: "ルーム",
  gameId: shogi.id,
  settings: null,
  hostId: "player0000",
  rated: null,
  tournament: null,
  seatCount: 2,
  seats: [
    { kind: "human", playerId: "player0000" },
    { kind: "human", playerId: "player0001" },
  ],
  status: "waiting",
  yourSeat: 0,
  leftSeats: [],
  readySeats: [],
  startsAt: null,
  lastMatch: null,
  disconnectedSeats: [],
  pendingSeats: [],
  game: null,
  version: "waiting",
  outcome: null,
};

export function start() {
  return shogi.apply(shogi.initialState(shogi.defaultSettings, 2), {
    type: "started",
    at: Date.now(),
    sides: ["north", "south"],
  });
}

export function enteringKing() {
  const state = start();
  const board = state.board.map((row) => [...row]);
  board[2]![4] = board[8]![4]!;
  board[8]![4] = null;
  return { ...state, board };
}

export function inCheck() {
  const state = start();
  const board = state.board.map((row) => [...row]);
  board[7]![4] = board[1]![1]!;
  board[1]![1] = null;
  return { ...state, board };
}

export function snapshotOf(state: ShogiState, yourSeat: number | null = 1): RoomSnapshot {
  return {
    ...waiting,
    status: state.status,
    yourSeat,
    game: shogi.view(state, { kind: "spectator" }),
    version: String(state.moveNumber),
    pendingSeats: [...shogi.pendingSeats(state)],
    outcome: shogi.outcome(state),
  };
}
