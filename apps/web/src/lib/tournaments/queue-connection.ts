import {
  TICKET_PROTOCOL,
  TICKET_PROTOCOL_PREFIX,
  type TournamentQueueMessage,
} from "@tetraboard/realtime-api";
import { post } from "#lib/room/request.ts";
import { onSessionEnded } from "#lib/session-signal.ts";
import { isSuspensionResponse } from "#lib/suspension/context.ts";
import {
  queueClose,
  queueMessage,
  ticketAction,
  type QueueState,
  type QueueTransition,
  type Waiting,
} from "./queue-state";

const pingMs = 20_000;
const silenceMs = 45_000;
const initialDelay = 1000;

export function connectTournamentQueue(
  number: number,
  events: { state: (state: QueueState) => void },
) {
  const ticketUrl = `/api/tournaments/${number}/ticket`;
  let socket: WebSocket | undefined;
  let request: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let retryDeadline: ReturnType<typeof setTimeout> | undefined;
  let delay = initialDelay;
  let waiting: Waiting | undefined;

  function disconnect(sendCancel = false) {
    clearTimeout(retry);
    clearTimeout(silence);
    clearInterval(heartbeat);
    request?.abort();
    request = undefined;
    const previous = socket;
    socket = undefined;
    // 接続中なら、つながってから cancel を送る（ADR 0199）。
    if (sendCancel && previous?.readyState === WebSocket.CONNECTING) {
      previous.addEventListener(
        "open",
        () => {
          previous.send("cancel");
          previous.close();
        },
        { once: true },
      );
      return;
    }
    if (sendCancel && previous?.readyState === WebSocket.OPEN) previous.send("cancel");
    previous?.close();
  }

  function stop(sendCancel = false) {
    unsubscribeSessionEnded();
    clearTimeout(retryDeadline);
    disconnect(sendCancel);
  }

  function apply(action: QueueTransition) {
    if (action.type === "retry") {
      disconnect();
      retryDeadline ??= setTimeout(() => finish({ type: "failed" }, true), silenceMs);
      retry = setTimeout(open, action.after ?? delay);
      if (action.after === undefined) delay = Math.min(delay * 2, 10_000);
      events.state({ type: "reconnecting", waiting });
      return;
    }
    if (action.state.type === "waiting") {
      delay = initialDelay;
      clearTimeout(retryDeadline);
      retryDeadline = undefined;
      waiting = action.state;
      events.state(action.state);
    } else finish(action.state);
  }

  function finish(state: QueueState, sendCancel = false) {
    stop(sendCancel);
    events.state(state);
  }

  function received() {
    clearTimeout(silence);
    silence = setTimeout(() => apply({ type: "retry" }), silenceMs);
  }

  function connect(ticket: string, tournamentId: string, waitingRoom: boolean) {
    const endpoint = new URL(`/ws/tournaments/${encodeURIComponent(tournamentId)}`, location.href);
    endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(endpoint, [TICKET_PROTOCOL, TICKET_PROTOCOL_PREFIX + ticket]);
    socket = ws;
    received();
    ws.addEventListener("open", () => {
      if (socket !== ws) return;
      received();
      heartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send("ping");
      }, pingMs);
    });
    ws.addEventListener("close", (event) => {
      if (socket === ws) apply(queueClose(event.code, event.reason));
    });
    ws.addEventListener("message", (event) => {
      if (socket !== ws) return;
      received();
      if (event.data === "pong") return;
      try {
        const message = JSON.parse(event.data as string) as TournamentQueueMessage;
        apply(queueMessage(message, Date.now(), waitingRoom));
      } catch {
        finish({ type: "failed" }, true);
      }
    });
  }

  async function open() {
    const attempt = new AbortController();
    request = attempt;
    try {
      let response = await post(ticketUrl, undefined, attempt.signal);
      if (response.status === 401 && !attempt.signal.aborted) {
        const guest = await post("/api/session/guest", undefined, attempt.signal);
        if (attempt.signal.aborted) return;
        if (!guest.ok) {
          const suspended = await isSuspensionResponse(guest);
          if (!attempt.signal.aborted)
            finish({
              type: suspended ? "suspended" : guest.status === 429 ? "rate_limited" : "failed",
            });
          return;
        }
        response = await post(ticketUrl, undefined, attempt.signal);
      }
      const suspended = await isSuspensionResponse(response);
      const body = (await response.json().catch(() => null)) as Parameters<typeof ticketAction>[1];
      if (attempt.signal.aborted) return;
      const action = ticketAction(response.status, body, suspended);
      // 一度並べたあとの短い途切れでは外さず、45 秒の期限の中でやり直す。
      if (waiting && response.status >= 500) apply({ type: "retry" });
      else if (action.type === "connect")
        connect(action.ticket, action.tournamentId, action.waitingRoom);
      else apply(action);
    } catch {
      if (attempt.signal.aborted) return;
      if (waiting) apply({ type: "retry" });
      else finish({ type: "failed" });
    }
  }

  const unsubscribeSessionEnded = onSessionEnded(() => finish({ type: "cancelled" }, true));
  void open();
  return { cancel: () => stop(true) };
}
