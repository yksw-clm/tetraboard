import { championsStatement, readChampions } from "./champions.ts";
import {
  entryClosesAt,
  parseTournamentSettings,
  TOURNAMENT_STANDINGS_SQL,
  tournamentStandings,
  tournamentStatus,
  type TournamentStandingsRow,
} from "@tetraboard/tournament";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { playerProfile } from "#lib/profile/players.ts";
import { profileRows, readPlayers } from "#lib/server/profile/players.ts";
import {
  clockLabel,
  countdown,
  dateLabel,
  timeLabel,
  type StandingRow,
} from "#lib/tournaments/display.ts";

type CurrentRow = {
  id: string;
  number: number;
  game_id: string;
  kind: "weekly" | "special";
  starts_at: number;
  ends_at: number;
  cancelled_at: number | null;
  finalized_at: number | null;
  settings: string;
};

type LegacyRow = {
  id: string;
  number: number;
  game_id: string;
  name: string;
  starts_at: number | null;
  ends_at: number | null;
  finalized_at: number;
};

function current(row: CurrentRow, now: number) {
  const game = lobbyGame(row.game_id);
  const status = tournamentStatus(
    {
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      cancelledAt: row.cancelled_at,
      finalizedAt: row.finalized_at,
    },
    now,
  );
  const settings = parseTournamentSettings(row.settings);
  return {
    number: row.number,
    gameId: row.game_id,
    title: `第${row.number}回 ${game?.name ?? row.game_id}大会`,
    kind: row.kind,
    status,
    date: dateLabel(row.starts_at, now),
    start: timeLabel(row.starts_at),
    end: timeLabel(row.ends_at),
    // 最後に対局を始める時刻（ADR 0199）。
    lastStart: timeLabel(entryClosesAt(row.starts_at, row.ends_at)),
    clock: settings ? clockLabel(settings.timeControl) : null,
    countdown: status === "upcoming" ? countdown(row.starts_at, now) : null,
  };
}

export type CurrentTournament = ReturnType<typeof current>;

/**
 * 開いたままのページを読み直す時刻（開始・受付の締め切り・終わり）。終わった回と中止の回は時刻で変わらない。
 */
function refreshTimes(rows: readonly CurrentRow[]): number[] {
  return rows
    .filter((row) => row.cancelled_at === null && row.finalized_at === null)
    .flatMap((row) => [row.starts_at, entryClosesAt(row.starts_at, row.ends_at), row.ends_at]);
}

function legacy(row: LegacyRow, now: number) {
  return {
    number: row.number,
    gameId: row.game_id,
    title: row.name,
    date: dateLabel(row.starts_at ?? row.finalized_at, now),
    time:
      row.starts_at !== null && row.ends_at !== null
        ? `${timeLabel(row.starts_at)}〜${timeLabel(row.ends_at)}`
        : null,
  };
}

const PAGE_SIZE = 20;
const MAX_COUNT = 500;

function pageCount(raw: string | null) {
  const count = Number(raw);
  return Number.isNaN(count)
    ? PAGE_SIZE
    : Math.max(PAGE_SIZE, Math.min(MAX_COUNT, Math.floor(count / PAGE_SIZE) * PAGE_SIZE));
}

// 番号が NULL なのは migration 0043 より前のリハーサルの行だけ。URL がないので一覧に出さない。
const history = `
  SELECT id, number, game_id, NULL AS name, starts_at, ends_at, finalized_at, cancelled_at,
    starts_at AS sort_at
  FROM tournaments
  WHERE finalized_at IS NOT NULL OR (cancelled_at IS NOT NULL AND starts_at <= ?1)
  UNION ALL
  SELECT id, number, game_id, name, starts_at, ends_at, finalized_at, NULL,
    COALESCE(starts_at, finalized_at)
  FROM legacy_tournaments
  WHERE number IS NOT NULL
`;

const historyPage = `
  WITH history AS (${history})
  SELECT * FROM history WHERE (?2 IS NULL OR game_id = ?2)
  ORDER BY sort_at DESC, number DESC LIMIT ?3
`;

const resolvedAccount = "COALESCE(merge.target_account_id, result.account_id)";
const resultMerges = `
  LEFT JOIN account_merges merge ON merge.source_account_id = result.account_id
`;

type HistoryRow = Omit<LegacyRow, "name" | "finalized_at"> & {
  name: string | null;
  finalized_at: number | null;
  cancelled_at: number | null;
  people: number | null;
};

