import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// 起動方法にかかわらず、両 Worker が同じ dev registry を使う（ADR 0005）。
process.env.CLOUDFLARE_DEV_REGISTRY_PATH ??= fileURLToPath(
  new URL("../../.cloudflare/dev-registry", import.meta.url),
);

export default defineConfig({
  plugins: [cloudflare(), cloudflareTest({ config: true })],
  server: { port: 5174 },
  test: { expect: { requireAssertions: true } },
});
