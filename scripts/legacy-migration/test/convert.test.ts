import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { convertAccounts } from "../src/convert/accounts.ts";
import { readRows, writeRows } from "../src/jsonl.ts";
import type { Row } from "../src/jsonl.ts";
import { snapshot, workspace } from "./work.ts";

const timestamp = 1_700_000_000_000;
const guest = "synthetic-guest";
const owner = "synthetic-owner";
const bot = "synthetic-bot";
const sourceId = "synthetic-merged";
const token = "a".repeat(64);
const profileId = "abcdef00-0000-4000-8000-000000000001";
const mergedProfileId = "12345678-0000-4000-8000-000000000002";
const user = (
  id: string,
  createdAt: unknown = timestamp,
  publicProfileId: string | null = null,
) => ({
  id,
  createdAt,
  publicProfileId,
  name: null,
  username: null,
  avatarPresetId: null,
  profileMessage: null,
  favoriteGames: null,
  updatedAt: timestamp,
  isAnonymous: 0,
  guestNameCustomized: 0,
});
const login = (userId: string, providerId = "twitter", accountId = "synthetic-profile") => ({
  userId,
  providerId,
  accountId,
  createdAt: timestamp,
});
const merge = (guest_id: string, account_id: string) => ({
  guest_id,
  account_id,
  merged_at_ms: timestamp,
});

test("移すアカウントのプロフィールに新版の決まりを使い、@ID の履歴には作成時刻を入れる", async () => {
  const presets = [
    "a7e7ab0a-0001-4000-8000-000000000001",
    "a7e7ab0a-0001-4000-8000-000000000002",
    "a7e7ab0a-0001-4000-8000-000000000003",
    "a7e7ab0a-0001-4000-8000-000000000004",
    "a7e7ab0a-0001-4000-8000-000000000005",
    "a7e7ab0a-0001-4000-8000-000000000006",
  ];
  const created = timestamp - 86_400_000 * 40;
  const updated = timestamp - 1;
  const { work, bots } = fixture({
    user: [
      {
        ...user(owner, String(created)),
        name: "",
        username: " @Synth_Owner ",
        updatedAt: new Date(updated).toISOString(),
      },
      {
        ...user(guest),
        name: " 合成ゲスト ",
        username: "guest_1234",
        isAnonymous: 1,
        guestNameCustomized: 1,
      },
      { ...user(bot), name: "合成BOT" },
      { ...user(sourceId), name: "統合したゲスト" },
      { ...user("reserved"), name: "長".repeat(11), username: "ADMIN", avatarPresetId: "unknown" },
      { ...user("invalid"), name: "プレイヤーＡＢ１２", username: "短い" },
      { ...user("default"), name: "ゲストＡＢ１２", isAnonymous: 1 },
      { ...user("deleted"), name: "退会したプレイヤー" },
      { ...user("blank"), name: "　 " },
      { ...user("image"), avatarKey: "synthetic-image-only" },
      { ...user("literal"), username: "literal_handle" },
      ...presets.map((id, index) => ({ ...user(`avatar-${index}`), avatarPresetId: id })),
    ],
    account: [
      login(owner),
      login("reserved", "google", "synthetic-reserved"),
      login("invalid", "google", "synthetic-invalid"),
      login("literal", "google", "synthetic-literal"),
    ],
    guest_account_merges: [merge(sourceId, owner)],
  });
  await convertAccounts(work, bots, false);
  const directory = join(work, "convert");
  expect(readRows(directory, "profiles.jsonl").map(({ row }) => row)).toEqual(
    [
      ...presets.map((id, index) => ({
        account_id: `avatar-${index}`,
        display_name: null,
        handle: null,
        avatar_preset: id,
        updated_at: timestamp,
      })),
      {
        account_id: "literal",
        display_name: null,
        handle: "literal_handle",
        avatar_preset: null,
        updated_at: timestamp,
      },
      {
        account_id: guest,
        display_name: "合成ゲスト",
        handle: null,
        avatar_preset: null,
        updated_at: timestamp,
      },
      {
        account_id: owner,
        display_name: null,
        handle: "synth_owner",
        avatar_preset: null,
        updated_at: updated,
      },
    ].map((row) => ({ ...row, message: null, favorite_games: null })),
  );
  expect(readRows(directory, "handle_history.jsonl").map(({ row }) => row)).toEqual([
    { handle: "literal_handle", account_id: "literal", claimed_at: timestamp },
    { handle: "synth_owner", account_id: owner, claimed_at: created },
  ]);
  const report = JSON.parse(readFileSync(join(work, "reports", "convert.json"), "utf8"));
  expect(report.excluded).toEqual({
    bot: 1,
    merged_guest: 1,
    bot_identity: 0,
    profile_id_of_bot: 0,
    profile_id_null: 16,
    profile_of_excluded_account: 2,
    profile_display_name_guest_default: 1,
    profile_display_name_empty: 2,
    profile_display_name_deleted: 1,
    profile_display_name_invalid: 2,
    profile_handle_invalid: 1,
    profile_handle_reserved: 1,
    profile_handle_of_guest: 1,
    profile_avatar_preset_unknown: 1,
    profile_message_invalid: 0,
    profile_message_of_guest: 0,
    profile_favorite_games_invalid: 0,
    profile_favorite_games_trimmed: 0,
    profile_favorite_games_of_guest: 0,
    profile_empty: 6,
    session_registered: 0,
    session_expired: 0,
    session_of_excluded_account: 0,
    session_of_registered_account: 0,
  });
  expect(report.tool).toEqual({
    commit: expect.stringMatching(/^[0-9a-f]{40,64}$/u),
    dirty: expect.any(Boolean),
  });
});

