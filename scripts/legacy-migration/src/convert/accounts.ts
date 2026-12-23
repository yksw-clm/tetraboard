import { textSkeleton } from "@tetraboard/realtime-api";
import { lstatSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isAvatarPresetId } from "../../../../apps/web/src/lib/profile/avatars.ts";
import {
  parseProfileMessage,
  readFavoriteGames,
} from "../../../../apps/web/src/lib/profile/details.ts";
import {
  deletedPlayerName,
  parseDisplayName,
  parseHandle,
} from "../../../../apps/web/src/lib/profile/rules.ts";
import {
  compare,
  manifest,
  integer,
  invalid,
  json,
  readRows,
  stringField,
  writeRows,
} from "../jsonl.ts";
import { checkSubject } from "../guards.ts";
import { identity } from "../legacy.ts";
import { checkOutputFile, publishStage, stagePath } from "../paths.ts";
import { createdAt } from "../time.ts";

import { readBots, toolVersion } from "./common.ts";

const maxAge = 15_552_000_000;

function parseLegacyFavoriteGames(value: unknown) {
  if (value === null || value === "") return { games: [], originalCount: 0 };
  if (typeof value !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed))
      return { games: readFavoriteGames(value), originalCount: parsed.length };
  } catch {
    return undefined;
  }
}

