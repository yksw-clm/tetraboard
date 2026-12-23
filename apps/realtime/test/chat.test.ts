import { ticketProtocolHeaders } from "./socket-headers.ts";
import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import {
  CHAT_INTERVAL_MS,
  parseChatText,
  type RoomResult,
  type RoomSnapshot,
  type ServerMessage,
} from "@tetraboard/realtime-api";
import { assert, expect, onTestFinished, test, vi } from "vitest";
import { postChat, readChatMessages } from "../src/room/chat.ts";
import { createRoom, joinRoom } from "../src/room/room.ts";

const playerId = "host";
const input = { roomId: "chat", name: "ルーム", gameId: "reversi", hostId: playerId };

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

async function connect(
  room: ReturnType<typeof exports.GameRoom.getByName>,
  viewerId: string | null,
) {
  const { ticket } = unwrap(await room.issueTicket({ playerId: viewerId }));
  const { webSocket } = await room.fetch("https://example.com/", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
  });
  assert(webSocket);
  const queued: ServerMessage[] = [];
  webSocket.addEventListener("message", ({ data }) => queued.push(JSON.parse(data)));
  webSocket.accept();
  onTestFinished(() => webSocket.close());
  async function next() {
    if (queued.length === 0) {
      await new Promise<void>((resolve) =>
        webSocket!.addEventListener("message", () => resolve(), { once: true }),
      );
    }
    return queued.shift();
  }
  expect((await next())?.type).toBe("snapshot");
  return { send: (message: object) => webSocket.send(JSON.stringify(message)), next };
}

test("着席者の発言を全員に配り、接続直後に履歴を送る", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const room = exports.GameRoom.getByName(input.roomId);
  unwrap(await room.create(input));
  unwrap(await room.join({ playerId }));
  const host = await connect(room, playerId);
  const viewer = await connect(room, null);
  const empty = { type: "chat", replace: true, messages: [] };
  expect(await host.next()).toEqual(empty);
  expect(await viewer.next()).toEqual(empty);
  const updatedAt = () =>
    runInDurableObject(
      room,
      (_, { storage }) => storage.sql.exec("SELECT updated_at FROM room").one().updated_at,
    );
  const before = await updatedAt();
  vi.setSystemTime(Date.now() + CHAT_INTERVAL_MS);

  for (const [socket, text, code] of [
    [viewer, "こんにちは", "not_seated"],
    [host, "example.net", "invalid_chat"],
    [host, "あ".repeat(101), "invalid_chat"],
  ] as const) {
    socket.send({ type: "chat", requestId: code, text });
    expect(await socket.next()).toMatchObject({
      type: "result",
      result: { ok: false, error: { code } },
    });
  }
  host.send({ type: "chat", requestId: "text", text: " こんにちは " });
  const update = await host.next();
  assert(update?.type === "chat");
  expect(update.replace).toBe(false);
  expect(update.messages).toMatchObject([{ playerId, seat: 0, kind: "text", text: "こんにちは" }]);
  expect(await viewer.next()).toEqual(update);
  expect(await host.next()).toMatchObject({ result: { ok: true } });
  const [message] = update.messages;
  assert(message);
  expect(unwrap(await room.chatMessage({ messageId: message.id }))).toEqual({
    ...message,
    hiddenAt: null,
  });
  expect(await room.chatMessage({ messageId: "missing" })).toMatchObject({
    ok: false,
    error: { code: "chat_message_not_found" },
  });

  const hide = (hidden: boolean) => room.hideChatMessage({ messageId: message.id, hidden });
  const currentVersion = async () =>
    unwrap<RoomSnapshot>(await room.snapshot({ playerId: null })).version;
  const version = await currentVersion();
  const { hiddenAt } = unwrap(await hide(true));
  expect(hiddenAt).toBe(Date.now());
  expect(await host.next()).toEqual(empty);
  expect(await viewer.next()).toEqual(empty);
  const newcomer = await connect(room, null);
  expect(await newcomer.next()).toEqual(empty);
  expect(unwrap(await room.chatMessage({ messageId: message.id }))).toEqual({
    ...message,
    hiddenAt,
  });
  expect(await room.hideChatMessage({ messageId: "missing", hidden: true })).toEqual({
    ok: false,
    error: { code: "chat_message_not_found" },
  });
  expect(
    await exports.GameRoom.getByName("missing-chat-room").hideChatMessage({
      messageId: message.id,
      hidden: true,
    }),
  ).toEqual({ ok: false, error: { code: "room_not_found" } });

  const sendStamp = () => host.send({ type: "stamp", requestId: "stamp", stamp: "hello" });
  sendStamp();
  expect(await host.next()).toMatchObject({
    result: { ok: false, error: { code: "chat_rate_limited" } },
  });
  vi.setSystemTime(message.sentAt + 1);
  expect(unwrap(await hide(true))).toEqual({ hiddenAt });
  for (const connection of [host, viewer, newcomer]) {
    expect(await connection.next()).toEqual(empty);
  }
  expect(unwrap(await hide(false))).toEqual({ hiddenAt: null });
  for (const connection of [host, viewer, newcomer]) {
    expect(await connection.next()).toEqual({ ...empty, messages: [message] });
  }
  expect(await currentVersion()).toBe(version);
  vi.setSystemTime(message.sentAt + CHAT_INTERVAL_MS);
  sendStamp();
  const stampUpdate = await host.next();
  assert(stampUpdate?.type === "chat");
  expect(stampUpdate.messages).toMatchObject([{ kind: "stamp", stamp: "hello" }]);
  expect(await host.next()).toMatchObject({ result: { ok: true } });
  const reconnected = await connect(room, null);
  expect(await reconnected.next()).toEqual({
    type: "chat",
    replace: true,
    messages: [message, ...stampUpdate.messages],
  });
  expect(await updatedAt()).toBe(before);
});

