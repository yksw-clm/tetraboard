import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineBrowserCommand, playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { browserContextOptions, browserInstances } from "../../vitest.browser.ts";
export default defineConfig({
  plugins: [svelte()],
  test: {
    browser: {
      enabled: true,
      provider: playwright({ contextOptions: browserContextOptions }),
      instances: browserInstances(),
      commands: {
        setReducedMotion: defineBrowserCommand(
          ({ page }, reducedMotion: "reduce" | "no-preference") =>
            page.emulateMedia({ reducedMotion }),
        ),
      },
    },
  },
});
