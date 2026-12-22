import { expect, test } from "vitest";
import { load } from "./+page.server";

test("登録されているゲームを返し、未知のゲームは 404", () => {
  expect(load({ params: { gameId: "four-shogi" } })).toMatchObject({ game: { id: "four-shogi" } });
  expect(() => load({ params: { gameId: "unknown" } })).toThrow(
    expect.objectContaining({ status: 404 }),
  );
});
