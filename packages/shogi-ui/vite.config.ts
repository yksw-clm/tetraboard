import { svelte } from "@sveltejs/vite-plugin-svelte";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
export default defineConfig({
  plugins: [svelte()],
  test: {
    browser: {
      enabled: true,
      provider: playwright(),
      instances: [
        { browser: "chromium", headless: true },
        // Safari だけで崩れる描画があるので、WebKit でも確かめる（TB-19）。
        { browser: "webkit", headless: true },
      ],
    },
  },
});
