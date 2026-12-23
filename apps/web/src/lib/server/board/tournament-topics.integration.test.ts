import { TOURNAMENT_TIME_CONTROLS } from "@tetraboard/tournament";
import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { load as tournamentPage } from "../../../routes/(app)/tournaments/[id]/+page.server";
import { cancelTournament, createSpecialTournament } from "../admin/tournaments";
import { listTopics } from "./read";

const now = Date.UTC(2026, 11, 23);
const hour = 3_600_000;
const day = 24 * hour;
// 毎週の回と重ならない水曜日の昼。
const startsAt = Date.UTC(2026, 11, 30, 12);
const endsAt = startsAt + 2 * hour;
const timeControl = TOURNAMENT_TIME_CONTROLS[0];

async function listed(at: number) {
  const { topics } = await listTopics(env.DB, at, null, null, 50, null);
  return topics.filter(({ kind }) => kind === "tournament").map(({ number }) => number);
}

async function create(start: number) {
  const created = await createSpecialTournament(
    env.DB,
    { gameId: "four-shogi", startsAt: start, endsAt: start + 2 * hour, timeControl },
    "test-admin",
    now,
  );
  expect(created.status).toBe("created");
  if (created.status !== "created") throw new Error("not created");
  const topic = await env.DB.prepare("SELECT id FROM board_topics WHERE tournament_id = ?")
    .bind(created.id)
    .first<{ id: number }>();
  return { ...created, topic: topic!.id };
}

test("大会の話題は開始の時刻に一覧に出て、書き込みがなければ終わりから 24 時間で消える", async () => {
  const { topic, number } = await create(startsAt);
  expect(await listed(now)).not.toContain(topic);
  expect(await listed(startsAt - 1)).not.toContain(topic);
  expect(await listed(startsAt)).toContain(topic);
  expect(await listed(endsAt + day - 1)).toContain(topic);
  expect(await listed(endsAt + day)).not.toContain(topic);

  await env.DB.prepare("UPDATE board_topics SET live_posts = 1 WHERE id = ?").bind(topic).run();
  expect(await listed(endsAt + 7 * day)).toContain(topic);

  const depends = vi.fn<(...dependencies: string[]) => void>();
  const page = await tournamentPage({
    params: { id: String(number) },
    locals: { session: null },
    setHeaders: vi.fn<(headers: Record<string, string>) => void>(),
    depends,
  } as unknown as Parameters<typeof tournamentPage>[0]);
  expect(page).toMatchObject({ boardTopic: topic });
  expect(depends).toHaveBeenCalledWith("tournament:detail");
});

test("大会を中止すると、書き込みのない話題を一覧から外す", async () => {
  const start = startsAt + 7 * day;
  const { id, topic } = await create(start);
  const cancelledAt = now + hour;
  expect((await cancelTournament(env.DB, id, "test-admin", cancelledAt)).status).toBe("cancelled");
  const row = await env.DB.prepare("SELECT empty_until FROM board_topics WHERE id = ?")
    .bind(topic)
    .first<{ empty_until: number }>();
  expect(row?.empty_until).toBe(cancelledAt);
  expect(await listed(start)).not.toContain(topic);
});
