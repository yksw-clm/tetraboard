import { matchKinds, type MatchFilter, type MatchKind } from "#lib/records/match-kind.ts";
import { cpuOptions as fourGomoku } from "#lib/games/four-gomoku/presentation.ts";
import { cpuOptions as fourReversi } from "#lib/games/four-reversi/presentation.ts";
import { cpuOptions as fourShogi } from "#lib/games/four-shogi/presentation.ts";
import { cpuOptions as gomoku } from "#lib/games/gomoku/presentation.ts";
import { cpuOptions as reversi } from "#lib/games/reversi/presentation.ts";
import { cpuOptions as shogi } from "#lib/games/shogi/presentation.ts";
import { lobbyGames, type LobbyMode } from "#lib/lobby/catalog.ts";
import { isPlacement, publicRating } from "@tetraboard/rating/public";
import { ratingSystem } from "#lib/rating/open-games.ts";
import {
  allSameRank,
  type MatchPage,
  type MatchResult,
  type MypageData,
  type RecentMatch,
  type Standing,
} from "#lib/mypage/records.ts";
import { profileRows, readPlayers } from "#lib/server/profile/players.ts";
import { playerProfile } from "#lib/profile/players.ts";
import { matchName, ratedCpuNames, type CpuOption } from "#lib/room/presentation.ts";
import {
  ownRatingsStatement,
  ratingTrendStatement,
  readOwnRatings,
  readRatingTrend,
  readTournamentWins,
  tournamentWinsStatement,
} from "#lib/server/rating/reads.ts";

import { premiumUntilSql } from "#lib/server/premium/entitlement.ts";

import {
  countedMatch,
  countedMatchAggregate,
  drawnMatchAggregate,
  ownSeats,
} from "./own-matches.ts";

export const matchCpuOptions = new Map<string, readonly CpuOption[]>([
  ["four-gomoku", fourGomoku],
  ["four-reversi", fourReversi],
  ["four-shogi", fourShogi],
  ["gomoku", gomoku],
  ["reversi", reversi],
  ["shogi", shogi],
]);
const pageSize = 20;
export type MatchCursor = { endedAt: number; id: string };

export function parseMatchCursor(value: string): MatchCursor | null {
  const separator = value.indexOf(".");
  const time = value.slice(0, separator);
  const id = value.slice(separator + 1);
  const endedAt = Number(time);
  return separator > 0 && /^-?\d+$/.test(time) && Number.isSafeInteger(endedAt) && id
    ? { endedAt, id }
    : null;
}

