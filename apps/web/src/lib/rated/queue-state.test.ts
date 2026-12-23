import { ratedQueueClose } from "@tetraboard/realtime-api";
import { expect, test } from "vitest";
import { queueClose, queueMessage, ticketAction } from "./queue-state";

test.each([
  ["replaced", { type: "state", state: { type: "error", reason: "replaced" } }],
  ["switched_game", { type: "state", state: { type: "error", reason: "switched_game" } }],
  ["account_suspended", { type: "state", state: { type: "suspended" } }],
  ["account_deleted", { type: "state", state: { type: "error", reason: "account_deleted" } }],
  ["cancelled", { type: "state", state: { type: "cancelled" } }],
  ["matching", { type: "retry", after: 2500 }],
  ["create_failed", { type: "retry", after: 2500 }],
  ["rated_in_progress", { type: "retry", after: 0 }],
  ["heartbeat_timeout", { type: "retry" }],
] as const)("切断理由 %s に従う", (reason, action) => {
  expect(queueClose(ratedQueueClose[reason], reason)).toEqual(action);
});

test("セッションが変わったら待たずにつなぎ直す", () => {
  expect(queueClose(4010, "session_changed")).toEqual({ type: "retry", after: 1000 });
});

test("理由のない切断ではつなぎ直す", () => {
  expect(queueClose(1006, "")).toEqual({ type: "retry" });
});

test("券が発行されたら WebSocket へ進む", () => {
  expect(ticketAction(201, { ticket: "ticket" })).toEqual({
    type: "connect",
    ticket: "ticket",
    waitingRoom: false,
  });
});

test.each([
  [401, "unauthenticated", "login"],
  [403, "login_required", "login"],
  [403, "account_suspended", "suspended"],
] as const)("券の応答 %s %s を画面に知らせる", (status, code, type) => {
  expect(ticketAction(status, { error: { code } }, code === "account_suspended")).toEqual({
    type: "state",
    state: { type },
  });
});

test.each([
  [429, "rate_limited"],
  [404, "rated_closed"],
  [500, "failed"],
  [0, "failed"],
] as const)("券の応答 %s で探すのをやめる", (status, reason) => {
  expect(ticketAction(status)).toEqual({ type: "state", state: { type: "error", reason } });
});

test.each([
  ["playing", { type: "state", state: { type: "playing", roomId: "room" } }],
  ["finished", { type: "retry", after: 5000, saving: true }],
] as const)("前の対局が %s のときの動き", (status, action) => {
  const entry = { roomId: "room", status };
  expect(ticketAction(409, { error: { code: "rated_in_progress" }, ...entry })).toEqual(action);
  expect(queueMessage({ type: "rated_in_progress", ...entry })).toEqual(action);
});

test("人数と開始停止を知らせ、成立したらルームへ進む", () => {
  const message = { type: "waiting", others: 1, paused: true } as const;
  expect(queueMessage(message)).toEqual({ type: "state", state: { ...message, cpuFill: false } });
  expect(queueMessage({ ...message, cpuFill: true })).toEqual({
    type: "state",
    state: { ...message, cpuFill: true },
  });
  expect(queueMessage({ type: "matched", roomId: "room" })).toEqual({
    type: "state",
    state: { type: "room", roomId: "room" },
  });
});
