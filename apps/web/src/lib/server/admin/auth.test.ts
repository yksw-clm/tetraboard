import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { adminAccountIds, isAdmin } from "./auth";

test("空白と空の要素を除いて管理者の一覧を読む", () => {
  expect(adminAccountIds(undefined).size).toBe(0);
  expect(adminAccountIds(" , \t, ").size).toBe(0);
  expect(adminAccountIds(" test-admin ,test-member,, test-admin ")).toEqual(
    new Set(["test-admin", "test-member"]),
  );
});

test("一覧にある人でもログイン手段がなければ管理者にはしない", async () => {
  const accountId = "test-account";
  const ids = new Set([accountId]);
  const session = { accountId, tokenHash: "test-session", suspension: null };
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId).run();
  expect(await isAdmin(env.DB, ids, session)).toBe(false);
  await env.DB.prepare("INSERT INTO account_identities VALUES ('google', 'test-subject', ?, 0)")
    .bind(accountId)
    .run();
  expect(await isAdmin(env.DB, ids, session)).toBe(true);
});
