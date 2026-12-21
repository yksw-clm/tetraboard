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

// 画面の部品のテストは、動きを減らす設定（prefers-reduced-motion: reduce）で走らせる（ADR 0065）。
// 動きの時間が 0 になり、開閉や下線の位置を待たずに確かめられる。CI の Linux の WebKit は
// 描画のフレームが進まず、動きが始まらないままになるためでもある。動きそのものを確かめるテストは、
// 時間のトークンを自分で上書きし、Chromium だけで走らせる。
export const browserContextOptions = { reducedMotion: "reduce" as const };
