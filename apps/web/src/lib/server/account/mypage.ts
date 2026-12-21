import { cpuOptions as fourGomoku } from "#lib/games/four-gomoku/presentation.ts";
import { cpuOptions as fourReversi } from "#lib/games/four-reversi/presentation.ts";
import { cpuOptions as fourShogi } from "#lib/games/four-shogi/presentation.ts";
import { cpuOptions as gomoku } from "#lib/games/gomoku/presentation.ts";
import { cpuOptions as reversi } from "#lib/games/reversi/presentation.ts";
import { cpuOptions as shogi } from "#lib/games/shogi/presentation.ts";
import type { LobbyMode } from "#lib/lobby/catalog.ts";
import type { MatchPage, MatchResult, RecentMatch, Standing } from "#lib/mypage/records.ts";
import { guestName, matchName, type CpuOption } from "#lib/room/presentation.ts";

const cpuOptions = new Map<string, readonly CpuOption[]>([
  ["four-gomoku", fourGomoku],
  ["four-reversi", fourReversi],
  ["four-shogi", fourShogi],
  ["gomoku", gomoku],
  ["reversi", reversi],
  ["shogi", shogi],
]);
const pageSize = 20;
type Cursor = { endedAt: number; id: string };

export function parseMatchCursor(value: string): Cursor | null {
  const separator = value.indexOf(".");
  const time = value.slice(0, separator);
  const id = value.slice(separator + 1);
  const endedAt = Number(time);
  return separator > 0 && /^-?\d+$/.test(time) && Number.isSafeInteger(endedAt) && id
    ? { endedAt, id }
    : null;
}

// 統合元は 1 段。統合で本人の席が複数になった局は、再生画面と同じく席順の最初を使う。
const ownMatches = `
  SELECT match_id, MIN(seat) AS own_seat
  FROM match_players
  WHERE account_id IN (
    SELECT ?1 UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
  ) AND ended_at IS NOT NULL
`;
const modeSql = "CASE WHEN MAX(p.team IS NOT NULL) THEN 'doubles' ELSE 'singles' END";
const resultSql = `CASE
  WHEN m.seat_count = 4 AND MAX(p.team IS NOT NULL) = 0 THEN viewer.rank
  WHEN MIN(p.rank) = MAX(p.rank) THEN 'draw'
  WHEN viewer.rank = 1 THEN 'win'
  ELSE 'loss'
END`;

function statsQuery(db: D1Database, accountId: string) {
  return db
    .prepare(`
    WITH own AS (${ownMatches} GROUP BY match_id),
    played AS (
      SELECT m.game_id AS gameId, ${modeSql} AS mode, ${resultSql} AS result,
        m.rated = 1 OR MAX(p.kind = 'cpu') = 0 AS eligible
      FROM own
      JOIN matches m ON m.id = own.match_id
      JOIN match_players viewer ON viewer.match_id = m.id AND viewer.seat = own.own_seat
      JOIN match_players p ON p.match_id = m.id
      GROUP BY m.id
    )
    SELECT gameId, mode, result, COUNT(*) AS total, SUM(eligible) AS count
    FROM played GROUP BY gameId, mode, result
  `)
    .bind(accountId);
}

function historyQuery(db: D1Database, accountId: string, before?: Cursor) {
  return db
    .prepare(`
    WITH own AS (
      ${ownMatches}
      ${before ? "AND (ended_at, match_id) < (?2, ?3)" : ""}
      GROUP BY match_id
    ),
    recent AS (
      SELECT m.id, m.public_id, m.game_id, m.ended_at, m.seat_count, own.own_seat
      FROM own JOIN matches m ON m.id = own.match_id
      ORDER BY m.ended_at DESC, m.id DESC LIMIT ${pageSize + 1}
    ),
    results AS (
      SELECT m.id, ${modeSql} AS mode, ${resultSql} AS result
      FROM recent m
      JOIN match_players viewer ON viewer.match_id = m.id AND viewer.seat = m.own_seat
      JOIN match_players p ON p.match_id = m.id
      GROUP BY m.id
    )
    SELECT m.id, m.public_id AS publicId, m.game_id AS gameId, m.ended_at AS endedAt,
      results.mode, results.result, p.seat, p.kind, p.cpu_level AS cpuLevel,
      COALESCE(merges.target_account_id, p.account_id) AS opponentId
    FROM recent m
    JOIN results ON results.id = m.id
    JOIN match_players p ON p.match_id = m.id
    LEFT JOIN account_merges merges ON merges.source_account_id = p.account_id
    ORDER BY m.ended_at DESC, m.id DESC, p.seat
  `)
    .bind(...(before ? [accountId, before.endedAt, before.id] : [accountId]));
}

type HistoryRow = {
  id: string;
  publicId: string;
  gameId: string;
  endedAt: number;
  mode: LobbyMode;
  result: MatchResult;
  seat: number;
} & (
  | { kind: "human"; opponentId: string; cpuLevel: null }
  | { kind: "cpu"; opponentId: null; cpuLevel: string }
);

function parseCpuLevel(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

function matchPage(rows: HistoryRow[], accountId: string): MatchPage {
  const matches = new Map<string, RecentMatch>();
  let before: string | null = null;
  for (const row of rows) {
    let match = matches.get(row.id);
    if (!match) {
      if (matches.size === pageSize) return { matches: [...matches.values()], before };
      const { publicId, gameId, endedAt, mode, result } = row;
      match = { publicId, gameId, endedAt, mode, result, opponents: [] };
      matches.set(row.id, match);
      before = `${endedAt}.${row.id}`;
    }
    if (row.opponentId === accountId) continue;
    const name =
      row.kind === "human"
        ? guestName(row.opponentId)
        : matchName(
            { kind: "cpu", level: parseCpuLevel(row.cpuLevel) },
            cpuOptions.get(row.gameId) ?? [],
          );
    match.opponents.push({ seat: row.seat, kind: row.kind, name });
  }
  return { matches: [...matches.values()], before: null };
}

export async function readRecentMatches(db: D1Database, accountId: string, before?: Cursor) {
  const { results } = await historyQuery(db, accountId, before).all<HistoryRow>();
  return matchPage(results, accountId);
}

export const emptyMypage = {
  createdAt: null as number | null,
  total: 0,
  standings: [] as Standing[],
  recent: { matches: [], before: null } as MatchPage,
};

export async function readMypage(db: D1Database, accountId: string) {
  const [account, stats, history] = await db.batch([
    db.prepare("SELECT created_at FROM accounts WHERE id = ?").bind(accountId),
    statsQuery(db, accountId),
    historyQuery(db, accountId),
  ]);
  const standings = stats!.results as (Standing & { total: number })[];
  const profile = account!.results[0] as { created_at: number } | undefined;
  return {
    createdAt: profile?.created_at ?? null,
    total: standings.reduce((sum, row) => sum + row.total, 0),
    standings: standings.flatMap(({ total: _total, ...row }) => (row.count > 0 ? [row] : [])),
    recent: matchPage(history!.results as HistoryRow[], accountId),
  };
}
