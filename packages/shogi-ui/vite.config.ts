import { svelte } from "@sveltejs/vite-plugin-svelte";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { browserContextOptions, browserInstances } from "../../vitest.browser.ts";
export default defineConfig({
  plugins: [svelte()],
  test: {
    projects: [
      {
        test: { name: "unit", include: ["src/**/*.test.ts"], exclude: ["src/**/*.svelte.test.ts"] },
      },
      {
        extends: true,
        test: {
          name: "browser",
          include: ["src/**/*.svelte.test.ts"],
          browser: {
            enabled: true,
            provider: playwright({ contextOptions: browserContextOptions }),
            instances: browserInstances(),
          },
        },
      },
    ],
  },
});
