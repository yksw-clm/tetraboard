import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// Svelte はサーバーで描くとき、load と error の聞き手をインラインの属性（on…=）にする。
// インラインの属性は CSP（script-src-attr）に止められるので、{@attach} で付ける（ADR 0094）。
const roots = ["src", "../../packages/ui/src"].map(
  (root) => new URL(`../${root}`, import.meta.url),
);

function svelteFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return svelteFiles(path);
    return entry.name.endsWith(".svelte") ? [path] : [];
  });
}

test("画面の部品に load と error のインラインの聞き手を書かない", () => {
  const found = roots
    .flatMap((root) => svelteFiles(root.pathname))
    .filter((file) => /\son(load|error)\s*=/i.test(readFileSync(file, "utf8")));
  expect(found).toEqual([]);
});
