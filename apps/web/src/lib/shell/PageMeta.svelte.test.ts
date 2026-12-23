import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import PageMeta from "./PageMeta.svelte";

vi.mock("$app/state", () => ({
  page: { url: new URL("https://tetraboard.net/games/shogi?from=old") },
}));

test("canonical を og:url と同じ URL で出す", async () => {
  await render(PageMeta, { title: "将棋" });
  const canonical = document.head.querySelector("link[rel=canonical]");
  const ogUrl = document.head.querySelector('meta[property="og:url"]');
  expect(canonical?.getAttribute("href")).toBe("https://tetraboard.net/games/shogi");
  expect(canonical?.getAttribute("href")).toBe(ogUrl?.getAttribute("content"));
});

test("noindex のページに canonical を出さない", async () => {
  await render(PageMeta, { title: "設定", noindex: true });
  expect(document.head.querySelector("link[rel=canonical]")).toBeNull();
  expect(document.head.querySelector("meta[name=robots]")?.getAttribute("content")).toBe("noindex");
});

test("JSON-LD 内の < をエスケープする", async () => {
  const input = '</script><script>alert(1)</script><!--&"\u2028';
  const jsonLd = { headline: input, text: input, author: { name: input } };
  await render(PageMeta, { title: "テスト", jsonLd });
  const script = document.head.querySelector('script[type="application/ld+json"]');
  expect(document.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(1);
  expect(script?.textContent).toContain("\\u003c/script>");
  expect(JSON.parse(script!.textContent!)).toEqual(jsonLd);
});

test("noindex, follow の指定を robots メタに出す", async () => {
  await render(PageMeta, { title: "掲示板", robots: "noindex, follow" });
  expect(document.head.querySelector("link[rel=canonical]")).toBeNull();
  expect(document.head.querySelector("meta[name=robots]")?.getAttribute("content")).toBe(
    "noindex, follow",
  );
});