test("旧版の初期値や空の好きなゲームは未設定にする", async () => {
  const defaults = { name: "合成の名前", profileMessage: "", favoriteGames: "[]" };
  const { work, bots } = fixture({
    user: [
      { ...user(guest), ...defaults },
      { ...user(owner), ...defaults },
      { ...user("synthetic-empty-member"), ...defaults, favoriteGames: "" },
      { ...user("synthetic-empty-guest"), ...defaults, profileMessage: "　", favoriteGames: "" },
    ],
    account: [login(owner), login("synthetic-empty-member", "google", "synthetic-empty")],
  });
  await convertAccounts(work, bots, false);
  const profiles = readRows(join(work, "convert"), "profiles.jsonl");
  expect(profiles).toHaveLength(4);
  expect(profiles.map(({ row }) => [row.message, row.favorite_games])).toEqual(
    Array.from({ length: 4 }, () => [null, null]),
  );
  expect(
    JSON.parse(readFileSync(join(work, "reports", "convert.json"), "utf8")).excluded,
  ).toMatchObject({
    profile_message_invalid: 0,
    profile_message_of_guest: 0,
    profile_favorite_games_invalid: 0,
    profile_favorite_games_trimmed: 0,
    profile_favorite_games_of_guest: 0,
  });
});

test("ひとことと好きなゲームはログイン手段で分け、変換の各理由を数える", async () => {
  const rows = [
    { ...user("message-only"), profileMessage: "  対局募集中　" },
    {
      ...user("games-only"),
      favoriteGames: '["reversi","unknown","shogi","shogi","gomoku","four-shogi"]',
    },
    { ...user("blank"), profileMessage: "　", favoriteGames: "[]" },
    { ...user("long"), profileMessage: "あ".repeat(31), favoriteGames: "[" },
    { ...user("url"), profileMessage: "https://example.test", favoriteGames: "{}" },
    { ...user("newline"), profileMessage: "対局\n募集中", favoriteGames: '["unknown"]' },
    { ...user(guest), profileMessage: "ゲストのひとこと", favoriteGames: '["shogi"]' },
  ];
  const { work, bots } = fixture({
    user: rows,
    account: rows
      .filter(({ id }) => id !== guest)
      .map(({ id }) => login(id, "google", `synthetic-${id}`)),
  });
  await convertAccounts(work, bots, false);
  expect(readRows(join(work, "convert"), "profiles.jsonl").map(({ row }) => row)).toEqual([
    {
      account_id: "games-only",
      display_name: null,
      handle: null,
      avatar_preset: null,
      message: null,
      favorite_games: '["four-shogi","gomoku","shogi"]',
      updated_at: timestamp,
    },
    {
      account_id: "message-only",
      display_name: null,
      handle: null,
      avatar_preset: null,
      message: "対局募集中",
      favorite_games: null,
      updated_at: timestamp,
    },
  ]);
  expect(
    JSON.parse(readFileSync(join(work, "reports", "convert.json"), "utf8")).excluded,
  ).toMatchObject({
    profile_message_invalid: 3,
    profile_message_of_guest: 1,
    profile_favorite_games_invalid: 2,
    profile_favorite_games_trimmed: 2,
    profile_favorite_games_of_guest: 1,
    profile_empty: 5,
  });
});

test.each(["profileMessage", "favoriteGames"] as const)(
  "旧版の書き出しに %s がなければ止める",
  async (field) => {
    const row: Row = user(owner);
    delete row[field];
    const { work, bots } = fixture({ user: [row] });
    await expect(convertAccounts(work, bots, false)).rejects.toThrow(
      "プロフィールの列を含む書き出しが必要",
    );
  },
);

