import { expect, test } from "vitest";
import { forgetLeftRoom, rememberLeftRoom, withoutLeftRooms } from "./open-rooms";

const rooms = [
  { roomId: "left", mine: true },
  { roomId: "other", mine: true },
  { roomId: "open", mine: false },
];

test("退室したばかりのルームは、自分のルームとして読めても 60 秒は一覧から外す", () => {
  rememberLeftRoom("left", 1000);
  expect(withoutLeftRooms(rooms, 1000)).toEqual(rooms.slice(1));
  expect(withoutLeftRooms(rooms, 60_999)).toEqual(rooms.slice(1));
  expect(withoutLeftRooms(rooms, 61_000)).toEqual(rooms);
  forgetLeftRoom("left");
});

test("自分のルームでなくなった行は外さず、席に戻ったら外すのをやめる", () => {
  rememberLeftRoom("open", 0);
  rememberLeftRoom("other", 0);
  expect(withoutLeftRooms(rooms, 0)).toEqual([rooms[0], rooms[2]]);
  forgetLeftRoom("other");
  expect(withoutLeftRooms(rooms, 0)).toEqual(rooms);
});
