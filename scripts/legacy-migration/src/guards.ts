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

type Target = Pick<D1, "local" | "remoteName" | "remoteId">;

// 手元の印があり、リモートの名前も ID もないときだけ手元とみなす。どちらかが欠ければリモートとして確かめる。
export function isLocalD1({ local, remoteName, remoteId }: Target): boolean {
  return local === true && remoteName === undefined && remoteId === undefined;
}

export function checkWriteTarget(
  source: WriteSource,
  target: Target,
  legacyId = process.env.LEGACY_D1_DATABASE_ID,
): void {
  if (isLocalD1(target)) return;
  const { remoteName, remoteId } = target;
  if (remoteName === undefined) violation("D1", 1, "書き込み先の D1 の名前が必要");
  const allowed: readonly string[] = remoteWriteNames[source.synthetic ? "synthetic" : "real"];
  if (!allowed.includes(remoteName))
    violation("D1", 1, `リモートへの書き込み先は ${allowed.join("、")} に限る`);
  if (!remoteId?.trim()) violation("D1", 1, "書き込み先の D1 の ID が必要");

  const fingerprint = databaseFingerprint(remoteId);
  if (
    fingerprint === source.sourceD1Fingerprint ||
    (legacyId && fingerprint === databaseFingerprint(legacyId))
  )
    violation("D1", 1, "旧版の読み取り元の D1 には書き込めない");
  if (!source.synthetic && !source.sourceD1Fingerprint)
    violation(
      "manifest.json",
      1,
      "実データのリモート書き込みには読み取り元の D1 の指紋が必要。指紋のない書き出しは使えないので、export からやり直す",
    );
}
export function checkCleanup(synthetic: boolean): void {
  if (!synthetic) violation("manifest.json", 1, "後片付けは作り物に限る");
}
