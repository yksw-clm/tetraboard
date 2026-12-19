import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import StoneBadge from "./StoneBadge.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 席の印が参照する色を使う。
import "@tetraboard/ui/tokens.css";

test("石の数と読み上げ名を表示し、白い石だけ濃い字にする", async () => {
  const screen = await render(StoneBadge, { color: "black", count: 11 });
  const badge = () => screen.container.querySelector<HTMLElement>('[role="img"]')!;
  await expect.element(screen.getByRole("img", { name: "黒 11 石" })).toHaveTextContent("11");
  expect(getComputedStyle(badge()).color).toBe("rgb(255, 255, 255)");
  await screen.rerender({ color: "white", count: 0 });
  await expect.element(screen.getByRole("img", { name: "白 0 石" })).toHaveTextContent("0");
  const reference = document.createElement("span");
  reference.style.color = "var(--c-text)";
  badge().append(reference);
  expect(getComputedStyle(badge()).color).toBe(getComputedStyle(reference).color);
  expect(getComputedStyle(badge()).color).not.toBe("rgb(255, 255, 255)");
  reference.remove();
  await screen.rerender({ count: undefined });
  await expect.element(screen.getByRole("img", { name: "白", exact: true })).toBeEmptyDOMElement();
});
