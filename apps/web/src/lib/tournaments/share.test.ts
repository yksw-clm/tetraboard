import { expect, test } from "vitest";
import { tournamentShareText } from "./share.ts";

test("自分の順位と大会の名前だけを送る", () => {
  expect(tournamentShareText("第301回 四人将棋大会", 1)).toBe(
    "第301回 四人将棋大会で優勝しました！🏆",
  );
  expect(tournamentShareText("第301回 四人将棋大会", 2)).toBe("第301回 四人将棋大会で2位でした。");
  expect(tournamentShareText("第301回 四人将棋大会", null)).toBe(
    "第301回 四人将棋大会の結果です。",
  );
});
