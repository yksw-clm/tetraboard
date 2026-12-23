import { createRawSnippet } from "svelte";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";

const content = createRawSnippet(() => ({ render: () => "<div></div>" }));

export function replayLayout(seatCount: number) {
  const view: GameView = {
    seatCount,
    moves: null,
    header: { title: "対局", subtitle: "", chips: [] },
    waiting: { settings: [], subtitle: "", note: "", ready: "", startingTime: 0 },
    seats: { order: [], notes: [] },
    board:
      seatCount === 4
        ? { render: content, panel: content, layoutClass: "shogi-layout" }
        : { render: content },
    play: { allowResign: false },
    cpuOptions: [],
    result: { summary: { kind: "neutral", text: "" }, draw: false, notes: new Map() },
  };
  const snapshot: RoomSnapshot = {
    name: "",
    gameId: seatCount === 4 ? "four-shogi" : "reversi",
    settings: null,
    status: "playing",
    seatCount,
    hostId: "",
    rated: null,
    tournament: null,
    yourSeat: null,
    seats: Array.from({ length: seatCount }, (_, seat) => ({
      kind: "human",
      playerId: String(seat),
    })),
    leftSeats: [],
    readySeats: [],
    startsAt: null,
    lastMatch: null,
    disconnectedSeats: [],
    pendingSeats: [0],
    game: null,
    version: "0",
    outcome: null,
  };
  return { view, snapshot };
}
