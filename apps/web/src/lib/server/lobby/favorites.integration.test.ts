import { env, withEnv } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";
import { load } from "../../../routes/(app)/+page.server";
import { DELETE, PUT } from "../../../routes/api/account/favorite-games/[gameId]/+server";

// Workers の組は Svelte のルームの部品を読み込まない。
vi.mock("#lib/games/index.ts", () => ({
  gameEntry: lobbyGame,
  gameIds: () => lobbyGames.map(({ id }) => id),
}));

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
