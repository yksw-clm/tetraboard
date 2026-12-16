import { cloudflare } from "@cloudflare/vite-plugin";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [cloudflare(), cloudflareTest({ config: true })],
  server: { port: 5174 },
  test: { expect: { requireAssertions: true } },
});
