import { cpuOptions as fourGomoku } from "#lib/games/four-gomoku/presentation.ts";
import { cpuOptions as fourReversi } from "#lib/games/four-reversi/presentation.ts";
import { cpuOptions as fourShogi } from "#lib/games/four-shogi/presentation.ts";
import { cpuOptions as gomoku } from "#lib/games/gomoku/presentation.ts";
import { cpuOptions as reversi } from "#lib/games/reversi/presentation.ts";
import { cpuOptions as shogi } from "#lib/games/shogi/presentation.ts";
import type { LobbyMode } from "#lib/lobby/catalog.ts";
import { isPlacement, publicRating } from "@tetraboard/rating/public";
import { ratingSystem } from "#lib/rating/open-games.ts";
import type {
  MatchPage,
  MatchResult,
  MypageData,
  RecentMatch,
  Standing,
} from "#lib/mypage/records.ts";
import { matchesPlayersStatement, readPlayers } from "#lib/server/profile/players.ts";
import { playerProfile } from "#lib/profile/players.ts";
import { matchName, type CpuOption } from "#lib/room/presentation.ts";
import {
  ownRatingsStatement,
  ratingTrendStatement,
  readOwnRatings,
  readRatingTrend,
  readTournamentWins,
  tournamentWinsStatement,
} from "#lib/server/rating/reads.ts";

import { premiumUntilSql } from "#lib/server/premium/entitlement.ts";

import { ownSeats } from "./own-matches.ts";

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

// 戦績は対人戦だけを数える。CPU が 1 席でも入った局は、レート戦の補充の局も数えない（ADR 0060 の決定 4）。
function statsQuery(db: D1Database, accountId: string) {
  return db
    .prepare(
      `
    WITH own AS (${ownSeats("ended_at IS NOT NULL")}),
    played AS (
      SELECT m.game_id AS gameId,
        CASE WHEN MAX(p.team IS NOT NULL) THEN 'doubles' ELSE 'singles' END AS mode,
        CASE
          WHEN m.seat_count = 4 AND MAX(p.team IS NOT NULL) = 0 THEN viewer.rank
          WHEN MIN(p.rank) = MAX(p.rank) THEN 'draw'
          WHEN viewer.rank = 1 THEN 'win'
          ELSE 'loss'
        END AS result,
        MAX(p.kind = 'cpu') = 0 AS eligible
      FROM own
      JOIN matches m ON m.id = own.match_id
      JOIN match_players viewer ON viewer.match_id = m.id AND viewer.seat = own.own_seat
      JOIN match_players p ON p.match_id = m.id
      GROUP BY m.id
    )
    SELECT gameId, mode, result, COUNT(*) AS total, SUM(eligible) AS count
    FROM played GROUP BY gameId, mode, result
  `,
    )
    .bind(accountId);
}

type OwnRow = { match_id: string; seat: number; ended_at: number };
type PlayerRow = {
  id: string;
  publicId: string;
  gameId: string;
  endedAt: number;
  rated: number;
  origin: "room" | "legacy";
  games: number | null;
  ratingBefore: number | null;
  ratingAfter: number | null;
  seat: number;
  rank: number;
  team: number | null;
} & (
  | { kind: "human"; accountId: string; cpuLevel: null }
  | { kind: "cpu"; accountId: null; cpuLevel: string }
);

