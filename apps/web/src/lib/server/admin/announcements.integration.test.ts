import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { announcementLobbyUntil } from "#lib/announcements/input.ts";
import { load as list } from "../../../routes/admin/announcements/+page.server";
import {
  load as detail,
  actions as edit,
} from "../../../routes/admin/announcements/[id]/+page.server";
import {
  load as newPage,
  actions as add,
} from "../../../routes/admin/announcements/new/+page.server";

const start = Date.parse("2026-12-23T23:59:00+09:00");
const locals = { admin: "test-admin" };
const base = "/admin/announcements";
const url = (path: string) => new URL(path, "https://example.com");

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM announcements").run();
  vi.spyOn(Date, "now").mockReturnValue(start);
});
afterEach(() => vi.restoreAllMocks());

function data(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries({
    title: "お知らせ",
    body: "本文",
    kind: "other",
    date: "2026-12-23",
    published: "0",
    ...fields,
  }))
    form.set(name, value);
  return form;
}

function send(
  id: string | null,
  fields: Record<string, string>,
  admin: string | undefined = locals.admin,
) {
  const path = id === null ? base + "/new" : base + "/" + id;
  const target = url(path + "?/save");
  const request = new Request(target, { method: "POST", body: data(fields) });
  if (id === null) {
    return add.save({ locals: { admin }, request, url: target } as Parameters<typeof add.save>[0]);
  }
  return edit.save({ locals: { admin }, request, params: { id }, url: target } as Parameters<
    typeof edit.save
  >[0]);
}

async function create(fields: Record<string, string> = {}) {
  const redirect = await send(null, fields).catch((error: unknown) => error);
  expect(redirect).toMatchObject({
    status: 303,
    location: expect.stringMatching(/\/admin\/announcements\/[^/]+\?saved=1$/),
  });
  return (redirect as { location: string }).location.slice(base.length + 1).split("?")[0]!;
}

function read(id: string) {
  return detail({ locals, params: { id }, url: url(base + "/" + id + "?saved=1") } as Parameters<
    typeof detail
  >[0]);
}

function page(query: string) {
  return list({ locals, url: url(base + query) } as Parameters<typeof list>[0]);
}

test("作成と編集で保存し、初めて公開した時刻を保つ", async () => {
  const id = await create({ published: "1" });
  expect(await read(id)).toMatchObject({
    saved: true,
    item: {
      version: 1,
      published: 1,
      first_published_at: start,
      updated_by: locals.admin,
    },
  });
  vi.spyOn(Date, "now").mockReturnValue(start + 1);
  await expect(send(id, { version: "1", title: "編集済み" })).rejects.toMatchObject({
    status: 303,
    location: base + "/" + id + "?saved=1",
  });
  expect((await read(id)).item).toMatchObject({
    title: "編集済み",
    version: 2,
    published: 0,
    first_published_at: start,
  });
  await expect(send(id, { version: "2", published: "1" })).rejects.toMatchObject({ status: 303 });
  expect((await read(id)).item).toMatchObject({
    version: 3,
    published: 1,
    first_published_at: start,
    updated_at: start + 1,
  });

  const draft = await create();
  expect((await read(draft)).item.first_published_at).toBeNull();
  await expect(send(draft, { version: "1", published: "1" })).rejects.toMatchObject({
    status: 303,
  });
  expect((await read(draft)).item.first_published_at).toBe(start + 1);
});

test("同じ版での2回目の保存は入力と最新の版を返す", async () => {
  const id = await create();
  await expect(send(id, { version: "1", title: "先に保存" })).rejects.toMatchObject({
    status: 303,
  });
  await expect(send(id, { version: "1", title: "入力を保持" })).resolves.toMatchObject({
    status: 409,
    data: {
      version: 2,
      values: { title: "入力を保持" },
      latest: { version: 2, title: "先に保存" },
    },
  });
  expect((await read(id)).item).toMatchObject({ version: 2, title: "先に保存" });
  await expect(send(id, { version: "2", title: "見比べて保存" })).rejects.toMatchObject({
    status: 303,
  });
  expect((await read(id)).item).toMatchObject({ version: 3, title: "見比べて保存" });
});

