import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { testProfile } from "../../../test/profile.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import RatedSheet from "./RatedSheet.svelte";
import { connectRatedQueue } from "./connection.ts";
import type { QueueState } from "./queue-state.ts";

vi.mock("$app/navigation", () => ({ goto: vi.fn<() => void>() }));
vi.mock("./connection.ts", () => ({ connectRatedQueue: vi.fn<typeof connectRatedQueue>() }));

test("探している間は待機席の注記を出し、ほかの対局中は戻る先と閉じるボタンを出す", async () => {
  const close = vi.fn<() => void>();
  let showState: (value: QueueState) => void;
  vi.mocked(connectRatedQueue).mockImplementation((_gameId, events) => {
    showState = events.state;
    events.state({ type: "waiting", others: 0, paused: false, cpuFill: false, waitingRoom: true });
    return { cancel: vi.fn<() => void>() };
  });
  const screen = await render(RatedSheet, {
    game: lobbyGame("reversi")!,
    account: { state: "member", id: "a", profile: testProfile("a"), providers: ["google"] },
    rating: null,
    keyboard: false,
    close,
    suspended: vi.fn<() => void>(),
  });
  await screen.getByRole("button", { name: "対戦相手を探す" }).click();
  await expect
    .element(screen.getByText("相手が決まると、待っているルームの席は外れます"))
    .toBeVisible();
  showState!({ type: "playing", roomId: "in-play" });
  await expect.element(screen.getByText("ほかの対局を指しています")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "対局へ戻る" }))
    .toHaveAttribute("href", "/rooms/in-play");
  await screen.getByRole("button", { name: "閉じる", exact: true }).click();
  expect(close).toHaveBeenCalledOnce();
});
