import { avatarIdPattern } from "../../../../apps/web/src/lib/profile/avatars.ts";
import { checkLegacyColumns, legacyQuery } from "../export.ts";
import type { Environment } from "../export.ts";
import { invalid, json, manifest, readRows, stringField, writeRows } from "../jsonl.ts";
import { publishFile, publishStage, stagePath } from "../paths.ts";
import { violation } from "../errors.ts";
import { databaseFingerprint } from "../guards.ts";

const schemas = [
  {
    table: "user",
    from: '"user"',
    columns: ["id", "avatarKey"],
    sort: "id",
    filter: "avatarKey IS NOT NULL",
  },
  {
    table: "deleted_accounts",
    from: "deleted_accounts",
    columns: ["avatar_key"],
    sort: "avatar_key",
    filter: "avatar_key IS NOT NULL",
  },
  {
    table: "deletion_images",
    from: "deletion_images",
    columns: ["key"],
    sort: "key",
    filter: "key IS NOT NULL",
  },
] as const;

export function avatarManifest(work: string, stage: string) {
  const source = stagePath(work, stage);
  const meta = manifest(source);
  const original = manifest(stagePath(work, "export"), 2);
  if (
    meta.exportedAt !== original.exportedAt ||
    meta.synthetic !== original.synthetic ||
    meta.sourceD1Fingerprint !== original.sourceD1Fingerprint
  )
    violation("manifest.json", 1, "アカウントと同じ書き出しが必要");
  return { source, ...meta };
}

export function stageMetadata(work: string, directory: string, meta: ReturnType<typeof manifest>) {
  publishFile(
    work,
    directory,
    "manifest.json",
    json({
      format: 1,
      exportedAt: meta.exportedAt,
      synthetic: meta.synthetic,
      sourceD1Fingerprint: meta.sourceD1Fingerprint,
    }),
    true,
  );
}

export async function exportAvatars(
  work: string,
  force: boolean,
  env: Environment,
  fetcher = fetch,
) {
  const meta = manifest(stagePath(work, "export"), 2);
  if (meta.synthetic) violation("export-avatars", 1, "作り物には synth-avatars を使う");
  const query = legacyQuery(env, fetcher, "export-avatars");
  if (
    meta.sourceD1Fingerprint !== undefined &&
    meta.sourceD1Fingerprint !== databaseFingerprint(env.LEGACY_D1_DATABASE_ID!)
  )
    violation("export-avatars", 1, "アカウントと同じ D1 から書き出す");
  await publishStage(work, "export-avatars", force, async (directory) => {
    await checkLegacyColumns(query, schemas);
    for (const { table, from, columns, sort, filter } of schemas) {
      let after: string | undefined;
      for (;;) {
        const rows = await query(
          `SELECT ${table === "user" ? "" : "DISTINCT "}${columns.join(", ")} FROM ${from} WHERE ${filter}${after === undefined ? "" : ` AND ${sort} > ?`} ORDER BY ${sort} LIMIT 500`,
          after === undefined ? [] : [after],
        );
        for (const row of rows) {
          if (columns.some((column) => typeof row[column] !== "string"))
            violation(table, 1, "書き出す列の値が必要");
        }
        writeRows(directory, `${table}.jsonl`, rows, after !== undefined);
        if (rows.length < 500) break;
        const next = rows.at(-1)?.[sort];
        if (typeof next !== "string" || next === after) violation(table, 1, "ページを送る値が必要");
        after = next;
      }
    }
    stageMetadata(directory, ".", meta);
  });
}

export function legacyAvatarId(key: string): string | undefined {
  const id = /^avatars\/([0-9a-f-]+)\.webp$/u.exec(key)?.[1];
  return id && avatarIdPattern.test(id) ? id : undefined;
}

export type Candidate = { id: string; account_id: string; legacy_key: string };

export function candidates(directory: string): Candidate[] {
  const ids = new Set<string>();
  const accounts = new Set<string>();
  return readRows(directory, "candidates.jsonl").map((input) => {
    const id = stringField(input, "id");
    const account_id = stringField(input, "account_id");
    const legacy_key = stringField(input, "legacy_key");
    if (legacyAvatarId(legacy_key) !== id || ids.has(id) || accounts.has(account_id))
      invalid(input, "画像の ID・キーが対応し、画像とアカウントは一意");
    ids.add(id);
    accounts.add(account_id);
    return { id, account_id, legacy_key };
  });
}

export function report(work: string, name: string, counts: Record<string, number>, extra = {}) {
  publishFile(work, "reports", `${name}.json`, json({ ...counts, ...extra }), true);
  const items = Object.keys(counts).filter((key) => counts[key] !== 0);
  console.log(`${name}: ${items.length ? items.join(", ") : "該当なし"}`);
}

export async function convertAvatars(work: string, force: boolean) {
  const meta = avatarManifest(work, "export-avatars");
  const convert = avatarManifest(work, "convert").source;
  const idsFrom = (file: string, field: string) =>
    new Set(readRows(convert, file).map((input) => stringField(input, field)));
  const accounts = idsFrom("accounts.jsonl", "id");
  const identities = idsFrom("account_identities.jsonl", "account_id");
  const blocked = new Set([
    ...readRows(meta.source, "deleted_accounts.jsonl").map((input) =>
      stringField(input, "avatar_key"),
    ),
    ...readRows(meta.source, "deletion_images.jsonl").map((input) => stringField(input, "key")),
  ]);
  const counts = { invalid_key: 0, excluded_account: 0, guest: 0, blocked_key: 0 };
  const seen = new Set<string>();
  const users = new Set<string>();
  const rows: Candidate[] = [];
  for (const input of readRows(meta.source, "user.jsonl")) {
    const account_id = stringField(input, "id");
    const legacy_key = stringField(input, "avatarKey");
    const id = legacyAvatarId(legacy_key);
    if (users.has(account_id)) invalid(input, "旧版のユーザー ID は一意");
    users.add(account_id);
    if (id) {
      if (seen.has(id)) invalid(input, "旧版の画像 UUID は一意");
      seen.add(id);
    }
    if (!id) counts.invalid_key++;
    else if (blocked.has(legacy_key)) counts.blocked_key++;
    else if (!accounts.has(account_id)) counts.excluded_account++;
    else if (!identities.has(account_id)) counts.guest++;
    else rows.push({ id, account_id, legacy_key });
  }
  await publishStage(work, "convert-avatars", force, (directory) => {
    stageMetadata(directory, ".", meta);
    writeRows(directory, "candidates.jsonl", rows);
  });
  report(work, "convert-avatars", counts);
}
