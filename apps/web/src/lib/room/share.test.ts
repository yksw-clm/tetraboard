import { expect, test } from "vitest";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { shareNote, shareText } from "./share";

test("ゲーム名だけを入れた募集の文を作る（ルーム名は入れない）", () => {
  expect(shareText("四人将棋", false)).toBe("四人将棋の相手を募集中！ブラウザですぐ遊べます。");
});

test("レート戦は観戦の文を送り、注意は終局したときだけ出す", () => {
  expect(shareText("四人将棋", true)).toBe(
    "四人将棋のレート戦を観戦できます。ブラウザですぐ見られます。",
  );
  expect(shareNote("waiting", true, true)).toBeUndefined();
  expect(shareNote("playing", true, true)).toBeUndefined();
  expect(shareNote("finished", true, true)).toBe("対局は終わりました。");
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
    expect(shareNote(status, allSeated, false)).toBe(note);
  },
);