test("ロビー期限の既定と上下限を適用し、保存済みの期限切れは保持できる", async () => {
  const lobby = { showInLobby: "on" };
  const id = await create(lobby);
  expect((await read(id)).item.lobby_until).toBe(announcementLobbyUntil("2026-12-30"));
  const today = await create({ ...lobby, lobbyDate: "2026-12-23" });
  expect((await read(today)).item.lobby_until).toBe(announcementLobbyUntil("2026-12-23"));
  const max = await create({ ...lobby, lobbyDate: "2027-03-23" });
  expect((await read(max)).item.lobby_until).toBe(announcementLobbyUntil("2027-03-23"));
  for (const lobbyDate of ["2026-12-22", "2027-03-24", "2026-02-30"]) {
    await expect(send(null, { ...lobby, lobbyDate })).resolves.toMatchObject({
      status: 400,
      data: { values: { lobbyDate }, errors: { lobbyDate: expect.any(String) } },
    });
  }
  vi.spyOn(Date, "now").mockReturnValue(announcementLobbyUntil("2026-12-30"));
  await expect(
    send(id, { ...lobby, version: "1", lobbyDate: "2026-12-29" }),
  ).resolves.toMatchObject({ status: 400 });
  await expect(send(id, { ...lobby, version: "1", lobbyDate: "2026-12-30" })).rejects.toMatchObject(
    { status: 303 },
  );
  expect((await read(id)).item.lobby_until).toBe(announcementLobbyUntil("2026-12-30"));
});

test("書記素で数え、上限を超えた入力は欄のエラーとともに返す", async () => {
  const title = "👩‍🚀".repeat(80);
  const body = "é".repeat(2000);
  const id = await create({ title, body });
  expect((await read(id)).item).toMatchObject({ title, body });
  await expect(
    send(id, { version: "1", title: title + "字", body: body + "字" }),
  ).resolves.toMatchObject({
    status: 400,
    data: {
      values: { title: title + "字", body: body + "字" },
      errors: {
        title: expect.any(String),
        body: expect.any(String),
      },
    },
  });
});

test("非公開を含む一覧を50件ずつ出す", async () => {
  await env.DB.batch(
    Array.from({ length: 51 }, (_, index) =>
      env.DB.prepare(
        `INSERT INTO announcements (id, title, body, kind, date, published, version, created_at, updated_at, updated_by)
    VALUES (?, '記事', '本文', 'other', '2026-12-23', 0, 1, ?, 0, 'admin')`,
      ).bind(String(index), index),
    ),
  );
  const first = await page("");
  expect(first).toMatchObject({ page: 1, hasNext: true });
  expect(first.items).toHaveLength(50);
  expect(first.items[0]).toMatchObject({ id: "50", published: 0 });
  expect(await page("?page=2")).toMatchObject({ page: 2, items: [{ id: "0" }], hasNext: false });
});

test("管理者でなければ404を返し、ないIDは管理者にも404を返す", async () => {
  expect(() => newPage({ locals: {} } as Parameters<typeof newPage>[0])).toThrow(
    expect.objectContaining({ status: 404 }),
  );
  await expect(list({ locals: {} } as Parameters<typeof list>[0])).rejects.toMatchObject({
    status: 404,
  });
  await expect(detail({ locals: {} } as Parameters<typeof detail>[0])).rejects.toMatchObject({
    status: 404,
  });
  await expect(send(null, {}, "")).rejects.toMatchObject({ status: 404 });
  await expect(send("missing", {}, "")).rejects.toMatchObject({ status: 404 });
  await expect(read("missing")).rejects.toMatchObject({ status: 404 });
  await expect(send("missing", { version: "1" })).rejects.toMatchObject({ status: 404 });
});