// 戦績は人どうしの対局、レート戦、大会の局を数える（ADR 0176 の決定 1）。
function statsQuery(db: D1Database, accountId: string) {
  return db
    .prepare(
      `
    WITH own AS (${ownSeats("ended_at IS NOT NULL")}),
    played AS (
      SELECT m.game_id AS gameId,
        CASE WHEN MAX(p.team IS NOT NULL) THEN 'doubles' ELSE 'singles' END AS mode,
        CASE
          WHEN ${drawnMatchAggregate("p")} THEN 'draw'
          WHEN m.seat_count = 4 AND MAX(p.team IS NOT NULL) = 0 THEN viewer.rank
          WHEN viewer.rank = 1 THEN 'win'
          ELSE 'loss'
        END AS result,
        ${countedMatchAggregate("m")} AS eligible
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

function knockoutsQuery(db: D1Database, accountId: string) {
  return db
    .prepare(
      `
    WITH own AS (${ownSeats("ended_at IS NOT NULL")})
    SELECT m.game_id AS gameId, COUNT(*) AS games, SUM(p.knockouts) AS knockouts,
      SUM(p.rank = 1 AND p.knockouts = 3) AS perfect
    FROM own
    JOIN matches m ON m.id = own.match_id
    JOIN match_players p ON p.match_id = m.id AND p.seat = own.own_seat
    WHERE p.knockouts IS NOT NULL AND ${countedMatch("m")}
    GROUP BY m.game_id
  `,
    )
    .bind(accountId);
}

function tournamentsQuery(db: D1Database, accountId: string) {
  return db
    .prepare(`
    SELECT t.game_id AS gameId, COUNT(DISTINCT p.tournament_id) AS count
    FROM tournament_points p JOIN tournaments t ON t.id = p.tournament_id
    WHERE p.account_id IN (
      SELECT ?1 UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
    )
    GROUP BY t.game_id
  `)
    .bind(accountId);
}

type PlayerRow = {
  id: string;
  publicId: string;
  gameId: string;
  endedAt: number;
  ownEndedAt: number;
  ownSeat: number;
  hasMore: number;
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

export function parseCpuLevel(json: string): unknown {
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
  if (allSameRank(players.map(({ rank }) => rank))) return { mode, result: "draw" };
  if (players.length === 4 && mode === "singles") return { mode, result: own.rank };
  return { mode, result: own.rank === 1 ? "win" : "loss" };
}

// 本人と統合元の内部 ID ごとに 21 件に絞ってから、全体で 21 局を選ぶ（ADR 0060 の決定 5）。
function recentMatchCtes(
  before: MatchCursor | undefined,
  slots: readonly (readonly [string, MatchKind])[],
) {
  const filtered = slots.length > 0;
  return `
    WITH me(id) AS (
      SELECT ?1 UNION ALL
      SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
    ),
    ${
      filtered
        ? `slots(game_id, kind) AS (VALUES ${slots
            .map((_, index) => {
              const offset = (before ? 4 : 2) + index * 2;
              return `(?${offset}, ?${offset + 1})`;
            })
            .join(", ")}),`
        : ""
    }
    own AS (
      SELECT mp.match_id, mp.seat, mp.ended_at
      FROM me ${filtered ? "CROSS JOIN slots" : ""}
      JOIN match_players mp ON mp.rowid IN (
        SELECT rowid FROM match_players
        WHERE account_id = me.id AND ended_at IS NOT NULL
          ${filtered ? "AND game_id = slots.game_id AND match_kind = slots.kind" : ""}
          ${before ? "AND ended_at <= ?2 AND (ended_at < ?2 OR match_id < ?3)" : ""}
        ORDER BY ended_at DESC, match_id DESC LIMIT ${pageSize + 1}
      )
    ),
    picked AS (
      SELECT match_id, MIN(seat) AS own_seat, ended_at
      FROM own GROUP BY match_id
      ORDER BY ended_at DESC, match_id DESC LIMIT ${pageSize + 1}
    ),
    page AS (
      SELECT * FROM picked ORDER BY ended_at DESC, match_id DESC LIMIT ${pageSize}
    )
  `;
}

export async function readRecentMatches(
  db: D1Database,
  accountId: string,
  before?: MatchCursor,
  filter?: MatchFilter,
): Promise<MatchPage> {
  const game = lobbyGames.find(({ id }) => id === filter?.game);
  const kind = matchKinds.find((value) => value === filter?.kind);
  const slots =
    game || kind
      ? (game ? [game] : lobbyGames).flatMap(({ id }) =>
          (kind ? [kind] : matchKinds).map((value) => [id, value] as const),
        )
      : [];
  const ctes = recentMatchCtes(before, slots);
  const parameters = [
    ...(before ? [accountId, before.endedAt, before.id] : [accountId]),
    ...slots.flat(),
  ];
  const [seatRows, profilesResult] = await db.batch<unknown>([
    db
      .prepare(
        `
    ${ctes}
    SELECT m.id, m.public_id AS publicId, m.game_id AS gameId, m.ended_at AS endedAt,
      page.ended_at AS ownEndedAt, page.own_seat AS ownSeat,
      EXISTS (SELECT 1 FROM picked LIMIT 1 OFFSET ${pageSize}) AS hasMore,
      m.rated, m.origin, p.seat, p.kind, p.cpu_level AS cpuLevel, p.rank, p.team,
      rc.games, rc.rating_before AS ratingBefore, rc.rating_after AS ratingAfter,
      COALESCE(merges.target_account_id, p.account_id) AS accountId
    FROM page
    JOIN matches m ON m.id = page.match_id
    JOIN match_players p ON p.match_id = m.id
    LEFT JOIN account_merges merges ON merges.source_account_id = p.account_id
    LEFT JOIN rating_changes rc ON rc.match_id = m.id AND rc.account_id = p.account_id
    ORDER BY page.ended_at DESC, page.match_id DESC, p.seat
  `,
      )
      .bind(...parameters),
    profileRows(
      db,
      `${ctes}
      SELECT DISTINCT COALESCE(merges.target_account_id, seat.account_id) AS source_id
      FROM page
      JOIN match_players seat ON seat.match_id = page.match_id
      LEFT JOIN account_merges merges ON merges.source_account_id = seat.account_id
      WHERE seat.kind = 'human'`,
    ).bind(...parameters),
  ]);
  const players = seatRows!.results as PlayerRow[];
  const profiles = readPlayers(profilesResult!.results);
  const matches: RecentMatch[] = [];
  for (const own of players) {
    const { id, seat, ownSeat, publicId, gameId, endedAt, rated } = own;
    if (seat !== ownSeat) continue;
    const rows = players.filter((row) => row.id === id);
    const rating = recentRating(own);
    const occupants = rows.map((row) => ({
      ...row,
      level: row.kind === "cpu" ? parseCpuLevel(row.cpuLevel) : undefined,
    }));
    const names = ratedCpuNames(gameId, occupants);
    const opponents = occupants
      .map((row, index) => ({ ...row, name: names[index] }))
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
            { kind: "cpu", level: row.level, name: row.name },
            matchCpuOptions.get(gameId) ?? [],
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
  const last = players.at(-1);
  return {
    matches,
    before: last?.hasMore ? `${last.ownEndedAt}.${last.id}` : null,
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
  knockouts: [],
  tournaments: [],
};

export async function readMypage(
  db: D1Database,
  accountId: string,
  { premium = false, filter }: { premium?: boolean; filter?: MatchFilter } = {},
): Promise<MypageData> {
  const [
    [account, stats, ratings, trends, tournamentWins, knockouts, tournaments, entitlement],
    recent,
  ] = await Promise.all([
    db.batch([
      db.prepare("SELECT created_at FROM accounts WHERE id = ?").bind(accountId),
      statsQuery(db, accountId),
      ownRatingsStatement(db, accountId),
      ratingTrendStatement(db, accountId),
      tournamentWinsStatement(db, accountId),
      knockoutsQuery(db, accountId),
      tournamentsQuery(db, accountId),
      ...(premium
        ? [db.prepare(`SELECT ${premiumUntilSql("?1")} AS premium_until`).bind(accountId)]
        : []),
    ]),
    readRecentMatches(db, accountId, undefined, filter),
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
    ...(filter && { recentFilter: filter }),
    ratings: readOwnRatings(ratings!.results),
    trends: readRatingTrend(trends!.results),
    tournamentWins: readTournamentWins(tournamentWins!.results),
    knockouts: knockouts!.results as MypageData["knockouts"],
    tournaments: tournaments!.results as MypageData["tournaments"],
  };
}
