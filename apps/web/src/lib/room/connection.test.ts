import { afterEach, expect, test, vi } from "vitest";
import type { ChatMessage, RoomSnapshot, ServerMessage } from "@tetraboard/realtime-api";
import { connectRoom } from "./connection";
class Socket extends EventTarget {
  static OPEN = 1;
  static instances: Socket[] = [];
  readyState = 1;
  send = vi.fn<(data: string) => void>();
  constructor(
    readonly url: URL,
    readonly protocols: string[],
  ) {
    super();
    Socket.instances.push(this);
  }
  close(reason = "", code = 1000) {
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent("close", { reason, code }));
  }
  message(message: ServerMessage | "pong") {
    this.dispatchEvent(
      new MessageEvent("message", { data: message === "pong" ? message : JSON.stringify(message) }),
    );
  }
}
const snapshot: RoomSnapshot = {
  name: "ルーム",
  gameId: "four-shogi",
  settings: null,
  hostId: "host",
  rated: null,
  tournament: null,
  seatCount: 4,
  seats: [],
  status: "waiting",
  yourSeat: null,
  leftSeats: [],
  readySeats: [],
  startsAt: null,
  lastMatch: null,
  disconnectedSeats: [],
  pendingSeats: [],
  game: null,
  version: "latest",
  outcome: null,
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Socket.instances = [];
});
function setup() {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("location", new URL("https://example.test/rooms/abc"));
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("window", new EventTarget());
  const events = {
    snapshot: vi.fn<(value: RoomSnapshot, offset: number) => void>(),
    connected: vi.fn<(value: boolean) => void>(),
    error: vi.fn<(message: string) => void>(),
    closed: vi.fn<() => void>(),
    stopped: vi.fn<(reason: "replaced" | "full") => void>(),
    notFound: vi.fn<() => void>(),
    stale: vi.fn<() => void>(),
    chat: vi.fn<(messages: readonly ChatMessage[], replace: boolean) => void>(),
    chatError: vi.fn<(message: string) => void>(),
  };
  return events;
}
test("設定変更の返事は対応する要求だけに返す", async () => {
  const events = setup();
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () => Response.json({ ticket: "player" })),
  );
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new Event("open"));
  socket.message({ type: "snapshot", snapshot, serverNow: Date.now() });

  const command = {
    type: "updateSettings",
    name: "新しい名前",
    settings: { timeControl: { mainMs: 180_000, byoyomiMs: 10_000 } },
  } as const;
  const refused = room.updateSettings(command);
  const sent = JSON.parse(socket.send.mock.calls.at(-1)![0]);
  expect(sent).toMatchObject(command);
  socket.message({
    type: "result",
    requestId: sent.requestId,
    result: { ok: false, error: { code: "not_host" } },
  });
  expect(await refused).toBe(false);
  expect(events.error).not.toHaveBeenCalled();

  const accepted = room.updateSettings(command);
  const next = JSON.parse(socket.send.mock.calls.at(-1)![0]);
  socket.message({ type: "result", requestId: next.requestId, result: { ok: true, value: null } });
  expect(await accepted).toBe(true);
  const disconnected = room.updateSettings(command);
  socket.close();
  expect(await disconnected).toBe(false);
  room.close();
});

