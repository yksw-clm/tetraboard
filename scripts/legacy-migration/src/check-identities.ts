import type { D1 } from "./d1.ts";
import { json, manifest, readRows } from "./jsonl.ts";
import { identity, providers } from "./legacy.ts";
import { publishFile, stagePath } from "./paths.ts";

export function checkIdentities(work: string, force: boolean, d1: D1): string[] {
  const directory = stagePath(work, "export");
  manifest(directory, 2);
  const exported = new Set(
    readRows(directory, "account.jsonl").map((input) => {
      const { provider, subject } = identity(input);
      return JSON.stringify([provider, subject]);
    }),
  );
  const report = {
    google: { total: 0, found: 0 },
    discord: { total: 0, found: 0 },
    x: { total: 0, found: 0 },
  };
  for (const { provider, subject } of d1.query<{ provider: keyof typeof report; subject: string }>(
    "SELECT provider, subject FROM account_identities",
    [],
  )) {
    report[provider].total++;
    if (exported.has(JSON.stringify([provider, subject]))) report[provider].found++;
  }
  publishFile(work, "reports", "check-identities.json", json(report), force);
  return providers.map((provider) => `${provider}: ${report[provider].found ? "あり" : "なし"}`);
}
