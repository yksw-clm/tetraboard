import { parseTimeControl, type TimeControl } from "@tetraboard/game-core";

export interface TournamentSettings {
  readonly timeControl: TimeControl;
}

export function parseTournamentSettings(json: string): TournamentSettings | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || !("timeControl" in value)) return null;
  const timeControl = parseTimeControl(value.timeControl);
  return timeControl === null ? null : { timeControl };
}

export const TOURNAMENT_TIME_CONTROLS = [
  { mainMs: 0, byoyomiMs: 30_000 },
  { mainMs: 300_000, byoyomiMs: 0 },
  { mainMs: 300_000, byoyomiMs: 30_000 },
  { mainMs: 180_000, byoyomiMs: 15_000 },
] as const satisfies readonly TimeControl[];

// 毎週の決まりを変えるときは表を直す。曜日は土曜からの日数で、時刻は UTC。
export const WEEKLY_TOURNAMENTS = [
  { gameId: "four-shogi", day: 0, startHour: 11, endHour: 13, offset: 0 },
  { gameId: "four-reversi", day: 1, startHour: 11, endHour: 13, offset: 2 },
] as const;

export const TOURNAMENT_NOTICE_MINUTES = 10;
export const TOURNAMENT_NOTICE_MS = TOURNAMENT_NOTICE_MINUTES * 60_000;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const BASE_SATURDAY_UTC = Date.UTC(2026, 11, 26);
const BASE_SATURDAY_JST = BASE_SATURDAY_UTC - 9 * HOUR_MS;

export function tournamentWeek(startsAt: number): number {
  return Math.floor((startsAt - BASE_SATURDAY_JST) / WEEK_MS);
}

interface WeeklyTournament {
  gameId: (typeof WEEKLY_TOURNAMENTS)[number]["gameId"];
  startsAt: number;
  endsAt: number;
  settings: TournamentSettings;
}

export function weeklyTournamentsBetween(from: number, until: number): WeeklyTournament[] {
  const tournaments: WeeklyTournament[] = [];
  if (!Number.isFinite(from) || !Number.isFinite(until) || from > until) return tournaments;
  const lastWeek = tournamentWeek(until);
  for (let week = tournamentWeek(from); week <= lastWeek; week += 1) {
    for (const { gameId, day, startHour, endHour, offset } of WEEKLY_TOURNAMENTS) {
      const date = BASE_SATURDAY_UTC + week * WEEK_MS + day * DAY_MS;
      const startsAt = date + startHour * HOUR_MS;
      if (startsAt < from || startsAt > until) continue;
      const timeControl =
        TOURNAMENT_TIME_CONTROLS[((((week + offset) % 4) + 4) % 4) as 0 | 1 | 2 | 3];
      tournaments.push({
        gameId,
        startsAt,
        endsAt: date + endHour * HOUR_MS,
        settings: { timeControl },
      });
    }
  }
  return tournaments.toSorted(
    (a, b) => a.startsAt - b.startsAt || a.gameId.localeCompare(b.gameId),
  );
}

export function weeklyTournamentNoticeLabel(game: WeeklyTournament["gameId"]): string {
  const { startHour } = WEEKLY_TOURNAMENTS.find(({ gameId }) => gameId === game)!;
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(BASE_SATURDAY_UTC + startHour * HOUR_MS - TOURNAMENT_NOTICE_MS);
}
