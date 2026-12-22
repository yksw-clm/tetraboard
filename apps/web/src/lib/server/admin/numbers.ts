// 管理画面の「数字」のページの読み取り。定義は docs/measurement.md、決定は ADR 0116 にある。
import { logError } from "@tetraboard/error-log";
import { doubleColumns } from "@tetraboard/usage-events";
import {
  SHOWN_WEEKS,
  WEEK_MS,
  type NumbersPage,
  type NumbersWeek,
  type UsageState,
} from "#lib/admin/numbers.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** Analytics SQL の binding のうち、使う分だけの形。 */
export interface AnalyticsSql {
  query<T extends Record<string, unknown>>(request: {
    query: string;
    params?: Record<string, string | number>;
  }): Promise<{ data: T[] }>;
}

export interface UsageSource {
  readonly sql: AnalyticsSql;
  readonly dataset: string;
}

/** now を含む週の始まり（日本時間の月曜 0 時）。 */
export function weekStart(now: number): number {
  const days = Math.floor((now + JST_OFFSET_MS) / DAY_MS);
  // 1970-01-01 は木曜。月曜を 0 にする。
  const weekday = (days + 3) % 7;
  return (days - weekday) * DAY_MS - JST_OFFSET_MS;
}

/**
 * 読む範囲。出す週の 1 つ前の週も読む（いちばん古い週の「続けて来た割合」に要る）。
 * 週の番号は from からの数で、0 が読むだけの週、1 から SHOWN_WEEKS が出す週。
 */
export function numbersWindow(now: number): { from: number; to: number } {
  const current = weekStart(now);
  return { from: current - SHOWN_WEEKS * WEEK_MS, to: current + WEEK_MS };
}

interface PlayerRow extends Record<string, unknown> {
  week: number;
  players: number;
  kept: number;
}
interface MatchRow extends Record<string, unknown> {
  week: number;
  cpu_only: number;
  humans: number;
}

// 統合したゲストは統合先で 1 人と数える。退会した人と管理者は除かない（docs/measurement.md の「人の数え方」）。
// kept は、その週に遊んだ人のうち、次の週にも遊んだ人の数。
const playersQuery = `WITH p AS (
  SELECT DISTINCT CAST((mp.ended_at - ?1) / ${WEEK_MS} AS INTEGER) AS week,
    COALESCE(am.target_account_id, mp.account_id) AS who
  FROM match_players mp
  LEFT JOIN account_merges am ON am.source_account_id = mp.account_id
  WHERE mp.kind = 'human' AND mp.ended_at >= ?1 AND mp.ended_at < ?2
)
SELECT a.week AS week, COUNT(*) AS players, COUNT(b.who) AS kept
FROM p a LEFT JOIN p b ON b.who = a.who AND b.week = a.week + 1
GROUP BY a.week`;

const matchesQuery = `SELECT CAST((ended_at - ?1) / ${WEEK_MS} AS INTEGER) AS week,
  SUM(humans = 1) AS cpu_only, SUM(humans >= 2) AS humans
FROM (
  SELECT MIN(ended_at) AS ended_at, SUM(kind = 'human') AS humans
  FROM match_players
  WHERE ended_at >= ?1 AND ended_at < ?2
  GROUP BY match_id
)
GROUP BY week`;

interface MatchWeeks {
  players: number[];
  kept: number[];
  cpuOnly: number[];
  humans: number[];
}

/** 対局の記録（D1）から、週ごとの遊んだ人、続けた人、対局を読む。配列の添字は週の番号。 */
export async function readMatchWeeks(
  db: D1Database,
  window: { from: number; to: number },
): Promise<MatchWeeks> {
  const [players, matches] = await db.batch<PlayerRow | MatchRow>([
    db.prepare(playersQuery).bind(window.from, window.to),
    db.prepare(matchesQuery).bind(window.from, window.to),
  ]);
  const size = SHOWN_WEEKS + 1;
  const weeks: MatchWeeks = {
    players: Array<number>(size).fill(0),
    kept: Array<number>(size).fill(0),
    cpuOnly: Array<number>(size).fill(0),
    humans: Array<number>(size).fill(0),
  };
  for (const row of (players?.results ?? []) as PlayerRow[]) {
    weeks.players[row.week] = row.players;
    weeks.kept[row.week] = row.kept;
  }
  for (const row of (matches?.results ?? []) as MatchRow[]) {
    weeks.cpuOnly[row.week] = row.cpu_only;
    weeks.humans[row.week] = row.humans;
  }
  return weeks;
}

