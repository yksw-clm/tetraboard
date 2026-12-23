import { env } from "cloudflare:workers";
import type { EndSessionInput } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import { endSessionInBackground } from "./end-session";

test("セッションを終えるときは開催中の大会だけに知らせる", async () => {
  const now = Date.now();
  await env.DB.batch(
    [
      ["current", now - 60_000, now + 60_000, null],
      ["future", now + 60_000, now + 120_000, null],
      ["ended", now - 120_000, now - 60_000, null],
      ["cancelled", now - 60_000, now + 60_000, now],
    ].map(([id, start, end, cancelled], index) =>
      env.DB.prepare(
        `INSERT INTO tournaments
     (id, number, game_id, kind, starts_at, ends_at, settings, cancelled_at, created_at)
     VALUES (?, ?, 'four-shogi', 'special', ?, ?, '{}', ?, 0)`,
      ).bind(id, index + 1, start, end, cancelled),
    ),
  );
  const input: EndSessionInput = { playerId: "guest", session: "ending" };
  const endSession = vi.fn<(input: EndSessionInput) => Promise<void>>(async () => {});
  const getByName = vi.fn<(id: string) => { endSession: typeof endSession }>(() => ({
    endSession,
  }));
  const work: Promise<void>[] = [];
  endSessionInBackground(
    env.DB,
    {
      rooms: env.GAME_ROOM,
      queues: env.MATCH_QUEUE,
      tournaments: { getByName },
      waitUntil: (promise) => {
        work.push(promise);
      },
    },
    input,
  );
  await Promise.all(work);
  expect(getByName).toHaveBeenCalledExactlyOnceWith("current");
  expect(endSession).toHaveBeenCalledExactlyOnceWith(input);
});
