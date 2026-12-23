import { basename, dirname } from "node:path";
import {
  compare,
  integer,
  invalid,
  readRows,
  readText,
  stringField,
  type InputRow,
} from "../jsonl.ts";

type Choice = "keep-target" | "skip";
const tournamentGames = new Set(["four-shogi", "four-reversi", "four-gomoku"]);

function readChoices(path: string | undefined, keys: Set<string>): Map<string, Choice> {
  const choices = new Map<string, Choice>();
  if (path === undefined) return choices;
  const file = basename(path);
  for (const [index, raw] of readText(dirname(path), file).split("\n").entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [key, choice, extra] = line.split(/\s+/u);
    const location = { file, line: index + 1 };
    if (!key || extra !== undefined || (choice !== "keep-target" && choice !== "skip"))
      invalid(location, "<大会のキー> keep-target または <大会のキー> skip");
    if (!keys.has(key)) invalid(location, "書き出しにある大会のキー");
    if (choices.has(key)) invalid(location, "大会のキーごとに選択は 1 行");
    choices.set(key, choice);
  }
  return choices;
}

function timestamp(input: InputRow, field: string): number | null {
  const value = input.row[field];
  return value === null ? null : integer(value, input, field);
}

export function convertTournaments(
  source: string,
  ids: Set<string>,
  merges: Map<string, string>,
  bots: Set<string>,
  choicesPath?: string,
) {
  const numbers = new Set<number>();
  const tournaments = readRows(source, "tournaments.jsonl")
    .map((input) => {
      const number = input.row.public_id;
      if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1)
        invalid(input, "大会の番号（public_id）は 1 以上の整数");
      if (numbers.has(number)) invalid(input, "大会の番号は大会ごとに別");
      numbers.add(number);
      return { id: stringField(input, "key"), number, input };
    })
    .toSorted((a, b) => compare(a.id, b.id));
  const choices = readChoices(choicesPath, new Set(tournaments.map(({ id }) => id)));
  const excluded = {
    merged_duplicate: 0,
    skipped_tournament: 0,
    not_eligible: 0,
    unknown_account: 0,
    bot: 0,
    unfinalized_tournament: 0,
    unsupported_game: 0,
    unknown_tournament: 0,
  };
  const legacy_tournaments = [];
  const legacy_tournament_results = [];
  const overlaps = new Map<string, number>();
  let skippedTournaments = 0;
  let maxMovedNumber = 0;
  const entries = new Map<string, { id: string; input: InputRow }[]>();
  for (const input of readRows(source, "tournament_entries.jsonl")) {
    const key = stringField(input, "tournament_key");
    const list = entries.get(key) ?? [];
    list.push({ id: stringField(input, "id"), input });
    entries.set(key, list);
  }
  const scores = new Map(
    readRows(source, "tournament_scores.jsonl").map((input) => [
      stringField(input, "entry_id"),
      input,
    ]),
  );
  const users = new Set(readRows(source, "user.jsonl").map((input) => stringField(input, "id")));
  for (const { id, number, input } of tournaments) {
    const list = entries.get(id) ?? [];
    entries.delete(id);
    const game_id = input.row.game;
    const finalized_at = timestamp(input, "finalized_at_ms");
    if (finalized_at === null) {
      excluded.unfinalized_tournament += list.length;
      continue;
    }
    if (typeof game_id !== "string" || !tournamentGames.has(game_id)) {
      excluded.unsupported_game += list.length;
      continue;
    }

    const selected = new Map<
      string,
      { direct: boolean; rank: number; points_units: number; games: number }
    >();
    for (const { id: entryId, input: entry } of list.toSorted((a, b) => compare(a.id, b.id))) {
      const score = scores.get(entryId);
      if (
        entry.row.deleted !== 0 ||
        entry.row.account_id === null ||
        !score ||
        score.row.tournament_key !== id ||
        score.row.final_rank === null ||
        integer(score.row.games, score, "games") < 1
      ) {
        excluded.not_eligible++;
        continue;
      }
      const account = stringField(entry, "account_id");
      const target = merges.get(account) ?? account;
      if (bots.has(account) || bots.has(target)) {
        excluded.bot++;
        continue;
      }
      if (!users.has(account) || !ids.has(target)) {
        excluded.unknown_account++;
        continue;
      }
      const direct = account === target;
      const previous = selected.get(target);
      if (previous) {
        overlaps.set(id, (overlaps.get(id) ?? 0) + 1);
        if (previous.direct || !direct) continue;
      }
      const rank = integer(score.row.final_rank, score, "final_rank");
      const points_units = integer(score.row.points_units, score, "points_units");
      if (rank < 1 || points_units < 0) invalid(score, "順位は 1 以上、得点は 0 以上");
      selected.set(target, {
        direct,
        rank,
        points_units,
        games: integer(score.row.games, score, "games"),
      });
    }

    if (choices.get(id) === "skip") {
      skippedTournaments++;
      excluded.skipped_tournament += selected.size + (overlaps.get(id) ?? 0);
      continue;
    }
    excluded.merged_duplicate += overlaps.get(id) ?? 0;
    maxMovedNumber = Math.max(maxMovedNumber, number);
    legacy_tournaments.push({
      id,
      number,
      name: stringField(input, "name"),
      game_id,
      starts_at: timestamp(input, "starts_at_ms"),
      ends_at: timestamp(input, "ends_at_ms"),
      finalized_at,
    });
    for (const [account_id, { rank, points_units, games }] of [...selected].toSorted(([a], [b]) =>
      compare(a, b),
    ))
      legacy_tournament_results.push({ tournament_id: id, account_id, rank, points_units, games });
  }
  for (const list of entries.values()) excluded.unknown_tournament += list.length;
  return {
    rows: { legacy_tournaments, legacy_tournament_results },
    report: {
      tournaments: legacy_tournaments.length,
      results: legacy_tournament_results.length,
      excluded,
      skippedTournaments,
      numbersAboveMoved: [...numbers]
        .filter((number) => number > maxMovedNumber)
        .toSorted((a, b) => a - b),
      choicesWithoutOverlap: [...choices.keys()].filter((key) => !overlaps.has(key)).length,
      overlaps: Object.fromEntries(overlaps),
    },
  };
}