function parseCpuLevel(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

function recentRating(row: PlayerRow): RecentMatch["rating"] {
  const { origin, rated, gameId, games, ratingBefore, ratingAfter } = row;
  if (
    origin !== "room" ||
    !rated ||
    games === null ||
    ratingBefore === null ||
    ratingAfter === null
  )
    return;
  const system = ratingSystem(gameId);
  if (system === null) return;
  return isPlacement(games - 1)
    ? { placement: games }
    : { delta: publicRating(system, ratingAfter) - publicRating(system, ratingBefore) };
}

/** 戦績の SQL（statsQuery）と同じ決まりで、本人の席の結果を決める。 */
export function matchResult(
  players: readonly { seat: number; rank: number; team: number | null }[],
  ownSeat: number,
): { mode: LobbyMode; result: MatchResult } {
  const mode = players.some(({ team }) => team !== null) ? "doubles" : "singles";
  const own = players.find(({ seat }) => seat === ownSeat)!;
  const ranks = players.map(({ rank }) => rank);
  if (players.length === 4 && mode === "singles") return { mode, result: own.rank };
  if (Math.min(...ranks) === Math.max(...ranks)) return { mode, result: "draw" };
  return { mode, result: own.rank === 1 ? "win" : "loss" };
}

/**
 * 本人と統合元の内部 ID ごとに、索引 `(account_id, ended_at)` の順で 21 件だけを読み、
 * 合わせて新しい順に 20 件を選ぶ。そのあと、選んだ局の席だけを読む（ADR 0060 の決定 5）。
 */
export async function readRecentMatches(
  db: D1Database,
  accountId: string,
  before?: Cursor,
): Promise<MatchPage> {
  const { results: sources } = await db
    .prepare("SELECT source_account_id AS id FROM account_merges WHERE target_account_id = ?")
    .bind(accountId)
    .all<{ id: string }>();
  const ownSeatsQuery = db.prepare(`
    SELECT match_id, seat, ended_at FROM match_players
    WHERE account_id = ?1 AND ended_at IS NOT NULL
      ${before ? "AND ended_at <= ?2 AND (ended_at < ?2 OR match_id < ?3)" : ""}
    ORDER BY ended_at DESC, match_id DESC LIMIT ${pageSize + 1}
  `);
  const ownRows = (
    await db.batch<OwnRow>(
      [accountId, ...sources.map(({ id }) => id)].map((id) =>
        before ? ownSeatsQuery.bind(id, before.endedAt, before.id) : ownSeatsQuery.bind(id),
      ),
    )
  ).flatMap(({ results }) => results);
  // 統合で同じ局に本人の席が 2 つあるときは、席順の最初を使う。
  const seats = new Map<string, OwnRow>();
  for (const row of ownRows) {
    const found = seats.get(row.match_id);
    if (!found || row.seat < found.seat) seats.set(row.match_id, row);
  }
  const picked = [...seats.values()]
    .toSorted((a, b) =>
      a.ended_at === b.ended_at ? (a.match_id < b.match_id ? 1 : -1) : b.ended_at - a.ended_at,
    )
    .slice(0, pageSize + 1);
  const page = picked.slice(0, pageSize);
  if (page.length === 0) return { matches: [], before: null };

  // 席とプロフィールを 1 回の往復で読む。
  const matchIds = page.map(({ match_id }) => match_id);
  const [seatRows, profileRows] = await db.batch<unknown>([
    db
      .prepare(
        `
    SELECT m.id, m.public_id AS publicId, m.game_id AS gameId, m.ended_at AS endedAt,
      m.rated, m.origin, p.seat, p.kind, p.cpu_level AS cpuLevel, p.rank, p.team,
      rc.games, rc.rating_before AS ratingBefore, rc.rating_after AS ratingAfter,
      COALESCE(merges.target_account_id, p.account_id) AS accountId
    FROM matches m
    JOIN match_players p ON p.match_id = m.id
    LEFT JOIN account_merges merges ON merges.source_account_id = p.account_id
    LEFT JOIN rating_changes rc ON rc.match_id = m.id AND rc.account_id = p.account_id
    WHERE m.id IN (SELECT value FROM json_each(?1))
    ORDER BY p.seat
  `,
      )
      .bind(JSON.stringify(matchIds)),
    matchesPlayersStatement(db, matchIds),
  ]);
  const players = seatRows!.results as PlayerRow[];
  const profiles = readPlayers(profileRows!.results);
  const matches: RecentMatch[] = [];
  for (const { match_id: id, seat: ownSeat } of page) {
    const rows = players.filter((row) => row.id === id);
    const own = rows.find((row) => row.seat === ownSeat);
    if (!own) continue;
    const { publicId, gameId, endedAt, rated } = own;
    const rating = recentRating(own);
    const opponents = rows
      .filter((row) => row.seat !== ownSeat && row.accountId !== accountId)
      .map((row) => {
        const mate = own.team !== null && row.team === own.team ? { mate: true as const } : {};
        if (row.kind === "human") {
          const { name, avatar, deleted, recordOnly, premium } = playerProfile(
            row.accountId,
            profiles,
          );
          return {
            seat: row.seat,
            kind: row.kind,
            name,
            avatar,
            ...(premium ? { premium } : {}),
            ...mate,
            ...(deleted || recordOnly ? {} : { accountId: row.accountId }),
          };
        }
        return {
          seat: row.seat,
          kind: row.kind,
          ...mate,
          name: matchName(
            { kind: "cpu", level: parseCpuLevel(row.cpuLevel) },
            cpuOptions.get(gameId) ?? [],
          ),
        };
      })
      .toSorted((a, b) => Number(Boolean(b.mate)) - Number(Boolean(a.mate)) || a.seat - b.seat);
    matches.push({
      publicId,
      gameId,
      endedAt,
      rated: Boolean(rated),
      ...(rating && { rating }),
      ...matchResult(rows, ownSeat),
      opponents,
    });
  }
  const last = page.at(-1)!;
  return {
    matches,
    before: picked.length > pageSize ? `${last.ended_at}.${last.match_id}` : null,
  };
}

export const emptyMypage: MypageData = {
  createdAt: null,
  total: 0,
  standings: [],
  recent: { matches: [], before: null },
  ratings: [],
  trends: [],
  tournamentWins: [],
};

export async function readMypage(
  db: D1Database,
  accountId: string,
  { premium = false }: { premium?: boolean } = {},
): Promise<MypageData> {
  const [[account, stats, ratings, trends, tournamentWins, entitlement], recent] =
    await Promise.all([
      db.batch([
        db.prepare("SELECT created_at FROM accounts WHERE id = ?").bind(accountId),
        statsQuery(db, accountId),
        ownRatingsStatement(db, accountId),
        ratingTrendStatement(db, accountId),
        tournamentWinsStatement(db, accountId),
        ...(premium
          ? [db.prepare(`SELECT ${premiumUntilSql("?1")} AS premium_until`).bind(accountId)]
          : []),
      ]),
      readRecentMatches(db, accountId),
    ]);
  const standings = stats!.results as (Standing & { total: number })[];
  const profile = account!.results[0] as { created_at: number } | undefined;
  return {
    createdAt: profile?.created_at ?? null,
    ...(entitlement
      ? { premiumUntil: (entitlement.results[0] as { premium_until: number | null }).premium_until }
      : {}),
    total: standings.reduce((sum, row) => sum + row.total, 0),
    standings: standings.flatMap(({ total: _total, ...row }) => (row.count > 0 ? [row] : [])),
    recent,
    ratings: readOwnRatings(ratings!.results),
    trends: readRatingTrend(trends!.results),
    tournamentWins: readTournamentWins(tournamentWins!.results),
  };
}
