import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { defineBrowserCommand, playwright } from "@vitest/browser-playwright";
import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { browserContextOptions, browserInstances } from "../../vitest.browser.ts";

// 起動方法にかかわらず、両 Worker が同じ dev registry を使う（ADR 0005）。
process.env.CLOUDFLARE_DEV_REGISTRY_PATH ??= fileURLToPath(
  new URL("../../.cloudflare/dev-registry", import.meta.url),
);

export default defineConfig({
  plugins: [
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      adapter: adapter(),
    }),
  ],
  // ブラウザと同じ origin から realtime の WebSocket につなぐ（ADR 0007）。
  server: { proxy: { "/ws": { target: "http://localhost:5174", ws: true } } },
  worker: { format: "es" },
  test: {
    expect: { requireAssertions: true },
    projects: [
      "./vitest.workers.config.ts",
      {
        extends: "./vite.config.ts",
        test: {
          name: "client",
          browser: {
            enabled: true,
            provider: playwright({ contextOptions: { ...browserContextOptions, hasTouch: true } }),
            commands: {
              tapButton: defineBrowserCommand(({ iframe }, name: string) =>
                iframe.getByRole("button", { name, exact: true }).tap(),
              ),
            },
            instances: browserInstances(),
          },
          include: ["src/**/*.svelte.{test,spec}.{js,ts}"],
          exclude: ["src/lib/server/**"],
          setupFiles: ["./test/browser-setup.ts"],
        },
      },

      {
        extends: "./vite.config.ts",
        test: {
          name: "server",
          environment: "node",
          include: ["src/**/*.{test,spec}.{js,ts}"],
          exclude: ["src/**/*.svelte.{test,spec}.{js,ts}", "src/lib/server/**"],
        },
      },
    ],
  },
});
