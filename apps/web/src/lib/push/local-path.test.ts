import { expect, test } from "vitest";
import { localPath } from "./local-path.ts";

test("サイト内のパスをそのまま返す", () => {
  expect(localPath("/x")).toBe("/x");
});

test.each(["//evil", "https://evil.example/", "/\\evil", "/x\u0000", "/\t/evil", 42, null])(
  "サイト内のパスでなければトップへ戻る %j",
  (value) => expect(localPath(value)).toBe("/"),
);
