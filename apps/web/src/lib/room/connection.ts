import type { ClientMessage, RoomSnapshot, ServerMessage } from "@tetraboard/realtime-api";
import type { TicketResponse } from "../room-api";

type WithoutId<T> = T extends ClientMessage ? Omit<T, "requestId"> : never;
export type RoomCommand = Exclude<WithoutId<ClientMessage>, { type: "join" | "act" }>;
type Events = {
  snapshot: (snapshot: RoomSnapshot, offset: number) => void;
  connected: (value: boolean) => void;
  error: (message: string) => void;
  stale: () => void;
};
const errorMessages: Record<string, string> = {
  seat_taken: "その席は埋まっています。",
  room_not_found: "ルームが見つかりません。",
  already_seated: "すでに席に着いています。",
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

export function connectRoom(roomId: string, events: Events) {
  const url = `/api/rooms/${encodeURIComponent(roomId)}`;
  let socket: WebSocket | undefined;
  let snapshot: RoomSnapshot | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let delay = 1000;
  let generation = 0;
  let ready = false;
  let closed = false;
  let joining = false;

  function disconnect() {
    generation++;
    clearTimeout(timer);
    socket?.close();
    socket = undefined;
    ready = false;
    events.connected(false);
  }

  function retry() {
    disconnect();
    timer = setTimeout(open, delay);
    delay = Math.min(delay * 2, 10000);
  }

  async function open() {
    const attempt = ++generation;
    try {
      const response = await post(`${url}/tickets`);
      if (attempt !== generation) return;
      if (response.status === 404) {
        events.error(errorMessages.room_not_found!);
        return;
      }
      if (!response.ok) throw new Error("ticket");
      const { ticket } = (await response.json()) as TicketResponse;
      if (attempt !== generation) return;
      const endpoint = new URL(`/ws/rooms/${encodeURIComponent(roomId)}`, location.href);
      endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
      endpoint.searchParams.set("ticket", ticket);
      socket = new WebSocket(endpoint);
      socket.addEventListener("close", (event) => {
        if (attempt !== generation) return;
        if (event.reason === "room_closed") {
          close();
          events.error("このルームは閉じました。");
        } else {
          retry();
        }
      });
      socket.addEventListener("message", (event) => {
        if (attempt !== generation) return;
        const message = JSON.parse(event.data as string) as ServerMessage;
        if (message.type === "snapshot") {
          snapshot = message.snapshot;
          delay = 1000;
          events.snapshot(snapshot, message.serverNow - Date.now());
          ready = true;
          events.connected(true);
        } else if (!message.result.ok) {
          const { code } = message.result.error;
          if (code === "stale") events.stale();
          else events.error(errorMessages[code] ?? "操作できませんでした。");
        }
      });
    } catch {
      if (attempt === generation) retry();
    }
  }

  function send(command: WithoutId<ClientMessage>) {
    if (!ready || socket?.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ ...command, requestId: crypto.randomUUID() }));
  }

  function close() {
    closed = true;
    disconnect();
  }

  void open();
  return {
    close,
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
    act(action: unknown) {
      if (snapshot) send({ type: "act", action, version: snapshot.version });
    },
    async join(seat: number) {
      if (!ready || joining) return;
      joining = true;
      let created = false;
      try {
        let response = await post(`${url}/join`, { seat });
        if (response.status === 401 && !closed) {
          const guest = await post("/api/session/guest");
          if (!guest.ok) throw new Error("guest");
          created = true;
          if (!closed) response = await post(`${url}/join`, { seat });
        }
        if (!response.ok && !closed) {
          const failure = (await response.json().catch(() => null)) as {
            error?: { code?: string };
          } | null;
          events.error(errorMessages[failure?.error?.code ?? ""] ?? "席に着けませんでした。");
        }
      } catch {
        if (!closed) events.error("席に着けませんでした。");
      } finally {
        joining = false;
        if (created && !closed) {
          disconnect();
          void open();
        }
      }
    },
  };
}
