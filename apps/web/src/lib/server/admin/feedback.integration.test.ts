import { env } from "cloudflare:workers";
import { beforeEach, expect, test } from "vitest";
import { actions, load } from "../../../routes/admin/feedback/+page.server";
import { FEEDBACK_RETENTION_MS } from "../feedback/retention";
import { feedbackDetail, newFeedbackCount } from "./feedback";

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM feedback").run();
});

const now = Date.now();
const locals = { admin: "test-admin", session: { accountId: "test-admin", suspension: null } };

function row(id: string, sender: string, kind: string, status: string, createdAt: number) {
  return env.DB.prepare(`INSERT INTO feedback (id, account_id, kind, body, status, created_at)
    VALUES (?, ?, ?, '<同じ内容>', ?, ?)`).bind(id, sender, kind, status, createdAt);
}

function page(query: string) {
  return load({
    locals,
    url: new URL(`https://example.com/admin/feedback${query}`),
  } as Parameters<typeof load>[0]);
}

test("状態と種類で絞り込み、新しい順で期限内のものを出し、統合先を表示する", async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES ('test-member', 0), ('test-guest', 0)"),
    env.DB.prepare("INSERT INTO account_merges VALUES ('test-source', 'test-member', 0)"),
    env.DB.prepare(
      "INSERT INTO account_identities VALUES ('google', 'test-subject', 'test-member', 0)",
    ),
    row("oldest", "test-guest", "bug", "new", now - 2),
    row("request", "test-guest", "request", "new", now - 1),
    row("latest", "test-source", "bug", "new", now),
    row("checked", "test-guest", "bug", "checked", now + 1),
    row("expired", "test-guest", "bug", "new", now - FEEDBACK_RETENTION_MS - 1),
  ]);

  expect(await newFeedbackCount(env.DB, now)).toBe(3);
  expect((await page("")).list.map(({ id }) => id)).toEqual(["latest", "request", "oldest"]);
  const bugs = await page("?kind=bug&id=latest");
  expect(bugs.list.map(({ id }) => id)).toEqual(["latest", "oldest"]);
  expect(bugs.selected).toMatchObject({ account_id: "test-member", member: 1, body: "<同じ内容>" });
  expect((await page("?status=checked&id=checked")).selected).toMatchObject({
    account_id: "test-guest",
    member: 0,
  });
  expect((await page("?id=expired")).selected).toBeNull();
});

test("確認済みにする操作は一度だけ書き込み、期限切れも掃除する", async () => {
  await env.DB.batch([
    row("selected", "test-guest", "request", "new", now),
    row("expired", "test-guest", "other", "checked", now - FEEDBACK_RETENTION_MS - 1),
  ]);
  const url = new URL("https://example.com/admin/feedback?/check&kind=request&id=selected");
  const send = (admin = locals.admin) => {
    const form = new FormData();
    form.set("id", "selected");
    return actions.check({
      url,
      locals: { ...locals, admin },
      request: new Request(url, { method: "POST", body: form }),
    } as Parameters<typeof actions.check>[0]);
  };
  await expect(send()).rejects.toMatchObject({
    status: 303,
    location: "/admin/feedback?status=checked&kind=request&id=selected",
  });
  await expect(send("other-admin")).resolves.toMatchObject({
    status: 409,
    data: { message: "すでに確認済みです。" },
  });
  expect(await feedbackDetail(env.DB, "new", "selected", now)).toBeNull();
  expect(await newFeedbackCount(env.DB, now)).toBe(0);
  const { results } = await env.DB.prepare(
    "SELECT id, status, checked_by, checked_at FROM feedback",
  ).all();
  expect(results).toEqual([
    { id: "selected", status: "checked", checked_by: locals.admin, checked_at: expect.any(Number) },
  ]);
});

test("星で絞り込んでも集計は全状態の最近 30 日を使う", async () => {
  const stars = (id: string, n: number, status: string, days: number) =>
    env.DB.prepare(`
    INSERT INTO feedback (id, account_id, kind, body, rating, game_id, match_kind, with_cpu, status, created_at)
    VALUES (?, 'sender','rating','',?,'shogi','room',1,?,?)`).bind(
      id,
      n,
      status,
      now - days * 86_400_000,
    );
  await env.DB.batch([
    stars("four", 4, "new", 1),
    stars("one", 1, "checked", 29),
    stars("old", 2, "new", 31),
    stars("expired", 4, "new", 181),
    row("bug", "sender", "bug", "new", now),
  ]);
  const data = await page("?kind=rating&stars=4&id=four");
  expect(data.list.map((item) => item.id)).toEqual(["four"]);
  expect(data.selected).toMatchObject({
    rating: 4,
    game_id: "shogi",
    match_kind: "room",
    with_cpu: 1,
    body: "",
  });
  expect(data.summary).toEqual({ count: 2, average: 2.5 });
  expect((await page("?kind=rating&stars=2&id=four")).selected).toBeNull();
  expect((await page("?kind=rating&stars=6")).list).toHaveLength(2);
  expect((await page("?kind=bug&stars=4")).summary).toBeNull();
  expect(await newFeedbackCount(env.DB, now)).toBe(3);
});
