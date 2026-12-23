import {
  SESSION_CHANGED_CLOSE,
  SESSION_ENDED_CLOSE,
  tournamentQueueClose,
} from "@tetraboard/realtime-api";
import { expect, test } from "vitest";
import { queueClose, queueMessage, ticketAction } from "./queue-state";

test("待機の時刻をクライアントの時計との差に換え、組めたらルームへ進む", () => {
  expect(
    queueMessage(
      {
        type: "waiting",
        people: 5,
        serverNow: 500,
        nextDepartureAt: 2000,
        lastDepartureAt: 5000,
        paused: true,
      },
      100,
      true,
    ),
  ).toEqual({
    type: "state",
    state: {
      type: "waiting",
      people: 5,
      nextDepartureAt: 2000,
      lastDepartureAt: 5000,
      paused: true,
      clockOffset: 400,
      waitingRoom: true,
    },
  });
  expect(queueMessage({ type: "matched", roomId: "room" }, 100, false)).toEqual({
    type: "state",
    state: { type: "room", roomId: "room" },
  });
});

test.each([
  [SESSION_CHANGED_CLOSE.code, SESSION_CHANGED_CLOSE.reason, { type: "retry", after: 1000 }],
  [
    SESSION_ENDED_CLOSE.code,
    SESSION_ENDED_CLOSE.reason,
    { type: "state", state: { type: "cancelled" } },
  ],
  [tournamentQueueClose.matching, "matching", { type: "retry", after: 2500 }],
  [tournamentQueueClose.create_failed, "create_failed", { type: "retry", after: 2500 }],
  [tournamentQueueClose.playing_elsewhere, "playing_elsewhere", { type: "retry", after: 0 }],
  [tournamentQueueClose.closed, "closed", { type: "state", state: { type: "closed" } }],
  [
    tournamentQueueClose.account_suspended,
    "account_suspended",
    { type: "state", state: { type: "suspended" } },
  ],
  [1006, "closed", { type: "retry" }],
] as const)("閉じる番号と理由で次の動きを決める（%s %s）", (code, reason, action) => {
  expect(queueClose(code, reason)).toEqual(action);
});

test.each([
  [404, "tournament_closed", false, { type: "closed" }],
  [404, "other", false, { type: "failed" }],
  [429, undefined, false, { type: "rate_limited" }],
  [403, "account_suspended", true, { type: "suspended" }],
  [409, "playing_elsewhere", false, { type: "playing", roomId: "room" }],
] as const)("券を断られた理由を読み替える（%s %s）", (status, code, suspended, state) => {
  expect(ticketAction(status, { error: { code }, roomId: "room" }, suspended)).toEqual({
    type: "state",
    state,
  });
});
