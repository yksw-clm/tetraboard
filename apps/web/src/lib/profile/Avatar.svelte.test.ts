import Avatar, { onImageError } from "@tetraboard/ui/Avatar";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";

const fallback = "/avatars/v1/black-stone.webp";

test("画像が読めないときは用意した絵柄を使う", async () => {
  const screen = await render(Avatar, { image: "data:image/png;base64,AAAA", fallback });
  await expect
    .poll(() => screen.container.querySelector("img")?.getAttribute("src"))
    .toBe(fallback);
});

test("付ける前に読めなかった画像も、付けた時点で切り替える", async () => {
  // サーバーで描いた画像が、画面が動き出す前に 404 になった場合。
  const image = document.createElement("img");
  const loaded = new Promise((resolve) => image.addEventListener("error", resolve));
  image.src = "data:image/png;base64,AAAA";
  document.body.appendChild(image);
  await loaded;
  const failed = vi.fn<() => void>();
  const detach = onImageError(failed)(image);
  await expect.poll(() => failed.mock.calls.length).toBe(1);
  detach();
  image.remove();
});

test("人の Premium アバターにだけ読み上げ対象外の金色の枠を出す", async () => {
  const screen = await render(Avatar, { premium: true });
  const avatar = screen.container.querySelector(".avatar")!;
  for (const selector of [".ring", ".fx", ".spark"]) {
    expect(avatar.querySelector(selector)?.getAttribute("aria-hidden")).toBe("true");
  }
  // 可視の状態でも、reduced motion では光のアニメーションを作らない。
  avatar.querySelector(".ring-effects")!.setAttribute("data-ring-live", "");
  expect(avatar.getAnimations({ subtree: true })).toHaveLength(0);

  await screen.rerender({ kind: "cpu" });
  expect(avatar.querySelector(".ring")).toBeNull();
  await screen.rerender({ kind: "empty" });
  expect(avatar.querySelector(".ring")).toBeNull();
  await screen.rerender({ kind: "human", premium: false });
  expect(avatar.querySelector(".ring")).toBeNull();
});

test("「前回優勝」の飾りは人のアバターにだけ付け、読み上げで伝える", async () => {
  const screen = await render(Avatar, { champion: true });
  await expect.element(screen.getByRole("img", { name: "前回優勝" })).toBeVisible();
  const cpu = await render(Avatar, { champion: true, kind: "cpu" });
  expect(cpu.container.querySelector(".champion")).toBeNull();
});
