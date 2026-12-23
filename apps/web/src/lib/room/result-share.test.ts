import { expect, test } from "vitest";
import { resultShareText } from "./result-share.ts";

function share(
  ranks: number[],
  options: {
    gameName?: string;
    teams?: boolean;
    cpu?: number[];
    rated?: boolean;
    tournament?: boolean;
    spectator?: boolean;
  } = {},
) {
  return resultShareText({
    gameName: options.gameName ?? "将棋",
    outcome: {
      detail: null,
      placements: ranks.map((rank, seat) => ({
        rank,
        seat,
        ...(options.teams ? { team: seat % 2 } : {}),
      })),
    },
    players: ranks.map((_, seat) =>
      options.cpu?.includes(seat)
        ? { kind: "cpu", level: "強い" }
        : { kind: "human", playerId: "参加者" + seat },
    ),
    yourSeat: options.spectator ? null : 0,
    rated: !!options.rated,
    tournament: !!options.tournament,
  });
}
test("二人の勝敗と引き分け、観戦", () => {
  expect(share([1, 2])).toBe("将棋で勝ちました！🏆");
  expect(share([2, 1])).toBe("将棋で負けました。次こそ！");
  expect(share([1, 1])).toBe("将棋で引き分けでした。");
  expect(share([1, 2], { spectator: true })).toBe("将棋の対局を観戦しました。棋譜で振り返れます。");
});
test("個人戦の順位と同率1位、全員が同じ順位の引き分け", () => {
  const gameName = "四人リバーシ";
  expect(share([1, 2, 3, 4], { gameName })).toBe("四人リバーシで1位になりました！🏆");
  expect(share([1, 1, 3, 4], { gameName })).toBe("四人リバーシで1位になりました！🏆");
  expect(share([3, 2, 1, 4], { gameName, cpu: [1, 2] })).toBe("四人リバーシで3位でした。");
  expect(share([1, 1, 1, 1], { gameName })).toBe("四人リバーシで引き分けでした。");
});
test("ダブルスは相手チームと同順位のときだけ引き分け", () => {
  const options = { gameName: "四人将棋", teams: true };
  expect(share([1, 2, 1, 2], options)).toBe("四人将棋（ダブルス）で勝ちました！🏆");
  expect(share([2, 1, 2, 1], options)).toBe("四人将棋（ダブルス）で負けました。次こそ！");
  expect(share([1, 1, 1, 1], options)).toBe("四人将棋（ダブルス）で引き分けでした。");
});
test("通常のルームで自分以外が全員 CPU のときだけ CPU に触れる", () => {
  expect(share([2, 1], { cpu: [1] })).toBe("将棋で CPU と対局して負けました。次こそ！");
  expect(share([1, 2], { cpu: [1], rated: true })).toBe("将棋のレート戦で勝ちました！🏆");
  expect(share([2, 1, 3, 4], { gameName: "四人将棋", cpu: [1, 2, 3], tournament: true })).toBe(
    "四人将棋の大会で2位でした。",
  );
});
