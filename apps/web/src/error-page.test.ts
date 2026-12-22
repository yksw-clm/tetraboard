import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

// error.html はほかのファイルが読めないときにも出るので、1 枚で完結させる。
const page = readFileSync(new URL("error.html", import.meta.url), "utf8");
const tokens = readFileSync(
  new URL("../../../packages/ui/src/tokens.css", import.meta.url),
  "utf8",
);

test("500 のページは外のファイルとスクリプトを読まない", () => {
  expect(page).not.toMatch(/<script|<link|<img|@import|@font-face/i);
  const references = [...page.matchAll(/(?:src|href)="([^"]*)"|url\(([^)]*)\)/g)].map(
    ([, attribute, url]) => attribute ?? url,
  );
  expect(
    references.filter((value) => !["", "/"].includes(value) && !value.startsWith("#")),
  ).toEqual([]);
});

test("500 のページはエラーの番号や中身を出さず、ロゴの色はサイトと同じ", () => {
  expect(page).not.toContain("%sveltekit.");
  for (const name of ["tetra", "board"]) {
    const color = new RegExp(`--c-logo-${name}: (#[0-9a-f]{6});`, "i").exec(tokens)?.[1];
    expect(page).toContain(`fill="${color}"`);
  }
});