test("再接続の間は操作を止め、新しい券と最新の版を使う", async () => {
  const events = setup();
  let issued = 0;
  const request = vi.fn<typeof fetch>(async () => Response.json({ ticket: String(++issued) }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const initial = Socket.instances[0]!;
  initial.dispatchEvent(new Event("open"));
  vi.mocked(Math.random).mockReturnValue(0.25);
  expect(String(initial.url)).toBe("wss://example.test/ws/rooms/abc");
  expect(initial.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.1"]);
  initial.message({ type: "snapshot", snapshot, serverNow: Date.now() + 500 });
  expect(events.snapshot).toHaveBeenCalledWith(snapshot, 500);
  room.act({ type: "move" });
  expect(JSON.parse(initial.send.mock.calls[0]?.[0] as string)).toMatchObject({
    type: "act",
    version: "latest",
  });
  initial.message({
    type: "result",
    requestId: null,
    result: { ok: false, error: { code: "stale" } },
  });
  expect(events.stale).toHaveBeenCalledOnce();
  expect(events.error).not.toHaveBeenCalled();
  initial.close();
  expect(events.connected).toHaveBeenLastCalledWith(false);
  room.act({});
  expect(initial.send).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(249);
  expect(request).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(2);
  expect(Socket.instances[1]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.2"]);
  room.close();
});
test("ふつうの切断が続くと決まった間隔で待ち、スナップショットで元に戻る", async () => {
  const events = setup();
  const request = vi.fn<typeof fetch>(async () => Response.json({ ticket: "player" }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);

  for (const [index, wait] of [500, 2000, 4000, 8000, 10_000, 10_000].entries()) {
    const socket = Socket.instances[index]!;
    socket.dispatchEvent(new Event("open"));
    socket.close();
    await vi.advanceTimersByTimeAsync(wait - 1);
    expect(request).toHaveBeenCalledTimes(index + 1);
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(index + 2);
  }

  const socket = Socket.instances.at(-1)!;
  socket.dispatchEvent(new Event("open"));
  socket.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  socket.close();
  await vi.advanceTimersByTimeAsync(499);
  expect(request).toHaveBeenCalledTimes(7);
  await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(8);
  room.close();
});

test.each([
  [true, "visible"],
  [false, "visible"],
  [true, "hidden"],
  [false, "hidden"],
] as const)(
  "着席済み（%s）か席が不明な人の券が 429 なら表示状態 %s でも通常の間隔で待つ",
  async (seated, visibilityState) => {
    const events = setup();
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ticket: "player" }))
      .mockImplementation(
        async () => new Response(null, { status: 429, headers: { "Retry-After": "60" } }),
      );
    vi.stubGlobal("fetch", request);
    const room = connectRoom("abc", events);
    await vi.advanceTimersByTimeAsync(0);
    const socket = Socket.instances[0]!;
    socket.dispatchEvent(new Event("open"));
    if (seated) {
      socket.message({
        type: "snapshot",
        snapshot: { ...snapshot, yourSeat: 0 },
        serverNow: Date.now(),
      });
    }
    Object.assign(document, { visibilityState });
    socket.close();

    for (const [index, wait] of [500, 2000, 4000, 8000, 10_000, 10_000].entries()) {
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(request).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(request).toHaveBeenCalledTimes(index + 2);
    }
    room.close();
  },
);

test.each([
  [0, 20_000],
  [0.5, 30_000],
  [0.999, 39_980],
] as const)("席にいない人の券が 429 なら乱数 %s で %i ms 待つ", async (random, wait) => {
  const events = setup();
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json({ ticket: "player" }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new Event("open"));
  socket.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  request.mockResolvedValueOnce(
    new Response(null, { status: 429, headers: { "Retry-After": "60" } }),
  );
  socket.close();
  vi.mocked(Math.random).mockReturnValue(random);
  await vi.advanceTimersByTimeAsync(500);
  expect(request).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(wait - 1);
  expect(request).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(3);

  const next = Socket.instances[1]!;
  next.dispatchEvent(new Event("open"));
  next.close();
  await vi.advanceTimersByTimeAsync(1999);
  expect(request).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(4);
  room.close();
});

test("非表示で観戦者の券が 429 なら、表示されたらすぐ試す", async () => {
  const events = setup();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "first" }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ ticket: "next" }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new Event("open"));
  socket.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  Object.assign(document, { visibilityState: "hidden" });
  socket.close();
  await vi.advanceTimersByTimeAsync(500);
  expect(request).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(request).toHaveBeenCalledTimes(2);
  Object.assign(document, { visibilityState: "visible" });
  document.dispatchEvent(new Event("visibilitychange"));
  expect(request).toHaveBeenCalledTimes(3);
  room.close();
});

