import {
  TICKET_PROTOCOL,
  TICKET_PROTOCOL_PREFIX,
  type RatedQueueMessage,
} from "@tetraboard/realtime-api";
import { holdSessionRefresh } from "../session-refresh";
import { onSessionEnded } from "../session-signal";
import { isSuspensionResponse } from "#lib/suspension/context.ts";
import {
  failure,
  queueClose,
  queueMessage,
  sessionEnded,
  ticketAction,
  waiting,
  type QueueTransition,
  type QueueState,
} from "./queue-state";

const pingMs = 20_000;
const silenceMs = 45_000;
const initialDelay = 1000;

export function connectRatedQueue(gameId: string, events: { state: (state: QueueState) => void }) {
  const id = encodeURIComponent(gameId);
  // 並んでいる間（つなぎ直しを待つ間も）は、ほかのタブの知らせで画面を読み直さない。
  const releaseRefresh = holdSessionRefresh();
  let socket: WebSocket | undefined;
  let request: AbortController | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let delay = initialDelay;
  let waitingRoom = false;

  function disconnect(sendCancel = false) {
    clearTimeout(retryTimer);
    clearTimeout(silence);
    clearInterval(heartbeat);
    request?.abort();
    request = undefined;
    const previous = socket;
    socket = undefined;
    // つなぐ途中で閉じると、待ち行列には切断として残り、猶予の間に組まれてしまう。
    // つながるのを待って cancel を送ってから閉じる。
    if (sendCancel && previous?.readyState === WebSocket.CONNECTING) {
      previous.addEventListener("open", () => {
        previous.send("cancel");
        previous.close();
      });
      return;
    }
    if (sendCancel && previous?.readyState === WebSocket.OPEN) previous.send("cancel");
    previous?.close();
  }

  function cancel() {
    releaseRefresh();
    unsubscribeSessionEnded();
    disconnect(true);
  }

  function apply(action: QueueTransition) {
    if (action.type === "retry") {
      disconnect();
      retryTimer = setTimeout(open, action.after ?? delay);
      if (action.after === undefined) delay = Math.min(delay * 2, 10_000);
      events.state(
        action.saving
          ? { type: "saving" }
          : waitingRoom
            ? { ...waiting, waitingRoom: true }
            : waiting,
      );
      return;
    }
    if (action.state.type === "waiting") delay = initialDelay;
    else {
      releaseRefresh();
      unsubscribeSessionEnded();
      disconnect();
    }
    events.state(
      action.state.type === "waiting" && waitingRoom
        ? { ...action.state, waitingRoom: true }
        : action.state,
    );
  }

  function received() {
    clearTimeout(silence);
    silence = setTimeout(() => apply({ type: "retry" }), silenceMs);
  }

  function connect(ticket: string) {
    const endpoint = new URL(`/ws/rated/${id}`, location.href);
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
        const action = queueMessage(JSON.parse(event.data as string) as RatedQueueMessage);
        if (action) apply(action);
      } catch {
        apply(failure("failed"));
      }
    });
  }

  async function open() {
    const attempt = new AbortController();
    request = attempt;
    try {
      const response = await fetch(`/api/rated/${id}/ticket`, {
        method: "POST",
        signal: attempt.signal,
      });
      const suspended = await isSuspensionResponse(response);
      const body = (await response.json().catch(() => null)) as Parameters<typeof ticketAction>[1];
      if (attempt.signal.aborted) return;
      const action = ticketAction(response.status, body, suspended);
      if (action.type === "connect") {
        waitingRoom = action.waitingRoom;
        if (waitingRoom) apply({ type: "state", state: waiting });
        connect(action.ticket);
      } else apply(action);
    } catch {
      if (!attempt.signal.aborted) apply(failure("failed"));
    }
  }

  const unsubscribeSessionEnded = onSessionEnded(() => apply(sessionEnded()));
  void open();
  return { cancel };
}
