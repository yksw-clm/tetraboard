import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { expect, test } from "vitest";
import { readMoveCount, roomSounds } from "./events";

const waiting: RoomSnapshot = {
  name: "対局",
  gameId: "test",
  settings: null,
  hostId: "a",
  seatCount: 2,
  seats: [null, null],
  status: "waiting",
  leftSeats: [],
  disconnectedSeats: [],
  yourSeat: null,
  pendingSeats: [],
  game: null,
  version: "0",
  outcome: null,
};
const playing: RoomSnapshot = { ...waiting, status: "playing", game: { moveCount: 2 } };
const advanced: RoomSnapshot = { ...playing, game: { moveNumber: 4 }, version: "1" };

test("初回・再接続直後・未接続中・同じ状態では鳴らさない", () => {
  expect(roomSounds(undefined, playing, true, readMoveCount)).toEqual([]);
  expect(roomSounds(playing, advanced, false, readMoveCount)).toEqual([]);
  expect(roomSounds(undefined, advanced, true, readMoveCount)).toEqual([]);
  expect(roomSounds(advanced, { ...advanced }, true, readMoveCount)).toEqual([]);
});

test("自分や別の人の着席と CPU の追加を区別する", () => {
  const seated: RoomSnapshot = {
    ...waiting,
    yourSeat: 0,
    seats: [
      { kind: "human", playerId: "a" },
      { kind: "cpu", level: 1 },
    ],
  };
  expect(roomSounds(waiting, seated, true, readMoveCount)).toEqual(["join", "cpu"]);
  expect(
    roomSounds(
      seated,
      {
        ...seated,
        seats: [
          { kind: "human", playerId: "b" },
          { kind: "cpu", level: 2 },
        ],
      },
      true,
      readMoveCount,
    ),
  ).toEqual(["join"]);
});

test("待機からの開始と練習の再戦で開始音を鳴らす", () => {
  expect(roomSounds(waiting, playing, true, readMoveCount)).toEqual(["start"]);
  expect(roomSounds(advanced, playing, true, readMoveCount)).toEqual(["start"]);
  expect(roomSounds({ ...advanced, status: "finished" }, playing, true, readMoveCount)).toEqual([
    "start",
  ]);
});

test("まとめて進んでも着手音は一度だけ鳴らす", () => {
  expect(roomSounds(playing, advanced, true, readMoveCount)).toEqual(["move"]);
});

test("最後の着手は終局音の前に鳴らし、投了なら終局音だけ鳴らす", () => {
  expect(roomSounds(playing, { ...advanced, status: "finished" }, true, readMoveCount)).toEqual([
    "move",
    "end",
  ]);
  expect(roomSounds(playing, { ...playing, status: "finished" }, true, readMoveCount)).toEqual([
    "end",
  ]);
});

test("退室や切断で手数が変わらないときは着手音を鳴らさない", () => {
  expect(
    roomSounds(
      playing,
      { ...playing, disconnectedSeats: [0], leftSeats: [1] },
      true,
      readMoveCount,
    ),
  ).toEqual([]);
});

test("手数のない view と数でない値を扱う", () => {
  expect(readMoveCount(null)).toBeUndefined();
  expect(readMoveCount({ moveCount: "4" })).toBeUndefined();
  expect(readMoveCount({ moveCount: "4", moveNumber: 0 })).toBe(0);
});
