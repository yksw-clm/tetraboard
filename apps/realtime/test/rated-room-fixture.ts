import { ticketProtocolHeaders } from "./socket-headers.ts";
import type {
  GameRoomRpc,
  RatedSeatInput,
  RoomResult,
  RoomSnapshot,
} from "@tetraboard/realtime-api";
import { assert, onTestFinished } from "vitest";

export function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

export function humans(count: number, sigma: number | null = null): RatedSeatInput[] {
  return Array.from({ length: count }, (_, seat) => ({
    kind: "human",
    playerId: `p${seat}`,
    rating: sigma === null ? 1500.5 : 26.5,
    sigma,
    games: 2,
  }));
}

export async function snapshot(room: GameRoomRpc) {
  return unwrap(await room.snapshot({ playerId: null }));
}

export async function connect(room: DurableObjectStub & GameRoomRpc, playerId: string | null) {
  const { ticket } = unwrap(await room.issueTicket({ playerId }));
  const { webSocket } = await room.fetch("https://example.com/", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
  });
  assert(webSocket);
  webSocket.accept();
  onTestFinished(() => webSocket.close());
  return webSocket;
}

export function pendingPlayer({ pendingSeats, seats }: RoomSnapshot) {
  const [seat] = pendingSeats;
  assert(seat !== undefined);
  const player = seats[seat];
  assert(player?.kind === "human");
  return player.playerId;
}
