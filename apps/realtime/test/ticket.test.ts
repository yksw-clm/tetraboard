import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { consumeRoomTicket, issueRoomTicket } from "../src/room/ticket.ts";

const issuedAt = 1_234;
const expiresAt = issuedAt + 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(issuedAt);
});
afterEach(() => vi.useRealTimers());

test("期限を 13 桁で持つ入室券は期限の直前まで一度だけ使える", async () => {
  const stub = exports.GameRoom.getByName("ticket-consume");
  await runInDurableObject(stub, (_, { storage: { kv } }) => {
    const ticket = issueRoomTicket(kv, "player");
    expect(ticket).toMatch(/^0000000061234[A-Za-z0-9_-]{43}$/);
    vi.setSystemTime(expiresAt - 1);
    expect(consumeRoomTicket(kv, ticket)).toEqual({ playerId: "player", expiresAt });
    expect(kv.get(`ticket:${ticket}`)).toBeUndefined();
    expect(consumeRoomTicket(kv, ticket)).toBeNull();
  });
});

test("入室券は期限に達すると使えない", async () => {
  const stub = exports.GameRoom.getByName("ticket-expiry");
  await runInDurableObject(stub, (_, { storage: { kv } }) => {
    const ticket = issueRoomTicket(kv, null);
    vi.setSystemTime(expiresAt);
    expect(consumeRoomTicket(kv, ticket)).toBeNull();
    expect(kv.get(`ticket:${ticket}`)).toBeUndefined();
  });
});

test("入室券には期限を含む 56 字が必要", async () => {
  const stub = exports.GameRoom.getByName("ticket-format");
  await runInDurableObject(stub, (_, { storage: { kv } }) => {
    const oldTicket = "a".repeat(43);
    kv.put(`ticket:${oldTicket}`, { playerId: null, expiresAt });
    expect(consumeRoomTicket(kv, oldTicket)).toBeNull();
    expect(kv.get(`ticket:${oldTicket}`)).toEqual({ playerId: null, expiresAt });
  });
});

test("入室券を発行すると期限に達した券だけを消す", async () => {
  const stub = exports.GameRoom.getByName("ticket-cleanup");
  await runInDurableObject(stub, (_, { storage: { kv } }) => {
    const earlier = issueRoomTicket(kv, null);
    vi.setSystemTime(issuedAt + 1);
    const atLimit = issueRoomTicket(kv, null);
    vi.setSystemTime(issuedAt + 2);
    const later = issueRoomTicket(kv, "player");
    kv.put("other", "value");

    vi.setSystemTime(expiresAt + 1);
    const newTicket = issueRoomTicket(kv, null);
    expect(kv.get(`ticket:${earlier}`)).toBeUndefined();
    expect(kv.get(`ticket:${atLimit}`)).toBeUndefined();
    expect([...kv.list({ prefix: "ticket:" })]).toEqual([
      [`ticket:${later}`, { playerId: "player", expiresAt: expiresAt + 2 }],
      [`ticket:${newTicket}`, { playerId: null, expiresAt: expiresAt + 60_001 }],
    ]);
    expect(kv.get("other")).toBe("value");
  });
});
