import {
  ratedQueueClose,
  SESSION_ENDED_CLOSE,
  SESSION_CHANGED_CLOSE,
  type RatedQueueMessage,
} from "@tetraboard/realtime-api";

export const queueMessages = {
  replaced: "ほかの画面で相手を探しています。",
  switched_game: "ほかのゲームのレート戦を探しています。",
  account_deleted: "このアカウントではレート戦を遊べません。",
  rate_limited: "少し待ってから探してください。",
  rated_closed: "いまはこのゲームのレート戦を開いていません。",
  failed: "つながりませんでした。",
} as const;

export type QueueError = keyof typeof queueMessages;
export type QueueState =
  | { type: "waiting"; others: number; paused: boolean; cpuFill: boolean; waitingRoom?: true }
  | { type: "saving" | "login" | "suspended" | "cancelled" }
  | { type: "error"; reason: QueueError }
  | { type: "playing"; roomId: string }
  | { type: "room"; roomId: string };

export type QueueTransition =
  | { type: "retry"; after?: number; saving?: true }
  | { type: "state"; state: QueueState };

export type QueueAction =
  | QueueTransition
  | { type: "connect"; ticket: string; waitingRoom: boolean };

export const waiting: Extract<QueueState, { type: "waiting" }> = {
  type: "waiting",
  others: 0,
  paused: false,
  cpuFill: false,
};

export function failure(reason: QueueError): QueueTransition {
  return { type: "state", state: { type: "error", reason } };
}

export function inProgress(roomId: string, status: "playing" | "finished"): QueueTransition {
  return status === "playing"
    ? { type: "state", state: { type: "playing", roomId } }
    : { type: "retry", after: 5000, saving: true };
}

export function queueMessage(message: RatedQueueMessage): QueueTransition {
  switch (message.type) {
    case "waiting":
      return { type: "state", state: { ...message, cpuFill: message.cpuFill ?? false } };
    case "matched":
      return { type: "state", state: { type: "room", roomId: message.roomId } };
    case "rated_in_progress":
      return inProgress(message.roomId, message.status);
  }
}

export function sessionEnded(): QueueTransition {
  return { type: "state", state: { type: "login" } };
}

export function queueClose(code: number, reason: string): QueueTransition {
  switch (reason) {
    case SESSION_CHANGED_CLOSE.reason:
      // 新しい Cookie が届くのを待ってからつなぎ直す（ADR 0148 決定 7）。
      if (code === SESSION_CHANGED_CLOSE.code) return { type: "retry", after: 1000 };
      break;
    case "account_suspended":
      if (code === ratedQueueClose.account_suspended)
        return { type: "state", state: { type: "suspended" } };
      break;
    case SESSION_ENDED_CLOSE.reason:
      if (code === SESSION_ENDED_CLOSE.code) return sessionEnded();
      break;
    case "replaced":
    case "switched_game":
    case "account_deleted":
      if (code === ratedQueueClose[reason]) return failure(reason);
      break;
    case "cancelled":
      if (code === ratedQueueClose.cancelled)
        return { type: "state", state: { type: "cancelled" } };
      break;
    case "matching":
    case "create_failed":
      if (code === ratedQueueClose[reason]) return { type: "retry", after: 2500 };
      break;
    case "rated_in_progress":
      if (code === ratedQueueClose.rated_in_progress) return { type: "retry", after: 0 };
      break;
  }
  return { type: "retry" };
}

export function ticketAction(
  status: number,
  body?: {
    error?: { code?: string };
    ticket?: string;
    roomId?: string;
    status?: string;
    waitingRoom?: boolean;
  } | null,
  suspended = false,
): QueueAction {
  if (suspended) return { type: "state", state: { type: "suspended" } };
  if (status === 201 && typeof body?.ticket === "string" && body.ticket)
    return { type: "connect", ticket: body.ticket, waitingRoom: body.waitingRoom === true };
  if (status === 401 || (status === 403 && body?.error?.code === "login_required"))
    return sessionEnded();
  if (
    status === 409 &&
    body?.error?.code === "rated_in_progress" &&
    typeof body.roomId === "string" &&
    (body.status === "playing" || body.status === "finished")
  )
    return inProgress(body.roomId, body.status);
  if (status === 429) return failure("rate_limited");
  if (status === 404) return failure("rated_closed");
  return failure("failed");
}