test("開く前に閉じた接続の券は一度だけ使い直す", async () => {
  const events = setup();
  let issued = 0;
  const request = vi.fn<typeof fetch>(async () => Response.json({ ticket: String(++issued) }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const first = Socket.instances[0]!;
  first.close();
  await vi.advanceTimersByTimeAsync(499);
  expect(Socket.instances).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  const second = Socket.instances[1]!;
  expect(second.protocols).toEqual(first.protocols);
  expect(request).toHaveBeenCalledOnce();
  second.close();
  await vi.advanceTimersByTimeAsync(1999);
  expect(request).toHaveBeenCalledOnce();
  expect(Socket.instances).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(2);
  expect(Socket.instances[2]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.2"]);
  room.close();
});

test.each(["open", "retry"] as const)(
  "別タブでセッションが終わると券を取り直す（%s）",
  async (phase) => {
    const events = setup();
    const refreshed = Promise.withResolvers<void>();
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ticket: "old" }))
      .mockImplementationOnce(async () => {
        refreshed.resolve();
        return Response.json({ ticket: "watch", spectator: true });
      });
    vi.stubGlobal("fetch", request);
    const room = connectRoom("abc", events);
    const tab = new BroadcastChannel("tetraboard:session");
    try {
      await vi.advanceTimersByTimeAsync(0);
      const first = Socket.instances[0]!;
      if (phase === "open") first.dispatchEvent(new Event("open"));
      else first.close();
      expect(request).toHaveBeenCalledOnce();
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel は同じオリジンに配信する。
      tab.postMessage("session_ended");
      await refreshed.promise;
      await vi.advanceTimersByTimeAsync(0);
      expect(request).toHaveBeenCalledTimes(2);
      expect(first.readyState).toBe(3);
      expect(Socket.instances[1]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.watch"]);
    } finally {
      room.close();
      tab.close();
    }
  },
);

test.each([[4009, "session_ended"]] as const)(
  "%s %s で閉じると待たずに新しい券を取る",
  async (code, reason) => {
    const events = setup();
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ticket: "old" }))
      .mockResolvedValueOnce(Response.json({ ticket: "watch", spectator: true }));
    vi.stubGlobal("fetch", request);
    const room = connectRoom("abc", events);
    try {
      await vi.advanceTimersByTimeAsync(0);
      Socket.instances[0]!.close(reason, code);
      expect(request).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(0);
      expect(Socket.instances[1]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.watch"]);
    } finally {
      room.close();
    }
  },
);

