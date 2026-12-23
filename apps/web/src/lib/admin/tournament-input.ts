import { TOURNAMENT_TIME_CONTROLS, WEEKLY_TOURNAMENTS } from "@tetraboard/tournament";
import type { TimeControl } from "@tetraboard/game-core";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const TOURNAMENT_CREATION_CLOSED =
  "本番では、旧版の大会を移して開くまで、毎週の回も特別な回も作りません。";

export const tournamentGames = WEEKLY_TOURNAMENTS.map(({ gameId }) => gameId);
const tournamentClockLabels = [
  "秒読み 30 秒だけ",
  "5 分の切れ負け",
  "5 分 + 秒読み 30 秒",
  "3 分 + 秒読み 15 秒",
] as const;
export const tournamentClockOptions = tournamentClockLabels.map((label, index) => ({
  value: String(index),
  label,
}));

export function tournamentClockName(timeControl: TimeControl): string {
  const index = TOURNAMENT_TIME_CONTROLS.findIndex(
    ({ mainMs, byoyomiMs }) => mainMs === timeControl.mainMs && byoyomiMs === timeControl.byoyomiMs,
  );
  return tournamentClockLabels[index] ?? "時計の設定を確認できません";
}

export interface SpecialTournamentInput {
  gameId: (typeof tournamentGames)[number];
  startsAt: number;
  endsAt: number;
  timeControl: TimeControl;
}

export const defaultTournamentValues = {
  gameId: "",
  startsAt: "",
  endsAt: "",
  timeControl: "0",
};

function parseJapanDateTime(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match || match[0] !== value) return null;
  const [, year, month, day, hour, minute] = match.map(Number);
  if (year === 0) return null;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute);
  if (date.toISOString().slice(0, 16) !== value) return null;
  return date.getTime() - 9 * HOUR;
}

export function parseTournamentForm(form: FormData, now: number) {
  const read = (field: string) => {
    const value = form.get(field);
    return typeof value === "string" ? value : "";
  };
  const values = {
    gameId: read("gameId"),
    startsAt: read("startsAt"),
    endsAt: read("endsAt"),
    timeControl: read("timeControl"),
  };
  const errors: Partial<Record<keyof typeof values, string>> = {};
  const gameId = tournamentGames.find((game) => game === values.gameId);
  const timeControl =
    TOURNAMENT_TIME_CONTROLS[
      tournamentClockOptions.findIndex(({ value }) => value === values.timeControl)
    ];
  const startsAt = parseJapanDateTime(values.startsAt);
  const endsAt = parseJapanDateTime(values.endsAt);
  if (!gameId) errors.gameId = "ゲームを選んでください。";
  if (!timeControl) errors.timeControl = "時計を選んでください。";

  for (const [field, at] of [
    ["startsAt", startsAt],
    ["endsAt", endsAt],
  ] as const) {
    if (at === null) errors[field] = "実在する日時を入力してください。";
    else if (at % (5 * MINUTE) !== 0) errors[field] = "分は 5 の倍数にしてください。";
  }

  if (startsAt !== null && !errors.startsAt) {
    if (startsAt <= now) errors.startsAt = "開始は今より後にしてください。";
    else if (startsAt > now + 365 * 24 * HOUR)
      errors.startsAt = "開始は今から 365 日以内にしてください。";
  }
  if (startsAt !== null && endsAt !== null && !errors.endsAt) {
    const duration = endsAt - startsAt;
    if (duration < 30 * MINUTE || duration > 6 * HOUR)
      errors.endsAt = "大会の長さは 30 分以上 6 時間以下にしてください。";
  }

  const input: SpecialTournamentInput | null =
    gameId && timeControl && startsAt !== null && endsAt !== null && !Object.keys(errors).length
      ? { gameId, startsAt, endsAt, timeControl }
      : null;
  return { values, errors, input };
}

function japanTime(at: number) {
  const date = new Date(at + 9 * HOUR);
  const day = `${date.getUTCMonth() + 1}/${date.getUTCDate()}（${"日月火水木金土"[date.getUTCDay()]}）`;
  return { day, clock: date.toISOString().slice(11, 16), date: date.toISOString().slice(0, 10) };
}

export function tournamentTimeRange(startsAt: number, endsAt: number): string {
  const start = japanTime(startsAt);
  const end = japanTime(endsAt);
  return `${start.day}${start.clock}〜${start.date === end.date ? "" : end.day}${end.clock}`;
}
