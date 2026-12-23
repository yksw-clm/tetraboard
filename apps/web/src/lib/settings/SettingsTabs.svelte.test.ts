import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import SettingsTabs from "./SettingsTabs.svelte";

const page = vi.hoisted(() => ({
  url: new URL("https://tetraboard.net/settings/appearance?from=old"),
}));
vi.mock("$app/state", () => ({ page }));

test.each(["sound", "appearance", "account", "notifications"])(
  "%s を現在のタブとして示す",
  async (selected) => {
    page.url.pathname = `/settings/${selected}`;
    const screen = await render(SettingsTabs);
    const nav = screen.getByRole("navigation", { name: "設定の種類" });
    for (const [path, name] of [
      ["sound", "音"],
      ["appearance", "外観"],
      ["account", "アカウント"],
      ["notifications", "通知"],
    ]) {
      const link = nav.getByRole("link", { name, exact: true });
      await expect.element(link).toHaveAttribute("href", `/settings/${path}`);
      await expect.element(link).toHaveAttribute("data-sveltekit-replacestate");
      expect(link.element().getAttribute("aria-current")).toBe(path === selected ? "page" : null);
    }
  },
);
