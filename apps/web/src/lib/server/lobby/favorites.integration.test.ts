import { env, withEnv } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";
import * as announcements from "#lib/server/announcements/reads.ts";
import { countD1Trips } from "../../../../test/d1-trips.ts";
import { load } from "../../../routes/(app)/+page.server";
import { rankingMonth } from "#lib/rating/count-ranking.ts";
import { load as loadGame } from "../../../routes/(app)/games/[gameId]/+page.server";
import { DELETE, PUT } from "../../../routes/api/account/favorite-games/[gameId]/+server";

// Workers の組は Svelte のルームの部品を読み込まない。
vi.mock("#lib/games/index.ts", () => ({
  gameEntry: lobbyGame,
  gameIds: () => lobbyGames.map(({ id }) => id),
}));

const open = vi.hoisted(() => ["shogi", "four-shogi", "reversi"]);
vi.mock("@tetraboard/rating/public", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tetraboard/rating/public")>();
  return { ...actual, ratedOpenGames: open, isRatedOpen: (id: string) => open.includes(id) };
});

async function write(
  method: "PUT" | "DELETE",
  accountId: string | null,
  gameId = "shogi",
  origin = "https://example.com",
) {
  const url = new URL(`https://example.com/api/account/favorite-games/${gameId}`);
  return (method === "PUT" ? PUT : DELETE)({
    request: new Request(url, { method, headers: { Origin: origin }, body: "ignored" }),
    url,
    locals: { session: accountId === null ? null : { accountId } },
    params: { gameId },
  } as Parameters<typeof PUT>[0]);
}

async function addAccount(id: string) {
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id).run();
}

function loadLobby(accountId: string | null) {
  return load({
    locals: { session: accountId === null ? null : { accountId } },
    depends: () => {},
  } as Parameters<typeof load>[0]);
}

function loadGamePage(gameId: string) {
  return loadGame({
    params: { gameId },
    locals: { session: null },
    depends: () => {},
  } as Parameters<typeof loadGame>[0]);
}

test("総合ロビーは期限内のお知らせを表示用の列だけで返す", async () => {
  await env.DB.prepare(`INSERT INTO announcements
    (id, title, body, kind, date, published, lobby_until, first_published_at, version, created_at, updated_at, updated_by)
    VALUES ('lobby', '記事', '本文', 'feature', '2026-12-23', 1, ?, 1, 1, 1, 1, 'admin')`)
    .bind(Date.now() + 60_000)
    .run();
  expect(await loadLobby(null)).toHaveProperty("announcement", {
    id: "lobby",
    title: "記事",
    kind: "feature",
    date: "2026-12-23",
  });
  await env.DB.prepare("UPDATE announcements SET lobby_until = 1 WHERE id = 'lobby'").run();
  expect(await loadLobby(null)).toHaveProperty("announcement", null);
});

test("お知らせの読み取りに失敗しても総合ロビーを返す", async () => {
  const failure = new Error("D1");
  const read = vi.spyOn(announcements, "lobbyAnnouncementStatement").mockImplementationOnce(() => {
    throw failure;
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await loadLobby(null)).toMatchObject({ announcement: null, rooms: [], favorites: [] });
    expect(read).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(expect.any(String), failure);
  } finally {
    vi.restoreAllMocks();
  }
});

test("同じ★を続けて付けても一行だけ保存し、続けて外しても成功する", async () => {
  const id = "favorite-api";
  await addAccount(id);
  const rows = () =>
    env.DB.prepare("SELECT game_id FROM account_favorite_games WHERE account_id = ?")
      .bind(id)
      .all();
  for (const method of ["PUT", "DELETE"] as const) {
    for (let i = 0; i < 2; i++) {
      const response = await write(method, id);
      expect(response.status).toBe(204);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
    expect((await rows()).results).toEqual(method === "PUT" ? [{ game_id: "shogi" }] : []);
  }
});

/**
 * 本物の binding は壁時計の分にそろえた窓で数えるため、埋める途中で分をまたぐと数が戻る（TB-95）。
 * キーごとに `limit` 回まで通す limiter に差し替え、数えたキーも確かめる。
 */
function countingLimiter(limit: number) {
  const keys: string[] = [];
  return {
    keys,
    async limit({ key }: { key: string }) {
      keys.push(key);
      return { success: keys.filter((counted) => counted === key).length <= limit };
    },
  };
}

test("Origin、本人、ゲームの順に確かめ、本人ごとの書き込みを制限する", async () => {
  const id = "favorite-limited";
  const other = "favorite-unlimited";
  await addAccount(id);
  await addAccount(other);
  const limiter = countingLimiter(1);
  await (withEnv({ ...env, FAVORITE_RATE_LIMITER: limiter }, async () => {
    expect((await write("PUT", id)).status).toBe(204);
    for (const [response, status, code] of [
      [await write("PUT", null, "unknown", "https://wrong.example"), 403, "forbidden"],
      [await write("DELETE", null, "unknown"), 401, "unauthorized"],
      [await write("PUT", id, "unknown"), 404, "unknown_game"],
      [await write("DELETE", id), 429, "favorite_limit"],
    ] as const) {
      expect(response.status).toBe(status);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ error: { code } });
      expect(response.headers.get("Retry-After")).toBe(status === 429 ? "60" : null);
    }
    expect((await write("PUT", other)).status).toBe(204);
  }) as Promise<void>);
  // 断った書き込みと、Origin・本人・ゲームで断った要求は数えない。
  expect(limiter.keys).toEqual([`favorite:${id}`, `favorite:${id}`, `favorite:${other}`]);
  expect(await loadLobby(id)).toMatchObject({ favorites: ["shogi"] });
  expect(await loadLobby(other)).toMatchObject({ favorites: ["shogi"] });
});

