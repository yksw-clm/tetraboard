import { expect, test } from "vitest";
import { boardError, boardLinkNote, needsBoardLogin } from "./errors";

test("エラーのコードと待ち時間を表示し、ログインが要る応答を区別する", () => {
  expect(boardError("invalid_title")).toContain("1〜40");
  expect(boardError("invalid_body")).toContain("1〜1000");
  expect(boardError("url_not_allowed")).toBe(boardLinkNote);
  expect(boardError("url_not_allowed", null, "title")).toBe("題にはリンクを入れられません。");
  expect(boardError("board_limit", "12")).toBe(
    "続けて書けるのは 30 秒に 1 回までです。12 秒ほど待ってから送ってください。",
  );
  expect(boardError("unexpected")).toBe("送れませんでした。もう一度お試しください。");
  expect(needsBoardLogin("unauthenticated")).toBe(true);
  expect(needsBoardLogin("login_required")).toBe(true);
  expect(needsBoardLogin("board_banned")).toBe(false);
});
