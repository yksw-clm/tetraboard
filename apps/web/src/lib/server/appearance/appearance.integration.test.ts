import { env, withEnv } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { countD1Trips } from "../../../../test/d1-trips.ts";
import { PUT } from "../../../routes/api/account/appearance/[family]/+server";
import { readAppearance, readAppearanceRow } from "./read";

async function addAccount(id: string) {
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id).run();
}

async function addPremium(id: string, until: number) {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?1, ?1, 0)").bind(id),
    env.DB.prepare(`
      INSERT INTO premium_subscriptions (
        subscription_id, account_id, status, plan, current_period_start,
        current_period_end, cancel_at_period_end, updated_at
      ) VALUES (?1, ?1, 'active', 'month', 0, ?2, 1, 0)
    `).bind(id, until),
  ]);
}

function savedChoice(id: string) {
  return env.DB.prepare(
    "SELECT choice FROM appearance_choices WHERE account_id = ? AND family = 'shogi'",
  )
    .bind(id)
    .first<string>("choice");
}

async function put(
  accountId: string | null,
  {
    family = "shogi",
    body = '{"choice":"clear"}',
    origin = "https://example.com",
    type = "application/json",
  } = {},
) {
  const url = new URL(`https://example.com/api/account/appearance/${family}`);
  const headers = { Origin: origin, "Content-Type": type };
  return PUT({
    request: new Request(url, { method: "PUT", headers, body }),
    url,
    params: { family },
    locals: { session: accountId === null ? null : { accountId } },
  } as Parameters<typeof PUT>[0]);
}

test("本人の組と資格を一度に読み、資格が切れても保存した組を残す", async () => {
  const id = "appearance-reader";
  await addAccount(id);
  const trips = countD1Trips();
  try {
    expect(await readAppearance(env.DB, null)).toEqual({
      appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
      premium: false,
      canSave: false,
    });
    expect(trips()).toBe(0);
    expect(await readAppearance(env.DB, id)).toEqual({
      appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
      premium: false,
      canSave: true,
    });
    expect(trips()).toBe(1);
  } finally {
    vi.restoreAllMocks();
  }
  await env.DB.prepare("INSERT INTO appearance_choices VALUES (?, 'shogi', 'clear', 0)")
    .bind(id)
    .run();
  expect(await readAppearance(env.DB, id)).toEqual({
    appearance: { shogi: "clear", reversi: "standard", gomoku: "standard" },
    premium: false,
    canSave: true,
  });

  await addPremium(id, Date.now() + 60_000);
  await env.DB.prepare("UPDATE appearance_choices SET choice = 'dark' WHERE account_id = ?")
    .bind(id)
    .run();
  expect(await readAppearance(env.DB, id)).toEqual({
    appearance: { shogi: "dark", reversi: "standard", gomoku: "standard" },
    premium: true,
    canSave: true,
  });
  await env.DB.prepare(
    "UPDATE premium_subscriptions SET current_period_end = 1 WHERE account_id = ?",
  )
    .bind(id)
    .run();
  expect(await readAppearance(env.DB, id)).toEqual({
    appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
    premium: false,
    canSave: true,
  });
  expect(await savedChoice(id)).toBe("dark");
});

test.each(["{", "null", "[]", '{"shogi":42}', '{"shogi":"unknown"}'])(
  "読めない組 %s は標準で返す",
  (choices) => {
    expect(readAppearanceRow({ choices, premium_until: 100 }, 1)).toEqual({
      shogi: "standard",
      reversi: "standard",
      gomoku: "standard",
    });
  },
);

