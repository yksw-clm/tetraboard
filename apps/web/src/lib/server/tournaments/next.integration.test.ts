import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { GET } from "../../../routes/(app)/tournaments/next/[tournamentId]/+server";

let nextNumber = 2140;

test.each(["open", "closed", "upcoming", "ended", "cancelled", "missing"] as const)(
  "大会の内部 ID を番号のページへ送る（%s）",
  async (state) => {
    const number = nextNumber++;
    const id = crypto.randomUUID();
    const now = Date.now();
    const minute = 60_000;
    const startsAt = now + (state === "upcoming" ? 5 : state === "ended" ? -25 : -10) * minute;
    const endsAt = startsAt + (state === "closed" ? 15 : 20) * minute;
    if (state !== "missing") {
      await env.DB.prepare(`INSERT INTO tournaments
        (id, number, game_id, kind, starts_at, ends_at, settings, cancelled_at, created_at)
        VALUES (?, ?, 'four-shogi', 'special', ?, ?, '{}', ?, 0)`)
        .bind(id, number, startsAt, endsAt, state === "cancelled" ? now : null)
        .run();
    }

    const setHeaders = vi.fn<(headers: Record<string, string>) => void>();
    const params: Parameters<typeof GET>[0]["params"] = { tournamentId: id };
    const event = {
      params,
      setHeaders: (headers: Record<string, string>) => setHeaders(headers),
    } as Parameters<typeof GET>[0];
    const location =
      state === "missing"
        ? "/tournaments"
        : `/tournaments/${number}${state === "open" ? "?play=1" : ""}`;
    await expect(GET(event)).rejects.toMatchObject({ status: 303, location });
    expect(setHeaders).toHaveBeenCalledWith({ "Cache-Control": "no-store" });
  },
);
