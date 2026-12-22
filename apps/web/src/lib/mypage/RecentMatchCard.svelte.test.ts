import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import RecentMatchCard from "./RecentMatchCard.svelte";

test("再生と人間の相手のページへ独立したリンクを出す", async () => {
  const screen = await render(RecentMatchCard, {
    now: 10,
    match: {
      publicId: "match01",
      rated: false,
      gameId: "four-shogi",
      mode: "singles",
      result: 1,
      endedAt: 0,
      opponents: [
        { seat: 1, kind: "human", name: "四つ葉", accountId: "player01" },
        { seat: 2, kind: "human", name: "退会したプレイヤー" },
        { seat: 3, kind: "cpu", name: "CPU" },
      ],
    },
  });
  await expect
    .element(screen.getByRole("link", { name: "四人将棋" }))
    .toHaveAttribute("href", "/matches/match01");
  await expect
    .element(screen.getByRole("link", { name: "四つ葉" }))
    .toHaveAttribute("href", "/users/player01");
  await expect
    .element(screen.getByRole("link", { name: /退会したプレイヤー|CPU/ }))
    .not.toBeInTheDocument();
});
