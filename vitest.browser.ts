// 画面の部品のテストを走らせるブラウザ（ADR 0019）。
// ふだんは Chromium ですべてのテストを走らせる。TEST_BROWSER=webkit のときは、
// ファイル名に `.webkit` の印がついたテスト（例: `Piece.webkit.svelte.test.ts`）だけを WebKit で走らせる。
// ルートには vitest を入れていないので、型は読み込まず、各パッケージの設定で確かめる。

export const webkitTests = ["{src,test}/**/*.webkit.svelte.{test,spec}.{js,ts}"];

export function browserInstances() {
  return process.env.TEST_BROWSER === "webkit"
    ? [{ browser: "webkit" as const, headless: true, include: webkitTests }]
    : [{ browser: "chromium" as const, headless: true }];
}
