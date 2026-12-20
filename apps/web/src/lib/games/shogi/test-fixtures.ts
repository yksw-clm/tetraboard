import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { shogi, type ShogiState } from "@tetraboard/shogi";

export const waiting: RoomSnapshot = {
  name: "ルーム",
  gameId: shogi.id,
  settings: null,
  hostId: "player0000",
  seatCount: 2,
  seats: [
    { kind: "human", playerId: "player0000" },
    { kind: "human", playerId: "player0001" },
  ],
  status: "waiting",
  yourSeat: 0,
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