export async function readTournaments(db: D1Database, params: URLSearchParams, now: number) {
  const game = lobbyGame(params.get("game") ?? "")?.id ?? null;
  const count = pageCount(params.get("count"));
  const [live, upcoming, archive, champions, games] = await db.batch([
    db
      .prepare(`SELECT * FROM tournaments WHERE starts_at <= ?
      AND finalized_at IS NULL AND cancelled_at IS NULL ORDER BY starts_at, number`)
      .bind(now),
    db
      .prepare("SELECT * FROM tournaments WHERE starts_at > ? ORDER BY starts_at, number LIMIT 2")
      .bind(now),
    db
      .prepare(`SELECT page.*, CASE
        WHEN name IS NOT NULL THEN (
          SELECT COUNT(DISTINCT ${resolvedAccount}) FROM legacy_tournament_results result
          ${resultMerges} WHERE result.tournament_id = page.id
        )
        WHEN finalized_at IS NOT NULL THEN (
          SELECT COUNT(DISTINCT ${resolvedAccount}) FROM tournament_results result
          ${resultMerges} WHERE result.tournament_id = page.id
        )
      END AS people FROM (${historyPage}) page ORDER BY sort_at DESC, number DESC`)
      .bind(now, game, count + 1),
    profileRows(
      db,
      `WITH page AS (${historyPage})
      SELECT result.account_id AS source_id, page.number
      FROM page JOIN legacy_tournament_results result
        ON result.tournament_id = page.id AND result.rank = 1
      WHERE page.name IS NOT NULL
      UNION ALL
      SELECT result.account_id AS source_id, page.number
      FROM page JOIN tournament_results result
        ON result.tournament_id = page.id AND result.rank = 1
      WHERE page.name IS NULL AND page.finalized_at IS NOT NULL`,
      "ORDER BY id, source_id",
    ).bind(now, game, count),
    db.prepare(`SELECT DISTINCT game_id FROM (${history}) ORDER BY game_id`).bind(now),
  ]);
  const players = readPlayers(champions!.results, now);
  const byTournament = Map.groupBy(
    champions!.results as { source_id: string; id: string; number: number }[],
    (row) => row.number,
  );
  const historyRows = archive!.results as HistoryRow[];
  const liveRows = live!.results as CurrentRow[];
  const upcomingRows = upcoming!.results as CurrentRow[];
  return {
    now,
    refreshAt: refreshTimes([...liveRows, ...upcomingRows]),
    live: liveRows.map((row) => current(row, now)),
    upcoming: upcomingRows.map((row) => current(row, now)),
    games: (games!.results as { game_id: string }[]).map((row) => row.game_id),
    game,
    more: count < MAX_COUNT && historyRows.length > count ? count + PAGE_SIZE : null,
    history: historyRows.slice(0, count).map((row) => {
      const winners = byTournament.get(row.number) ?? [];
      const first = winners[0];
      return {
        number: row.number,
        gameId: row.game_id,
        title: row.name ?? `第${row.number}回 ${lobbyGame(row.game_id)?.name ?? row.game_id}大会`,
        date: dateLabel(row.starts_at ?? row.finalized_at!, now),
        cancelled: row.cancelled_at !== null,
        people: row.people,
        winner: first ? playerProfile(first.source_id, players) : null,
        otherWinners: first ? new Set(winners.map(({ id }) => id)).size - 1 : 0,
      };
    }),
  };
}

type ResultRow = {
  id: string;
  source_id: string;
  rank: number;
  units: number;
  games: number;
  firsts: number | null;
  knockouts: number | null;
  rank_sum: number | null;
};