test("4010 session_changed で閉じたら 1 秒待ってから新しい券を取る", async () => {
  const events = setup();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "old" }))
    .mockResolvedValueOnce(Response.json({ ticket: "new" }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  try {
    await vi.advanceTimersByTimeAsync(0);
    Socket.instances[0]!.close("session_changed", 4010);
    await vi.advanceTimersByTimeAsync(999);
    expect(request).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(2);
    expect(Socket.instances[1]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.new"]);
  } finally {
    room.close();
  }
});

test("4010 のあと席のない券で入ったら、1 度だけ取り直して席に戻る", async () => {
  const events = setup();
  let issued = 0;
  const request = vi.fn<typeof fetch>(async () => Response.json({ ticket: String(++issued) }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  const seated = { ...snapshot, yourSeat: 0 };
  try {
    await vi.advanceTimersByTimeAsync(0);
    Socket.instances[0]!.message({ type: "snapshot", snapshot: seated, serverNow: Date.now() });
    Socket.instances[0]!.close("session_changed", 4010);
    await vi.advanceTimersByTimeAsync(1000);
    Socket.instances[1]!.message({ type: "snapshot", snapshot, serverNow: Date.now() });
    expect(events.snapshot).toHaveBeenLastCalledWith(seated, 0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(request).toHaveBeenCalledTimes(3);
    Socket.instances[2]!.message({ type: "snapshot", snapshot, serverNow: Date.now() });
    // 試し直すのは 1 度だけ。それでも席がなければ、観戦者として見せる。
    expect(events.snapshot).toHaveBeenLastCalledWith(snapshot, 0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(request).toHaveBeenCalledTimes(3);
  } finally {
    room.close();
  }
});

test("次に試す時点で受け取ってから 50 秒経った券は使い直さない", async () => {
  const events = setup();
  let issued = 0;
  const request = vi.fn<typeof fetch>(async () => Response.json({ ticket: String(++issued) }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(49_500);
  Socket.instances[0]!.close();
  await vi.advanceTimersByTimeAsync(500);
  expect(request).toHaveBeenCalledTimes(2);
  expect(Socket.instances[1]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.2"]);
  room.close();
});

test("観戦者が席に着くときにゲストを作り、接続を切り替える", async () => {
  const events = setup();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "spectator" }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { status: 200 }))
    .mockResolvedValueOnce(Response.json({ ticket: "player" }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  expect(request).toHaveBeenCalledOnce();
  Socket.instances[0]?.dispatchEvent(new Event("open"));
  Socket.instances[0]?.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  await room.join(2);
  await vi.advanceTimersByTimeAsync(0);
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "/api/rooms/abc/tickets",
    "/api/rooms/abc/join",
    "/api/session/guest",
    "/api/rooms/abc/join",
    "/api/rooms/abc/tickets",
  ]);
  expect(request.mock.calls[3]?.[1]).toMatchObject({ body: '{"seat":2}' });
  expect(Socket.instances[1]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.player"]);
  room.close();
});

const leaveCall = ["/api/rooms/abc/leave", expect.objectContaining({ method: "POST" })];

test("退室は POST を送り、成功したときかルームがもうないときだけ接続を閉じる", async () => {
  const events = setup();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "player" }))
    .mockResolvedValueOnce(Response.json({ snapshot }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;

  expect(await room.leave()).toBe(true);
  expect(socket.readyState).toBe(3);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(request.mock.calls.slice(1)).toEqual([leaveCall]);

  request.mockResolvedValueOnce(Response.json({ ticket: "player" }));
  const gone = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  request.mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect(await gone.leave()).toBe(true);
  expect(Socket.instances.at(-1)!.readyState).toBe(3);
});

test("退室の返事を待つ間に届いたものは画面へ渡さず、成功したら捨てる", async () => {
  const events = setup();
  let answer: ((response: Response) => void) | undefined;
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "player" }))
    .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new Event("open"));
  socket.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  events.snapshot.mockClear();

  const leaving = room.leave();
  socket.message({
    type: "snapshot",
    snapshot: { ...snapshot, version: "after-leave", seats: [null] },
    serverNow: Date.now(),
  });
  socket.message({ type: "chat", replace: false, messages: [] });
  socket.message({ type: "rated_aborted" });
  answer?.(Response.json({ snapshot }));
  expect(await leaving).toBe(true);

  expect(events.snapshot).not.toHaveBeenCalled();
  expect(events.chat).not.toHaveBeenCalled();
  expect(socket.readyState).toBe(3);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(request).toHaveBeenCalledTimes(2);
});

test.each([
  ["失敗の応答", () => Promise.resolve(new Response(null, { status: 500 }))],
  ["通信の失敗", () => Promise.reject(new Error("network"))],
])("退室が%sなら、待つ間に届いたものを順に渡してからつなぎ直す", async (_label, failure) => {
  const events = setup();
  let fail: (() => void) | undefined;
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "player" }))
    .mockReturnValueOnce(new Promise<void>((resolve) => (fail = resolve)).then(failure))
    .mockResolvedValue(Response.json({ ticket: "again" }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new Event("open"));
  socket.message({ type: "snapshot", snapshot, serverNow: Date.now() + 100 });
  events.snapshot.mockClear();

  const leaving = room.leave();
  const later = { ...snapshot, version: "later" };
  const message: ChatMessage = {
    id: "m1",
    kind: "text",
    playerId: "other",
    seat: 1,
    text: "こんにちは",
    sentAt: 0,
  };
  socket.message({ type: "snapshot", snapshot: later, serverNow: Date.now() + 100 });
  socket.message({ type: "chat", replace: false, messages: [message] });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(events.snapshot).not.toHaveBeenCalled();
  fail?.();
  expect(await leaving).toBe(false);

  expect(events.snapshot).toHaveBeenCalledExactlyOnceWith(later, 100);
  expect(events.chat).toHaveBeenCalledExactlyOnceWith([message], false);
  expect(events.snapshot.mock.invocationCallOrder[0]).toBeLessThan(
    events.chat.mock.invocationCallOrder[0]!,
  );
  expect(socket.readyState).toBe(3);
  await vi.advanceTimersByTimeAsync(0);
  expect(request).toHaveBeenCalledTimes(3);
  expect(Socket.instances).toHaveLength(2);
  room.close();
});

