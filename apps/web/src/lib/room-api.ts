import type { RoomError, RoomSnapshot } from "@tetraboard/realtime-api";

export type CreateRoomResponse = { roomId: string; snapshot: RoomSnapshot };
export type JoinRoomResponse = { snapshot: RoomSnapshot };
export type LeaveRoomResponse = { snapshot: RoomSnapshot };
export type TicketResponse = { ticket: string; spectator?: true };
export type RatedTicketResponse = { ticket: string; waitingRoom: boolean };
export type PlayingElsewhere = { code: "playing_elsewhere"; roomId: string };
export type ApiError =
  | { error: Pick<PlayingElsewhere, "code">; roomId: string }
  | {
      error:
        | Exclude<RoomError, PlayingElsewhere>
        | {
            code:
              | "invalid_request"
              | "unauthenticated"
              | "room_id_unavailable"
              | "account_suspended";
          };
    };
