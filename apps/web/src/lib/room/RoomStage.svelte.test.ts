import { createRawSnippet } from "svelte";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import { autoAvatar } from "#lib/profile/avatars.ts";
import RoomStage from "./RoomStage.svelte";
import type { GameView } from "./game-view";
import type { Chair } from "./presentation";

const view: GameView = {
  seatCount: 4,
  moves: null,
  header: { title: "対局", subtitle: "", chips: [] },
  waiting: { subtitle: "", note: "", ready: "", startingTime: 0 },
  seats: { order: [], notes: [] },
  board: {},
  play: { allowResign: false },
  cpuOptions: [],
};
const player = {
  name: "四つ葉",
  accountId: "player01",
  handle: "clover_4",
  host: false,
  avatar: { kind: "preset" as const, id: autoAvatar("player01") },
  connected: true,
};
const chairs: Chair[] = [
  { ...player, kind: "other" },
  { ...player, kind: "other", name: "退会したプレイヤー", deleted: true },
  { kind: "cpu", level: 2 },
  { ...player, kind: "other", name: "旧版の記録の相手", recordOnly: true },
];

test.each(["new-tab", "same-tab"] as const)(
  "札のメニューで公開ページを開く（%s）",
  async (playerLinks) => {
    const status = createRawSnippet(() => ({ render: () => "<span></span>" }));
    const screen = await render(RoomStage, { view, chairs, serverTime: 0, status, playerLinks });
    await expect
      .element(screen.getByRole("button", { name: /退会したプレイヤー|CPU|旧版の記録の相手/ }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "四つ葉" }).click();
    const menu = screen.getByRole("group", { name: "プレイヤー" });
    await expect.element(menu.getByText("@clover_4")).toBeVisible();
    const link = menu.getByRole("link", { name: "プレイヤーページを見る" });
    await expect.element(link).toHaveAttribute("href", "/users/player01");
    expect(link.element().getAttribute("target")).toBe(playerLinks === "new-tab" ? "_blank" : null);
    expect(link.element().getAttribute("rel")).toBe(playerLinks === "new-tab" ? "noopener" : null);
  },
);

test("自分の札にはボタンがなく、押してもメニューは開かない", async () => {
  const status = createRawSnippet(() => ({ render: () => "<span></span>" }));
  const screen = await render(RoomStage, {
    view,
    chairs: [{ ...player, kind: "self" }, ...chairs.slice(1)],
    serverTime: 0,
    status,
    playerLinks: "new-tab",
  });
  const own = screen.getByText("四つ葉", { exact: true });
  await expect.element(own).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "四つ葉" })).not.toBeInTheDocument();
  await own.click();
  await expect.element(screen.getByRole("group", { name: "プレイヤー" })).not.toBeInTheDocument();
});