test("ロビーは本人のお気に入りだけを読み、一覧から外れた ID を捨てる", async () => {
  const own = "favorite-own";
  const source = "favorite-source";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(own, source),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, own),
    env.DB.prepare(`
      INSERT INTO account_favorite_games VALUES
        (?1, 'shogi', 0), (?1, 'old-game', 0), (?2, 'reversi', 0)
    `).bind(own, source),
  ]);
  expect(await loadLobby(own)).toMatchObject({ favorites: ["shogi"] });
  expect(await loadLobby(null)).toMatchObject({ favorites: [] });
});

test("ロビーは登録者のレートをお気に入りと同じ往復で読み、ゲストには返さない", async () => {
  const member = "lobby-rating-member";
  const guest = "lobby-rating-guest";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(member, guest),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
      member,
      member,
    ),
    env.DB.prepare("INSERT INTO account_favorite_games VALUES (?, 'shogi', 0)").bind(member),
    env.DB.prepare(`
      INSERT INTO ratings VALUES (?1, 'shogi', 1522.5, NULL, 6, 0),
        (?1, 'four-reversi', 27, 2, 8, 0), (?2, 'shogi', 1700, NULL, 7, 0)
    `).bind(member, guest),
  ]);
  const trips = countD1Trips();
  try {
    expect(await loadLobby(member)).toMatchObject({
      favorites: ["shogi"],
      ratings: [{ gameId: "shogi", rating: 1523, games: 6 }],
    });
    // お知らせと掲示板はほかの情報と並べて読むので、直列の往復は増えない。
    expect(trips()).toBe(6);
    expect(await loadLobby(guest)).toMatchObject({ ratings: [] });
    expect(trips()).toBe(12);
    expect(await loadLobby(null)).toMatchObject({ ratings: [] });
    expect(trips()).toBe(15);
  } finally {
    vi.restoreAllMocks();
  }
});

test("開いたゲームがなければ、ロビーは本人のレートの文を batch に入れない", async () => {
  const member = "lobby-rating-closed";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(member),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
      member,
      member,
    ),
    env.DB.prepare("INSERT INTO ratings VALUES (?, 'shogi', 1600, NULL, 6, 0)").bind(member),
  ]);
  const batch = vi.spyOn(Object.getPrototypeOf(env.DB) as D1Database, "batch");
  const statements = () => batch.mock.calls.flatMap(([list]) => list).length;
  const saved = open.splice(0);
  try {
    expect(await loadLobby(member)).toMatchObject({ ratings: [] });
    const closed = statements();
    open.push(...saved);
    expect(await loadLobby(member)).toMatchObject({ ratings: [{ gameId: "shogi" }] });
    // 開いたときだけ、本人のレートの 1 文が増える。
    expect(statements() - closed).toBe(closed + 1);
  } finally {
    open.splice(0, open.length, ...saved);
    vi.restoreAllMocks();
  }
});

test("ゲームのページは今月の首位だけを公開ルームと一緒に読む", async () => {
  const leader = "game-ranking-leader";
  const second = "game-ranking-second";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(leader, second),
    env.DB.prepare(
      "INSERT INTO account_identities VALUES ('google', ?1, ?1, 0), ('google', ?2, ?2, 0)",
    ).bind(leader, second),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, updated_at) VALUES (?, 'たろう', 0)",
    ).bind(leader),
    env.DB.prepare(`
      INSERT INTO match_tallies VALUES
        (?1, 'four-shogi', ?3, 18, 8, 0, 1, 1, NULL),
        (?2, 'four-shogi', ?3, 24, 6, 0, 1, 1, NULL),
        (?2, 'four-shogi', 'all', 100, 99, 0, 1, 1, NULL),
        (?1, 'four-reversi', ?3, 5, 3, 0, 1, 1, NULL)
    `).bind(leader, second, rankingMonth(Date.now())),
  ]);
  const trips = countD1Trips();
  try {
    expect(await loadGamePage("four-shogi")).toMatchObject({
      ratedOpen: true,
      leader: { name: "たろう", wins: 8 },
    });
    expect(trips()).toBe(1);
    expect(await loadGamePage("reversi")).toMatchObject({ ratedOpen: true, leader: null });
    expect(trips()).toBe(2);
    expect(await loadGamePage("four-reversi")).toMatchObject({
      ratedOpen: false,
      leader: { name: "たろう", wins: 3 },
    });
    expect(trips()).toBe(3);
  } finally {
    vi.restoreAllMocks();
  }
});
