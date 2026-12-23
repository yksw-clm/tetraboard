import { expect, test } from "vitest";
import { boardPostRows } from "./posts";
import { makePost } from "./test-fixtures";

test("前のページの末尾から欠番を補い、その画面で消した末尾の返信も削除済みにする", () => {
  const post = makePost(6);
  expect(boardPostRows([post, makePost(7)], 3, new Set([7, 8]))).toEqual([
    { seq: 4, post: null },
    { seq: 5, post: null },
    { seq: 6, post },
    { seq: 7, post: null },
    { seq: 8, post: null },
  ]);
  expect(boardPostRows([makePost(2)], 1)).toEqual([{ seq: 2, post: makePost(2) }]);
  expect(boardPostRows([makePost(2)], 0)[0]).toEqual({ seq: 1, post: null });
});
