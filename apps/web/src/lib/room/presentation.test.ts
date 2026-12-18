import { expect, test } from "vitest";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { formatTime, readSeats, remainingTime } from "./presentation";

test("席を空き、自分、ほかの人、CPU に分類する", () => {
  const snapshot: RoomSnapshot = {
    gameId: "four-shogi",
    hostId: "player1234",
    seatCount: 4,
    status: "waiting",
    yourSeat: 0,
    seats: [
      { kind: "human", playerId: "player1234" },
      { kind: "cpu", level: 2 },
      null,
      { kind: "human", playerId: "other5678" },
    ],
    pendingSeats: [],
    game: null,
    version: "v",
    outcome: null,
  };
  expect(readSeats(snapshot)).toEqual([
    { kind: "self", name: "ゲスト1234", host: true },
    { kind: "cpu", level: 2 },
    { kind: "empty" },
    { kind: "other", name: "ゲスト5678", host: false },
  ]);
  expect(readSeats({ ...snapshot, yourSeat: null })[0]).toMatchObject({
    kind: "other",
    host: true,
  });
});
test("持ち時間から秒読みに切り替え、0 で止める", () => {
  const clock = {
    remainingMs: [5000, 0],
    running: { seat: 0, since: 100000 },
    timeControl: { byoyomiMs: 30000 },
  };
  expect(remainingTime(clock, 0, 99000)).toBe(5000);
  expect(remainingTime(clock, 0, 104200)).toBe(800);
  expect(remainingTime(clock, 0, 105000)).toBe(30000);
  expect(remainingTime(clock, 0, 110000)).toBe(25000);
  expect(remainingTime(clock, 0, 151000)).toBe(0);
  expect(remainingTime(clock, 1, 110000)).toBe(30000);
  expect(formatTime(29699)).toBe("00:30");
});
