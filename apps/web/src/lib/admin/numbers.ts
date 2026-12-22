// 管理画面の「数字」のページで、表とグラフが共有する形と書式。定義は docs/measurement.md にある。

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** 表とグラフに出す週の数（今週を含む）。 */
export const SHOWN_WEEKS = 8;

export interface NumbersWeek {
  /** 日本時間の月曜 0 時。 */
  readonly start: number;
  /** 今週（途中まで）なら true。 */
  readonly partial: boolean;
  /** 訪問とログインを、この週の途中から数え始めたなら true。 */
  readonly eventsFromMidweek: boolean;
  /** 出来事から数えるので、数え始める前の週と、読めないときは null。 */
  readonly visits: number | null;
  readonly players: number;
  readonly cpuOnly: number;
  readonly humans: number;
  readonly logins: number | null;
  /** 0 から 1。前の週に遊んだ人がいなければ null。 */
  readonly retention: number | null;
}

/** 出来事（Analytics Engine）を読めたか。off は読む手段がない環境（ローカルと、計測を始める前の本番）。 */
export type UsageState = "ok" | "off" | "error";

export interface NumbersPage {
  /** 古い週から。 */
  readonly weeks: readonly NumbersWeek[];
  readonly usage: UsageState;
}

export type NumbersView = "table" | "chart";

export function parseNumbersView(value: string | null): NumbersView {
  return value === "chart" ? "chart" : "table";
}

const day = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "numeric",
  day: "numeric",
});

/** 週の始まりの「12/14」の形。 */
export function weekLabel(start: number): string {
  return day.format(start);
}

export function formatCount(value: number | null): string {
  return value === null ? "—" : value.toLocaleString("ja-JP");
}

export function formatRate(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

/** 0 から始まる縦の軸の上端。最大値を、上の桁で切り上げる。 */
export function axisMax(values: readonly (number | null)[], percent: boolean): number {
  if (percent) return 1;
  const max = Math.max(0, ...values.filter((value): value is number => value !== null));
  if (max === 0) return 1;
  const step = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max / step) * step;
}

/**
 * 線の切れ目を決める。値のない週で線を切り、途中の今週へつなぐ線は別に返す。
 * 返すのは週の番号の並び（古い週から 0）。点が 1 つだけの切れ端も、点として描けるよう返す。
 */
export function lineRuns(
  values: readonly (number | null)[],
  partialLast: boolean,
): { full: number[][]; partial: [number, number] | null } {
  const last = values.length - 1;
  const full: number[][] = [];
  let run: number[] = [];
  values.forEach((value, index) => {
    if (partialLast && index === last) return;
    if (value === null) {
      if (run.length > 0) full.push(run);
      run = [];
      return;
    }
    run.push(index);
  });
  if (run.length > 0) full.push(run);
  const partial: [number, number] | null =
    partialLast && last > 0 && values[last] !== null && values[last - 1] !== null
      ? [last - 1, last]
      : null;
  return { full, partial };
}

/** 途中の今週を除いた、いちばん新しい値とその週。 */
export function latestFull(
  weeks: readonly NumbersWeek[],
  values: readonly (number | null)[],
): { value: number; start: number } | null {
  for (let index = weeks.length - 1; index >= 0; index--) {
    const week = weeks[index];
    const value = values[index];
    if (week && !week.partial && value !== null && value !== undefined) {
      return { value, start: week.start };
    }
  }
  return null;
}
