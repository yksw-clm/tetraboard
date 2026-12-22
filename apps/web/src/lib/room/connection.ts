import { ACCOUNT_SUSPENDED_CLOSE } from "@tetraboard/realtime-api";
import type {
  ChatMessage,
  ChatStampId,
  ClientMessage,
  RoomSnapshot,
  ServerMessage,
} from "@tetraboard/realtime-api";
import type { TicketResponse } from "../room-api";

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
  error: (message: string) => void;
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
const PING_INTERVAL_MS = 20_000;
const HEARTBEAT_TIMEOUT_MS = 45_000;
const RESUME_TIMEOUT_MS = 3_000;
const RATE_LIMIT_RECONNECT_MS = 10_000;

const errorMessages: Record<string, string> = {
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

export async function post(url: string, body?: unknown) {
  return fetch(url, {
    method: "POST",
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
}

export type JoinResult =
  | { readonly ok: true; readonly guestCreated: boolean }
  | { readonly ok: false; readonly code: string | undefined; readonly guestCreated: boolean };

/**
 * 参加の API（`POST /api/rooms/:roomId/join`）を呼ぶ、ただ 1 つの場所。
 * `seat` を省くと、ルームが空いている席のうち最初の席に座らせる。セッションがなければ
 * （`guestFirst` か `401`）ゲストのセッションを作って呼び直す。通信の失敗は `code` のない失敗にする。
 * `guestCreated` が真なら、セッションが変わったので、つながっている接続は券を取り直す。
 */
export async function requestJoin(
  roomId: string,
  {
    seat,
    guestFirst = false,
    cancelled = () => false,
  }: { seat?: number; guestFirst?: boolean; cancelled?: () => boolean } = {},
): Promise<JoinResult> {
  const url = `/api/rooms/${encodeURIComponent(roomId)}/join`;
  const body = seat === undefined ? {} : { seat };
  let guestCreated = false;
  async function createGuest() {
    const guest = await post("/api/session/guest");
    if (!guest.ok) throw new Error("guest");
    guestCreated = true;
  }
  try {
    if (guestFirst) await createGuest();
    let response = await post(url, body);
    if (response.status === 401 && !cancelled()) {
      await createGuest();
      if (!cancelled()) response = await post(url, body);
    }
    if (response.ok) return { ok: true, guestCreated };
    const failure = (await response.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    return { ok: false, code: failure?.error?.code, guestCreated };
  } catch {
    return { ok: false, code: undefined, guestCreated };
  }
}

export function connectRoom(roomId: string, events: Events) {
  const url = `/api/rooms/${encodeURIComponent(roomId)}`;
  let socket: WebSocket | undefined;
  let snapshot: RoomSnapshot | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let resume: ReturnType<typeof setTimeout> | undefined;
  let delay = 1000;
  let generation = 0;
  let ready = false;
  let closed = false;
  let stopped = false;
  let joining = false;
  let spectatorTicket = false;
  const pendingChat = new Set<string>();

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
    ready = false;
    events.connected(false);
  }

  function retry(wait = delay) {
    disconnect();
    timer = setTimeout(open, wait);
    delay = Math.min(delay * 2, 10000);
  }

  function received() {
    clearTimeout(silence);
    clearTimeout(resume);
    resume = undefined;
    silence = setTimeout(retry, HEARTBEAT_TIMEOUT_MS);
  }

  function reconnectNow() {
    disconnect();
    delay = 1000;
    void open();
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
    const attempt = ++generation;
    try {
      const response = await post(`${url}/tickets`);
      if (attempt !== generation) return;
      if (response.status === 404) {
        close();
        events.notFound();
        return;
      }
      if (!response.ok) throw new Error("ticket");
      const { ticket, spectator } = (await response.json()) as TicketResponse;
      if (attempt !== generation) return;
      spectatorTicket = spectator === true;
      const endpoint = new URL(`/ws/rooms/${encodeURIComponent(roomId)}`, location.href);
      endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
      endpoint.searchParams.set("ticket", ticket);
      socket = new WebSocket(endpoint);
      socket.addEventListener("open", () => {
        if (attempt !== generation) return;
        received();
        heartbeat = setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) socket.send("ping");
        }, PING_INTERVAL_MS);
      });
      socket.addEventListener("close", (event) => {
        if (attempt !== generation) return;
        const stop = stopReasons.get(event.reason);
        if (event.reason === "room_closed") {
          close();
          events.closed();
        } else if (event.reason === ACCOUNT_SUSPENDED_CLOSE.reason) {
          events.suspended?.();
          reconnectNow();
        } else if (stop !== undefined) {
          stopped = true;
          disconnect();
          events.stopped(stop);
        } else {
          retry(event.reason === "rate_limited" ? RATE_LIMIT_RECONNECT_MS : delay);
        }
      });
      socket.addEventListener("message", (event) => {
        if (attempt !== generation) return;
        received();
        if (event.data === "pong") return;
        const message = JSON.parse(event.data as string) as ServerMessage;
        if (message.type === "snapshot") {
          snapshot = message.snapshot;
          delay = 1000;
          events.snapshot(snapshot, message.serverNow - Date.now());
          ready = true;
          events.connected(true);
        } else if (message.type === "rated_aborted") {
          events.ratedAborted?.();
        } else if (message.type === "chat") {
          events.chat(message.messages, message.replace);
        } else if (message.type === "result") {
          // 知らない型は捨てる。サーバーが先に型を足しても、古いタブが落ちないようにする。
          const chat = message.requestId !== null && pendingChat.delete(message.requestId);
          if (message.result.ok) return;
          const code: string = message.result.error.code;
          if (code === "account_suspended") events.suspended?.();
          else if (chat || (message.requestId === null && code === "message_too_large")) {
            events.chatError(chatErrors[code] ?? "送れませんでした。");
          } else if (code === "room_not_found") {
            close();
            events.notFound();
          } else if (code === "stale") events.stale();
          else events.error(errorMessages[code] ?? "操作できませんでした。");
        }
      });
    } catch {
      if (attempt === generation) retry();
    }
  }

  function send(command: WithoutId<ClientMessage>) {
    if (!ready || socket?.readyState !== WebSocket.OPEN) return false;
    const requestId = crypto.randomUUID();
    socket.send(JSON.stringify({ ...command, requestId }));
    if (command.type === "chat" || command.type === "stamp") pendingChat.add(requestId);
    return true;
  }

  function close() {
    closed = true;
    document.removeEventListener("visibilitychange", checkVisible);
    window.removeEventListener("online", checkConnection);
    disconnect();
  }

  document.addEventListener("visibilitychange", checkVisible);
  window.addEventListener("online", checkConnection);
  void open();
  return {
    close,
    /** 上限で止まった接続を、利用者の操作でつなぎ直す。 */
    reopen() {
      if (closed || !stopped) return;
      stopped = false;
      reconnectNow();
    },
    async leave(): Promise<boolean> {
      try {
        const response = await post(`${url}/leave`);
        // ルームがもう消えていれば、席も残っていない。
        if (!response.ok && response.status !== 404) return false;
      } catch {
        return false;
      }
      close();
      return true;
    },
    send,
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
          else events.error(errorMessages[result.code ?? ""] ?? "席に着けませんでした。");
        }
        if (result.guestCreated || (result.ok && spectatorTicket)) {
          disconnect();
          void open();
        }
      } finally {
        joining = false;
      }
    },
  };
}
