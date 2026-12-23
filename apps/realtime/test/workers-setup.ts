import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";
import { beforeEach, inject } from "vitest";

declare module "vitest" {
  interface ProvidedContext {
    migrations: Parameters<typeof applyD1Migrations>[1];
  }
}

await applyD1Migrations(env.DB, inject("migrations"));

// 同じファイルの別テストで対局者の ID を再利用する。
beforeEach(async () => {
  await env.DB.prepare("DELETE FROM playing_seats").run();
});
