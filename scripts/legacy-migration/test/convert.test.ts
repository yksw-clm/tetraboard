import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { convertAccounts } from "../src/convert/accounts.ts";
import { writeRows } from "../src/jsonl.ts";
import type { Row } from "../src/jsonl.ts";
import { workspace } from "./work.ts";

const timestamp = 1_700_000_000_000;
const guest = "synthetic-guest";
const owner = "synthetic-owner";
const bot = "synthetic-bot";
const sourceId = "synthetic-merged";
const token = "a".repeat(64);
const user = (id: string, createdAt: unknown = timestamp) => ({ id, createdAt });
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
    JSON.stringify({ format: 1, exportedAt: timestamp, synthetic: true, tables: {} }),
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

test("時刻をそろえ、twitter を x にして、BOT と統合元を除く", async () => {
  const { work, bots } = fixture({
    user: [
      user(guest, "2023-11-15T07:13:20+09:00"),
      user(owner, String(timestamp)),
      user(bot),
      user(sourceId),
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
  const report: unknown = JSON.parse(readFileSync(join(work, "reports", "convert.json"), "utf8"));
  expect(report).toMatchObject({
    excluded: { bot: 1, merged_guest: 1, bot_identity: 1 },
    unknownBots: 1,
  });
});

test.each([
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
  expect(content).toBe(
    JSON.stringify({
      token_hash: token,
      account_id: guest,
      created_at: timestamp + 1 - 15_552_000_000,
      expires_at: timestamp + 1,
      max_age_ms: 15_552_000_000,
    }) + "\n",
  );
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
    JSON.stringify({ format: 1, exportedAt: timestamp, synthetic }),
  );
  await expect(convertAccounts(work, bots, false)).rejects.toThrow("synthetic");
});