test("古い書き出しの manifest は変換しない", async () => {
  const { work, bots } = fixture();
  writeFileSync(
    join(work, "export/manifest.json"),
    JSON.stringify({ format: 1, exportedAt: timestamp, synthetic: true }),
  );
  await expect(convertAccounts(work, bots, false)).rejects.toThrow("format は 2");
});

test("アカウントの変換を --force で流し直して止まっても前の出力を残す", async () => {
  const { work, bots } = fixture();
  await convertAccounts(work, bots, false);
  const output = join(work, "convert");
  const reports = join(work, "reports");
  const saved = snapshot(output);
  const savedReports = snapshot(reports);
  writeRows(join(work, "export"), "user.jsonl", [user(owner), user(owner)]);
  await expect(convertAccounts(work, bots, true)).rejects.toThrow("id は一意");
  expect(snapshot(output)).toEqual(saved);
  expect(snapshot(reports)).toEqual(savedReports);
});

test("小文字にそろえた @ID が重なると、値を出さずに変換を止める", async () => {
  const { work, bots } = fixture({
    user: [
      { ...user(owner), username: "Synthetic_Name" },
      { ...user(guest), username: "synthetic_name" },
    ],
    account: [login(owner), login(guest, "google", "synthetic-other")],
  });
  await expect(convertAccounts(work, bots, false)).rejects.toThrow(
    /^user\.jsonl:2: handle は小文字にそろえて一意$/u,
  );
  expect(readdirSync(work).toSorted()).toEqual(["bots.txt", "export"]);
});

function fixture(
  overrides: Partial<
    Record<"user" | "account" | "guest_sessions" | "guest_account_merges", Row[]>
  > = {},
) {
  const work = workspace();
  const directory = join(work, "export");
  mkdirSync(directory);
  const bots = join(work, "bots.txt");
  writeFileSync(bots, "  # synthetic list\n\n" + bot + "\nsynthetic-unknown\n");
  writeFileSync(
    join(directory, "manifest.json"),
    JSON.stringify({ format: 2, exportedAt: timestamp, synthetic: true, tables: {} }),
  );
  const data = {
    user: [user(guest), user(owner)],
    account: [login(owner)],
    guest_sessions: [],
    guest_account_merges: [],
    ...overrides,
  };
  for (const [table, rows] of Object.entries(data)) writeRows(directory, table + ".jsonl", rows);
  return { work, bots };
}

test("時刻とログイン手段をそろえ、公開プロフィール ID には統合元も入れる", async () => {
  const { work, bots } = fixture({
    user: [
      user(guest, "2023-11-15T07:13:20+09:00"),
      user(owner, String(timestamp), profileId.toUpperCase()),
      user(bot, timestamp, profileId),
      user(sourceId, timestamp, mergedProfileId),
    ],
    account: [login(owner), login(bot, "google", "synthetic-bot-profile")],
    guest_account_merges: [merge(sourceId, owner), merge("synthetic-removed", owner)],
  });
  await convertAccounts(work, bots, false);
  const directory = join(work, "convert");
  expect(readFileSync(join(directory, "accounts.jsonl"), "utf8")).toBe(
    JSON.stringify({ id: guest, created_at: timestamp }) +
      "\n" +
      JSON.stringify({ id: owner, created_at: timestamp }) +
      "\n",
  );
  expect(readFileSync(join(directory, "account_identities.jsonl"), "utf8")).toContain(
    '"provider":"x"',
  );
  expect(
    readFileSync(join(directory, "account_merges.jsonl"), "utf8").trim().split("\n"),
  ).toHaveLength(2);
  expect(readFileSync(join(directory, "legacy_profile_ids.jsonl"), "utf8")).toBe(
    JSON.stringify({ public_profile_id: mergedProfileId, account_id: sourceId }) +
      "\n" +
      JSON.stringify({ public_profile_id: profileId, account_id: owner }) +
      "\n",
  );
  expect(JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"))).toMatchObject({
    tables: { legacy_profile_ids: 2 },
  });
  const report: unknown = JSON.parse(readFileSync(join(work, "reports", "convert.json"), "utf8"));
  expect(report).toMatchObject({
    tables: { legacy_profile_ids: 2 },
    excluded: {
      bot: 1,
      merged_guest: 1,
      bot_identity: 1,
      profile_id_of_bot: 1,
      profile_id_null: 1,
    },
    unknownBots: 1,
  });
});

