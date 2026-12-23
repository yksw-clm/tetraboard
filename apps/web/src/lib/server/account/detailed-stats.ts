import type { MatchKind } from "#lib/records/match-kind.ts";
import { isPlacement, publicRating } from "@tetraboard/rating/public";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import {
  classifyEnding,
  endingKinds,
  longestWinStreak,
  thinPoints,
  type DetailedStats,
  type EndingKind,
  type RatingSummary,
  type StatsQuery,
} from "#lib/mypage/detailed-stats.ts";
import { resultBuckets, type MatchResult, type Outcome } from "#lib/mypage/records.ts";
import { playerProfile } from "#lib/profile/players.ts";
import { ratingSystem } from "#lib/rating/open-games.ts";
import { profileRows, readPlayers } from "#lib/server/profile/players.ts";
import { matchResult } from "./mypage.ts";
import { countedKind, ownSeats } from "./own-matches.ts";

type SeatRow = {
  id: string;
  endedAt: number;
  detail: string;
  ownSeat: number;
  seat: number;
  matchKind: MatchKind;
  kind: "human" | "cpu";
  rank: number;
  team: number | null;
  turnOrder: number | null;
  accountId: string | null;
};

type RatingRow = { rating: number; games: number };
type RatingChange = RatingRow & { at: number };
type System = NonNullable<ReturnType<typeof ratingSystem>>;
type Rival = Record<Outcome, number> & { games: number; last: number };

function matchSeats(db: D1Database, accountId: string, gameId: string, since: number) {
  // 索引 (account_id, ended_at) で期間を絞る。
  return db
    .prepare(
      `
    WITH own AS (${ownSeats("ended_at >= ?2")})
    SELECT m.id, m.ended_at AS endedAt, m.outcome_detail AS detail, own.own_seat AS ownSeat,
      m.kind AS matchKind, p.kind, p.seat, p.rank, p.team, p.turn_order AS turnOrder,
      COALESCE(merges.target_account_id, p.account_id) AS accountId
    FROM own
    JOIN matches m ON m.id = own.match_id
    JOIN match_players p ON p.match_id = m.id
    LEFT JOIN account_merges merges ON merges.source_account_id = p.account_id
    WHERE m.game_id = ?3
    ORDER BY m.ended_at, m.id, p.seat
  `,
    )
    .bind(accountId, since, gameId);
}

function readRating(
  system: System,
  current: RatingRow | undefined,
  changes: RatingChange[],
): RatingSummary {
  let peak: RatingSummary["peak"] = null;
  const points = changes.map(({ at, rating, games }) => {
    const point = { at, rating: publicRating(system, rating) };
    if (
      !isPlacement(games) &&
      (peak === null ||
        point.rating > peak.rating ||
        (point.rating === peak.rating && at < peak.at))
    )
      peak = point;
    return point;
  });
  return {
    current: current ? publicRating(system, current.rating) : null,
    placement: current && isPlacement(current.games) ? current.games : null,
    peak,
    points: thinPoints(points, 400),
  };
}

async function readOpponents(db: D1Database, rivals: Map<string, Rival>) {
  if (rivals.size === 0) return [];
  const ordered = [...rivals].toSorted(([, a], [, b]) => b.games - a.games || b.last - a.last);
  // 退会した候補を飛ばしてから 5 人を選び、選んだ人のプロフィールだけを読む。
  const { results } = await profileRows(
    db,
    `
    SELECT value AS source_id, key AS position
    FROM json_each(?)
    WHERE NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = value)
    ORDER BY key LIMIT 5
  `,
    "ORDER BY ids.position",
  )
    .bind(JSON.stringify(ordered.map(([id]) => id)))
    .all();
  const profiles = readPlayers(results);
  return [...profiles.keys()].flatMap((id) => {
    const { name, avatar, deleted, recordOnly, premium } = playerProfile(id, profiles);
    if (deleted) return [];
    const { last: _last, ...record } = rivals.get(id)!;
    return [
      {
        ...record,
        name,
        avatar,
        ...(premium ? { premium } : {}),
        ...(recordOnly ? {} : { accountId: id }),
      },
    ];
  });
}

function sortedEndings(counts: Map<EndingKind, number>) {
  return endingKinds
    .flatMap((kind) => {
      const count = counts.get(kind);
      return count ? [{ kind, count }] : [];
    })
    .toSorted((a, b) => b.count - a.count);
}