test("退室の返事が 10 秒来なければ失敗として扱い、つなぎ直す", async () => {
  const events = setup();
  let aborted = false;
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "player" }))
    .mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("aborted", "AbortError"));
          }),
        ),
    )
    .mockResolvedValue(Response.json({ ticket: "again" }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const leaving = room.leave();
  await vi.advanceTimersByTimeAsync(9_999);
  expect(aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await leaving).toBe(false);
  expect(aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(Socket.instances).toHaveLength(2);
  room.close();
});

test("退室の返事を待つ間に接続を閉じたら、失敗してもつなぎ直さない", async () => {
  const events = setup();
  let fail: ((response: Response) => void) | undefined;
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "player" }))
    .mockReturnValueOnce(new Promise((resolve) => (fail = resolve)));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  Socket.instances[0]!.dispatchEvent(new Event("open"));
  const leaving = room.leave();
  Socket.instances[0]!.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  room.close();
  fail?.(new Response(null, { status: 500 }));
  expect(await leaving).toBe(false);
  expect(events.snapshot).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(request).toHaveBeenCalledTimes(2);
  expect(Socket.instances).toHaveLength(1);
});

test("ルームの削除で閉じた接続はつなぎ直さない", async () => {
  const events = setup();
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json({ ticket: "player" }));
  vi.stubGlobal("fetch", request);
  connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  Socket.instances[0]!.close("room_closed");
  expect(events.closed).toHaveBeenCalledOnce();
  expect(events.connected).toHaveBeenLastCalledWith(false);
  expect(events.error).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(request).toHaveBeenCalledOnce();
});

test.each([
  ["replaced", "replaced"],
  ["room_full", "full"],
] as const)(
  "接続の数の上限（%s）で閉じた接続は、操作があるまでつなぎ直さない",
  async (reason, stop) => {
    const events = setup();
    let issued = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ticket: String(++issued) })),
    );
    const room = connectRoom("abc", events);
    await vi.advanceTimersByTimeAsync(0);
    Socket.instances[0]!.close(reason);
    expect(events.stopped).toHaveBeenCalledExactlyOnceWith(stop);
    expect(events.connected).toHaveBeenLastCalledWith(false);
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(issued).toBe(1);

    room.reopen();
    await vi.advanceTimersByTimeAsync(0);
    expect(issued).toBe(2);
    expect(Socket.instances[1]!.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.2"]);
    room.close();
  },
);

test("操作数の上限で閉じた接続は 10 秒後に新しい券でつなぎ直す", async () => {
  const events = setup();
  let issued = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ ticket: String(++issued) })),
  );
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  Socket.instances[0]!.close("rate_limited");
  await vi.advanceTimersByTimeAsync(9999);
  expect(issued).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  const second = Socket.instances[1]!;
  expect(second.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.2"]);
  second.dispatchEvent(new Event("open"));
  second.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  second.close();
  await vi.advanceTimersByTimeAsync(500);
  expect(issued).toBe(3);
  room.close();
});

test("接続の上限を操作とチャットに表示する", async () => {
  const events = setup();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ ticket: "player" })),
  );
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new Event("open"));
  socket.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  const rateLimited = { ok: false, error: { code: "rate_limited" } } as const;
  socket.message({ type: "result", requestId: "ready", result: rateLimited });
  expect(events.error).toHaveBeenCalledWith("操作が多すぎます。少し待ってから操作してください。");
  expect(room.stamp("hello")).toBe(true);
  const { requestId } = JSON.parse(socket.send.mock.calls[0]![0]);
  socket.message({ type: "result", requestId, result: rateLimited });
  expect(events.chatError).toHaveBeenLastCalledWith("少し待ってから送ってください。");
  socket.message({
    type: "result",
    requestId: null,
    result: { ok: false, error: { code: "message_too_large" } },
  });
  expect(events.chatError).toHaveBeenLastCalledWith("長すぎて送れません。");
  room.close();
});

test("20 秒ごとに ping を送り、最後の受信から 45 秒でつなぎ直す", async () => {
  const events = setup();
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ticket: "player" })),
  );
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new Event("open"));
  await vi.advanceTimersByTimeAsync(19_999);
  expect(socket.send).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(socket.send).toHaveBeenLastCalledWith("ping");
  socket.message("pong");
  expect(events.snapshot).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(44_999);
  expect(socket.send).toHaveBeenCalledTimes(3);
  expect(socket.readyState).toBe(Socket.OPEN);
  await vi.advanceTimersByTimeAsync(1);
  expect(socket.readyState).toBe(3);
  expect(events.connected).toHaveBeenLastCalledWith(false);
  await vi.advanceTimersByTimeAsync(500);
  expect(Socket.instances).toHaveLength(2);
  room.close();
  expect(vi.getTimerCount()).toBe(0);
});

