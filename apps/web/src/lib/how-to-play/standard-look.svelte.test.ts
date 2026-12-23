import { pieces, wood } from "@tetraboard/shogi-ui/assets";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import StandardLookFixture from "./StandardLookFixture.test.svelte";

// ルームや練習で本人の組が渡されていても、遊び方の図とロビーの絵は標準で描く（ADR 0139 の決定 5）。
test.each(["rules", "art"] as const)("%s は渡された組でなく標準で描く", async (part) => {
  const screen = await render(StandardLookFixture, { part });
  const hrefs = [...screen.container.querySelectorAll("image")].map((image) =>
    image.getAttribute("href"),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  expect(hrefs).toContain(pieces);
  expect(hrefs).toContain(wood);
  expect(hrefs.filter((href) => href !== pieces && href !== wood)).toEqual([]);
});
