import { testProfile } from "../../../test/profile.ts";
import { page } from "vitest/browser";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import RoomList from "./RoomList.svelte";
import type { OpenRoom } from "./open-rooms";

const waiting: OpenRoom = {
  roomId: "waiting",
  gameId: "four-shogi",
  name: "仲間と対局",
  status: "waiting",
  openSeats: 1,
  mine: false,
  seats: [
    { kind: "human", host: true, premium: true },
    { kind: "human", host: false, premium: true },
    { kind: "cpu", host: false },
    { kind: "empty", host: false },
  ],
  mode: "singles",
  timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
};
const full = {
  ...waiting,
  openSeats: 0,
  seats: waiting.seats.map((seat) =>
    seat.kind === "empty" ? { kind: "human" as const, host: false } : seat,
  ),
};
const rooms: OpenRoom[] = [
  waiting,
  { ...full, roomId: "playing", status: "playing", rated: true },
  { ...waiting, roomId: "mine", mine: true },
  { ...full, roomId: "full" },
];

test.each([
  { width: 1280, height: 800, showGame: true, columns: 2, wrap: false },
  { width: 1024, height: 768, showGame: true, columns: 2, wrap: false },
  { width: 390, height: 664, showGame: true, columns: 1, wrap: true },
  { width: 375, height: 548, showGame: true, columns: 1, wrap: true },
  { width: 1280, height: 800, showGame: false, columns: 2, wrap: false },
  { width: 1024, height: 768, showGame: true, columns: 2, wrap: true, maxWidth: "760px" },
])(
  "$width × $height（盤の絵: $showGame、折り返し: $wrap）で席とボタンを並べる",
  async ({ width, height, showGame, columns, wrap, maxWidth }) => {
    await page.viewport(width, height);
    const screen = await render(RoomList, {
      rooms,
      account: { state: "guest", id: "guest", profile: testProfile("guest") },
      showGame,
    });
    const list = screen.getByRole("list").element() as HTMLElement;
    // ロビーのルーム一覧の外側と同じ余白と最大幅にする。
    list.style.maxWidth = maxWidth ?? "var(--app-lobby-width)";
    list.style.marginInline = "auto";
    list.style.paddingInline = "var(--s4)";

    const cards = screen.getByRole("article").elements();
    const [waitingCard, playingCard] = cards.map((card) => card.getBoundingClientRect());
    expect(waitingCard.top === playingCard.top).toBe(columns === 2);
    expect(waitingCard.right < playingCard.left).toBe(columns === 2);
    expect(waitingCard.bottom < playingCard.top).toBe(columns === 1);
    expect(columns === 1 || waitingCard.height === playingCard.height).toBe(true);

    for (const [index, card] of cards.entries()) {
      const seats = card.querySelector(".seats")!.getBoundingClientRect();
      const rings = Array.from(card.querySelectorAll(".ring"), (ring) =>
        ring.getBoundingClientRect(),
      );
      expect(rings).toHaveLength(2);
      expect(rings[0].left).toBeGreaterThan(card.getBoundingClientRect().left);
      expect(rings[1].left - rings[0].right).toBeGreaterThanOrEqual(1);
      const buttons = Array.from(card.querySelectorAll("a"), (link) =>
        link.getBoundingClientRect(),
      );
      const footer = card.querySelector(".room-footer")!;
      const gap = Number.parseFloat(getComputedStyle(footer).columnGap);
      const ownButtonWraps =
        rooms[index].mine &&
        seats.width + gap + buttons[0].width > footer.getBoundingClientRect().width;
      const buttonsWrap = (index === 0 && wrap) || ownButtonWraps;
      const range = document.createRange();
      range.selectNodeContents(card.querySelector(".settings")!);
      expect(range.getClientRects()).toHaveLength(1);
      for (const seat of card.querySelector(".seats")!.children) {
        const rect = seat.getBoundingClientRect();
        expect((rect.top + rect.bottom) / 2).toBeCloseTo((seats.top + seats.bottom) / 2, 0);
      }
      for (const button of buttons) {
        expect(button.top).toBe(buttons[0].top);
        expect(button.height).toBe(buttons[0].height);
        const besideSeats =
          button.top <= seats.top && button.bottom >= seats.bottom && button.left > seats.right;
        expect(besideSeats).toBe(!buttonsWrap);
        expect(button.top > seats.bottom).toBe(buttonsWrap);
      }
      expect(buttons.at(-1)!.right).toBe(
        card.querySelector(".settings")!.getBoundingClientRect().right,
      );
      expect(card.getBoundingClientRect().height).toBe(
        card.parentElement!.getBoundingClientRect().height,
      );
    }
    const [watch, join] = Array.from(cards[0].querySelectorAll("a"), (link) =>
      link.getBoundingClientRect(),
    );
    expect(watch.width).toBe(join.width);
  },
);
