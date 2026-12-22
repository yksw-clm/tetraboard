import { createHash } from "node:crypto";
import process from "node:process";
import type { D1 } from "./d1.ts";
import { violation } from "./errors.ts";
import { invalid } from "./jsonl.ts";
import type { Location } from "./jsonl.ts";

export function checkSubject(synthetic: boolean, subject: string, input: Location): void {
  if (subject.startsWith("synthetic-") !== synthetic)
    invalid(input, "本人 ID の synthetic- と manifest の synthetic が一致すること");
}
export const remoteWriteNames = {
  synthetic: ["tetraboard-staging-apac"],
  real: ["tetraboard-prod"],
} as const satisfies Record<string, readonly string[]>;

export function databaseFingerprint(id: string): string {
  return createHash("sha256").update(id.trim().toLowerCase()).digest("hex");
}

type WriteSource = {
  synthetic: boolean;
  sourceD1Fingerprint?: string;
};

export function checkWriteTarget(
  source: WriteSource,
  { remoteName, remoteId }: Pick<D1, "remoteName" | "remoteId">,
  legacyId = process.env.LEGACY_D1_DATABASE_ID,
): void {
  if (remoteName === undefined) return;
  const allowed: readonly string[] = remoteWriteNames[source.synthetic ? "synthetic" : "real"];
  if (!allowed.includes(remoteName))
    violation("D1", 1, `リモートへの書き込み先は ${allowed.join("、")} に限る`);
  if (!remoteId?.trim()) violation("D1", 1, "書き込み先の D1 の ID が必要");

  const target = databaseFingerprint(remoteId);
  if (
    target === source.sourceD1Fingerprint ||
    (legacyId && target === databaseFingerprint(legacyId))
  )
    violation("D1", 1, "旧版の読み取り元の D1 には書き込めない");
  if (!source.synthetic && !source.sourceD1Fingerprint)
    violation("manifest.json", 1, "実データのリモート書き込みには読み取り元の D1 の指紋が必要");
}
export function checkCleanup(synthetic: boolean): void {
  if (!synthetic) violation("manifest.json", 1, "後片付けは作り物に限る");
}
