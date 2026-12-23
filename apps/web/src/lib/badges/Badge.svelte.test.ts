import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import Badge from "./Badge.svelte";

const loaded = (img: HTMLImageElement) =>
  new Promise<boolean>((resolve) => {
    if (img.complete) resolve(img.naturalWidth > 0);
    img.addEventListener("load", () => resolve(true), { once: true });
    img.addEventListener("error", () => resolve(false), { once: true });
  });

test("★3 の累計の数はプレートに重ね、4 桁でもプレートの幅に収まる", async () => {
  const screen = await render(Badge, {
    gameId: "four-shogi",
    kind: "games",
    tier: 3,
    count: 1500,
    size: 56,
  });
  const img = screen.container.querySelector("img")!;
  expect(img.getAttribute("src")).toBe("/badges/v1/four-shogi/games-star-3.webp");
  expect(img.getAttribute("loading")).toBe("lazy");
  expect(await loaded(img)).toBe(true);
  const plate = screen.container.querySelector<HTMLElement>(".plate")!;
  expect(plate.textContent).toBe("1500");
  expect(plate.scrollWidth).toBeLessThanOrEqual(56 * 0.52 + 1);
});

test("40px の絵には累計の数を重ねない", async () => {
  const screen = await render(Badge, {
    gameId: "four-shogi",
    kind: "games",
    tier: 3,
    count: 1500,
    size: 40,
  });
  expect(screen.container.querySelector(".plate")).toBeNull();
});

test("未獲得は★1 の絵を使う", async () => {
  const screen = await render(Badge, { gameId: "shogi", kind: "wins", tier: 0, size: 56 });
  expect(screen.container.querySelector("img")!.getAttribute("src")).toBe(
    "/badges/v1/shogi/wins-star-1.webp",
  );
});

test("絵が読めなかったときは、種類の名前と★の数を文字で出す", async () => {
  const screen = await render(Badge, { gameId: "four-shogi", kind: "wins", tier: 2, size: 56 });
  const img = screen.container.querySelector("img")!;
  img.dispatchEvent(new Event("error"));
  await expect.element(screen.getByText("優勝数")).toBeInTheDocument();
  await expect.element(screen.getByText("★2")).toBeInTheDocument();
});