test("Origin、本人、仲間、組、資格を検査する", async () => {
  const id = "appearance-rejected";
  await addAccount(id);
  for (const [response, status, code] of [
    [await put(null, { origin: "https://wrong.example" }), 403, "forbidden"],
    [await put(null), 401, "unauthorized"],
    [await put(id, { family: "unknown" }), 404, "unknown_family"],
    [await put(id, { body: '{"choice":"unknown"}' }), 400, "unknown_choice"],
    [await put(id, { body: "{" }), 400, "unknown_choice"],
    [await put(id, { type: "text/plain" }), 400, "unknown_choice"],
    [
      await put(id, { body: `{"choice":"clear","pad":"${"x".repeat(8192)}"}` }),
      400,
      "unknown_choice",
    ],
    [await put(id, { body: '{"choice":"dark"}' }), 403, "premium_required"],
  ] as const) {
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code } });
  }
  expect(await savedChoice(id)).toBeNull();
});

test("ゲストも無料の組を保存し、同じ仲間の行を上書きできる", async () => {
  const id = "appearance-guest";
  await addAccount(id);
  expect((await put(id)).status).toBe(204);
  expect(await savedChoice(id)).toBe("clear");
  expect((await put(id, { body: '{"choice":"standard"}' })).status).toBe(204);
  expect(await savedChoice(id)).toBe("standard");
});

test("Premium の組は更新時の資格で決める", async () => {
  const id = "appearance-premium";
  await addAccount(id);
  await addPremium(id, Date.now() + 60_000);
  expect((await put(id, { body: '{"choice":"dark"}' })).status).toBe(204);
  const limiter = {
    async limit() {
      await env.DB.prepare(
        "UPDATE premium_subscriptions SET current_period_end = 1 WHERE account_id = ?",
      )
        .bind(id)
        .run();
      return { success: true };
    },
  };
  await withEnv({ ...env, FAVORITE_RATE_LIMITER: limiter }, async () => {
    expect((await put(id, { body: '{"choice":"futamoji"}' })).status).toBe(403);
  });
  expect(await savedChoice(id)).toBe("dark");
});

test("本人ごとの着せ替えのキーで書き込みを制限する", async () => {
  const id = "appearance-limited";
  await addAccount(id);
  const limit = vi.fn<typeof env.FAVORITE_RATE_LIMITER.limit>(async () => ({ success: false }));
  await withEnv({ ...env, FAVORITE_RATE_LIMITER: { limit } }, async () => {
    const response = await put(id);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
  });
  expect(limit).toHaveBeenCalledWith({ key: `appearance:${id}` });
  expect(await savedChoice(id)).toBeNull();
});

test("石の組は仲間ごとに保存し、Premium の組は資格が戻るとまた読める", async () => {
  const id = "appearance-stone";
  await addAccount(id);
  const premiumChoices = [
    ["reversi", "walnut"],
    ["reversi", "slate"],
    ["gomoku", "celadon"],
    ["gomoku", "indigo"],
  ] as const;
  for (const [family, choice] of premiumChoices) {
    const response = await put(id, { family, body: JSON.stringify({ choice }) });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: { code: "premium_required" } });
  }
  for (const family of ["reversi", "gomoku"]) {
    expect((await put(id, { family })).status).toBe(204);
  }
  await env.DB.prepare("INSERT INTO appearance_choices VALUES (?, 'card', 'clear', 0)")
    .bind(id)
    .run();
  expect((await readAppearance(env.DB, id)).appearance).toEqual({
    shogi: "standard",
    reversi: "clear",
    gomoku: "clear",
  });

  const until = Date.now() + 60_000;
  await addPremium(id, until);
  for (const [family, choice] of premiumChoices) {
    expect((await put(id, { family, body: JSON.stringify({ choice }) })).status).toBe(204);
  }
  const chosen = { shogi: "standard", reversi: "slate", gomoku: "indigo" };
  expect((await readAppearance(env.DB, id)).appearance).toEqual(chosen);

  const expiry = env.DB.prepare(
    "UPDATE premium_subscriptions SET current_period_end = ? WHERE account_id = ?",
  );
  await expiry.bind(1, id).run();
  expect((await readAppearance(env.DB, id)).appearance).toEqual({
    shogi: "standard",
    reversi: "standard",
    gomoku: "standard",
  });
  await expiry.bind(until, id).run();
  expect((await readAppearance(env.DB, id)).appearance).toEqual(chosen);
});
