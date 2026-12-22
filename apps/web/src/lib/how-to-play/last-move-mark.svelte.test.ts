import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import HowToPlay from "./HowToPlay.svelte";
import type { RulesGameId } from "./pages.ts";

// 図の最後の手の印は、ルームの画面と同じゲームの色で描く（ADR 0082・0084）。
// トークンの値を読み、計算後の色と比べる。
function token(name: string) {
  const probe = document.createElement("i");
  probe.style.color = `var(${name})`;
  document.body.appendChild(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

for (const [gameId, name, property] of [
  ["reversi", "--c-reversi-last", "fill"],
  ["four-reversi", "--c-reversi-last", "fill"],
  ["gomoku", "--c-gomoku-last", "stroke"],
  ["four-gomoku", "--c-gomoku-last", "stroke"],
] as const satisfies readonly (readonly [RulesGameId, string, "fill" | "stroke"])[]) {
  test(`${gameId} の図の最後の手は ${name} で描く`, async () => {
    const screen = await render(HowToPlay, { gameId });
    const marks = screen.container.querySelectorAll<SVGElement>("svg .last");
    expect(marks.length).toBeGreaterThan(0);
    for (const mark of marks) expect(getComputedStyle(mark)[property]).toBe(token(name));
  });
}
