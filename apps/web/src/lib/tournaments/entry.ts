import { countdown, dateLabel, timeLabel } from "./display.ts";

/** ロビーとゲームのページの入口に出す大会（ADR 0209）。時刻は UNIX ミリ秒。 */
export type EntryTournament = {
  number: number;
  gameId: string;
  title: string;
  startsAt: number;
  endsAt: number;
  /** 最後に対局を始める時刻（ADR 0199）。 */
  lastStartAt: number;
  clock: string | null;
};

export type EntryPhase = "upcoming" | "running" | "closing";

/**
 * 終わりから確定までを「結果待ち」として出す長さ。確定は終わりから 8 時間までに必ず行う（ADR 0172 の決定 9）。
 * 確定の印（`finalized_at`）は読み直したときに反映し、確定しないまま残った回もこの長さで出さなくなる。
 */
export const RESULT_WAIT_MS = 8 * 3_600_000;

export function entryPhase(event: EntryTournament, now: number): EntryPhase | null {
  if (now < event.startsAt) return "upcoming";
  if (now < event.lastStartAt) return "running";
  if (now < event.endsAt + RESULT_WAIT_MS) return "closing";
  return null;
}

/** 開催中、結果待ち、開催前の順に、いま出す 1 つを選ぶ。 */
export function pickEntry(events: readonly EntryTournament[], now: number) {
  for (const phase of ["running", "closing", "upcoming"] as const) {
    const event = events.find((item) => entryPhase(item, now) === phase);
    if (event) return { event, phase };
  }
  return null;
}

/** 札の見え方が次に変わる時刻。開いたままのタブで、始まり・最後の開始・結果待ちの終わりに替える。 */
export function nextBoundary(events: readonly EntryTournament[], now: number): number | null {
  const times = events
    .flatMap(({ startsAt, lastStartAt, endsAt }) => [
      startsAt,
      lastStartAt,
      endsAt + RESULT_WAIT_MS,
    ])
    .filter((time) => time > now);
  return times.length > 0 ? Math.min(...times) : null;
}

const DAY_MS = 86_400_000;
const JST_MS = 9 * 3_600_000;
const jstDay = (time: number) => Math.floor((time + JST_MS) / DAY_MS);

/** 開催前の札の 1 行目（「今日 20:00から・あと 5時間」など）と、日時の行。 */
export function upcomingLabels(event: EntryTournament, now: number) {
  const days = jstDay(event.startsAt) - jstDay(now);
  const start = timeLabel(event.startsAt);
  const range = `${start}〜${timeLabel(event.endsAt)}`;
  const left = countdown(event.startsAt, now);
  if (days === 0) return { lead: `今日 ${start}から・${left}`, when: range, soon: true };
  if (days === 1) return { lead: `あす ${start}から・${left}`, when: range, soon: true };
  return {
    lead: `次の大会・${left}`,
    when: `${dateLabel(event.startsAt, now)} ${range}`,
    soon: false,
  };
}

export const runningLabel = (event: EntryTournament) =>
  `いま開催中・${timeLabel(event.endsAt)} まで`;
export const closingLabel = (event: EntryTournament) =>
  `受付は ${timeLabel(event.lastStartAt)} まで・結果待ち`;
