import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { gameRules } from "#lib/games/rules.ts";
import RoomView from "./RoomView.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のルームと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const transport = vi.hoisted(() => ({
  snapshot: undefined as ((value: RoomSnapshot, offset: number) => void) | undefined,
  ready: undefined as ((value: boolean) => void) | undefined,
}));
vi.mock("$app/navigation", () => ({
  goto: vi.fn<() => void>(),
  preloadData: vi.fn<() => Promise<void>>(async () => {}),
}));
vi.mock("#lib/room/connection.ts", () => ({
  connectRoom: (
    _id: string,
    events: { snapshot: typeof transport.snapshot; connected: typeof transport.ready },
  ) => {
    transport.snapshot = events.snapshot;
    transport.ready = events.connected;
    return {
      act: () => {},
      send: () => {},
      close: () => {},
      // 退室の返事を待っている間の帯を見るため、返事は返さない。
      leave: () => new Promise<boolean>(() => {}),
    };
  },
}));

const ctx = { now: Date.now(), random: () => 0.25 };

/** 規則の初めの局面を作り、対局中と、自分以外が退室して終わった局面の見え方を返す。 */
function positions(game: GameDefinition<GameTypes>, seatCount: number) {
  let state = game.initialState(game.defaultSettings, seatCount);
  for (const event of game.setup(state, ctx)) state = game.apply(state, event);
  const playing = state;
  for (let seat = 1; seat < seatCount && game.outcome(state) === null; seat++) {
    for (const event of game.forfeit(state, seat, "left", ctx)) {
      state = game.apply(state, event);
    }
  }
  return {
    playing: {
      game: game.view(playing, { kind: "spectator" }),
      pendingSeats: [...game.pendingSeats(playing)],
    },
    finished: {
      game: game.view(state, { kind: "spectator" }),
      outcome: game.outcome(state),
    },
  };
}

// 待機の帯も、準備完了のボタンを文と 1 行に並べて 52px にする（ADR 0163）。待機・準備後・秒読み・対局中・
// 結果・閉じた後の待機・退室の途中で、盤と札は 1px も動かない。
test.each([
  ["reversi", 2],
  ["gomoku", 2],
  ["shogi", 2],
  ["four-reversi", 4],
  ["four-gomoku", 4],
  ["four-shogi", 4],
] as const)(
  "375x548 の %s で、待機から対局、終局後の待機、退室の途中まで盤と札を動かさない",
  async (gameId, seatCount) => {
    await page.viewport(375, 548);
    const game = await gameRules(gameId)!.load();
    const { playing, finished } = positions(game, seatCount);
    const seats = Array.from({ length: seatCount }, (_, seat) =>
      seat < 2
        ? ({ kind: "human", playerId: `p${seat}` } as const)
        : ({ kind: "cpu", level: 1 } as const),
    );
    const cpuSeats = seats.flatMap((seat, index) => (seat.kind === "cpu" ? [index] : []));
    const waiting: RoomSnapshot = {
      name: "ルーム",
      gameId,
      settings: game.defaultSettings,
      status: "waiting",
      seatCount,
      seats,
      hostId: "p0",
      rated: null,
      tournament: null,
      yourSeat: 0,
      leftSeats: [],
      readySeats: cpuSeats,
      startsAt: null,
      lastMatch: null,
      disconnectedSeats: [],
      pendingSeats: [],
      game: null,
      version: "waiting",
      outcome: null,
    };
    const screen = await render(RoomView, { roomId: "abc" });
    const receive = (snapshot: RoomSnapshot) => transport.snapshot?.(snapshot, 0);
    receive(waiting);
    transport.ready?.(true);

    const selectors = [".board", ".top-card", ".bottom-card", ".left-card", ".right-card"];
    const layout = () =>
      selectors.flatMap((selector) => {
        const element = screen.container.querySelector(selector);
        if (!element) return [];
        const { top, left, width, height } = element.getBoundingClientRect();
        return [{ selector, top, left, width, height }];
      });
    const band = () => screen.container.querySelector(".status")!;
    const expectBand = async (text: string | RegExp) => {
      await expect.element(screen.getByRole("status").filter({ hasText: text })).toBeVisible();
      const rect = band().getBoundingClientRect();
      expect(rect.height).toBe(52);
      expect(rect.bottom).toBe(548);
      for (const button of band().querySelectorAll("button")) {
        const box = button.getBoundingClientRect();
        expect(box.height).toBe(44);
        expect(box.top).toBeGreaterThanOrEqual(rect.top);
        expect(box.bottom).toBeLessThanOrEqual(rect.bottom);
      }
      const label = band().querySelector<HTMLElement>('[role="status"]')!;
      expect(label.scrollHeight).toBeLessThanOrEqual(label.clientHeight);
      expect(document.documentElement.scrollHeight).toBe(548);
    };

    const ready = screen.getByRole("button", { name: "準備完了", exact: true });
    await expect.element(ready).toBeEnabled();
    await expectBand(/準備完了になると/);
    const settings = screen.getByRole("button", { name: "設定を変える" });
    await expect.element(settings).toBeVisible();
    const panel = screen.getByRole("region", { name: "対局前の席" }).element();
    const lastRow = panel.querySelector(".actions") ?? panel.querySelector(".row:last-child")!;
    expect(lastRow.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().bottom + 0.5,
    );
    const before = layout();

    receive({ ...waiting, readySeats: [0, ...cpuSeats] });
    await expect.element(screen.getByRole("button", { name: "準備を取り消す" })).toBeVisible();
    await expectBand(/ほかの人を待っています/);
    expect(layout()).toEqual(before);

    receive({ ...waiting, readySeats: [0, 1, ...cpuSeats], startsAt: Date.now() + 3000 });
    await expectBand(/秒後に始まります/);
    expect(layout()).toEqual(before);

    receive({
      ...waiting,
      status: "playing",
      readySeats: [],
      version: "playing",
      ...playing,
    });
    await expect
      .element(screen.getByRole("button", { name: "準備を取り消す" }))
      .not.toBeInTheDocument();
    expect(band().getBoundingClientRect().height).toBe(52);
    expect(layout()).toEqual(before);

    receive({ ...waiting, status: "finished", readySeats: [], version: "finished", ...finished });
    const close = screen.getByRole("button", { name: "閉じる", exact: true });
    await expect.element(close).toBeVisible();
    expect(layout()).toEqual(before);
    await close.click();
    await expect.element(close).not.toBeInTheDocument();
    expect(layout()).toEqual(before);

    receive({ ...waiting, version: "again" });
    await expect.element(ready).toBeEnabled();
    await expectBand(/準備完了になると/);
    expect(layout()).toEqual(before);

    await screen.getByRole("button", { name: "退室" }).click();
    await expectBand("退室しています…");
    await expect.element(ready).toBeDisabled();
    expect(layout()).toEqual(before);
    await screen.unmount();
  },
);
