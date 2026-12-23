import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import RoomStatus from "./RoomStatus.svelte";

test("知らせを文に重ね、新しい知らせに置き換えて時間で消す", async () => {
  const resign = vi.fn<() => void>();
  const notice = {
    key: "one",
    label: "戦法を組みました",
    text: "エの字",
    emphasis: false,
    durationMs: 3000,
  };
  const screen = await render(RoomStatus, {
    status: "自分の番です",
    waiting: false,
    ready: true,
    ownReady: false,
    myTurn: true,
    resign,
    notice,
  });
  const live = screen.getByRole("status");
  await expect.element(live.getByText("エの字", { exact: true })).toBeVisible();
  const overlay = screen.getByRole("status").element().querySelector(".notice")!;
  expect(getComputedStyle(overlay).animationName).toBe("none");
  expect(getComputedStyle(overlay).pointerEvents).toBe("none");
  await screen.getByRole("button", { name: "投了" }).click();
  expect(resign).toHaveBeenCalledOnce();
  await screen.rerender({ notice: { ...notice, key: "two", text: "天守閣玉", durationMs: 400 } });
  const next = live.getByText("天守閣玉", { exact: true });
  await expect.element(next).toBeVisible();
  await expect.element(next).not.toBeInTheDocument();
  await expect.element(live.getByText("自分の番です", { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "投了" })).toBeEnabled();
});
