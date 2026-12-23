import { tournamentQueueClose, type TournamentQueueMessage } from "@tetraboard/realtime-api";
import { afterEach, expect, test, vi } from "vitest";
import { notifySessionEnded } from "#lib/session-signal.ts";
import { connectTournamentQueue } from "./queue-connection";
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
    this.dispatchEvent(new CloseEvent("close", { code, reason }));
  }

  message(message: TournamentQueueMessage) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
}

let queue: ReturnType<typeof connectTournamentQueue> | undefined;
function setup() {
  vi.useFakeTimers();
  vi.stubGlobal("location", new URL("https://example.test/tournaments/49"));
  vi.stubGlobal("WebSocket", Socket);
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json(
      { ticket: "abc", tournamentId: "internal-id", waitingRoom: true },
      { status: 201 },
    ),
  );
  vi.stubGlobal("fetch", fetch);
  const state = vi.fn<(value: QueueState) => void>();
  return { fetch, state, start: () => (queue = connectTournamentQueue(49, { state })) };
}

afterEach(() => {
  queue?.cancel();
  queue = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Socket.instances = [];
});

test("401 のときゲストを作って券を取り直し、内部 ID でつなぐ", async () => {
  const { fetch, start } = setup();
  fetch
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }));
  start();
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "/api/tournaments/49/ticket",
    "/api/session/guest",
    "/api/tournaments/49/ticket",
  ]);
  expect(Socket.instances[0]?.url.href).toBe("wss://example.test/ws/tournaments/internal-id");
  expect(Socket.instances[0]?.protocols).toEqual(["tetraboard.v1", "tetraboard.ticket.abc"]);
});

test("20秒ごとに ping を送り、45秒応答がなければ待機情報を残してつなぎ直す", async () => {
  const { fetch, state, start } = setup();
  start();
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.open();
  socket.message({
    type: "waiting",
    people: 3,
    nextDepartureAt: 1000,
    lastDepartureAt: 2000,
    paused: false,
    serverNow: Date.now(),
  });
  await vi.advanceTimersByTimeAsync(45_000);
  expect(socket.send.mock.calls).toEqual([["ping"], ["ping"]]);
  expect(state).toHaveBeenLastCalledWith({
    type: "reconnecting",
    waiting: expect.objectContaining({ people: 3, clockOffset: 0, waitingRoom: true }),
  });
  await vi.advanceTimersByTimeAsync(1000);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("ほかの対局で閉じたら券を取り直してルーム ID を受け取る", async () => {
  const { fetch, state, start } = setup();
  start();
  await vi.advanceTimersByTimeAsync(0);
  fetch.mockResolvedValueOnce(
    Response.json(
      {
        error: { code: "playing_elsewhere" },
        roomId: "other",
      },
      { status: 409 },
    ),
  );
  Socket.instances[0]!.close(tournamentQueueClose.playing_elsewhere, "playing_elsewhere");
  await vi.advanceTimersByTimeAsync(0);
  expect(state).toHaveBeenLastCalledWith({ type: "playing", roomId: "other" });
});

test("つなぐ途中で取り消しても cancel を送ってから閉じる", async () => {
  const { start } = setup();
  const connection = start();
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  connection.cancel();
  socket.open();
  expect(socket.send).toHaveBeenCalledWith("cancel");
  expect(socket.readyState).toBe(3);
});

test("セッションが終わったら取り消し、券を取り直さない", async () => {
  const { fetch, state, start } = setup();
  start();
  await vi.advanceTimersByTimeAsync(0);
  const socket = Socket.instances[0]!;
  socket.open();
  notifySessionEnded();
  expect(socket.send).toHaveBeenCalledWith("cancel");
  expect(state).toHaveBeenLastCalledWith({ type: "cancelled" });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledOnce();
});

function waitingMessage(socket: Socket) {
  socket.open();
  socket.message({
    type: "waiting",
    people: 2,
    nextDepartureAt: 1000,
    lastDepartureAt: 2000,
    paused: false,
    serverNow: Date.now(),
  });
}

test("並べたあとは、券が取れなくても45秒の間はやり直し、取れたらつなぎ直す", async () => {
  const { fetch, state, start } = setup();
  start();
  await vi.advanceTimersByTimeAsync(0);
  waitingMessage(Socket.instances[0]!);
  fetch
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  Socket.instances[0]!.close(1006);
  await vi.advanceTimersByTimeAsync(1000 + 2000);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(state).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: "reconnecting", waiting: expect.anything() }),
  );
  await vi.advanceTimersByTimeAsync(4000);
  expect(fetch).toHaveBeenCalledTimes(4);
  waitingMessage(Socket.instances[1]!);
  expect(state).toHaveBeenLastCalledWith(expect.objectContaining({ type: "waiting" }));
});

test("並べたあとでも、45秒やり直して取れなければつながらなかったことにする", async () => {
  const { fetch, state, start } = setup();
  start();
  await vi.advanceTimersByTimeAsync(0);
  waitingMessage(Socket.instances[0]!);
  fetch.mockImplementation(async () => new Response(null, { status: 502 }));
  Socket.instances[0]!.close(1006);
  await vi.advanceTimersByTimeAsync(45_000);
  expect(state).toHaveBeenLastCalledWith({ type: "failed" });
  const calls = fetch.mock.calls.length;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(calls);
});

test("初めて並ぶときに券が取れなければ、すぐにつながらなかったことにする", async () => {
  const { fetch, state, start } = setup();
  fetch.mockRejectedValueOnce(new TypeError("offline"));
  start();
  await vi.advanceTimersByTimeAsync(0);
  expect(state).toHaveBeenLastCalledWith({ type: "failed" });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledOnce();
});
