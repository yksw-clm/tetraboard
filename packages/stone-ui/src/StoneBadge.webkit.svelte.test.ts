import SeatBadge from "@tetraboard/ui/SeatBadge";
import { createRawSnippet, mount, unmount } from "svelte";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import StoneBadge from "./StoneBadge.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- ルームと同じ文字の設定を使う。
import "@tetraboard/ui/tokens.css";

test("小さい席の印でも 2 桁の数字が白石の縁の内側に収まる", async () => {
  const children = createRawSnippet(() => ({
    render: () => "<span></span>",
    setup: (target) => {
      const stone = mount(StoneBadge, { target, props: { color: "white", count: 64 } });
      return () => void unmount(stone);
    },
  }));
  const screen = await render(SeatBadge, { children });
  screen.container.style.setProperty("--seat-badge-size", "18px");
  await expect.element(screen.getByRole("img", { name: "白 64 石" })).toBeVisible();
  const badge = screen.container.querySelector('[role="img"]')!;
  const text = document.createRange();
  text.selectNodeContents(badge.querySelector("span")!);
  const width = text.getBoundingClientRect().width;
  expect(width).toBeGreaterThan(0);
  expect(width).toBeLessThanOrEqual(badge.getBoundingClientRect().width - 2);
});
