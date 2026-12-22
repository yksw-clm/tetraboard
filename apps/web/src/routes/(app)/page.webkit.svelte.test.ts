import { expect, test, vi } from "vitest";
import { commands, page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { testProfile } from "../../../test/profile.ts";
import Page from "./+page.svelte";

declare module "vitest/browser" {
  interface BrowserCommands {
    tapButton: (name: string) => Promise<void>;
  }
}

vi.mock("$app/state", () => ({ page: { url: new URL("/", location.origin) } }));
vi.mock("$app/navigation", () => ({
  invalidate: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

test("★をタップして並びが変わっても焦点の枠が出ず、カードの左右の高さがそろう", async () => {
  await page.viewport(390, 664);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 })),
  );
  try {
    const screen = await render(Page, {
      data: {
        account: { state: "guest", id: "guest", profile: testProfile("guest") },
        availableProviders: [],
        previous: null,
        rooms: [],
        favorites: [],
      },
    });
    const name = "四人五目並べをお気に入りにする";
    const button = screen.getByRole("button", { name, exact: true });
    const before = button.element().getBoundingClientRect();
    await commands.tapButton(name);
    const cards = screen.getByRole("list").getByRole("link").all();
    const after = button.element().getBoundingClientRect();
    expect(after.top).toBeLessThan(before.top);
    expect(after.right).toBeLessThan(before.right);
    const disc = button.element().firstElementChild!;
    expect(getComputedStyle(disc).outlineStyle).toBe("none");
    for (let i = 0; i < cards.length; i += 2) {
      const left = cards[i]!.element().getBoundingClientRect();
      const right = cards[i + 1]!.element().getBoundingClientRect();
      expect(left.left).toBeLessThan(right.left);
      expect(left.top).toBeCloseTo(right.top);
      expect(left.bottom).toBeCloseTo(right.bottom);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