test("着席者が対局前のあいさつを送れる", async () => {
  const roomId = "chat-greeting";
  const room = exports.GameRoom.getByName(roomId);
  unwrap(await room.create({ ...input, roomId }));
  unwrap(await room.join({ playerId }));
  const host = await connect(room, playerId);
  expect(await host.next()).toMatchObject({ type: "chat", replace: true });

  host.send({ type: "stamp", requestId: "greeting", stamp: "greeting_start" });
  expect(await host.next()).toMatchObject({
    type: "chat",
    replace: false,
    messages: [{ kind: "stamp", stamp: "greeting_start" }],
  });
  expect(await host.next()).toMatchObject({ result: { ok: true } });
});

test("101 件目で最古の発言を消す", async () => {
  const stub = exports.GameRoom.getByName("chat-limit");
  unwrap(await stub.create({ ...input, roomId: "chat-limit" }));
  const room = unwrap(createRoom(null, input)).change!.room;
  const seated = unwrap(joinRoom(room, { playerId }, 0)).change!.room;
  const ids = await runInDurableObject(stub, (_, { storage }) => {
    for (let index = 0; index <= 100; index++) {
      unwrap(
        storage.transactionSync(() =>
          postChat(
            storage.sql,
            seated,
            playerId,
            { kind: "stamp", stamp: "nice" },
            index * CHAT_INTERVAL_MS,
            () => String(index),
          ),
        ),
      );
    }
    return readChatMessages(storage.sql).map(({ id }) => id);
  });
  expect(ids).toEqual(Array.from({ length: 100 }, (_, index) => String(index + 1)));
  expect(await stub.chatMessage({ messageId: "0" })).toMatchObject({
    error: { code: "chat_message_not_found" },
  });
});

test("発言の長さを書記素で数え、改行や制御文字を断る", () => {
  const emoji = "👨‍👩‍👧‍👦";
  expect(parseChatText(" " + emoji.repeat(100))).toBe(emoji.repeat(100));
  for (const text of [emoji.repeat(101), "a\nb", "a\tb", "a\u2028b", "　", "WWW.example", null]) {
    expect(parseChatText(text)).toBeNull();
  }
});
