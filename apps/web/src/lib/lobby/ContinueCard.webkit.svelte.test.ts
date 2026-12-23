import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import ContinueCard from "./ContinueCard.svelte";
import { lobbyGame } from "./catalog";

test("前回の続きで作成を断られたときは今の対局へのリンクを出す", async () => {
  const screen = await render(ContinueCard, {
    game: lobbyGame("reversi")!,
    previous: { kind: "friends", gameId: "reversi", endedAt: 0, cpus: [], settings: null, seat: 0 },
    disabled: false,
    error: "ほかの対局を指しています",
    playingRoomId: "in-play",
    create: vi.fn<(withCpus: boolean) => void>(),
  });
  await expect.element(screen.getByRole("alert")).toHaveTextContent("ほかの対局を指しています");
  await expect
    .element(screen.getByRole("link", { name: "対局へ戻る" }))
    .toHaveAttribute("href", "/rooms/in-play");
});
