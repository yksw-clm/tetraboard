import { env } from "cloudflare:workers";
import { expect, inject, test } from "vitest";
import { isPublicPlayerOwner, resolvePublicPlayer } from "./public-player.ts";
import { load } from "../../../routes/(app)/users/[id]/+page.server";

const member = "00000000-0000-4000-8000-000000000091";
const guest = "00000000-0000-4000-8000-00000000009a";
const source = "00000000-0000-4000-8000-000000000093";
const deleted = "00000000-0000-4000-8000-000000000094";
const current = "/users/@clover_4";

const resolve = (segment: string, raw = segment) =>
  resolvePublicPlayer(env.DB, segment, `/users/${raw}`);

test("現在と過去の @ID、内部 ID と統合元を解決する", async () => {
  await env.DB.batch([
    // 0014 より前からあるプロフィールを再現する。
    env.DB.prepare("DROP TRIGGER profiles_check_handle_insert"),
    env.DB.prepare("DROP TRIGGER profiles_record_handle_insert"),
    env.DB.prepare("DROP TRIGGER profiles_check_handle_update"),
    env.DB.prepare("DROP TRIGGER profiles_record_handle_update"),
    env.DB.prepare("DROP TABLE handle_history"),
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(member, guest),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', 'public-member', ?, 0)").bind(
      member,
    ),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, handle, updated_at) VALUES (?, '四つ葉', 'clover_4', 17)",
    ).bind(member),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, member),
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(deleted),
  ]);

  const migration = inject("migrations").find(({ name }) => name === "0014_handle_history.sql")!;
  await env.DB.batch(migration.queries.map((query) => env.DB.prepare(query)));
  expect(
    await env.DB.prepare("SELECT * FROM handle_history WHERE handle = 'clover_4'").first(),
  ).toEqual({
    handle: "clover_4",
    account_id: member,
    claimed_at: 17,
  });
  await env.DB.prepare(
    "INSERT INTO handle_history VALUES ('old_clover', ?, 0), ('retired_clover', ?, 0), ('old_guest', ?, 0)",
  )
    .bind(member, deleted, guest)
    .run();

  expect(await resolve("@clover_4")).toMatchObject({
    kind: "player",
    id: member,
    name: "四つ葉",
    guest: false,
  });
  expect(await resolve(guest)).toMatchObject({
    kind: "player",
    id: guest,
    handle: null,
    guest: true,
  });
  for (const alias of [member, source, "@old_clover"]) {
    expect(await resolve(alias)).toEqual({ kind: "redirect", status: 302, path: current });
  }
  expect(await resolve("@old_guest")).toEqual({
    kind: "redirect",
    status: 302,
    path: `/users/${guest}`,
  });
  for (const [segment, raw] of [
    ["clover_4", "clover_4"],
    ["@clover_4", "%40clover_4"],
    ["@CLOVER_4", "@CLOVER_4"],
    ["@clover_4", "@clover_4/"],
  ] as const) {
    expect(await resolve(segment, raw)).toEqual({ kind: "redirect", status: 301, path: current });
  }
  for (const id of ["@retired_clover", deleted]) {
    expect(await resolve(id)).toEqual({ kind: "deleted" });
    await expect(
      load({
        params: { id },
        url: new URL(`https://example.com/users/${id}`),
        locals: { session: null },
        setHeaders: (headers) => expect(headers["X-Robots-Tag"]).toBe("noindex"),
      } as Parameters<typeof load>[0]),
    ).rejects.toMatchObject({
      status: 404,
      body: { message: "このプレイヤーは退会しました。" },
    });
  }
  expect(await resolve("@unknown")).toEqual({ kind: "unknown" });
  expect(await resolve(guest.toUpperCase())).toEqual({ kind: "unknown" });
  expect(await isPublicPlayerOwner(env.DB, source, member)).toBe(true);
  expect(await isPublicPlayerOwner(env.DB, guest, member)).toBe(false);
});

test("公開ページの戦績は CPU 補充のレート戦とその撃破を数える", async () => {
  const playerId = "00000000-0000-4000-8000-00000000009b";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(playerId),
    env.DB.prepare(`
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count,
        started_at, ended_at, outcome_detail, rated)
      VALUES ('public-rated', 'rated-id', 'four-shogi', 1, '{}', 4, 0, 10, '{}', 1),
        ('public-casual', 'casual-id', 'four-shogi', 1, '{}', 4, 0, 10, '{}', 0)
    `),
    env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, account_id, rank, cpu_level, ended_at, knockouts)
      SELECT id, 0, 'human', ?, 1, NULL, 10, CASE rated WHEN 1 THEN 3 ELSE 2 END FROM matches
      WHERE id IN ('public-rated', 'public-casual')
      UNION ALL
      SELECT id, seat, 'cpu', NULL, seat + 1, '1', 10, 0 FROM matches
      CROSS JOIN (SELECT 1 AS seat UNION ALL SELECT 2 UNION ALL SELECT 3)
      WHERE id IN ('public-rated', 'public-casual')
    `).bind(playerId),
  ]);

  const event = {
    params: { id: playerId },
    url: new URL(`https://example.com/users/${playerId}`),
    locals: { session: null },
    setHeaders: (headers) => expect(headers["X-Robots-Tag"]).toBe("noindex"),
  } as Parameters<typeof load>[0];
  const result = await load({
    ...event,
    parent: async () => ({
      account: { state: "none" },
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
    }),
  });
  expect(result).toMatchObject({
    viewerMember: false,
    mypage: {
      total: 2,
      standings: [{ gameId: "four-shogi", mode: "singles", result: 1, count: 1 }],
      knockouts: [{ gameId: "four-shogi", games: 1, knockouts: 3, perfect: 1 }],
    },
  });
});
