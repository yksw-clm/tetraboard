import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";

export function fingerprint(dir: string) {
  const paths = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .toSorted();
  if (paths.length === 0) throw new Error(`ビルド出力にファイルがありません (${dir})`);
  const hash = createHash("sha256");
  for (const path of paths) {
    const contentHash = createHash("sha256")
      .update(readFileSync(join(dir, path)))
      .digest("hex");
    hash.update(`${path}\0${contentHash}\n`);
  }
  return hash.digest("hex");
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function activeVersionId(deploymentsJson: string) {
  const deployments = record(parseJson(deploymentsJson))?.deployments;
  if (!Array.isArray(deployments)) return undefined;
  // Cloudflare API: "The first deployment in the list is the latest deployment actively serving traffic."
  const [first, ...others] = deployments;
  const active = record(first);
  if (!active || typeof active.created_on !== "string") return undefined;
  const activeTime = Date.parse(active.created_on);
  if (!Number.isFinite(activeTime)) return undefined;
  for (const entry of others) {
    const createdOn = record(entry)?.created_on;
    if (typeof createdOn !== "string") return undefined;
    const time = Date.parse(createdOn);
    if (!Number.isFinite(time) || time > activeTime) return undefined;
  }
  const versions = active.versions;
  if (!Array.isArray(versions) || versions.length !== 1) return undefined;
  const version = record(versions[0]);
  if (version?.percentage !== 100 || typeof version.version_id !== "string") return undefined;
  return version.version_id || undefined;
}

export function decide({
  force,
  fingerprint: currentFingerprint,
  deploymentsJson,
  versionJson,
}: {
  force: boolean;
  fingerprint: string;
  deploymentsJson: string;
  versionJson: string;
}): { deploy: boolean; reason: string } {
  if (force) return { deploy: true, reason: "手動で必ず上げる指定なので上げます" };
  if (!activeVersionId(deploymentsJson)) {
    return { deploy: true, reason: "稼働中の 100% の版を確認できないので上げます" };
  }
  const version = record(parseJson(versionJson));
  const message = record(version?.annotations)?.["workers/message"];
  if (typeof message !== "string" || !message.startsWith("realtime-fingerprint:")) {
    return { deploy: true, reason: "稼働中の版の指紋が読めないので上げます" };
  }
  if (message !== `realtime-fingerprint:${currentFingerprint}`) {
    return { deploy: true, reason: "稼働中の版と指紋が違うので上げます" };
  }
  return {
    deploy: false,
    reason: `今の版と同じ中身なので上げません（指紋 ${currentFingerprint.slice(0, 8)}）`,
  };
}

if (import.meta.main) {
  const [command, ...args] = Bun.argv.slice(2);
  if (command === "fingerprint" && args.length === 1 && args[0]) {
    console.log(fingerprint(args[0]));
  } else if (command === "active-version" && args.length === 1 && args[0]) {
    console.log(activeVersionId(await Bun.file(args[0]).text()) ?? "");
  } else if (command === "decide") {
    const { values } = parseArgs({
      args,
      options: {
        force: { type: "string" },
        fingerprint: { type: "string" },
        deployments: { type: "string" },
        version: { type: "string" },
      },
    });
    if (
      (values.force !== "true" && values.force !== "false") ||
      !values.fingerprint ||
      !/^[a-f0-9]{64}$/.test(values.fingerprint) ||
      !values.deployments ||
      !values.version
    ) {
      throw new Error(
        "decide --force <true|false> --fingerprint <hex> --deployments <file> --version <file>",
      );
    }
    const result = decide({
      force: values.force === "true",
      fingerprint: values.fingerprint,
      deploymentsJson: await Bun.file(values.deployments).text(),
      versionJson: await Bun.file(values.version).text(),
    });
    console.log(`deploy=${result.deploy}\nreason=${result.reason}`);
  } else {
    throw new Error(
      "使い方: realtime-deploy.ts fingerprint <dir> | active-version <file> | decide …",
    );
  }
}
