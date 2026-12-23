import { env, withEnv } from "cloudflare:workers";
import { beforeEach, expect, test, vi } from "vitest";
import { TOURNAMENT_TIME_CONTROLS } from "@tetraboard/tournament";
import type { SpecialTournamentInput } from "#lib/admin/tournament-input.ts";
import {
  actions as listActions,
  load as listPage,
} from "../../../routes/admin/tournaments/+page.server";
import {
  actions as newActions,
  load as newPage,
} from "../../../routes/admin/tournaments/new/+page.server";
import { cancelTournament, createSpecialTournament, listAdminTournaments } from "./tournaments.ts";

const now = Date.UTC(2026, 11, 23);
const hour = 3_600_000;
const weeklyStart = Date.UTC(2026, 11, 26, 11);
const timeControl = TOURNAMENT_TIME_CONTROLS[0];
const settings = JSON.stringify({ timeControl });
const admin = "test-admin";

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM moderation_actions"),
    env.DB.prepare("DELETE FROM tournaments"),
    env.DB.prepare("DELETE FROM legacy_tournaments"),
  ]);
});

function row(
  number: number,
  startsAt: number,
  {
    cancelledAt = null,
    finalizedAt = null,
    kind = "special",
  }: {
    cancelledAt?: number | null;
    finalizedAt?: number | null;
    kind?: "special" | "weekly";
  } = {},
) {
  return env.DB.prepare(`
    INSERT INTO tournaments
      (id, number, game_id, kind, starts_at, ends_at, settings, cancelled_at, finalized_at, created_at)
    VALUES (?, ?, 'four-shogi', ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    String(number),
    number,
    kind,
    startsAt,
    startsAt + 2 * hour,
    settings,
    cancelledAt,
    finalizedAt,
    now,
  );
}

function create(
  startsAt: number,
  endsAt = startsAt + hour,
  gameId: SpecialTournamentInput["gameId"] = "four-shogi",
) {
  return createSpecialTournament(env.DB, { gameId, startsAt, endsAt, timeControl }, admin, now);
}

function audit() {
  return env.DB.prepare(`
    SELECT admin_id, action, target_kind, target_id, report_count, detail, created_at
    FROM moderation_actions ORDER BY action, target_id
  `)
    .all<{
      admin_id: string;
      action: string;
      target_kind: string;
      target_id: string;
      report_count: number;
      detail: string;
      created_at: number;
    }>()
    .then(({ results }) =>
      results.map((item) => ({ ...item, detail: JSON.parse(item.detail) as unknown })),
    );
}

async function legacy(number: number) {
  await env.DB.prepare(`
    INSERT INTO legacy_tournaments (id, name, game_id, finalized_at, number)
    VALUES ('legacy', '旧版', 'four-shogi', 1, ?)
  `)
    .bind(number)
    .run();
}

const read = (view: Parameters<typeof listAdminTournaments>[1], at: number) =>
  listAdminTournaments(env.DB, view, 1, at).then(({ items }) =>
    items.map(({ number, status }) => [number, status]),
  );

test("区切りと表示の状態は開始・終了の境目に従い、時刻が同じ行は番号順に出す", async () => {
  const start = now + hour;
  await env.DB.batch([
    row(3, start + hour),
    row(2, start),
    row(1, start),
    row(4, start - hour),
    row(5, start - 3 * hour, { finalizedAt: now }),
    row(6, start - 4 * hour, { finalizedAt: now }),
    row(7, start + hour, { cancelledAt: now - 2 }),
    row(8, start, { cancelledAt: now - 1 }),
  ]);
  await legacy(50);
  expect(await read("upcoming", start - 1)).toEqual([
    [1, "upcoming"],
    [2, "upcoming"],
    [3, "upcoming"],
  ]);
  expect(await read("upcoming", start)).toEqual([[3, "upcoming"]]);
  expect(await read("active", start)).toEqual([
    [4, "running"],
    [1, "running"],
    [2, "running"],
  ]);
  expect(await read("active", start + 2 * hour)).toEqual([
    [4, "closing"],
    [1, "closing"],
    [2, "closing"],
    [3, "running"],
  ]);
  expect(await read("finished", start)).toEqual([
    [5, "finished"],
    [6, "finished"],
  ]);
  expect(await read("cancelled", start)).toEqual([
    [8, "cancelled"],
    [7, "cancelled"],
  ]);
});

test("一覧を 50 件ずつ送り、未定義の区切りを開催前にする", async () => {
  using clock = vi.spyOn(Date, "now");
  clock.mockReturnValue(now);
  await env.DB.batch(Array.from({ length: 51 }, (_, index) => row(index + 1, now + hour)));
  const url = new URL("https://example.com/admin/tournaments?view=constructor");
  const page = (query: string) =>
    listPage({ locals: { admin }, url: new URL(query, url) } as Parameters<typeof listPage>[0]);
  const first = await page(url.href);
  expect(first).toMatchObject({ view: "upcoming", page: 1, hasNext: true });
  expect(first.items.map(({ number }) => number)).toEqual(
    Array.from({ length: 50 }, (_, index) => index + 1),
  );
  expect(await page("?view=upcoming&page=2")).toMatchObject({
    page: 2,
    items: [{ number: 51, settings: { timeControl } }],
    hasNext: false,
  });
});

test("特別な回と毎週の回は、新旧の最大番号に続けて番号を取る", async () => {
  await legacy(70);
  await row(35, now + 8 * hour).run();
  expect(await create(now + hour)).toMatchObject({ status: "created", number: 71 });
  await row(72, weeklyStart, { kind: "weekly" }).run();
  expect(await create(now + 2 * hour)).toMatchObject({ status: "created", number: 73 });
});

test("同じゲームの重なりだけを断り、端が接する回と中止した回は重ならない", async () => {
  const start = now + hour;
  await row(1, start).run();
  await row(2, now + 8 * hour, { cancelledAt: now }).run();
  expect(await create(start + hour)).toEqual({
    status: "overlap",
    conflict: {
      number: 1,
      gameId: "four-shogi",
      startsAt: start,
      endsAt: start + 2 * hour,
      kind: "special",
    },
  });
  expect(await audit()).toEqual([]);
  expect(await create(start + 2 * hour)).toMatchObject({ status: "created", number: 3 });
  expect(await create(start + hour, start + 2 * hour, "four-reversi")).toMatchObject({
    status: "created",
    number: 4,
  });
  expect(await create(now + 8 * hour)).toMatchObject({ status: "created", number: 5 });
  expect(await audit()).toHaveLength(3);
});

test("毎週の枠は未作成なら断り、作成と中止のあとなら特別な回を足せる", async () => {
  expect(await create(weeklyStart + hour)).toMatchObject({
    status: "weekly_slot",
    slot: { startsAt: weeklyStart, endsAt: weeklyStart + 2 * hour },
  });
  await row(1, weeklyStart, { kind: "weekly" }).run();
  expect(await create(weeklyStart - hour, weeklyStart + hour)).toMatchObject({
    status: "overlap",
    conflict: { kind: "weekly", number: 1 },
  });
  expect(await audit()).toEqual([]);
  expect(await cancelTournament(env.DB, "1", admin, now)).toEqual({
    status: "cancelled",
    number: 1,
  });
  expect(await create(weeklyStart + hour)).toMatchObject({ status: "created", number: 2 });
  expect(await audit()).toHaveLength(2);
});

test("同時に特別な回を作っても番号は重複せず、作成ごとに操作を記録する", async () => {
  const starts = [now + hour, now + 2 * hour];
  const results = await Promise.all(starts.map((start) => create(start)));
  const numbers = results.map((result) => (result.status === "created" ? result.number : null));
  expect(numbers.toSorted()).toEqual([1, 2]);
  const entries = await audit();
  expect(entries).toHaveLength(2);
  for (const [index, result] of results.entries()) {
    expect(result.status).toBe("created");
    if (result.status !== "created") continue;
    expect(entries).toContainEqual({
      admin_id: admin,
      action: "create_tournament",
      target_kind: "tournament",
      target_id: result.id,
      report_count: 0,
      created_at: now,
      detail: {
        number: result.number,
        gameId: "four-shogi",
        startsAt: starts[index],
        endsAt: starts[index] + hour,
        timeControl,
      },
    });
  }
});

test("開催前だけ中止し、開始の瞬間や中止済みの操作は記録しない", async () => {
  const start = now + hour;
  await env.DB.batch([row(1, start), row(2, now), row(3, now - hour, { finalizedAt: now })]);
  expect(await cancelTournament(env.DB, "missing", admin, now)).toEqual({ status: "not_found" });
  expect(await cancelTournament(env.DB, "2", admin, now)).toEqual({ status: "started" });
  expect(await cancelTournament(env.DB, "3", admin, now)).toEqual({ status: "started" });
  expect(await cancelTournament(env.DB, "1", admin, start - 1)).toEqual({
    status: "cancelled",
    number: 1,
  });
  expect(await cancelTournament(env.DB, "1", admin, start - 1)).toEqual({
    status: "already_cancelled",
  });
  expect(await audit()).toEqual([
    {
      admin_id: admin,
      action: "cancel_tournament",
      target_kind: "tournament",
      target_id: "1",
      report_count: 0,
      created_at: start - 1,
      detail: {
        number: 1,
        gameId: "four-shogi",
        startsAt: start,
        endsAt: start + 2 * hour,
        kind: "special",
      },
    },
  ]);
  expect(await listAdminTournaments(env.DB, "cancelled", 1, now)).toMatchObject({
    items: [{ id: "1", cancelledAt: start - 1, status: "cancelled" }],
  });
});

test("作成が閉じているときは直接 POST しても作れず、中止はできる", async () => {
  await row(1, Date.now() + hour).run();
  const locals = { admin };
  await withEnv({ ...env, WEEKLY_TOURNAMENTS: "closed" }, async () => {
    expect(newPage({ locals } as Parameters<typeof newPage>[0])).toEqual({ creationOpen: false });
    const createRequest = new Request("https://example.com/admin/tournaments/new?/create", {
      method: "POST",
      body: new URLSearchParams({
        gameId: "four-shogi",
        startsAt: "2027-01-04T20:00",
        endsAt: "2027-01-04T22:00",
        timeControl: "0",
      }),
    });
    await expect(
      newActions.create({ locals, request: createRequest } as Parameters<
        typeof newActions.create
      >[0]),
    ).resolves.toMatchObject({ status: 400 });
    expect(await audit()).toEqual([]);
    expect(await env.DB.prepare("SELECT count(*) AS total FROM tournaments").first("total")).toBe(
      1,
    );
    const cancelRequest = new Request("https://example.com/admin/tournaments?/cancel", {
      method: "POST",
      body: new URLSearchParams({ id: "1" }),
    });
    await expect(
      listActions.cancel({ locals, request: cancelRequest } as Parameters<
        typeof listActions.cancel
      >[0]),
    ).rejects.toMatchObject({ status: 303, location: "?view=cancelled&cancelled=1" });
  });
});
