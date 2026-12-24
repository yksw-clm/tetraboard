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

test("折り返しを許すと、下限でも入らないときだけ 2 行になる", async () => {
  const text = "とても長いルームの名前をここに入れてみる";
  const { container } = await render(FitText, { text, base: 17, minimum: 11, wrap: true });
  const label = container.querySelector("span span")!;
  const range = document.createRange();
  range.selectNodeContents(label);
  container.style.width = "140px";
  await expect.poll(() => getComputedStyle(label).fontSize).toBe("11px");
  expect(range.getClientRects()).toHaveLength(2);
  expect(range.getBoundingClientRect().width).toBeLessThanOrEqual(140);
  expect(label.textContent).toBe(text);
  container.style.width = "500px";
  await expect.poll(() => getComputedStyle(label).fontSize).toBe("17px");
  expect(range.getClientRects()).toHaveLength(1);
});

test("箱が文字の幅に合わせて縮む並び（席の札の名前）でも、外の幅が戻れば元の大きさに戻す", async () => {
  const { container } = await render(FitText, { text: "ながいなまえの将棋王", base: 16 });
  container.style.display = "flex";
  container.style.width = "300px";
  const box = container.querySelector<HTMLElement>(".box")!;
  const label = box.querySelector("span")!;
  // PlayerCard と WaitingPanel は箱を flex: 0 1 auto にして、名前のすぐ後ろに印を並べる。
  box.style.flex = "0 1 auto";
  await expect.poll(() => getComputedStyle(label).fontSize).toBe("16px");
  container.style.width = "100px";
  await expect.poll(() => Number.parseFloat(getComputedStyle(label).fontSize)).toBeLessThan(16);
  container.style.width = "300px";
  await expect.poll(() => getComputedStyle(label).fontSize).toBe("16px");
});