interface EventRow extends Record<string, unknown> {
  day: number | string;
  event: string;
  count: number | string;
  first_today: number | string;
}

interface EventWeeks {
  /** 数え始める前の週は null。 */
  visits: (number | null)[];
  logins: (number | null)[];
  /** 数え始めた週の番号と、その週の途中から数え始めたか。何もなければ null。 */
  started: { week: number; midweek: boolean } | null;
}

/** 出来事の読み取りを待つ上限。過ぎたら、対局の記録の数だけを出す。 */
export const USAGE_READ_TIMEOUT_MS = 3000;

/**
 * 出来事（Analytics Engine）を、日本時間の日ごとに出来事の種類で数える。
 * Analytics SQL API は間引きの重みを COUNT と SUM に自分で掛け、_sample_interval の列も持たないので、
 * 件数は COUNT(*)、訪問は「その日の最初」（double7）の SUM で数える（ADR 0116）。
 */
export async function readEventWeeks(
  source: UsageSource,
  window: { from: number; to: number },
): Promise<EventWeeks> {
  // データセットの名前は SQL に埋め込むしかないので、設定の名前の形に限る。
  if (!/^[a-z0-9_]+$/.test(source.dataset)) throw new Error("invalid dataset name");
  const { data } = await source.sql.query<EventRow>({
    query: `SELECT toUnixTimestamp(toStartOfInterval(timestamp, INTERVAL '1' DAY, 'Asia/Tokyo')) AS day,
  blob1 AS event, COUNT(*) AS count, SUM(double${doubleColumns.firstToday}) AS first_today
FROM events.analyticsEngine.${source.dataset}
WHERE timestamp >= $from AND timestamp < $to
GROUP BY day, event`,
    params: {
      from: new Date(window.from).toISOString(),
      to: new Date(window.to).toISOString(),
    },
  });
  const size = SHOWN_WEEKS + 1;
  const visits = Array<number>(size).fill(0);
  const logins = Array<number>(size).fill(0);
  let firstDay: number | null = null;
  for (const row of data) {
    const day = Number(row.day) * 1000;
    const week = Math.floor((day - window.from) / WEEK_MS);
    if (week < 0 || week >= size) continue;
    if (firstDay === null || day < firstDay) firstDay = day;
    // double7 は visit だけが使う列なので、出来事の種類で絞る（ADR 0107 の決定 2）。
    if (row.event === "visit") visits[week] = (visits[week] ?? 0) + Number(row.first_today);
    if (row.event === "login") logins[week] = (logins[week] ?? 0) + Number(row.count);
  }
  // 何かの出来事がある最初の日を含む週を、数え始めた週とする。
  const started =
    firstDay === null
      ? null
      : {
          week: Math.floor((firstDay - window.from) / WEEK_MS),
          midweek: firstDay > weekStart(firstDay),
        };
  const fromStart = (count: number, week: number) =>
    started && week >= started.week ? count : null;
  return { visits: visits.map(fromStart), logins: logins.map(fromStart), started };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function readNumbers(
  db: D1Database,
  usage: UsageSource | null,
  now: number,
  timeoutMs = USAGE_READ_TIMEOUT_MS,
): Promise<NumbersPage> {
  const window = numbersWindow(now);
  const [matches, events] = await Promise.all([
    readMatchWeeks(db, window),
    usage
      ? withTimeout(readEventWeeks(usage, window), timeoutMs).catch((error: unknown) => {
          // 出来事が読めなくても、遅くても、対局の記録の数は出す。
          logError("usage_read_failed", { entry: "admin_numbers" }, error);
          return null;
        })
      : null,
  ]);
  const state: UsageState = !usage ? "off" : events ? "ok" : "error";
  const weeks: NumbersWeek[] = [];
  for (let week = 1; week <= SHOWN_WEEKS; week++) {
    const previous = matches.players[week - 1] ?? 0;
    weeks.push({
      start: window.from + week * WEEK_MS,
      partial: week === SHOWN_WEEKS,
      eventsFromMidweek: events?.started?.week === week && events.started.midweek,
      visits: events?.visits[week] ?? null,
      players: matches.players[week] ?? 0,
      cpuOnly: matches.cpuOnly[week] ?? 0,
      humans: matches.humans[week] ?? 0,
      logins: events?.logins[week] ?? null,
      retention: previous > 0 ? (matches.kept[week - 1] ?? 0) / previous : null,
    });
  }
  return { weeks, usage: state };
}
