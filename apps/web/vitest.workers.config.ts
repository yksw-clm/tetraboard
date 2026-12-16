import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineProject } from "vitest/config";

const migrations = await readD1Migrations(fileURLToPath(new URL("./migrations", import.meta.url)));

export default defineProject({
  plugins: [cloudflareTest({ config: true })],
  test: {
    name: "workers",
    include: ["src/lib/server/**/*.test.ts"],
    setupFiles: ["./test/workers-setup.ts"],
    provide: { migrations },
  },
});