export async function readTournament(
  db: D1Database,
  id: string,
  viewer: string | null,
  now: number,
) {
  if (!/^[1-9]\d*$/.test(id)) return null;
  const [modern, old, result, next, account] = await db.batch([
    db.prepare("SELECT * FROM tournaments WHERE number = ?").bind(id),
    db
      .prepare(`SELECT * FROM legacy_tournaments WHERE number = ?1
      AND NOT EXISTS (SELECT 1 FROM tournaments WHERE number = ?1)`)
      .bind(id),
    profileRows(
      db,
      `SELECT account_id AS source_id, rank, points_units AS units, games,
        NULL AS firsts, NULL AS knockouts, NULL AS rank_sum
      FROM legacy_tournament_results WHERE tournament_id = (
        SELECT id FROM legacy_tournaments WHERE number = ?1
        AND NOT EXISTS (SELECT 1 FROM tournaments WHERE number = ?1)
      )
      UNION ALL
      SELECT account_id, rank, units, games, firsts, knockouts, rank_sum
      FROM tournament_results WHERE tournament_id = (
        SELECT id FROM tournaments WHERE number = ?1 AND finalized_at IS NOT NULL
      )`,
      "ORDER BY rank, id, source_id",
    ).bind(id),
    db
      .prepare(`SELECT * FROM tournaments WHERE starts_at > ? AND cancelled_at IS NULL
      AND number <> ? ORDER BY starts_at, number LIMIT 1`)
      .bind(now, id),
    db
      .prepare(`WITH viewer AS (SELECT COALESCE(
        (SELECT target_account_id FROM account_merges WHERE source_account_id = ?1), ?1
      ) AS id)
      SELECT id, id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM account_identities WHERE account_id = viewer.id
      ) AS guest FROM viewer`)
      .bind(viewer),
  ]);
  const currentRow = modern!.results[0] as CurrentRow | undefined;
  const legacyRow = old!.results[0] as LegacyRow | undefined;
  const nextRow = next!.results[0] as CurrentRow | undefined;
  const nextTournament = nextRow ? current(nextRow, now) : null;
  if (!currentRow && !legacyRow) return null;

  const viewerAccount = account!.results[0] as { id: string | null; guest: number };
  const event = currentRow ? current(currentRow, now) : null;
  const standings =
    currentRow && (event?.status === "running" || event?.status === "closing")
      ? await provisionalStandings(db, currentRow, viewerAccount.id, now)
      : finalStandings(result!.results as ResultRow[], viewerAccount.id, now);
  const summary = {
    standings,
    guest: Boolean(viewerAccount.guest),
    people: standings.length,
    champions: standings.filter(({ rank }) => rank === 1),
    next: nextTournament,
  };
  if (!currentRow || !event)
    return { version: "legacy" as const, event: legacy(legacyRow!, now), ...summary };
  return {
    version: "current" as const,
    event,
    ...summary,
    refreshAt: refreshTimes([currentRow]),
    entryClosesAt:
      event.status === "running" ? entryClosesAt(currentRow.starts_at, currentRow.ends_at) : null,
  };
}

async function provisionalStandings(
  db: D1Database,
  event: CurrentRow,
  viewer: string | null,
  now: number,
): Promise<StandingRow[]> {
  const [points, profiles, winners] = await db.batch([
    db.prepare(TOURNAMENT_STANDINGS_SQL).bind(event.id, now),
    profileRows(
      db,
      `SELECT DISTINCT playerId AS source_id FROM (${TOURNAMENT_STANDINGS_SQL}) WHERE excluded = 0`,
    ).bind(event.id, now),
    // 開催中の大会はまだ確定していないので、いちばん新しく確定した回の優勝者が「前回優勝」になる。
    championsStatement(db, event.game_id, now),
  ]);
  const previous = new Set(readChampions(winners!.results, now).map(({ id }) => id));
  const knockouts = event.game_id === "four-shogi";
  const players = readPlayers(profiles!.results, now);
  return tournamentStandings(points!.results as TournamentStandingsRow[], { knockouts }).flatMap(
    (row) =>
      row.rank === null
        ? []
        : [
            {
              key: row.playerId,
              rank: row.rank,
              player: playerProfile(row.playerId, players),
              units: row.units,
              games: row.games,
              firsts: row.places[0],
              knockouts: knockouts ? row.knockouts : undefined,
              rankSum: row.rankSum,
              own: row.playerId === viewer,
              ...(previous.has(row.playerId) ? { previousWinner: true } : {}),
            },
          ],
  );
}

function finalStandings(rows: ResultRow[], viewer: string | null, now: number) {
  const players = readPlayers(rows, now);
  const seen = new Set<string>();
  const standings: StandingRow[] = [];
  for (const row of rows) {
    // 順位のよい方だけを残し、ほかの人の順位は詰めない。
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const own = row.id === viewer;
    standings.push({
      key: row.id,
      rank: row.rank,
      player: playerProfile(row.source_id, players),
      units: row.units,
      games: row.games,
      firsts: row.firsts ?? undefined,
      knockouts: row.knockouts ?? undefined,
      rankSum: row.rank_sum ?? undefined,
      own,
    });
  }
  return standings;
}
