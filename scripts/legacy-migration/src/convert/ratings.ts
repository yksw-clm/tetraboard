import { compare, integer, invalid, readRows, stringField, type InputRow } from "../jsonl.ts";

const sources = [
  { file: "elo_rating_changes.jsonl", games: ["reversi", "shogi"], skill: false },
  { file: "skill_rating_changes.jsonl", games: ["four-reversi", "four-shogi"], skill: true },
];

function finite(input: InputRow, field: string): number {
  const value = input.row[field];
  if (typeof value !== "number" || !Number.isFinite(value)) invalid(input, field + " は有限な数");
  return value;
}

type Change = {
  match_id: string;
  account_id: string;
  game_id: string;
  games: number;
  rating_before: number;
  rating_after: number;
  sigma_before: number | null;
  sigma_after: number | null;
  created_at: number;
};

export function convertRatings(
  source: string,
  ends: Map<string, number>,
  exportedAt: number,
  ids: Set<string>,
  merges: Map<string, string>,
  bots: Set<string>,
) {
  const byGame = new Map(
    sources.flatMap(({ games }) =>
      games.map((game) => {
        const counts = {
          changes: 0,
          ratings: 0,
          missingMatch: 0,
          duplicateGames: 0,
          gaps: 0,
          bot: 0,
          mergedSources: 0,
        };
        return [game, counts] as const;
      }),
    ),
  );
  const matchIds = new Map([...byGame.keys()].map((game) => [game, new Set<string>()]));
  const candidates: (Change & { missing: boolean })[] = [];
  for (const { file, games, skill } of sources) {
    for (const input of readRows(source, file)) {
      const game_id = stringField(input, "game");
      if (!games.includes(game_id)) invalid(input, "レートの表に対応するゲーム");
      const counts = byGame.get(game_id)!;
      const match_id = stringField(input, "match_id");
      matchIds.get(game_id)!.add(match_id);
      const account_id = stringField(input, "account_id");
      if (bots.has(account_id)) {
        counts.bot++;
        continue;
      }
      const ended = ends.get(match_id);
      if (ended === undefined) counts.missingMatch++;
      const gamesPlayed = integer(input.row.rated_games, input, "rated_games");
      if (gamesPlayed < 0) invalid(input, "rated_games は 0 以上");
      candidates.push({
        match_id,
        account_id,
        game_id,
        games: gamesPlayed,
        rating_before: finite(input, skill ? "mu_before" : "rating_before"),
        rating_after: finite(input, skill ? "mu_after" : "rating_after"),
        sigma_before: skill ? finite(input, "sigma_before") : null,
        sigma_after: skill ? finite(input, "sigma_after") : null,
        created_at: ended ?? exportedAt,
        missing: ended === undefined,
      });
    }
  }
  // 局数が重なるときは終局時刻が分かる行を優先する。
  const latestEnd = (a: { missing: boolean } & Change, b: { missing: boolean } & Change) =>
    Number(a.missing) - Number(b.missing) ||
    b.created_at - a.created_at ||
    compare(a.match_id, b.match_id);
  candidates.sort(
    (a, b) =>
      compare(a.account_id, b.account_id) ||
      compare(a.game_id, b.game_id) ||
      a.games - b.games ||
      latestEnd(a, b),
  );
  const rating_changes: Change[] = [];
  const latest = new Map<string, (typeof candidates)[number]>();
  const mergedSources = new Set<string>();
  let previous: Change | undefined;
  for (const candidate of candidates) {
    const { missing: _, ...change } = candidate;
    const { account_id, game_id, games } = change;
    const counts = byGame.get(game_id)!;
    const previousGames =
      previous?.account_id === account_id && previous.game_id === game_id
        ? previous.games
        : undefined;
    if (previousGames === games) {
      counts.duplicateGames++;
      continue;
    }
    if (games !== (previousGames ?? 0) + 1) counts.gaps++;
    previous = change;
    rating_changes.push(change);
    counts.changes++;
    // 旧版は統合でレートの行を移さず、今のレートをそのアカウント自身の最新の行から読む
    // （apps/worker/src/adapters/rating/tables.ts）。統合元の行は履歴にだけ残す。
    if (merges.has(account_id)) {
      const key = JSON.stringify([account_id, game_id]);
      if (!mergedSources.has(key)) counts.mergedSources++;
      mergedSources.add(key);
    }
    if (!ids.has(account_id) || bots.has(account_id)) continue;
    // 局数の昇順に並べてあるので、最後に残る行がそのアカウントの最新の行。
    latest.set(JSON.stringify([account_id, game_id]), candidate);
  }
  const ratings = [...latest.values()]
    .map(({ account_id, game_id, rating_after, sigma_after, games, created_at }) => {
      byGame.get(game_id)!.ratings++;
      return {
        account_id,
        game_id,
        rating: rating_after,
        sigma: sigma_after,
        games,
        updated_at: created_at,
      };
    })
    .toSorted((a, b) => compare(a.account_id, b.account_id) || compare(a.game_id, b.game_id));

  return {
    rows: { rating_changes, ratings },
    report: { ratings: ratings.length, byGame: Object.fromEntries(byGame) },
    matchIds,
  };
}
