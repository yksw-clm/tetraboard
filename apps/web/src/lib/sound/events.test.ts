import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { expect, test } from "vitest";
import { roomSounds, type SoundFrame } from "./events";

const waiting: RoomSnapshot = {
  name: "対局",
  gameId: "test",
  settings: null,
  hostId: "a",
  rated: null,
  tournament: null,
  seatCount: 2,
  seats: [null, null],
  status: "waiting",
  leftSeats: [],
  readySeats: [],
  startsAt: null,
  lastMatch: null,
  disconnectedSeats: [],
  yourSeat: null,
  pendingSeats: [],
  game: null,
  version: "0",
  outcome: null,
};
const playing: RoomSnapshot = { ...waiting, status: "playing", game: {} };
const advanced: RoomSnapshot = { ...playing, game: {}, version: "1" };
/** 手数は、各ゲームが GameView.moves で渡す（待機中は null、playing は 2 手、advanced は 4 手）。 */
const movesOf = new Map<RoomSnapshot, number>([
  [playing, 2],
  [advanced, 4],
]);
const frame = (snapshot: RoomSnapshot, moves = movesOf.get(snapshot) ?? null): SoundFrame => ({
  snapshot,
  moves,
});

test("初回・再接続直後・未接続中・同じ状態では鳴らさない", () => {
  expect(roomSounds(undefined, frame(playing), true)).toEqual([]);
  expect(roomSounds(frame(playing), frame(advanced), false)).toEqual([]);
  expect(roomSounds(undefined, frame(advanced), true)).toEqual([]);
  expect(roomSounds(frame(advanced), frame({ ...advanced }, 4), true)).toEqual([]);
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
  expect(roomSounds(frame(waiting), frame(seated), true)).toEqual(["join", "cpu"]);
  expect(
    roomSounds(
      frame(seated),
      frame({
        ...seated,
        seats: [
          { kind: "human", playerId: "b" },
          { kind: "cpu", level: 2 },
        ],
      }),
      true,
    ),
  ).toEqual(["join"]);
});

test("待機からの開始と、手数が戻った新しい対局で開始音を鳴らす", () => {
  expect(roomSounds(frame(waiting), frame(playing), true)).toEqual(["start"]);
  expect(roomSounds(frame(advanced), frame(playing), true)).toEqual(["start"]);
  expect(roomSounds(frame({ ...advanced, status: "finished" }, 4), frame(playing), true)).toEqual([
    "start",
  ]);
});

test("まとめて進んでも着手音は一度だけ鳴らす", () => {
  expect(roomSounds(frame(playing), frame(advanced), true)).toEqual(["move"]);
});

test("最後の着手は終局音の前に鳴らし、投了なら終局音だけ鳴らす", () => {
  expect(roomSounds(frame(playing), frame({ ...advanced, status: "finished" }, 4), true)).toEqual([
    "move",
    "end",
  ]);
  expect(roomSounds(frame(playing), frame({ ...playing, status: "finished" }, 2), true)).toEqual([
    "end",
  ]);
});

test("退室や切断で手数が変わらないときは着手音を鳴らさない", () => {
  expect(
    roomSounds(
      frame(playing),
      frame({ ...playing, disconnectedSeats: [0], leftSeats: [1] }, 2),
      true,
    ),
  ).toEqual([]);
});

test("手数が分からない（null）ときは着手音を鳴らさない", () => {
  expect(roomSounds(frame(playing, null), frame(advanced, null), true)).toEqual([]);
});

test("終局を保存して待機に戻るときは音を鳴らさない", () => {
  expect(roomSounds(frame({ ...playing, status: "finished" }), frame(waiting), true)).toEqual([]);
});
