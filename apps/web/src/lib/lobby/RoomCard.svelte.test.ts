import { page } from "vitest/browser";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import RoomCard from "./RoomCard.svelte";
import type { OpenRoom } from "./open-rooms";

const room: OpenRoom = {
  roomId: "room",
  gameId: "four-shogi",
  name: "仲間と対局",
  status: "waiting",
  openSeats: 1,
  mine: false,
  seats: [
    { kind: "human", host: true },
    { kind: "empty", host: false },
  ],
  mode: "singles",
  timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
};
test.each([
  [{}, "募集中", "参加する"],
  [{ openSeats: 0 }, "満席", "観戦する"],
  [{ status: "playing", openSeats: 0 }, "対局中", "観戦する"],
  [{ mine: true }, "募集中", "ルームへ戻る"],
] satisfies [Partial<OpenRoom>, string, string][])(
  "ルームの状態 %j に合わせて札とリンクを出す",
  async (fields, status, action) => {
    const screen = await render(RoomCard, { room: { ...room, ...fields }, showGame: true });
    await expect.element(screen.getByText(status, { exact: true })).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: action }))
      .toHaveAttribute("href", "/rooms/room");
    await expect.element(screen.getByText("四人将棋・シングルス・5分＋30秒")).toBeVisible();
    const card = screen.getByRole("article").element() as HTMLElement;
    const reference = document.createElement("span");
    reference.style.backgroundColor = { ...room, ...fields }.mine
      ? "var(--c-own)"
      : "var(--c-surface)";
    card.appendChild(reference);
    expect(getComputedStyle(card).backgroundColor).toBe(
      getComputedStyle(reference).backgroundColor,
    );
    reference.remove();
    await expect.element(screen.getByText("あなた")).not.toBeInTheDocument();
  },
);

test("幅の狭いロビーのカードでもルーム名を縮めてすべて出す", async () => {
  await page.viewport(320, 548);
  const name = "対".repeat(20);
  const screen = await render(RoomCard, { room: { ...room, name }, showGame: true });
  const heading = screen.getByRole("heading", { name }).element();
  const range = document.createRange();
  range.selectNodeContents(heading);
  await expect
    .poll(() => range.getBoundingClientRect().width)
    .toBeLessThanOrEqual(heading.getBoundingClientRect().width);
});