test.each([
  [
    { user: [user(owner, timestamp, "synthetic-invalid")] },
    "user.jsonl:1: publicProfileId は UUID",
  ],
  [
    { user: [user(owner, timestamp, profileId), user(guest, timestamp, profileId.toUpperCase())] },
    "user.jsonl:2: publicProfileId は小文字にそろえて一意",
  ],
  [{ user: [user(guest, timestamp / 1000)] }, "user.jsonl:1: createdAt はミリ秒の整数（秒の疑い）"],
  [
    { user: [user(guest, "2023-11-14T22:13:20")] },
    "user.jsonl:1: createdAt はタイムゾーン付き ISO 8601",
  ],
  [
    { user: [user(guest, "2023-02-30T22:13:20Z")] },
    "user.jsonl:1: createdAt はタイムゾーン付き ISO 8601",
  ],
  [
    { account: [login(owner, "synthetic-unknown-provider")] },
    "account.jsonl:1: 対応する providerId",
  ],
  [{ account: [login(owner, "google", "")] }, "account.jsonl:1: accountId は空でない文字列"],
  [{ account: [login("synthetic-absent")] }, "account.jsonl:1: user にある userId"],
  [{ account: [login(owner), login(guest)] }, "account.jsonl:2: (provider, subject) は一意"],
  [
    { account: [login(owner), login(owner, "twitter", "synthetic-other")] },
    "account.jsonl:2: (account_id, provider) は一意",
  ],
  [
    { guest_account_merges: [merge(owner, owner)] },
    "guest_account_merges.jsonl:1: 統合元と統合先は別",
  ],
  [
    { guest_account_merges: [merge(owner, guest)] },
    "account.jsonl:1: 統合元にログイン手段がないこと",
  ],
  [
    { guest_account_merges: [merge(sourceId, guest)] },
    "guest_account_merges.jsonl:1: 統合先にログイン手段があること",
  ],
  [
    { guest_account_merges: [merge(sourceId, "synthetic-absent")] },
    "guest_account_merges.jsonl:1: 統合先を移すこと",
  ],
  [
    { user: [user(bot)], account: [], guest_account_merges: [merge(sourceId, bot)] },
    "guest_account_merges.jsonl:1: 統合先を移すこと",
  ],
  [
    { guest_account_merges: [merge(sourceId, guest), merge(guest, owner)] },
    "guest_account_merges.jsonl:1: 統合先を移すこと",
  ],
  [
    { guest_account_merges: [{ ...merge(sourceId, owner), merged_at_ms: "1700000000000" }] },
    "guest_account_merges.jsonl:1: merged_at_ms は安全な整数",
  ],
  [
    { guest_sessions: [{ token_hash: "SYNTHETIC-TOKEN" }] },
    "guest_sessions.jsonl:1: token_hash は小文字の16進64桁",
  ],
])("規則違反なら行の値を出さずに止める (%o)", async (input, error) => {
  const { work, bots } = fixture(input);
  const fail = await convertAccounts(work, bots, false).catch((reason: unknown) => reason);
  expect(fail).toBeInstanceOf(Error);
  expect((fail as Error).message).toBe(error);
  expect(readdirSync(work).toSorted()).toEqual(["bots.txt", "export"]);
});

const session = (
  prefix: string,
  account_id: string,
  expires_at_ms: number,
  registered_at_ms: number | null = null,
) => ({
  token_hash: prefix.repeat(64),
  account_id,
  expires_at_ms,
  registered_at_ms,
});
test("書き出しの時刻で判定し、セッションの除外理由を数える", async () => {
  const { work, bots } = fixture({
    guest_sessions: [
      session("a", guest, timestamp + 1),
      session("b", guest, timestamp),
      session("c", guest, timestamp - 1, timestamp),
      session("d", bot, timestamp + 1),
      session("e", owner, timestamp + 1),
    ],
  });
  await convertAccounts(work, bots, false);
  const content = readFileSync(join(work, "convert", "sessions.jsonl"), "utf8");
  expect(JSON.parse(content)).toEqual({
    token_hash: token,
    account_id: guest,
    created_at: timestamp + 1 - 15_552_000_000,
    expires_at: timestamp + 1,
    max_age_ms: 15_552_000_000,
    id: expect.stringMatching(/^[0-9a-f]{32}$/),
    device: null,
  });
  const report: unknown = JSON.parse(readFileSync(join(work, "reports", "convert.json"), "utf8"));
  expect(report).toMatchObject({
    excluded: {
      session_registered: 1,
      session_expired: 1,
      session_of_excluded_account: 1,
      session_of_registered_account: 1,
    },
  });
});

test.each([
  [true, "fictional-subject"],
  [false, "synthetic-fictional-subject"],
  [undefined, "synthetic-fictional-subject"],
])("作り物の印がないか、本人 ID と食い違えば変換を止める", async (synthetic, subject) => {
  const { work, bots } = fixture({ account: [login(owner, "google", subject)] });
  writeFileSync(
    join(work, "export/manifest.json"),
    JSON.stringify({ format: 2, exportedAt: timestamp, synthetic }),
  );
  await expect(convertAccounts(work, bots, false)).rejects.toThrow("synthetic");
});
