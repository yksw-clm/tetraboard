import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { avatarMaxBytes } from "../../../../apps/web/src/lib/profile/avatars.ts";
import {
  png,
  vp8,
  vp8x,
  webp,
  webpChunk,
} from "../../../../apps/web/src/lib/server/images/test-image.ts";
import { violation } from "../errors.ts";
import { manifest, readRows, readText, stringField, writeRows } from "../jsonl.ts";
import { publishStage, stagePath } from "../paths.ts";
import { stageMetadata } from "./input.ts";

export async function synthAvatars(work: string, force: boolean, seed: number) {
  const source = stagePath(work, "export");
  const meta = manifest(source, 2);
  if (!meta.synthetic) violation("synth-avatars", 1, "作り物の書き出しが必要");
  const bots = new Set(readText(work, "bots.txt").split("\n"));
  const users = readRows(source, "user.jsonl");
  const member = users.filter(({ row }) => row.isAnonymous === 0 && !bots.has(String(row.id)));
  const guest = users.find(({ row }) => row.isAnonymous === 1 && row.guestNameCustomized === 1);
  const bot = users.find(({ row }) => bots.has(String(row.id)));
  const noProfile = member.find(({ row }) => row.name === "" && row.avatarPresetId === null);
  const withPreset = member.filter(({ row }) => row.avatarPresetId !== null);
  const noPreset = member.find(({ row }) => row.name !== "" && row.avatarPresetId === null);
  if (!guest || !bot || !noProfile || !noPreset || withPreset.length < 10)
    violation("synth-avatars", 1, "全ケースを作れるサイズで synth を流す");

  const oversized = new Uint8Array(avatarMaxBytes);
  oversized.set(vp8().subarray(8));
  const valid = webp(vp8());
  const fixtures = [
    { user: withPreset[0]!, bytes: valid },
    {
      user: withPreset[1]!,
      bytes: webp(vp8x(0x2c), webpChunk("ICCP"), vp8(), webpChunk("EXIF"), webpChunk("XMP ")),
    },
    { user: withPreset[2]!, bytes: webp(vp8(128, 256)) },
    { user: withPreset[3]!, bytes: png() },
    { user: withPreset[4]!, bytes: valid.subarray(0, -1) },
    { user: withPreset[5]!, bytes: webp(webpChunk("VP8 ", oversized)) },
    { user: withPreset[6]!, bytes: undefined },
    { user: guest, bytes: valid },
    { user: bot, bytes: valid },
    { user: withPreset[7]!, bytes: valid, blocked: "deletion_images" },
    { user: withPreset[8]!, bytes: valid, blocked: "deleted_accounts" },
    { user: noProfile, bytes: valid },
    { user: noPreset, bytes: valid },
    { user: withPreset[9]!, bytes: webp(vp8x(0x02), webpChunk("ANIM"), vp8()) },
  ].map(({ user, ...fixture }, index) => ({
    ...fixture,
    id: stringField(user, "id"),
    avatarKey: `avatars/${(seed >>> 0).toString(16).padStart(8, "0")}-a7a7-4000-8000-${index.toString(16).padStart(12, "0")}.webp`,
  }));
  await publishStage(work, "legacy-avatars", force, (directory) => {
    for (const { avatarKey, bytes } of fixtures) {
      if (!bytes) continue;
      const path = join(directory, avatarKey);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, bytes, { mode: 0o600 });
    }
  });
  await publishStage(work, "export-avatars", force, (directory) => {
    stageMetadata(directory, ".", meta);
    writeRows(
      directory,
      "user.jsonl",
      fixtures.map(({ id, avatarKey }) => ({ id, avatarKey })),
    );
    writeRows(
      directory,
      "deletion_images.jsonl",
      fixtures.flatMap(({ blocked, avatarKey }) =>
        blocked === "deletion_images" ? [{ key: avatarKey }] : [],
      ),
    );
    writeRows(
      directory,
      "deleted_accounts.jsonl",
      fixtures.flatMap(({ blocked, avatarKey }) =>
        blocked === "deleted_accounts" ? [{ avatar_key: avatarKey }] : [],
      ),
    );
  });
}