test.each(["visibilitychange", "online"])(
  "%s で接続を確かめ、必要ならすぐつなぎ直す",
  async (event) => {
    const events = setup();
    let issued = 0;
    const request = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ ticket: String(++issued) }));
    vi.stubGlobal("fetch", request);
    const room = connectRoom("abc", events);
    const target = event === "online" ? window : document;
    const resume = () => target.dispatchEvent(new Event(event));
    await vi.advanceTimersByTimeAsync(0);
    const first = Socket.instances[0]!;
    Object.assign(document, { visibilityState: "hidden" });
    first.close();
    if (event === "visibilitychange") Object.assign(document, { visibilityState: "visible" });
    resume();
    expect(request).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(0);
    const second = Socket.instances[1]!;
    expect(second.protocols).toEqual(first.protocols);
    second.dispatchEvent(new Event("open"));
    resume();
    expect(second.send).toHaveBeenLastCalledWith("ping");
    second.message("pong");
    await vi.advanceTimersByTimeAsync(3000);
    expect(request).toHaveBeenCalledOnce();

    resume();
    await vi.advanceTimersByTimeAsync(2999);
    expect(request).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(second.readyState).toBe(3);
    expect(request).toHaveBeenCalledTimes(2);
    room.close();
    resume();
    expect(request).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  },
);

test("チャットの履歴を渡し、発言の失敗はチャットに出す", async () => {
  const events = setup();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ ticket: "player" })),
  );
  const room = connectRoom("abc", events);
  expect(room.chat("こんにちは")).toBe(false);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new Event("open"));
  socket.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  socket.message({ type: "chat", replace: true, messages: [] });
  expect(events.chat).toHaveBeenCalledWith([], true);
  expect(room.stamp("hello")).toBe(true);
  const command = JSON.parse(socket.send.mock.calls[0]![0]);
  expect(command).toMatchObject({ type: "stamp", stamp: "hello" });
  socket.message({
    type: "result",
    requestId: command.requestId,
    result: { ok: false, error: { code: "chat_rate_limited" } },
  });
  expect(events.chatError).toHaveBeenCalledWith("少し待ってから送ってください。");
  socket.message({ type: "unknown" } as unknown as ServerMessage);
  expect(events.error).not.toHaveBeenCalled();
  room.close();
});

test("入室券でルームが見つからなければつなぎ直さない", async () => {
  const events = setup();
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", request);
  connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  expect(events.notFound).toHaveBeenCalledOnce();
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(request).toHaveBeenCalledOnce();
});

test("観戦用の入室券で開いたあと、着席できたら券を取り直す", async () => {
  const events = setup();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "watch", spectator: true }))
    .mockResolvedValueOnce(new Response(null, { status: 200 }))
    .mockResolvedValueOnce(Response.json({ ticket: "player" }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new Event("open"));
  socket.message({ type: "snapshot", snapshot, serverNow: Date.now() });
  await room.join(0);
  await vi.advanceTimersByTimeAsync(0);
  expect(Socket.instances).toHaveLength(2);
  expect(socket.readyState).toBe(3);
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "/api/rooms/abc/tickets",
    "/api/rooms/abc/join",
    "/api/rooms/abc/tickets",
  ]);
  room.close();
});

test("利用停止で接続が閉じたら知らせを出し、券を取り直す", async () => {
  const suspended = vi.fn<() => void>();
  const events = { ...setup(), suspended };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ticket: "player" }))
    .mockResolvedValueOnce(Response.json({ ticket: "watch", spectator: true }));
  vi.stubGlobal("fetch", request);
  const room = connectRoom("abc", events);
  await vi.advanceTimersByTimeAsync(0);
  Socket.instances[0]!.close();
  await vi.advanceTimersByTimeAsync(500);
  expect(request).toHaveBeenCalledOnce();
  Socket.instances[1]!.close("account_suspended");
  await vi.advanceTimersByTimeAsync(0);
  expect(suspended).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledTimes(2);
  expect(Socket.instances[2]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.watch"]);
  expect(events.closed).not.toHaveBeenCalled();
  room.close();
});
