import { avatarPresets } from "../../../apps/web/src/lib/profile/avatars.ts";
import { accountExportTables, writeLegacy } from "./legacy.ts";
import type { LegacyData } from "./legacy.ts";
import { compare } from "./jsonl.ts";
import { checkOutputFile, publishFile, publishStage } from "./paths.ts";

import { synthMatches } from "./synth-matches.ts";

const syntheticMessages = new Map([
  [0, " 対局募集中 "],
  [1, "あ".repeat(31)],
  [2, "https://example.test"],
  [3, "ゲストのひとこと"],
  [10, "対局\n募集中"],
  [12, "　"],
  [20, "よろしくお願いします"],
]);

const syntheticFavorites = new Map([
  [0, '["reversi","four-shogi"]'],
  [1, '["shogi","shogi","unknown"]'],
  [2, '["four-shogi","gomoku","shogi","reversi"]'],
  [3, '["shogi"]'],
  [10, '["gomoku"'],
  [20, '["four-reversi"]'],
]);

function generator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
}

export async function synth(
  work: string,
  force: boolean,
  seed: number,
  accounts: number,
): Promise<void> {
  checkOutputFile(work, ".", "bots.txt", force);
  const next = generator(seed);
  const timestamp = Date.UTC(2026, 0, 1) + next();
  const hex = () => next().toString(16).padStart(8, "0");
  const id = (uuid: boolean) => {
    const value = hex() + hex() + hex() + hex();
    return uuid
      ? `${value.slice(0, 8)}-${value.slice(8, 12)}-4${value.slice(13, 16)}-8${value.slice(17, 20)}-${value.slice(20)}`
      : value;
  };
  const data: LegacyData = { user: [], account: [], guest_sessions: [], guest_account_merges: [] };
  const bots: string[] = [];
  let target: string | undefined;
  for (let index = 0; index < accounts; index++) {
    const userId = id(index % 2 === 0);
    const milliseconds = timestamp - next();
    const createdAt = [new Date(milliseconds).toISOString(), milliseconds, String(milliseconds)][
      index % 3
    ];
    const role = index % 10;
    if (role !== 6) {
      const names = [
        "合成の名前",
        "長".repeat(11),
        "",
        "ゲストＡＢ１２",
        "合成ゲスト",
        null,
        null,
        null,
        null,
        "合成BOT",
      ];
      const usernames = [
        `Synthetic_${index}`,
        "ADMIN",
        "短い",
        "guest_ab12",
        `guest_${index}`,
        null,
        null,
        null,
        null,
        null,
      ];
      const preset = avatarPresets[index % avatarPresets.length]!;
      // 画像の段で、プリセットだけが空の場合とプロフィールの全項目が空の場合を作る。
      const hasAvatarPreset = role < 8 && index !== 10 && index !== 12;
      data.user.push({
        id: userId,
        createdAt,
        publicProfileId: role === 4 ? null : id(true),
        name: names[role] ?? null,
        username: usernames[role] ?? null,
        avatarPresetId:
          role === 3 ? "synthetic-unknown-avatar" : hasAvatarPreset ? preset.id : null,
        profileMessage: syntheticMessages.get(index % 30) ?? "",
        favoriteGames: syntheticFavorites.get(index % 30) ?? "[]",
        isAnonymous: role >= 3 && role < 9 ? 1 : 0,
        guestNameCustomized: role === 4 ? 1 : 0,
        updatedAt: new Date(timestamp - (index + 1)).toISOString(),
      });
    }
    if (role < 3 || role === 9) {
      if (role === 0) target = userId;
      if (role === 9) bots.push(userId);
      data.account.push({
        id: id(false),
        userId,
        providerId: ["google", "discord", "twitter"][role % 3],
        accountId: `synthetic-${hex()}-${index}`,
        createdAt,
      });
    }
    if ((role === 5 || role === 6) && target) {
      data.guest_account_merges.push({
        guest_id: userId,
        account_id: target,
        merged_at_ms: timestamp,
      });
    }
    if (role >= 3) {
      data.guest_sessions.push({
        token_hash: Array.from({ length: 8 }, hex).join(""),
        account_id: userId,
        expires_at_ms: role === 7 ? timestamp - 1 : timestamp + 86_400_000,
        registered_at_ms: role === 8 ? timestamp - 1 : null,
      });
    }
  }

  for (const { table, key } of accountExportTables) {
    data[table] = data[table].toSorted((a, b) => compare(String(a[key]), String(b[key])));
  }
  await publishStage(work, "export", force, (directory) => {
    writeLegacy(
      directory,
      timestamp,
      { ...data, ...synthMatches(data, bots, timestamp, next) },
      true,
    );
  });
  publishFile(
    work,
    ".",
    "bots.txt",
    bots
      .toSorted(compare)
      .map((bot) => bot + "\n")
      .join(""),
    force,
  );
}
