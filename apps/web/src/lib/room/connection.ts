import { playingElsewhereMessage } from "./playing-elsewhere.ts";
import {
  ACCOUNT_SUSPENDED_CLOSE,
  SESSION_CHANGED_CLOSE,
  SESSION_ENDED_CLOSE,
  TICKET_PROTOCOL,
  TICKET_PROTOCOL_PREFIX,
} from "@tetraboard/realtime-api";
import type {
  ChatMessage,
  ChatStampId,
  ClientMessage,
  RoomSnapshot,
  ServerMessage,
} from "@tetraboard/realtime-api";
import { onSessionEnded } from "../session-signal";
import type { TicketResponse } from "../room-api";
import { post, requestJoin } from "./request";

type WithoutId<T> = T extends ClientMessage ? Omit<T, "requestId"> : never;
export type RoomCommand = Exclude<
  WithoutId<ClientMessage>,
  { type: "join" | "act" | "chat" | "stamp" }
>;
/** `replaced`: 同じ人がほかの画面で開いた。`full`: ルームの接続が多い。 */
export type StopReason = "replaced" | "full";
const stopReasons = new Map<string, StopReason>([
  ["replaced", "replaced"],
  ["room_full", "full"],
]);
type Events = {
  snapshot: (snapshot: RoomSnapshot, offset: number) => void;
  connected: (value: boolean) => void;
  error: (message: string, playingRoomId?: string) => void;
  closed: () => void;
  /** 接続の数の上限で止まった（ADR 0117）。自動ではつなぎ直さず、`reopen` を待つ。 */
  stopped: (reason: StopReason) => void;
  notFound: () => void;
  stale: () => void;
  suspended?: () => void;
  ratedAborted?: () => void;
  chat: (messages: readonly ChatMessage[], replace: boolean) => void;
  chatError: (message: string) => void;
};
export type UpdateSettingsCommand = Extract<RoomCommand, { type: "updateSettings" }>;

const SETTINGS_TIMEOUT_MS = 10_000;
const PING_INTERVAL_MS = 20_000;
const HEARTBEAT_TIMEOUT_MS = 45_000;
const RESUME_TIMEOUT_MS = 3_000;
const RATE_LIMIT_RECONNECT_MS = 10_000;
/** 退室の返事を待つ長さ。過ぎたら失敗として扱い、ルームに残る（ADR 0162）。 */
export const LEAVE_TIMEOUT_MS = 10_000;
const TICKET_REUSE_WINDOW_MS = 50_000;
/** セッションが作り直されたとき、新しい Cookie が届くのを待ってからつなぎ直す（ADR 0148 決定 7）。 */
export const SESSION_CHANGED_RECONNECT_MS = 1000;
/** 作り直しのあとに席のない券で入ったときに、もう一度だけ試すまでの待ち。 */
const SESSION_CHANGED_RETRY_MS = 2000;

const errorMessages: Record<string, string> = {
  playing_elsewhere: playingElsewhereMessage,
  seat_taken: "その席は埋まっています。",
  already_seated: "すでに席に着いています。",
  account_deleted: "退会したアカウントでは席に着けません。",
  match_start_paused: "メンテナンスのため、いまは対局を始められません。",
  rate_limited: "操作が多すぎます。少し待ってから操作してください。",
};
const chatErrors: Record<string, string> = {
  chat_rate_limited: "少し待ってから送ってください。",
  rate_limited: "少し待ってから送ってください。",
  message_too_large: "長すぎて送れません。",
  invalid_chat: "100 字までの、URL を含まない文を送れます。",
  not_seated: "席に着いている人だけが送れます。",
};

