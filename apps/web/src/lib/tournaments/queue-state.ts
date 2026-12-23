import {
  SESSION_CHANGED_CLOSE,
  SESSION_ENDED_CLOSE,
  tournamentQueueClose,
  type TournamentQueueMessage,
} from "@tetraboard/realtime-api";

export type Waiting = Omit<
  Extract<TournamentQueueMessage, { type: "waiting" }>,
  "type" | "serverNow"
> & {
  clockOffset: number;
  waitingRoom: boolean;
};

export type QueueState =
  | ({ type: "waiting" } & Waiting)
  | { type: "reconnecting"; waiting?: Waiting }
  | { type: "failed" | "closed" | "suspended" | "cancelled" | "rate_limited" }
  | { type: "playing" | "room"; roomId: string };

export type QueueTransition =
  | { type: "retry"; after?: number }
  | { type: "state"; state: QueueState };
export type QueueAction =
  | QueueTransition
  | {
      type: "connect";
      ticket: string;
      tournamentId: string;
      waitingRoom: boolean;
    };

export function queueMessage(
  message: TournamentQueueMessage,
  receivedAt: number,
  waitingRoom: boolean,
): QueueTransition {
  switch (message.type) {
    case "waiting": {
      const { serverNow, ...waiting } = message;
      return {
        type: "state",
        state: { ...waiting, clockOffset: serverNow - receivedAt, waitingRoom },
      };
    }
    case "matched":
      return { type: "state", state: { type: "room", roomId: message.roomId } };
    default:
      return { type: "state", state: { type: "failed" } };
  }
}

export function queueClose(code: number, reason: string): QueueTransition {
  if (code === SESSION_CHANGED_CLOSE.code && reason === SESSION_CHANGED_CLOSE.reason)
    return { type: "retry", after: 1000 };
  if (code === SESSION_ENDED_CLOSE.code && reason === SESSION_ENDED_CLOSE.reason)
    return { type: "state", state: { type: "cancelled" } };
  switch (reason) {
    case "account_suspended":
      if (code === tournamentQueueClose[reason])
        return { type: "state", state: { type: "suspended" } };
      break;
    case "closed":
    case "cancelled":
      if (code === tournamentQueueClose[reason]) return { type: "state", state: { type: reason } };
      break;
    case "replaced":
    case "account_deleted":
      if (code === tournamentQueueClose[reason])
        return { type: "state", state: { type: "failed" } };
      break;
    case "matching":
    case "create_failed":
      if (code === tournamentQueueClose[reason]) return { type: "retry", after: 2500 };
      break;
    case "playing_elsewhere":
      if (code === tournamentQueueClose[reason]) return { type: "retry", after: 0 };
      break;
  }
  return { type: "retry" };
}

export function ticketAction(
  status: number,
  body: {
    ticket?: string;
    tournamentId?: string;
    waitingRoom?: boolean;
    error?: { code?: string };
    roomId?: string;
  } | null,
  suspended: boolean,
): QueueAction {
  if (suspended) return { type: "state", state: { type: "suspended" } };
  if (
    status === 201 &&
    typeof body?.ticket === "string" &&
    body.ticket &&
    typeof body.tournamentId === "string" &&
    body.tournamentId
  )
    return {
      type: "connect",
      ticket: body.ticket,
      tournamentId: body.tournamentId,
      waitingRoom: body.waitingRoom === true,
    };
  if (
    status === 409 &&
    body?.error?.code === "playing_elsewhere" &&
    typeof body.roomId === "string"
  )
    return { type: "state", state: { type: "playing", roomId: body.roomId } };
  if (status === 404 && body?.error?.code === "tournament_closed")
    return { type: "state", state: { type: "closed" } };
  if (status === 429) return { type: "state", state: { type: "rate_limited" } };
  return { type: "state", state: { type: "failed" } };
}
