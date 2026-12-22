import { expect, test } from "vitest";
import { countMessage, type MessageLimitState } from "../src/room/message-limit.ts";

function connection() {
  let state: MessageLimitState | undefined;
  return (now: number) => {
    const result = countMessage(state, now);
    state = result.state;
    return result.decision;
  };
}

test("1 秒に 1 通の操作を 2 分間受け付ける", () => {
  const count = connection();
  for (let second = 0; second < 120; second++) expect(count(second * 1000)).toBe("accept");
});

test("続けて 20 通を受け付け、次は 1 通分が戻るまで待つ", () => {
  const count = connection();
  for (let i = 0; i < 20; i++) expect(count(0)).toBe("accept");
  expect(count(0)).toBe("reject");
  expect(count(499)).toBe("reject");
  expect(count(500)).toBe("accept");
  expect(count(500)).toBe("reject");
  expect(count(60_000)).toBe("accept");
});

test("1 秒に 3 通の操作では接続を閉じない", () => {
  const count = connection();
  for (let i = 0; i < 180; i++) expect(count(Math.floor((i * 1000) / 3))).not.toBe("close");
});

test("1 秒に 5 通の操作が約 60 秒続くと接続を閉じる", () => {
  const count = connection();
  for (let i = 0; i <= 295; i++) expect(count(i * 200)).not.toBe("close");
  expect(count(59_200)).toBe("close");
});

test("切断の上限には受け付けなかったメッセージも数える", () => {
  const count = connection();
  for (let i = 0; i < 20; i++) expect(count(0)).toBe("accept");
  for (let i = 0; i < 40; i++) expect(count(0)).toBe("reject");
  expect(count(0)).toBe("close");
});
