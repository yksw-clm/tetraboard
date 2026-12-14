import { page } from "vitest/browser";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import Page from "./+page.svelte";

describe("トップページ", () => {
  it("サービス名を見出しに出す", async () => {
    render(Page);

    await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent("TetraBoard");
  });
});
