import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { configDefaults, defineConfig } from "vitest/config";

// 起動方法にかかわらず、両 Worker が同じ dev registry を使う（ADR 0005）。
process.env.CLOUDFLARE_DEV_REGISTRY_PATH ??= fileURLToPath(
  new URL("../../.cloudflare/dev-registry", import.meta.url),
);

const migrations = await readD1Migrations(
  fileURLToPath(new URL("../web/migrations", import.meta.url)),
);

export default defineConfig({
  plugins: [
    cloudflare({
      persistState: { path: fileURLToPath(new URL("../web/.cloudflare/state", import.meta.url)) },
    }),
    cloudflareTest({ config: true }),
  ],
  // OpenSkill の CommonJS 依存を開発時とテスト時も先にまとめる。
  environments: {
    ssr: { optimizeDeps: { include: ["@tetraboard/rating > openskill"] } },
  },
  server: { port: 5174 },
  test: {
    deps: { optimizer: { ssr: { enabled: true } } },
    exclude: [...configDefaults.exclude, "test/cloudflare.config.test.ts"],
    setupFiles: ["./test/workers-setup.ts"],
    provide: { migrations },
    expect: { requireAssertions: true },
  },
});
