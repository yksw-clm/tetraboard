import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [cloudflareTest({ miniflare: { compatibilityDate: "2026-12-01" } })],
  test: {
    css: { include: /tokens\.css/ },
    include: ["test/**/*.test.ts"],
    expect: { requireAssertions: true },
  },
});
