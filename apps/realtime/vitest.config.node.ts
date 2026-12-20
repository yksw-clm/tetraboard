import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/cloudflare.config.test.ts", "test/games.test.ts"],
  },
});
