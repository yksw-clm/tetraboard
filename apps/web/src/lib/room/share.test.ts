import { expect, test } from "vitest";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { shareNote, shareText } from "./share";

test("ルーム名とゲーム名を入れた招待文を作る", () => {
  expect(shareText("金曜の部屋", "四人将棋")).toBe("「金曜の部屋」で四人将棋をしよう！");
});

test.each([
  ["waiting", false, undefined],
  ["waiting", true, "席が埋まっているため、今は観戦だけできます。"],
  ["playing", false, "対局中のため、今は観戦だけできます。"],
  ["playing", true, "対局中のため、今は観戦だけできます。"],
  ["finished", false, "対局は終わりました。"],
] satisfies [RoomSnapshot["status"], boolean, string | undefined][])(
  "%s（満室: %s）の注意の文を返す",
  (status, allSeated, note) => {
    expect(shareNote(status, allSeated)).toBe(note);
  },
);
