import { ratedQueueClose, type RatedQueueMessage } from "@tetraboard/realtime-api";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { notifySessionEnded } from "../session-signal";
import { connectRatedQueue } from "./connection";
import type { QueueState } from "./queue-state";

class Socket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static instances: Socket[] = [];
  readyState = Socket.CONNECTING;
  send = vi.fn<(message: string) => void>();

  constructor(
    readonly url: URL,
    readonly protocols: string[],
  ) {
    super();
    Socket.instances.push(this);
  }

  open() {
    this.readyState = Socket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  close(code = 1000, reason = "") {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event("close"), { code, reason }));
  }

  message(message: RatedQueueMessage) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
}

function setup() {
  vi.useFakeTimers();
  vi.stubGlobal("location", new URL("https://example.test/games/reversi"));
  vi.stubGlobal("WebSocket", Socket);
  let ticket = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({ ticket: `ticket-${++ticket}` }, { status: 201 }),
  );
  vi.stubGlobal("fetch", fetch);
  const state = vi.fn<(value: QueueState) => void>();
  const queue = connectRatedQueue("reversi", { state });
  onTestFinished(queue.cancel);
  return { fetch, state, queue };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Socket.instances = [];
});

test("利用停止で閉じたら利用停止の状態にする", async () => {
  const { fetch, state } = setup();
  await vi.advanceTimersByTimeAsync(0);
  Socket.instances[0]!.close(4008, "account_suspended");
  expect(state).toHaveBeenLastCalledWith({ type: "suspended" });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledOnce();
});

test("セッションが変わって閉じたら 1 秒待って新しい券でつなぎ直す", async () => {
  const { fetch } = setup();
  await vi.advanceTimersByTimeAsync(0);
  Socket.instances[0]!.close(4010, "session_changed");
  await vi.advanceTimersByTimeAsync(999);
  expect(fetch).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(Socket.instances[1]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.ticket-2"]);
});

test.each(["tab", "local", "server"] as const)(
  "セッション終了で待ち行列を閉じてログインを求める（%s）",
  async (source) => {
    const { fetch, state } = setup();
    await vi.advanceTimersByTimeAsync(0);
    const socket = Socket.instances[0]!;
    socket.open();
    const login = Promise.withResolvers<void>();
    state.mockImplementation((value) => {
      if (value.type === "login") login.resolve();
    });
    if (source === "tab") {
      const tab = new BroadcastChannel("tetraboard:session");
      onTestFinished(() => tab.close());
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel は同じオリジンに配信する。
      tab.postMessage("session_ended");
    } else if (source === "local") {
      notifySessionEnded();
    } else {
      socket.close(4009, "session_ended");
    }
    await login.promise;
    expect(socket.readyState).toBe(3);
    expect(state).toHaveBeenLastCalledWith({ type: "login" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledOnce();
  },
);

test("券でつなぎ、待っている人数を受け取る。組んでいる間は待って券を取り直す", async () => {
  const { fetch, state } = setup();
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledWith("/api/rated/reversi/ticket", {
    method: "POST",
    signal: expect.any(AbortSignal),
  });
  const [first] = Socket.instances;
  expect(first?.url.href).toBe("wss://example.test/ws/rated/reversi");
  expect(first?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.ticket-1"]);
  first!.open();
  const waiting = { type: "waiting", others: 1, paused: true } as const;
  first!.message(waiting);
  expect(state).toHaveBeenLastCalledWith({ ...waiting, cpuFill: false });

  first!.close(ratedQueueClose.matching, "matching");
  await vi.advanceTimersByTimeAsync(2499);
  expect(fetch).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  const second = Socket.instances[1]!;
  expect(second.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.ticket-2"]);
  second.open();
  second.message({ type: "matched", roomId: "room" });
  expect(state).toHaveBeenLastCalledWith({ type: "room", roomId: "room" });
});

test("接続中にやめたら open を待って cancel を送る", async () => {
  const { queue, state } = setup();
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  const sentWhileOpen = vi.spyOn(socket, "send").mockImplementation(() => {
    expect(socket.readyState).toBe(Socket.OPEN);
  });
  queue.cancel();
  expect(socket.readyState).toBe(Socket.CONNECTING);
  expect(sentWhileOpen).not.toHaveBeenCalled();
  socket.open();
  expect(sentWhileOpen).toHaveBeenCalledExactlyOnceWith("cancel");
  expect(socket.readyState).toBe(3);
  expect(state).not.toHaveBeenCalled();
});
