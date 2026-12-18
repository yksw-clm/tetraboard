import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import FitText from "./FitText.svelte";

test("文字列を省略せず、幅が足りないときだけ 0.5px 単位で縮める", async () => {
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
    await expect
      .poll(() => Number.parseFloat(getComputedStyle(label).fontSize))
      .toBe(Math.floor(((16 * room) / need) * 2) / 2);
    target.style.width = "20px";
    await expect.poll(() => getComputedStyle(label).fontSize).toBe("9px");
    target.style.width = "300px";
    await expect.poll(() => getComputedStyle(label).fontSize).toBe("16px");
  } finally {
    target.remove();
  }
});