const resultCounts = () => new Map<MatchResult, number>();
const tally = (counts: Map<MatchResult, number>, result: MatchResult) =>
  counts.set(result, (counts.get(result) ?? 0) + 1);

export async function readDetailedStats(
  db: D1Database,
  accountId: string,
  { gameId, mode, period, now }: StatsQuery,
): Promise<DetailedStats> {
  const seats = lobbyGame(gameId)?.seats ?? 2;
  const selectedMode = seats === 2 ? "singles" : mode;
  const days = period === "year" ? 365 : 91;
  const since = period === "all" ? Number.MIN_SAFE_INTEGER : now - days * 86_400_000;
  const system = selectedMode === "singles" ? ratingSystem(gameId) : null;
  const statements = [matchSeats(db, accountId, gameId, since)];
  if (system !== null) {
    statements.push(
      db
        .prepare("SELECT rating, games FROM ratings WHERE account_id = ? AND game_id = ?")
        .bind(accountId, gameId),
      db
        .prepare(
          `
        SELECT created_at AS at, rating_after AS rating, games FROM rating_changes
        WHERE account_id = ? AND game_id = ? AND created_at >= ?
        ORDER BY games
      `,
        )
        .bind(accountId, gameId, since),
    );
  }
  const [matches, current, changes] = await db.batch<unknown>(statements);
  const rating =
    system === null
      ? null
      : readRating(
          system,
          current!.results[0] as RatingRow | undefined,
          changes!.results as RatingChange[],
        );

  const played = new Map<string, SeatRow[]>();
  for (const row of matches!.results as SeatRow[]) {
    const group = played.get(row.id);
    if (group) group.push(row);
    else played.set(row.id, [row]);
  }

  const buckets = (counts: Map<MatchResult, number>) =>
    resultBuckets(seats, selectedMode, (result) => counts.get(result) ?? 0);
  const results = resultCounts();
  const turns = Array.from({ length: seats }, resultCounts);
  const wins = new Map<EndingKind, number>();
  const losses = new Map<EndingKind, number>();
  const eliminated = new Map<EndingKind, number>();
  const rivals = new Map<string, Rival>();
  const chronological: MatchResult[] = [];
  // 平均順位は順位の付いた局だけで出す。引き分けは順位に入れない（ADR 0212）。
  let rankSum = 0;
  let rankedGames = 0;
  for (const players of played.values()) {
    const own = players.find(({ seat, ownSeat }) => seat === ownSeat)!;
    if (!countedKind(own.matchKind)) continue;
    const resolved = matchResult(players, own.seat);
    if (seats === 4 && resolved.mode !== selectedMode) continue;
    const { result } = resolved;
    chronological.push(result);
    if (typeof result === "number") {
      rankSum += result;
      rankedGames++;
    }
    tally(results, result);
    const turn = own.turnOrder === null ? undefined : turns[own.turnOrder - 1];
    if (turn) tally(turn, result);

    const ending = classifyEnding(gameId, own.detail, own.seat);
    const counts =
      seats === 4 ? eliminated : result === "win" ? wins : result === "loss" ? losses : null;
    if (counts && ending !== null) counts.set(ending, (counts.get(ending) ?? 0) + 1);

    if (seats === 2 && typeof result === "string") {
      const other = players.find(
        ({ seat, accountId: id }) => seat !== own.seat && id !== accountId,
      );
      if (other?.accountId) {
        const rival = rivals.get(other.accountId) ?? {
          games: 0,
          win: 0,
          draw: 0,
          loss: 0,
          last: 0,
        };
        rival.games++;
        rival[result]++;
        rival.last = own.endedAt;
        rivals.set(other.accountId, rival);
      }
    }
  }

  const total = chronological.length;
  return {
    gameId,
    mode: selectedMode,
    period,
    total,
    results: buckets(results),
    bestStreak: longestWinStreak(chronological),
    averageRank:
      seats === 4 && selectedMode === "singles" && rankedGames > 0 ? rankSum / rankedGames : null,
    turns: turns.map((counts, index) => ({ order: index + 1, results: buckets(counts) })),
    endings:
      seats === 2
        ? { kind: "two", win: sortedEndings(wins), loss: sortedEndings(losses) }
        : { kind: "four", eliminated: sortedEndings(eliminated) },
    opponents: await readOpponents(db, rivals),
    rating,
  };
}
