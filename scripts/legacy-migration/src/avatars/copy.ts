import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkImage, checkImageFormat } from "../../../../apps/web/src/lib/images/check.ts";
import { avatarKind } from "../../../../apps/web/src/lib/images/kinds.ts";
import { normalizeImageBytes } from "../../../../apps/web/src/lib/profile/image-bytes.ts";
import {
  avatarContentType,
  avatarKey,
  avatarMaxBytes,
} from "../../../../apps/web/src/lib/profile/avatars.ts";
import { violation } from "../errors.ts";
import type { Environment } from "../export.ts";
import { integer, invalid, json, readObject, readRows, stringField } from "../jsonl.ts";
import { publishFile, stagePath, workPath } from "../paths.ts";
import { checkBucketTarget } from "./bucket.ts";
import type { Bucket } from "./bucket.ts";
import { avatarManifest, candidates, legacyAvatarId, report } from "./input.ts";

type SourceResult = Uint8Array | "missing" | "unreadable";

export function legacyAvatarReader(env: Environment, fetcher = fetch) {
  const { LEGACY_CF_ACCOUNT_ID: account, LEGACY_R2_BUCKET: bucket, LEGACY_R2_TOKEN: token } = env;
  if (!account || !bucket || !token) violation("copy-avatars", 1, "旧版の R2 の環境変数をそろえる");
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/r2/buckets/${encodeURIComponent(bucket)}/objects/`;
  return async (key: string): Promise<SourceResult> => {
    if (!legacyAvatarId(key)) violation("copy-avatars", 1, "旧版の画像キーの形");
    try {
      const response = await fetcher(url + key, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 404) return "missing";
      if (!response.ok) return "unreadable";
      return new Uint8Array(await response.arrayBuffer());
    } catch {
      return "unreadable";
    }
  };
}

function localAvatarReader(directory: string) {
  const root = workPath(directory);
  const avatars = stagePath(root, "avatars");
  return (key: string): SourceResult => {
    const path = join(avatars, key.slice("avatars/".length));
    try {
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (!stat) return "missing";
      if (!stat.isFile()) return "unreadable";
      return readFileSync(path);
    } catch {
      return "unreadable";
    }
  };
}

export async function sha256(bytes: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function validate(input: SourceResult) {
  if (typeof input === "string") return input;
  if (!input.length) return "missing";
  const text = (offset: number) => String.fromCharCode(...input.subarray(offset, offset + 4));
  if (text(0) !== "RIFF" || text(8) !== "WEBP") return "wrong_format";
  // 旧版で受け付けなかったアニメーションは、正規化で印が消える前に除く。
  if (text(12) === "VP8X" && ((input[20] ?? 0) & 0x02) !== 0) return "unreadable";
  const bytes = normalizeImageBytes(input);
  if (!bytes) return "unreadable";
  const checked = checkImage(bytes, { size: avatarKind.size, formats: ["webp"] });
  if (!checked) return checkImageFormat(bytes) ? "wrong_size" : "unreadable";
  if (bytes.length > avatarMaxBytes) return "too_large";
  return { bytes, format: checked.format };
}

export type CopiedAvatar = {
  id: string;
  account_id: string;
  format: "webp" | "png";
  key: string;
  sha256: string;
  size: number;
};

export function copiedAvatars(work: string) {
  const meta = avatarManifest(work, "copy-avatars");
  const destination = readObject(meta.source, "manifest.json");
  if (typeof destination.bucket !== "string" || typeof destination.local !== "boolean")
    violation("manifest.json", 1, "コピー先のバケットと接続先が必要");
  const target = { name: destination.bucket, local: destination.local };
  const ids = new Set<string>();
  const accounts = new Set<string>();
  const rows = readRows(meta.source, "copied.jsonl").map((input): CopiedAvatar => {
    const id = stringField(input, "id");
    const account_id = stringField(input, "account_id");
    const format = input.row.format;
    const key = stringField(input, "key");
    const hash = stringField(input, "sha256");
    const size = integer(input.row.size, input, "size");
    if (
      (format !== "webp" && format !== "png") ||
      key !== avatarKey(id, format) ||
      legacyAvatarId(avatarKey(id, "webp")) !== id ||
      ids.has(id) ||
      accounts.has(account_id) ||
      !/^[0-9a-f]{64}$/u.test(hash) ||
      size <= 0 ||
      size > avatarMaxBytes
    )
      invalid(input, "コピーした画像の ID・キー・ハッシュ・長さが有効で一意");
    ids.add(id);
    accounts.add(account_id);
    return { id, account_id, format, key, sha256: hash, size };
  });
  return { ...meta, target, rows };
}

export function checkCopiedTarget(copied: ReturnType<typeof copiedAvatars>, bucket: Bucket) {
  if (copied.target.name !== bucket.target.name || copied.target.local !== bucket.target.local)
    violation("--bucket", 1, "コピーしたバケットと接続先を指定する");
}

export async function copyAvatars(
  work: string,
  bucket: Bucket,
  env: Environment,
  fromDir?: string,
  fetcher = fetch,
) {
  const meta = avatarManifest(work, "convert-avatars");
  checkBucketTarget(meta.synthetic, bucket.target, env.LEGACY_R2_BUCKET);
  if (!meta.synthetic && !bucket.target.local && !env.AVATAR_R2_WRITE_TOKEN)
    violation("copy-avatars", 1, "実データのリモートへのコピーには AVATAR_R2_WRITE_TOKEN を渡す");
  if (meta.synthetic !== (fromDir !== undefined))
    violation("--from-dir", 1, "作り物だけに --from-dir を指定する");
  const read =
    fromDir === undefined ? legacyAvatarReader(env, fetcher) : localAvatarReader(fromDir);
  const source = candidates(meta.source);
  const directory = stagePath(work, "copy-avatars");
  const metadata = {
    format: 1,
    exportedAt: meta.exportedAt,
    synthetic: meta.synthetic,
    sourceD1Fingerprint: meta.sourceD1Fingerprint,
    bucket: bucket.target.name,
    local: bucket.target.local,
  };
  if (lstatSync(join(directory, "manifest.json"), { throwIfNoEntry: false })) {
    const existing = readObject(directory, "manifest.json");
    if (Object.entries(metadata).some(([field, value]) => existing[field] !== value))
      violation("copy-avatars", 1, "前回と同じ書き出しとコピー先が必要");
  } else {
    publishFile(work, "copy-avatars", "manifest.json", json(metadata), false);
  }
  const previous = lstatSync(join(directory, "copied.jsonl"), { throwIfNoEntry: false })
    ? copiedAvatars(work).rows
    : [];
  const previousIds = new Set(previous.map(({ id }) => id));
  const reports = stagePath(work, "reports");
  const loaded =
    lstatSync(reports, { throwIfNoEntry: false }) &&
    readdirSync(reports).some((file) => file.startsWith("baseline-avatars-"));
  const existing = bucket.list();
  const counts = { missing: 0, wrong_format: 0, wrong_size: 0, too_large: 0, unreadable: 0 };
  const rows: CopiedAvatar[] = [];
  const temporary = mkdtempSync(join(work, ".avatar-"));
  try {
    for (const { id, account_id, legacy_key } of source) {
      const result = validate(await read(legacy_key));
      if (typeof result === "string") {
        counts[result]++;
        continue;
      }
      if (loaded && !previousIds.has(id))
        violation("copy-avatars", 1, "投入の控えがある間はコピー済みの一覧を変えられない");
      const { bytes, format } = result;
      const key = avatarKey(id, format);
      const hash = await sha256(bytes);
      if (existing.has(key)) {
        if (existing.get(key) !== bytes.length || (await sha256(bucket.get(key))) !== hash)
          violation("copy-avatars", 1, "コピー先に別の中身の画像がある");
      } else {
        const file = join(temporary, "image");
        try {
          writeFileSync(file, bytes, { mode: 0o600 });
          bucket.put(key, file, avatarContentType(format));
        } finally {
          rmSync(file, { force: true });
        }
      }
      rows.push({ id, account_id, format, key, sha256: hash, size: bytes.length });
    }
    const byId = new Map(rows.map((row) => [row.id, row]));
    if (
      previous.some((row) => {
        const next = byId.get(row.id);
        return !next || row.account_id !== next.account_id || row.sha256 !== next.sha256;
      })
    )
      violation("copy-avatars", 1, "コピー済みの画像とアカウントを保持すること");
    publishFile(
      work,
      "copy-avatars",
      "copied.jsonl",
      rows.map((row) => JSON.stringify(row) + "\n").join(""),
      true,
    );
    report(work, "copy-avatars", counts);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
