import { expect, test } from "vitest";
import { boardRequest } from "./write";

test("中身が同じ間は要求 ID を使い回し、題・本文・ゲームの変更で新しくする", () => {
  let index = 0;
  const newId = () => String(++index);
  const fields = ["題", "本文", "shogi"];
  const first = boardRequest(undefined, fields, newId);
  expect(boardRequest(first, [...fields], newId).requestId).toBe(first.requestId);
  for (const changed of [
    ["新しい題", "本文", "shogi"],
    ["題", "別の本文", "shogi"],
    ["題", "本文", "reversi"],
  ]) {
    expect(boardRequest(first, changed, newId).requestId).not.toBe(first.requestId);
  }
  const reply = boardRequest(undefined, ["返信"], newId);
  expect(boardRequest(reply, ["返信"], newId).requestId).toBe(reply.requestId);
  expect(boardRequest(reply, ["編集した返信"], newId).requestId).not.toBe(reply.requestId);
});
