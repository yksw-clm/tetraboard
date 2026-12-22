import type { RoomError, RoomSnapshot } from "@tetraboard/realtime-api";

export type CreateRoomResponse = { roomId: string; snapshot: RoomSnapshot };
export type JoinRoomResponse = { snapshot: RoomSnapshot };
export type LeaveRoomResponse = { snapshot: RoomSnapshot };
export type TicketResponse = { ticket: string; spectator?: true };
export type ApiError = {
  error:
    | RoomError
    | { code: "invalid_request" | "unauthenticated" | "room_id_unavailable" | "account_suspended" };
};
