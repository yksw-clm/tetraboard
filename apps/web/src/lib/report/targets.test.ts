import { autoAvatar } from "#lib/profile/avatars.ts";
import { expect, test } from "vitest";
import { reportTargets } from "./targets";

test("ルーム名のあとに、自分と CPU と空き席を除いて席の番号順で並べる", () => {
  expect(
    reportTargets({
      name: "待ち合わせ",
      yourSeat: 2,
      seats: [
        { kind: "human", playerId: "player0001" },
        { kind: "cpu", level: 1 },
        { kind: "human", playerId: "player0002" },
        null,
        { kind: "human", playerId: "player0003" },
      ],
    }),
  ).toEqual([
    { kind: "room_name", label: "待ち合わせ" },
    {
      kind: "account",
      accountId: "player0001",
      label: "ゲスト0001",
      seat: 0,
      avatar: { kind: "preset", id: autoAvatar("player0001") },
    },
    {
      kind: "account",
      accountId: "player0003",
      label: "ゲスト0003",
      seat: 4,
      avatar: { kind: "preset", id: autoAvatar("player0003") },
    },
  ]);
});
