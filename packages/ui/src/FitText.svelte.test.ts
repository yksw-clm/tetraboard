import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import FitText from "./FitText.svelte";

test("文字列を省略せず、幅が足りないときだけ 0.5px 単位で縮めて入れる", async () => {
  const text = "四人将棋のながい名前";
  const target = document.createElement("div");
  target.style.width = "300px";
  document.body.append(target);
  try {
    const { container } = await render(FitText, { text, base: 16 });
    target.append(container);
    const label = target.querySelector("span span")!;
    expect(label.textContent).toBe(text);
    expect(getComputedStyle(label).fontSize).toBe("16px");
    const range = document.createRange();
    range.selectNodeContents(label);
    const need = range.getBoundingClientRect().width;
    const room = Math.floor(need * 0.8);
    target.style.width = `${room}px`;
    // 比例で見積もった大きさから始め、字形の幅が比例しきらないフォントでは入るまで 0.5px ずつ下げる。
    const estimate = Math.floor(((16 * room) / need) * 2) / 2;
    await expect
      .poll(() => Number.parseFloat(getComputedStyle(label).fontSize))
      .toBeLessThanOrEqual(estimate);
    const size = Number.parseFloat(getComputedStyle(label).fontSize);
    expect(size).toBeGreaterThanOrEqual(estimate - 1);
    expect(size * 2).toBe(Math.round(size * 2));
    expect(range.getBoundingClientRect().width).toBeLessThanOrEqual(room);
    target.style.width = "20px";
    await expect.poll(() => getComputedStyle(label).fontSize).toBe("9px");
    target.style.width = "300px";
    await expect.poll(() => getComputedStyle(label).fontSize).toBe("16px");
  } finally {
    target.remove();
  }
});