export async function convertAccounts(
  work: string,
  botsPath: string,
  force: boolean,
): Promise<void> {
  const source = stagePath(work, "export");
  checkOutputFile(work, "reports", "convert.json", force);
  await publishStage(work, "convert", force, (directory) => {
    const meta = manifest(source, 2);
    const { exportedAt: timestamp, synthetic } = meta;
    const bots = readBots(botsPath);
    const users = new Set<string>();
    const merged = new Set<string>();
    const excluded = {
      bot: 0,
      merged_guest: 0,
      bot_identity: 0,
      profile_id_of_bot: 0,
      profile_id_null: 0,
      profile_of_excluded_account: 0,
      profile_display_name_guest_default: 0,
      profile_display_name_empty: 0,
      profile_display_name_deleted: 0,
      profile_display_name_invalid: 0,
      profile_handle_invalid: 0,
      profile_handle_reserved: 0,
      profile_handle_of_guest: 0,
      profile_avatar_preset_unknown: 0,
      profile_message_invalid: 0,
      profile_message_of_guest: 0,
      profile_favorite_games_invalid: 0,
      profile_favorite_games_trimmed: 0,
      profile_favorite_games_of_guest: 0,
      profile_empty: 0,
      session_registered: 0,
      session_expired: 0,
      session_of_excluded_account: 0,
      session_of_registered_account: 0,
    };

    const merges = readRows(source, "guest_account_merges.jsonl").map((input) => {
      const source_account_id = stringField(input, "guest_id");
      const target_account_id = stringField(input, "account_id");
      if (source_account_id === target_account_id) invalid(input, "統合元と統合先は別");
      if (merged.has(source_account_id)) invalid(input, "統合元は一意");
      merged.add(source_account_id);
      return {
        input,
        row: {
          source_account_id,
          target_account_id,
          merged_at: integer(input.row.merged_at_ms, input, "merged_at_ms"),
        },
      };
    });

    const profileIds = new Map<string, string>();
    const includedUsers = readRows(source, "user.jsonl").flatMap((input) => {
      if (
        [
          "name",
          "username",
          "avatarPresetId",
          "profileMessage",
          "favoriteGames",
          "updatedAt",
          "isAnonymous",
          "guestNameCustomized",
        ].some((field) => !Object.hasOwn(input.row, field))
      )
        invalid(input, "プロフィールの列を含む書き出しが必要");
      const id = stringField(input, "id");
      if (users.has(id)) invalid(input, "id は一意");
      users.add(id);
      if (bots.has(id)) {
        excluded.bot++;
        excluded.profile_of_excluded_account++;
        if (input.row.publicProfileId !== null) excluded.profile_id_of_bot++;
        return [];
      }
      if (input.row.publicProfileId === null) {
        excluded.profile_id_null++;
      } else {
        const publicId = stringField(input, "publicProfileId").toLowerCase();
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(publicId))
          invalid(input, "publicProfileId は UUID");
        if (profileIds.has(publicId)) invalid(input, "publicProfileId は小文字にそろえて一意");
        profileIds.set(publicId, id);
      }
      if (merged.has(id)) {
        excluded.merged_guest++;
        excluded.profile_of_excluded_account++;
        return [];
      }
      return [{ input, account: { id, created_at: createdAt(input.row.createdAt, input) } }];
    });

    const subjects = new Set<string>();
    const accountProviders = new Set<string>();
    const registered = new Set<string>();
    const identities = readRows(source, "account.jsonl").flatMap((input) => {
      const { provider, subject } = identity(input);
      checkSubject(synthetic, subject, input);
      const account_id = stringField(input, "userId");
      if (!users.has(account_id)) invalid(input, "user にある userId");
      if (merged.has(account_id)) invalid(input, "統合元にログイン手段がないこと");
      if (bots.has(account_id)) {
        excluded.bot_identity++;
        return [];
      }
      const subjectKey = JSON.stringify([provider, subject]);
      const providerKey = JSON.stringify([account_id, provider]);
      if (subjects.has(subjectKey)) invalid(input, "(provider, subject) は一意");
      if (accountProviders.has(providerKey)) invalid(input, "(account_id, provider) は一意");
      subjects.add(subjectKey);
      accountProviders.add(providerKey);
      registered.add(account_id);
      return [{ provider, subject, account_id, created_at: createdAt(input.row.createdAt, input) }];
    });

    const accounts = includedUsers.map(({ account }) => account);
    const included = new Set(accounts.map(({ id }) => id));
    for (const { input, row } of merges) {
      if (!included.has(row.target_account_id)) invalid(input, "統合先を移すこと");
      if (!registered.has(row.target_account_id)) invalid(input, "統合先にログイン手段があること");
    }

    const handles = new Map<string, { handle: string; account_id: string; claimed_at: number }>();
    const profiles = includedUsers.flatMap(({ input, account }) => {
      const { name, username, avatarPresetId, updatedAt, profileMessage, favoriteGames } =
        input.row;
      const display_name = parseDisplayName(name);
      if (display_name === null && name !== null) {
        if (input.row.isAnonymous === 1 && input.row.guestNameCustomized !== 1)
          excluded.profile_display_name_guest_default++;
        else if (typeof name === "string" && name.trim() === "")
          excluded.profile_display_name_empty++;
        else if (typeof name === "string" && textSkeleton(name.trim()) === deletedPlayerName)
          excluded.profile_display_name_deleted++;
        else excluded.profile_display_name_invalid++;
      }
      let handle: string | null = null;
      const member = registered.has(account.id);
      if (member) {
        const result = parseHandle(username);
        if ("handle" in result) handle = result.handle;
        else if (result.error === "reserved") excluded.profile_handle_reserved++;
        else excluded.profile_handle_invalid++;
      } else if (username !== null) {
        excluded.profile_handle_of_guest++;
      }
      const avatar_preset = isAvatarPresetId(avatarPresetId) ? avatarPresetId : null;
      if (avatar_preset === null && avatarPresetId !== null)
        excluded.profile_avatar_preset_unknown++;
      let message: string | null = null;
      let favorite_games: string | null = null;
      const parsedMessage = parseProfileMessage(profileMessage);
      const favorite = parseLegacyFavoriteGames(favoriteGames);
      if (member) {
        if (parsedMessage === undefined) excluded.profile_message_invalid++;
        else message = parsedMessage;
        if (!favorite) excluded.profile_favorite_games_invalid++;
        else {
          const { games, originalCount } = favorite;
          if (games.length < originalCount) excluded.profile_favorite_games_trimmed++;
          if (games.length) favorite_games = JSON.stringify(games);
        }
      } else {
        if (parsedMessage !== null) excluded.profile_message_of_guest++;
        if (favorite?.originalCount !== 0) excluded.profile_favorite_games_of_guest++;
      }
      if (
        display_name === null &&
        handle === null &&
        avatar_preset === null &&
        message === null &&
        favorite_games === null
      ) {
        excluded.profile_empty++;
        return [];
      }
      const account_id = account.id;
      if (handle !== null) {
        if (handles.has(handle)) invalid(input, "handle は小文字にそろえて一意");
        // 旧版のプロフィールの更新では @ID を取った時刻が分からないので、アカウントの作成時刻を使う。
        handles.set(handle, { handle, account_id, claimed_at: account.created_at });
      }
      return [
        {
          account_id,
          display_name,
          handle,
          avatar_preset,
          message,
          favorite_games,
          updated_at: createdAt(updatedAt, input, "updatedAt"),
        },
      ];
    });

    // 再投入で既存の行と照合できるように、前の変換で発行した ID を引き継ぐ。
    const previous = stagePath(work, "convert");
    const previousIds = new Map<string, string>();
    if (force && lstatSync(join(previous, "sessions.jsonl"), { throwIfNoEntry: false })) {
      for (const { row } of readRows(previous, "sessions.jsonl")) {
        if (
          typeof row.token_hash === "string" &&
          typeof row.id === "string" &&
          /^[0-9a-f]{32}$/u.test(row.id)
        ) {
          previousIds.set(row.token_hash, row.id);
        }
      }
    }
    const tokens = new Set<string>();
    const sessions = readRows(source, "guest_sessions.jsonl").flatMap((input) => {
      const token_hash = stringField(input, "token_hash");
      if (!/^[0-9a-f]{64}$/u.test(token_hash)) invalid(input, "token_hash は小文字の16進64桁");
      if (tokens.has(token_hash)) invalid(input, "token_hash は一意");
      tokens.add(token_hash);
      const expires_at = integer(input.row.expires_at_ms, input, "expires_at_ms");
      const account_id = stringField(input, "account_id");
      if (input.row.registered_at_ms !== null) {
        integer(input.row.registered_at_ms, input, "registered_at_ms");
        excluded.session_registered++;
      } else if (expires_at <= timestamp) {
        excluded.session_expired++;
      } else if (!included.has(account_id)) {
        excluded.session_of_excluded_account++;
      } else if (registered.has(account_id)) {
        excluded.session_of_registered_account++;
      } else {
        const created_at = integer(expires_at - maxAge, input, "created_at");
        return [
          {
            token_hash,
            account_id,
            created_at,
            expires_at,
            max_age_ms: maxAge,
            id:
              previousIds.get(token_hash) ??
              Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
                byte.toString(16).padStart(2, "0"),
              ).join(""),
            device: null,
          },
        ];
      }
      return [];
    });

    const rows = {
      accounts: accounts.toSorted((a, b) => compare(a.id, b.id)),
      handle_history: [...handles.values()].toSorted((a, b) => compare(a.handle, b.handle)),
      profiles: profiles.toSorted((a, b) => compare(a.account_id, b.account_id)),
      account_identities: identities.toSorted(
        (a, b) => compare(a.provider, b.provider) || compare(a.subject, b.subject),
      ),
      account_merges: merges
        .map(({ row }) => row)
        .toSorted((a, b) => compare(a.source_account_id, b.source_account_id)),
      sessions: sessions.toSorted((a, b) => compare(a.token_hash, b.token_hash)),
      legacy_profile_ids: [...profileIds]
        .toSorted(([a], [b]) => compare(a, b))
        .map(([public_profile_id, account_id]) => ({ public_profile_id, account_id })),
    };
    const tables: Record<string, number> = {};
    for (const [table, values] of Object.entries(rows)) {
      tables[table] = values.length;
      writeRows(directory, table + ".jsonl", values);
    }
    const result = { format: 1, ...meta, tables, excluded };
    const unknownBots = [...bots].filter((bot) => !users.has(bot)).length;
    writeFileSync(join(directory, "manifest.json"), json(result), { mode: 0o600 });
    return [
      { file: "convert.json", content: json({ ...result, unknownBots, tool: toolVersion() }) },
    ];
  });
}
