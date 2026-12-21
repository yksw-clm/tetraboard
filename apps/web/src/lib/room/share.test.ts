import { expect, test } from "vitest";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { shareNote, shareText } from "./share";

test("ゲーム名だけを入れた募集の文を作る（ルーム名は入れない）", () => {
  expect(shareText("四人将棋")).toBe("四人将棋の相手を募集中！ブラウザですぐ遊べます。");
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