export function connectRoom(roomId: string, events: Events) {
  const url = `/api/rooms/${encodeURIComponent(roomId)}`;
  let socket: WebSocket | undefined;
  let snapshot: RoomSnapshot | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let resume: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let reusableTicket: { response: TicketResponse; receivedAt: number } | undefined;
  let generation = 0;
  let ready = false;
  let closed = false;
  let stopped = false;
  let joining = false;
  let spectatorTicket = false;
  /** 退室の返事を待つ間は、届いたものを画面へ渡さずにためる（ADR 0162）。 */
  let held: (() => void)[] | undefined;
  /** セッションの作り直しで閉じる前に席があったら、つなぎ直したあと席に戻るまで 1 度だけ試し直す。 */
  let seatedBeforeSessionChange = false;
  const pendingChat = new Set<string>();

  let pendingSettings: { requestId: string; finish: (ok: boolean) => void } | undefined;

  function disconnect() {
    generation++;
    clearTimeout(timer);
    clearInterval(heartbeat);
    clearTimeout(silence);
    clearTimeout(resume);
    resume = undefined;
    socket?.close();
    socket = undefined;
    pendingChat.clear();
    pendingSettings?.finish(false);
    ready = false;
    events.connected(false);
  }

  function scheduleRetry(wait: number) {
    disconnect();
    timer = setTimeout(open, wait);
  }

  function retry() {
    const base = Math.min(1000 * 2 ** attempt, 10_000);
    const wait = attempt === 0 ? Math.random() * base : base;
    attempt++;
    scheduleRetry(wait);
  }

  function retryAfterTicketLimit() {
    // 観戦者は画面が見えるまで待ち、見えているときも再試行の間隔を空ける（ADR 0137）。
    if (snapshot?.yourSeat !== null) {
      retry();
    } else if (document.visibilityState !== "visible") {
      disconnect();
    } else {
      scheduleRetry(20_000 + Math.random() * 20_000);
    }
  }

  function received() {
    clearTimeout(silence);
    clearTimeout(resume);
    resume = undefined;
    silence = setTimeout(retry, HEARTBEAT_TIMEOUT_MS);
  }

  function reconnectNow() {
    disconnect();
    attempt = 0;
    void open();
  }

  function sessionEnded() {
    reusableTicket = undefined;
    if (!closed && !stopped) reconnectNow();
  }

  function sessionChanged() {
    reusableTicket = undefined;
    seatedBeforeSessionChange = snapshot !== undefined && snapshot.yourSeat !== null;
    if (closed || stopped) return;
    attempt = 0;
    scheduleRetry(SESSION_CHANGED_RECONNECT_MS);
  }

  function checkConnection() {
    if (closed || stopped) return;
    if (socket?.readyState !== WebSocket.OPEN) {
      reconnectNow();
    } else if (resume === undefined) {
      socket.send("ping");
      resume = setTimeout(reconnectNow, RESUME_TIMEOUT_MS);
    }
  }

  function checkVisible() {
    if (document.visibilityState === "visible") checkConnection();
  }

  async function open() {
    const current = ++generation;
    const retained = reusableTicket;
    reusableTicket = undefined;
    try {
      let freshTicket: typeof retained;
      let ticketResponse: TicketResponse;
      if (retained && Date.now() - retained.receivedAt < TICKET_REUSE_WINDOW_MS) {
        ticketResponse = retained.response;
      } else {
        const response = await post(`${url}/tickets`);
        if (current !== generation) return;
        if (response.status === 404) {
          close();
          events.notFound();
          return;
        }
        if (response.status === 429) {
          retryAfterTicketLimit();
          return;
        }
        if (!response.ok) throw new Error("ticket");
        const receivedAt = Date.now();
        ticketResponse = (await response.json()) as TicketResponse;
        if (current !== generation) return;
        freshTicket = { response: ticketResponse, receivedAt };
      }
      const { ticket, spectator } = ticketResponse;
      spectatorTicket = spectator === true;
      const endpoint = new URL(`/ws/rooms/${encodeURIComponent(roomId)}`, location.href);
      endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(endpoint, [TICKET_PROTOCOL, TICKET_PROTOCOL_PREFIX + ticket]);
      let opened = false;
      socket.addEventListener("open", () => {
        if (current !== generation) return;
        opened = true;
        freshTicket = undefined;
        received();
        heartbeat = setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) socket.send("ping");
        }, PING_INTERVAL_MS);
      });
      socket.addEventListener("close", (event) => {
        if (current !== generation) return;
        const stop = stopReasons.get(event.reason);
        if (event.reason === "room_closed") {
          close();
          events.closed();
        } else if (event.reason === ACCOUNT_SUSPENDED_CLOSE.reason) {
          reusableTicket = undefined;
          events.suspended?.();
          reconnectNow();
        } else if (
          event.code === SESSION_ENDED_CLOSE.code &&
          event.reason === SESSION_ENDED_CLOSE.reason
        ) {
          sessionEnded();
        } else if (
          event.code === SESSION_CHANGED_CLOSE.code &&
          event.reason === SESSION_CHANGED_CLOSE.reason
        ) {
          sessionChanged();
        } else if (stop !== undefined) {
          stopped = true;
          disconnect();
          events.stopped(stop);
        } else if (event.reason === "rate_limited") {
          attempt++;
          scheduleRetry(RATE_LIMIT_RECONNECT_MS);
        } else {
          // 理由が分からず開けなかったときの券は、一度だけ使い直す（ADR 0137）。
          if (!opened && event.reason === "") reusableTicket = freshTicket;
          retry();
        }
      });
      socket.addEventListener("message", (event) => {
        if (current !== generation) return;
        received();
        if (event.data === "pong") return;
        const message = JSON.parse(event.data as string) as ServerMessage;
        const receivedAt = Date.now();
        if (held) held.push(() => handle(message, receivedAt));
        else handle(message, receivedAt);
      });
      const handle = (message: ServerMessage, receivedAt: number) => {
        if (message.type === "snapshot") {
          if (seatedBeforeSessionChange) {
            seatedBeforeSessionChange = false;
            // 新しい Cookie より先に券を取ると、席のない券になる。1 度だけ取り直す。
            if (message.snapshot.yourSeat === null) {
              reusableTicket = undefined;
              scheduleRetry(SESSION_CHANGED_RETRY_MS);
              return;
            }
          }
          snapshot = message.snapshot;
          attempt = 0;
          events.snapshot(snapshot, message.serverNow - receivedAt);
          ready = true;
          events.connected(true);
        } else if (message.type === "rated_aborted") {
          events.ratedAborted?.();
        } else if (message.type === "chat") {
          events.chat(message.messages, message.replace);
        } else if (message.type === "result") {
          // 知らない型は捨てる。サーバーが先に型を足しても、古いタブが落ちないようにする。
          const chat = message.requestId !== null && pendingChat.delete(message.requestId);
          if (pendingSettings && message.requestId === pendingSettings.requestId) {
            pendingSettings.finish(message.result.ok);
            if (!message.result.ok && message.result.error.code === "account_suspended")
              events.suspended?.();
            return;
          }
          if (message.result.ok) return;
          const code: string = message.result.error.code;
          if (code === "account_suspended") events.suspended?.();
          else if (chat || (message.requestId === null && code === "message_too_large")) {
            events.chatError(chatErrors[code] ?? "送れませんでした。");
          } else if (code === "room_not_found") {
            close();
            events.notFound();
          } else if (code === "stale") events.stale();
          else if (message.result.error.code === "playing_elsewhere") {
            events.error(playingElsewhereMessage, message.result.error.roomId);
          } else events.error(errorMessages[code] ?? "操作できませんでした。");
        }
      };
    } catch {
      if (current === generation) retry();
    }
  }

  function send(command: WithoutId<ClientMessage>, requestId = crypto.randomUUID()) {
    if (!ready || socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify({ ...command, requestId }));
    if (command.type === "chat" || command.type === "stamp") pendingChat.add(requestId);
    return true;
  }

  function close() {
    closed = true;
    unsubscribeSessionEnded();
    reusableTicket = undefined;
    document.removeEventListener("visibilitychange", checkVisible);
    window.removeEventListener("online", checkConnection);
    disconnect();
  }

  const unsubscribeSessionEnded = onSessionEnded(sessionEnded);
  document.addEventListener("visibilitychange", checkVisible);
  window.addEventListener("online", checkConnection);
  void open();
  return {
    close,
    /** 上限で止まった接続を、利用者の操作でつなぎ直す。 */
    reopen() {
      if (closed || !stopped) return;
      stopped = false;
      reusableTicket = undefined;
      reconnectNow();
    },
    /**
     * 退室を送り、返事を待つ。待つ間に届いたものは画面へ渡さない。
     * 失敗したら、ためたものを順に渡してからつなぎ直す（ADR 0162）。
     */
    async leave(): Promise<boolean> {
      if (closed) return false;
      if (held) return false;
      held = [];
      let left = false;
      const abort = new AbortController();
      const timeout = setTimeout(() => abort.abort(), LEAVE_TIMEOUT_MS);
      try {
        const response = await post(`${url}/leave`, undefined, abort.signal);
        // ルームがもう消えていれば、席も残っていない。
        left = response.ok || response.status === 404;
      } catch {
        left = false;
      } finally {
        clearTimeout(timeout);
      }
      const pending = held;
      held = undefined;
      // 返事を待つ間に画面を離れたら、閉じた接続には何も渡さない。
      if (closed) return left;
      if (left) {
        close();
        return true;
      }
      for (const deliver of pending) deliver();
      if (!closed && !stopped) reconnectNow();
      return false;
    },
    send,
    updateSettings(command: UpdateSettingsCommand): Promise<boolean> {
      if (pendingSettings) return Promise.resolve(false);
      return new Promise((resolve) => {
        const requestId = crypto.randomUUID();
        if (!send(command, requestId)) {
          resolve(false);
          return;
        }
        const timeout = setTimeout(() => finish(false), SETTINGS_TIMEOUT_MS);
        function finish(ok: boolean) {
          clearTimeout(timeout);
          pendingSettings = undefined;
          resolve(ok);
        }
        pendingSettings = { requestId, finish };
      });
    },
    chat(text: string) {
      return send({ type: "chat", text });
    },
    stamp(stamp: ChatStampId) {
      return send({ type: "stamp", stamp });
    },
    act(action: unknown) {
      if (snapshot) send({ type: "act", action, version: snapshot.version });
    },
    async join(seat: number) {
      if (!ready || joining) return;
      joining = true;
      try {
        const result = await requestJoin(roomId, { seat, cancelled: () => closed });
        if (closed) return;
        if (!result.ok) {
          if (result.code === "room_not_found") {
            close();
            events.notFound();
            return;
          }
          if (result.code === "account_suspended") events.suspended?.();
          else if (result.code === "playing_elsewhere")
            events.error(playingElsewhereMessage, result.roomId);
          else events.error(errorMessages[result.code ?? ""] ?? "席に着けませんでした。");
        }
        if (result.guestCreated || (result.ok && spectatorTicket)) {
          reusableTicket = undefined;
          disconnect();
          void open();
        }
      } finally {
        joining = false;
      }
    },
  };
}
