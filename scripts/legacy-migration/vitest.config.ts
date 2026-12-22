import { defineConfig } from "vitest/config";

export default defineConfig({
  // apps/web の決まりのコードを読み込む。apps/web の tsconfig は `svelte-kit sync` が作る
  // ファイルを継ぐので、それを待たずに済むよう、この道具の tsconfig だけを使う。
  tsconfig: "./tsconfig.json",
});
