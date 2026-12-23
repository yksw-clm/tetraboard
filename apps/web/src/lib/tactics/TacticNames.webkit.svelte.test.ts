import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { tactics, type TacticId } from "@tetraboard/four-shogi/tactics-table";
import { createRawSnippet, mount, unmount } from "svelte";
import TacticNotice from "./TacticNotice.svelte";
import type { TacticRecord } from "./data.ts";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンを使う。
import "@tetraboard/ui/tokens.css";
// oxlint-disable-next-line import/no-unassigned-import -- 対局の帯の高さを使う。
import "#lib/room/layout.css";
import RoomStatus from "#lib/room/RoomStatus.svelte";
import TacticDex from "./TacticDex.svelte";

function fits(element: Element, selector: string) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const text = range.getBoundingClientRect();
  const container = element.closest(selector)!.getBoundingClientRect();
  return (
    text.left >= container.left &&
    text.right <= container.right &&
    text.top >= container.top &&
    text.bottom <= container.bottom
  );
}

test("幅 375px で長い名前がカードと状態の行に収まる", async () => {
  await page.viewport(375, 548);
  const ids: TacticId[] = ["lower-gold", "tempo-riggtosfar"];
  const screen = await render(TacticDex, {
    records: ids.map<TacticRecord>((id) => ({ id, ranks: [1, 0, 0, 0], draws: 0 })),
  });
  for (const id of ids) {
    const { name } = tactics.find((entry) => entry.id === id)!;
    const cardName = screen.getByText(name, { exact: true });
    await expect.element(cardName).toBeVisible();
    await expect.poll(() => fits(cardName.element(), "button")).toBe(true);
  }
  screen.unmount();
  const status = await render(RoomStatus, {
    status: "自分の番です",
    waiting: false,
    ready: true,
    ownReady: false,
    myTurn: true,
    resign: () => {},
  });
  const band = status.getByRole("button", { name: "投了" }).element().parentElement!;
  band.style.height = "var(--room-status-mobile)";
  for (const id of ids) {
    const tactic = tactics.find((entry) => entry.id === id)!;
    const { name } = tactic;
    const visual = createRawSnippet(() => ({
      render: () => '<span style="display: contents"></span>',
      setup(element) {
        const mounted = mount(TacticNotice, { target: element, props: { tactic } });
        return () => {
          void unmount(mounted);
        };
      },
    }));
    await status.rerender({
      notice: {
        key: id,
        label: "はじめての戦法 図鑑に載りました",
        text: name,
        emphasis: true,
        durationMs: 3000,
        visual,
      },
    });
    const noticeName = status.getByText(name, { exact: true });
    await expect.element(noticeName).toBeVisible();
    await expect.poll(() => fits(noticeName.element(), '[role="status"]')).toBe(true);
    expect(noticeName.element().getBoundingClientRect().right).toBeLessThan(
      status.getByRole("button", { name: "投了" }).element().getBoundingClientRect().left,
    );
  }
});
