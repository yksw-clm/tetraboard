import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { privacy, terms } from "./documents.ts";
import { legalLinks } from "./links.ts";

test.each([terms, privacy])("$title の施行日と最新の改定日が一致する", (document) => {
  expect(document.revisions[0]?.date).toBe(document.effectiveOn);
  expect(document.effectiveOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  for (const revision of document.revisions) {
    expect(revision.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  }
});

test.each(legalLinks)("フッターのリンク先 $href にページがある", ({ href }) => {
  const page = new URL(`../../routes/(app)${href}/+page.svelte`, import.meta.url);
  expect(existsSync(page)).toBe(true);
});
