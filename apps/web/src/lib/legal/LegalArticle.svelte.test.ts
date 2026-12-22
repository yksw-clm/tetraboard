import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import LegalArticle from "./LegalArticle.svelte";
import { terms } from "./documents.ts";

test("施行日、番号付きの節、改定の履歴を表示する", async () => {
  const screen = await render(LegalArticle, { document: terms });
  await expect.element(screen.getByText("施行日: 2026年12月21日")).toBeVisible();
  await expect
    .element(screen.getByRole("heading", { name: "1. 利用条件", level: 2 }))
    .toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "改定の履歴", level: 2 })).toBeVisible();
  await expect
    .element(screen.getByRole("listitem"))
    .toHaveTextContent(`2026年12月21日 ${terms.revisions[0]?.summary}`);
});
