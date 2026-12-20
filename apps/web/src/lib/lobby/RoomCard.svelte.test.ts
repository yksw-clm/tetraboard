import { page } from "vitest/browser";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import RoomCard from "./RoomCard.svelte";
import { joinRoom } from "./join-room";
import type { OpenRoom } from "./open-rooms";

vi.mock("./join-room", () => ({ joinRoom: vi.fn<() => Promise<void>>() }));

const account = { state: "guest", id: "guest" } as const;
const room: OpenRoom = {
  roomId: "room",
  gameId: "four-shogi",
  name: "仲間と対局",
  status: "waiting",
  openSeats: 1,
  mine: false,
  seats: [
    { kind: "human", host: true },
    { kind: "cpu", host: false },
    { kind: "cpu", host: false },
    { kind: "empty", host: false },
  ],
  mode: "singles",
  timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
};
test.each([
  [{ openSeats: 0 }, "満席", "観戦する"],
  [{ status: "playing", openSeats: 0 }, "対局中", "観戦する"],
  [{ mine: true }, "募集中", "ルームへ戻る"],
] satisfies [Partial<OpenRoom>, string, string][])(
  "ルームの状態 %j に合わせて札とリンクを出す",
  async (fields, status, action) => {
    const screen = await render(RoomCard, {
      room: { ...room, ...fields },
      account,
      showGame: true,
    });
    await expect.element(screen.getByRole("link")).toHaveLength(1);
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

test.each([true, false])("募集中のカードで観戦と参加を選べる（盤の絵: %s）", async (showGame) => {
  await page.viewport(375, 548);
  const screen = await render(RoomCard, { room, account, showGame });
  const join = screen.getByRole("link", { name: "参加する" });
  const watch = screen.getByRole("link", { name: "観戦する" });
  await expect.element(screen.getByText("募集中")).toBeVisible();
  await expect.element(screen.getByRole("link")).toHaveLength(2);
  await expect.element(join).toHaveAttribute("href", "/rooms/room");
  await expect.element(watch).toHaveAttribute("href", "/rooms/room");

  const card = screen.getByRole("article").element();
  const settings = card.querySelector(".settings")!;
  const seats = card.querySelector(".seats")!;
  const count = screen.getByText("3/4人").element();
  const range = document.createRange();
  range.selectNodeContents(settings);
  expect(range.getClientRects()).toHaveLength(1);
  expect(count.getBoundingClientRect().top).toBeLessThan(
    seats.firstElementChild!.getBoundingClientRect().bottom,
  );
  const joinRect = join.element().getBoundingClientRect();
  const watchRect = watch.element().getBoundingClientRect();
  expect(joinRect.top).toBeGreaterThanOrEqual(seats.getBoundingClientRect().bottom);
  expect(joinRect.top).toBe(watchRect.top);
  expect(joinRect.width).toBe(watchRect.width);
  expect(joinRect.height).toBe(watchRect.height);
});

test("参加の処理中に押し直しても参加は一度だけ", async () => {
  const pending = Promise.withResolvers<void>();
  vi.mocked(joinRoom).mockReturnValueOnce(pending.promise);
  const screen = await render(RoomCard, { room, account });
  const join = screen.getByRole("link", { name: "参加する" });
  await join.click();
  await expect.element(join).toHaveAttribute("aria-disabled", "true");
  join.element().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(joinRoom).toHaveBeenCalledExactlyOnceWith(account, "room");
  pending.resolve();
  await expect.element(join).toHaveAttribute("aria-disabled", "false");
});

test("幅の狭いロビーのカードでもルーム名を縮めてすべて出す", async () => {
  await page.viewport(320, 548);
  const name = "対".repeat(20);
  const screen = await render(RoomCard, { room: { ...room, name }, account, showGame: true });
  const heading = screen.getByRole("heading", { name }).element();
  const range = document.createRange();
  range.selectNodeContents(heading);
  await expect
    .poll(() => range.getBoundingClientRect().width)
    .toBeLessThanOrEqual(heading.getBoundingClientRect().width);
});
