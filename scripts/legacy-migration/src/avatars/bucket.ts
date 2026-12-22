import { join } from "node:path";
import process from "node:process";
import { runCf } from "../d1.ts";
import type { CfRun } from "../d1.ts";
import { violation } from "../errors.ts";
import { object } from "../jsonl.ts";
import { repository } from "../paths.ts";

export type BucketTarget = { local: boolean; name: string };

export function checkBucketTarget(synthetic: boolean, target: BucketTarget) {
  if (!target.local && synthetic !== (target.name === "tetraboard-staging-images"))
    violation("R2", 1, "作り物は staging のバケットにだけ、実データは staging 以外に置く");
}

export function connectBucket(
  target: BucketTarget,
  call: CfRun = (args) => {
    const writeToken = !target.local && args[2] === "put" && process.env.AVATAR_R2_WRITE_TOKEN;
    return runCf(
      args,
      "R2",
      args[2] === "get" ? "latin1" : "utf8",
      writeToken ? { ...process.env, CLOUDFLARE_API_TOKEN: writeToken } : undefined,
    );
  },
) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/u.test(target.name))
    violation("--bucket", 1, "バケット名を指定する");
  const flags = ["--bucket-name", target.name, "--quiet"];
  if (target.local)
    flags.push("--local", "--persist-to", join(repository, "apps/web/.cloudflare/state"));

  function command(action: string, ...args: string[]) {
    return call(["r2", "objects", action, ...args, ...flags]);
  }

  return {
    target,
    list(): Map<string, number> {
      const objects = new Map<string, number>();
      let after: string | undefined;
      for (;;) {
        let page: unknown;
        try {
          page = JSON.parse(
            command(
              "list",
              "--prefix",
              "avatars/",
              "--per-page",
              "500",
              ...(after ? ["--start-after", after] : []),
            ),
          );
        } catch {
          violation("R2", 1, "オブジェクト一覧を読めること");
        }
        if (!Array.isArray(page)) violation("R2", 1, "オブジェクト一覧の形");
        if (!page.length) return objects;
        for (const row of page) {
          if (
            !object(row) ||
            typeof row.key !== "string" ||
            !row.key.startsWith("avatars/") ||
            typeof row.size !== "number" ||
            !Number.isSafeInteger(row.size) ||
            row.size < 0 ||
            objects.has(row.key)
          )
            violation("R2", 1, "一覧には一意のキーと長さが必要");
          objects.set(row.key, row.size);
          after = row.key;
        }
      }
    },
    get(key: string) {
      return Uint8Array.from(command("get", key), (character) => character.charCodeAt(0));
    },
    put(key: string, file: string, contentType: string) {
      command("put", key, "--file", file, "--content-type", contentType);
    },
    delete(key: string) {
      command("delete", key, "--force");
    },
  };
}

export type Bucket = ReturnType<typeof connectBucket>;
