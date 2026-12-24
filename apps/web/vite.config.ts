import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import type { Page, Route } from "playwright";
import { createServer } from "vite";
import { defineBrowserCommand, playwright } from "@vitest/browser-playwright";
import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { browserContextOptions, browserInstances } from "../../vitest.browser.ts";
import { serverCpuGuard } from "./src/vite/server-cpu-guard.ts";
import { clientErrorsScript } from "./src/vite/client-errors-script.ts";

// 起動方法にかかわらず、両 Worker が同じ dev registry を使う（ADR 0005）。
process.env.CLOUDFLARE_DEV_REGISTRY_PATH ??= fileURLToPath(
  new URL("../../.cloudflare/dev-registry", import.meta.url),
);

const requestFailures = new WeakMap<
  Page,
  Map<string, { count: number; handler: (route: Route) => Promise<void> }>
>();

export default defineConfig({
  plugins: [
    serverCpuGuard(),
    clientErrorsScript(),
    sveltekit({
      compilerOptions: {
        // 別の worktree でも、共有パッケージの CSS と JS のハッシュを揃える（ADR 0205）。
        rootDir: fileURLToPath(new URL("../../", import.meta.url)),
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      adapter: adapter(),
      serviceWorker: { register: false },
      csp: {
        mode: "auto",
        directives: {
          "default-src": ["self"],
          "script-src": ["self"],
          "style-src": ["self", "unsafe-inline"],
          "img-src": ["self", "data:"],
          "font-src": ["self"],
          "media-src": ["self"],
          "worker-src": ["self"],
          "manifest-src": ["self"],
          "connect-src": ["self"],
          "object-src": ["none"],
          "base-uri": ["self"],
          "frame-src": ["none"],
          "frame-ancestors": ["none"],
        },
      },
    }),
  ],
  server: {
    // SSR が出す共有画像を、ブラウザが画面の JS より先に読めるようにする（ADR 0218）。
    fs: { allow: [fileURLToPath(new URL("../../packages", import.meta.url))] },
    // ブラウザと同じ origin から realtime の WebSocket につなぐ（ADR 0007）。
    proxy: { "/ws": { target: "http://localhost:5174", ws: true } },
  },
  worker: { format: "es" },
  build: { sourcemap: process.env.TB_SOURCEMAP === "1" ? "hidden" : false },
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
              failRequests: defineBrowserCommand(async ({ page }, glob: string, times: number) => {
                const failures = requestFailures.get(page) ?? new Map();
                requestFailures.set(page, failures);
                if (failures.has(glob)) throw new Error(`Already routing ${glob}`);
                const entry = {
                  count: 0,
                  handler: (route: Route) =>
                    ++entry.count <= times ? route.abort() : route.continue(),
                };
                failures.set(glob, entry);
                await page.route(glob, entry.handler);
              }),
              requestCount: defineBrowserCommand(({ page }, glob: string) => {
                return requestFailures.get(page)?.get(glob)?.count ?? 0;
              }),
              stopFailing: defineBrowserCommand(async ({ page }, glob: string) => {
                const failures = requestFailures.get(page);
                const entry = failures?.get(glob);
                if (!entry) return;
                await page.unroute(glob, entry.handler);
                failures?.delete(glob);
              }),
              checkPageCsp: defineBrowserCommand(async ({ context }) => {
                // Vitest が import をテスト用に書き換えるので、画面は別の Vite で開く。
                const server = await createServer({
                  cacheDir: "node_modules/.vite-csp",
                  server: { host: "127.0.0.1", port: 0 },
                });
                try {
                  await server.listen();
                  const page = await context.newPage();
                  try {
                    const errors: string[] = [];
                    page.on("console", (message) => {
                      if (message.type() === "error") errors.push(message.text());
                    });
                    page.on("pageerror", (error) => errors.push(error.message));
                    await page.addInitScript(() => {
                      document.addEventListener("securitypolicyviolation", (event) => {
                        console.error(`CSP: ${event.effectiveDirective}`);
                      });
                    });
                    const origin = server.resolvedUrls!.local[0];
                    const response = await page.goto(`${origin}games/gomoku/practice`, {
                      timeout: 20000,
                    });
                    await page.getByRole("group", { name: "盤", exact: true }).waitFor({
                      state: "attached",
                      timeout: 20000,
                    });
                    return {
                      status: response?.status(),
                      policy: await response?.headerValue("content-security-policy"),
                      clientErrorsInstalled: await page.evaluate(
                        () => !!window["__tbClientErrors"],
                      ),
                      errors,
                    };
                  } finally {
                    await page.close();
                  }
                } finally {
                  await server.close();
                }
              }),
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
          exclude: ["src/**/*.svelte.{test,spec}.{js,ts}", "src/lib/server/!(client-errors)/**"],
        },
      },
    ],
  },
});
