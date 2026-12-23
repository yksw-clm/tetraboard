import { reversi } from "../../../../packages/reversi/src/index.ts";
import { fourReversi } from "../../../../packages/four-reversi/src/index.ts";
import { gomoku } from "../../../../packages/gomoku/src/index.ts";
import { fourGomoku } from "../../../../packages/four-gomoku/src/index.ts";
import { shogi } from "../../../../packages/shogi/src/index.ts";
import { fourShogi } from "../../../../packages/four-shogi/src/index.ts";
import { replayMoveCount, type Outcome } from "../../../../packages/game-core/src/index.ts";
import { newShortId } from "../../../../packages/short-id/src/index.ts";
import { closeSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { violation } from "../errors.ts";
import {
  compare,
  integer,
  json,
  manifest,
  object,
  readRange,
  readRows,
  scanRows,
  stringField,
  writeRows,
  type Row,
  type RowRange,
} from "../jsonl.ts";
import { checkOutputFile, publishFile, publishStage, stagePath } from "../paths.ts";
import { readBots, toolVersion } from "./common.ts";
import {
  chunkEvents,
  groupRows,
  parseJson,
  participants,
  type Participant,
} from "./match-input.ts";
import { convertRatings } from "./ratings.ts";
import { convertTournaments } from "./tournaments.ts";
import { readShogi } from "./shogi.ts";
import { ratedFourShogi, readFourShogi } from "./four-shogi.ts";
import { matchRowBytes, matchRowLimit } from "../sql.ts";
import { readGomoku } from "./gomoku.ts";
import { readFourGomoku } from "./four-gomoku.ts";
import { ratedFourReversi, readFourReversi } from "./four-reversi.ts";
import { readReversi, ratedReversi } from "./reversi.ts";

type Exclusion = "unknown_shape" | "unsupported_game" | "cpu_game" | "replay_mismatch";
export type ShapeDetail =
  | "record"
  | "participants"
  | "replay_format"
  | "chunks"
  | "seats"
  | "settings"
  | "rated_settings"
  | "initial"
  | "result"
  | "event"
  | "too_large";
export type MismatchDetail =
  | "initial_board"
  | "rejected"
  | "auto_events"
  | "auto_events_after_forfeit"
  | "not_finished"
  | "final_board"
  | "result"
  | "replay";
type Exception = "mutual_perpetual_check" | "no_humans";
type Details = {
  exceptions?: Partial<Record<Exception, number>>;
  unknown_shape?: Partial<Record<ShapeDetail, number>>;
  replay_mismatch?: Partial<Record<MismatchDetail, number>>;
};
type Counts = Record<Exclusion | "moved", number> & {
  details: Details;
  ratingMismatch: { ratedWithoutChanges: number; changesWithoutRated: number };
};

type Rebuilt = {
  gameId: string;
  rulesVersion: number;
  seatCount: number;
  settings: unknown;
  events: readonly unknown[];
  outcome: Outcome<unknown>;
  turnOrder: readonly number[] | null;
  knockouts: readonly number[] | null;
  tactics?: readonly number[] | null;
  exception?: Exception | undefined;
};
export type ReadGame = (
  record: Row,
  initial: Row,
  events: Row[],
  players: Participant[],
  at: number,
) => (() => Rebuilt | MismatchDetail) | ShapeDetail;

const games = new Map<
  string,
  {
    read: ReadGame;
    rated: (record: Row) => boolean;
    fallback: (record: Row) => boolean;
  }
>([
  [
    "reversi",
    {
      read: readReversi,
      rated: ratedReversi,
      fallback: ({ aiFallback, rating }) =>
        aiFallback === true || (object(rating) && rating.usedFallback === true),
    },
  ],
  [
    "four-reversi",
    {
      read: readFourReversi,
      rated: ratedFourReversi,
      fallback: ({ fourReversiRating }) =>
        object(fourReversiRating) && fourReversiRating.usedFallback === true,
    },
  ],
  // 五目並べ 2 種は旧版にレート戦がない（ADR 0024、0025）。
  ["gomoku", { read: readGomoku, rated: () => false, fallback: () => false }],
  ["four-gomoku", { read: readFourGomoku, rated: () => false, fallback: () => false }],
  [
    "shogi",
    {
      read: readShogi,
      rated: ratedReversi,
      fallback: ({ rating }) => object(rating) && rating.usedFallback === true,
    },
  ],
  [
    "four-shogi",
    {
      read: readFourShogi,
      rated: ratedFourShogi,
      fallback: ({ fourShogiRating }) =>
        object(fourShogiRating) && fourShogiRating.usedFallback === true,
    },
  ],
]);
const definitions = new Map<string, { readonly automaticEvents?: readonly string[] }>([
  ["reversi", reversi],
  ["four-reversi", fourReversi],
  ["gomoku", gomoku],
  ["four-gomoku", fourGomoku],
  ["shogi", shogi],
  ["four-shogi", fourShogi],
]);
const stage = "convert-matches";

const unknownShape = (detail: ShapeDetail) => ({ exclusion: "unknown_shape", detail }) as const;

function classify(
  game: string,
  id: string,
  at: number,
  saved: unknown,
  chunks: Row[],
  links: Map<unknown, Row[]>,
  bots: Set<string>,
  merges: Map<string, string>,
) {
  if (
    !object(saved) ||
    saved.id !== id ||
    !object(saved.game) ||
    !object(saved.replay) ||
    !object(saved.replay.initial) ||
    (saved.settings !== undefined && (!object(saved.settings) || saved.settings.game !== game))
  )
    return unknownShape("record");
  const players = participants(saved.participants);
  if (!players) return unknownShape("participants");
  // 将棋系は format/version ではなく rulesVersion で出来事の形を表す。
  const isShogi = game === "shogi" || game === "four-shogi";
  if (isShogi && (saved.replay.rulesVersion !== 1 || saved.game.rulesVersion !== 1))
    return unknownShape("replay_format");
  const events = chunkEvents(
    isShogi && saved.replay.format === undefined && saved.replay.version === undefined
      ? { ...saved.replay, format: "events", version: 1 }
      : saved.replay,
    chunks,
  );
  if (typeof events === "string") return unknownShape(events);
  const adapter = games.get(game);
  if (!adapter) return { exclusion: "unsupported_game" } as const;
  const rebuild = adapter.read(saved, saved.replay.initial, events, players, at);
  if (typeof rebuild === "string") return unknownShape(rebuild);
  const rated = adapter.rated(saved);
  const seats = players.map((p) => {
    const linked = links.get(p.id)?.find((row) => row.state === "applied")?.account_id;
    const account =
      p.kind === "human" && !p.retired
        ? (p.accountId ?? (typeof linked === "string" && linked ? linked : null))
        : null;
    return {
      p,
      account,
      bot: account !== null && bots.has(account),
    };
  });
  const people = new Set(
    seats.flatMap(({ p, account, bot }) =>
      p.kind === "cpu" || bot
        ? []
        : [
            account === null
              ? "participant:" + p.id
              : "account:" + (merges.get(account) ?? account),
          ],
    ),
  );
  if (people.size < (rated ? 1 : 2)) return { exclusion: "cpu_game" } as const;
  const result = rebuild();
  if (typeof result === "string") return { exclusion: "replay_mismatch", detail: result } as const;
  return { result, seats, rated, fallback: adapter.fallback(saved) };
}

async function publicId(id: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)),
  );
  // 先頭から 5 ビットずつ 10 文字にする（ADR 0047）。
  return newShortId((bytes) =>
    bytes.map((_, i) => {
      const bit = i * 5;
      const byte = Math.floor(bit / 8);
      return (((digest[byte]! << 8) | digest[byte + 1]!) >> (11 - (bit % 8))) & 31;
    }),
  );
}

export async function convertMatches(
  work: string,
  botsPath: string,
  force: boolean,
  tournamentChoices?: string,
): Promise<void> {
  const source = stagePath(work, "export");
  const converted = stagePath(work, "convert");
  const original = manifest(source, 2);
  const accounts = manifest(converted);
  if (
    accounts.exportedAt !== original.exportedAt ||
    accounts.synthetic !== original.synthetic ||
    accounts.sourceD1Fingerprint !== original.sourceD1Fingerprint
  )
    violation(stage, 1, "同じ書き出しからアカウントを先に変換する");
  const bots = readBots(botsPath);
  const ids = new Set(readRows(converted, "accounts.jsonl").map((row) => stringField(row, "id")));
  const merges = new Map(
    readRows(converted, "account_merges.jsonl").map((row) => [
      stringField(row, "source_account_id"),
      stringField(row, "target_account_id"),
    ]),
  );
  const reserved = new Set([...ids, ...merges.keys(), ...merges.values(), ...bots]);
  const eventFile = "match_event_chunks.jsonl";
  const matchFile = "matches.jsonl";
  const chunks = new Map<unknown, RowRange[]>();
  for await (const { row, offset, size, line } of scanRows(source, eventFile)) {
    const ranges = chunks.get(row.match_id) ?? [];
    const last = ranges.at(-1);
    if (last && last.offset + last.size === offset) last.size += size;
    else ranges.push({ offset, size, line });
    chunks.set(row.match_id, ranges);
  }
  const links = groupRows(
    readRows(source, "match_participant_accounts.jsonl").map(({ row }) => row),
    "match_id",
  );
  const input: (RowRange & { id: string; game: string; started_at: number; ended_at: number })[] =
    [];
  for await (const row of scanRows(source, matchFile)) {
    input.push({
      line: row.line,
      offset: row.offset,
      size: row.size,
      id: stringField(row, "id"),
      game: stringField(row, "game"),
      started_at: integer(row.row.started_at_ms, row, "started_at_ms"),
      ended_at: integer(row.row.ended_at_ms, row, "ended_at_ms"),
    });
  }
  input.sort((a, b) => a.started_at - b.started_at || compare(a.id, b.id));
  const ratings = convertRatings(
    source,
    new Map(input.map(({ id, ended_at }) => [id, ended_at])),
    original.exportedAt,
    ids,
    merges,
    bots,
  );
  const tournaments = convertTournaments(source, ids, merges, bots, tournamentChoices);
  const byGame = new Map<string, Counts>();
  const rows = {
    matches: [] as Row[],
    match_players: [] as Row[],
    accounts: [] as Row[],
    legacy_record_accounts: [] as Row[],
    deleted_accounts: [] as Row[],
    ...ratings.rows,
    ...tournaments.rows,
  };
  const records = new Map<string, { created_at: number; display_name: string }>();
  const deleted = new Map<string, number>();
  const played = new Map<string, number>();
  const publicIds = new Set<string>();
  let retiredSeats = 0;
  const mismatchedRatings: Row[] = [];
  const oversizedMatches: Row[] = [];
  checkOutputFile(work, "reports", stage + ".json", force);
  let matchEvents = 0;
  const stageMetadata = () => ({
    format: 1,
    ...original,
    tables: {
      ...Object.fromEntries(Object.entries(rows).map(([table, values]) => [table, values.length])),
      match_events: matchEvents,
    },
  });
  await publishStage(work, stage, force, async (directory) => {
    writeRows(directory, "match_events.jsonl", []);
    const matchFd = openSync(join(source, matchFile), "r");
    try {
      const eventFd = openSync(join(source, eventFile), "r");
      try {
        for (const entry of input) {
          const { id, game, started_at, ended_at, line } = entry;
          const [record] = readRange(matchFd, matchFile, entry);
          const key = definitions.has(game) ? game : "unknown";
          const counts: Counts = byGame.get(key) ?? {
            moved: 0,
            unknown_shape: 0,
            unsupported_game: 0,
            cpu_game: 0,
            replay_mismatch: 0,
            details: {},
            ratingMismatch: { ratedWithoutChanges: 0, changesWithoutRated: 0 },
          };
          byGame.set(key, counts);
          const result = classify(
            game,
            id,
            started_at,
            parseJson(record?.record_json),
            (chunks.get(id) ?? []).flatMap((range) => readRange(eventFd, eventFile, range)),
            groupRows(links.get(id) ?? [], "player_id"),
            bots,
            merges,
          );
          if ("exclusion" in result) {
            const { exclusion } = result;
            counts[exclusion]++;
            if (exclusion === "unknown_shape") {
              const details = (counts.details.unknown_shape ??= {});
              details[result.detail] = (details[result.detail] ?? 0) + 1;
            } else if (exclusion === "replay_mismatch") {
              const details = (counts.details.replay_mismatch ??= {});
              details[result.detail] = (details[result.detail] ?? 0) + 1;
            }
            continue;
          }
          const { result: kifu, seats, rated, fallback } = result;
          const public_id = await publicId(id);
          const match = {
            id,
            public_id,
            room_id: null,
            game_id: kifu.gameId,
            rules_version: kifu.rulesVersion,
            seat_count: kifu.seatCount,
            settings: JSON.stringify(kifu.settings),
            started_at,
            ended_at,
            moves: kifu.events.every(
              (event): event is { type: string } => object(event) && typeof event.type === "string",
            )
              ? replayMoveCount(definitions.get(kifu.gameId)!, kifu.events)
              : null,
            outcome_detail: JSON.stringify(kifu.outcome.detail),
            origin: "legacy",
            rated: Number(rated),
            rating_exclusion: rated && fallback ? "cpu_error" : null,
          };
          const events = { match_id: id, events: JSON.stringify(kifu.events) };
          const matchBytes = matchRowBytes(match);
          const eventBytes = matchRowBytes(events);
          if (matchBytes > matchRowLimit || eventBytes > matchRowLimit) {
            counts.unknown_shape++;
            const details = (counts.details.unknown_shape ??= {});
            details.too_large = (details.too_large ?? 0) + 1;
            oversizedMatches.push({ id, public_id, game, matchBytes, eventBytes });
            continue;
          }
          const hasChanges = ratings.matchIds.get(game)?.has(id) === true;
          const recordsRating = rated && !fallback;
          if (recordsRating !== hasChanges) {
            const reason = recordsRating ? "ratedWithoutChanges" : "changesWithoutRated";
            counts.ratingMismatch[reason]++;
            mismatchedRatings.push({ id, public_id, game, reason });
          }
          const stop = (reason: string, rule: string): never => {
            publishFile(
              work,
              "reports",
              stage + "-stopped.json",
              json({ id, public_id, reason }),
              true,
            );
            return violation(stage, line, rule);
          };
          if (publicIds.has(public_id)) stop("duplicate_public_id", "公開 ID が重ならないこと");
          publicIds.add(public_id);
          counts.moved++;
          if (kifu.exception) {
            const exceptions = (counts.details.exceptions ??= {});
            exceptions[kifu.exception] = (exceptions[kifu.exception] ?? 0) + 1;
          }
          rows.matches.push(match);
          writeRows(directory, "match_events.jsonl", [events], true);
          matchEvents++;
          const people = new Set<string>();
          for (const { p, account, bot } of seats) {
            const placement =
              kifu.outcome.placements.find(({ seat }) => seat === p.seat) ??
              stop("missing_placement", "全席の順位があること");
            let account_id = null;
            let cpu_level = null;
            if (p.kind === "cpu" || bot) {
              cpu_level = JSON.stringify({ legacy: p.kind === "cpu" ? String(p.level) : "bot" });
            } else {
              if (account !== null && !ids.has(account) && !merges.has(account))
                stop("missing_account", "人間の席のアカウントがアカウントの変換結果にあること");
              account_id = account ?? p.id;
              if (account === null) {
                if (reserved.has(p.id) || (p.retired ? records.has(p.id) : deleted.has(p.id)))
                  stop("duplicate_participant_id", "参加者 ID が重ならないこと");
                if (p.retired) {
                  retiredSeats++;
                  // ADR 0080: 退会した席の deleted_at は移行した時刻。決定的にするため書き出しの時刻を使う。
                  deleted.set(p.id, original.exportedAt);
                } else {
                  records.set(p.id, {
                    created_at: records.get(p.id)?.created_at ?? started_at,
                    display_name: p.name,
                  });
                }
              }
              people.add(account_id);
            }
            rows.match_players.push({
              match_id: id,
              seat: p.seat,
              kind: cpu_level === null ? "human" : "cpu",
              account_id,
              rank: placement.rank,
              team: placement.team ?? null,
              cpu_level,
              turn_order: kifu.turnOrder?.[p.seat] ?? null,
              knockouts: kifu.knockouts?.[p.seat] ?? null,
              tactics: kifu.tactics?.[p.seat] ?? null,
              ended_at,
            });
          }
          for (const person of people) played.set(person, (played.get(person) ?? 0) + 1);
        }
      } finally {
        closeSync(eventFd);
      }
    } finally {
      closeSync(matchFd);
    }

    for (const id of Array.from(records.keys()).toSorted(compare)) {
      const { created_at, display_name } = records.get(id)!;
      rows.accounts.push({ id, created_at });
      rows.legacy_record_accounts.push({ account_id: id, display_name });
    }
    for (const account_id of Array.from(deleted.keys()).toSorted(compare))
      rows.deleted_accounts.push({ account_id, deleted_at: deleted.get(account_id)! });
    rows.match_players = rows.match_players.toSorted(
      (a, b) => compare(String(a.match_id), String(b.match_id)) || Number(a.seat) - Number(b.seat),
    );
    for (const [table, values] of Object.entries(rows))
      writeRows(directory, table + ".jsonl", values);
    writeFileSync(join(directory, "manifest.json"), json(stageMetadata()), { mode: 0o600 });
    const report = {
      ...stageMetadata(),
      byGame: Object.fromEntries([...byGame].toSorted(([a], [b]) => compare(a, b))),
      recordAccounts: records.size,
      retiredSeats,
      ratings: ratings.report,
      tournaments: tournaments.report,
      maxMatchesPerAccount: [...played.values()].reduce((max, count) => Math.max(max, count), 0),
      tool: toolVersion(),
    };
    const details = [
      ["rating-mismatch", mismatchedRatings],
      ["too-large", oversizedMatches],
    ] as const;
    return [
      { file: stage + ".json", content: json(report) },
      ...details.map(([name, values]) => ({
        file: `${stage}-${name}.jsonl`,
        content: values.length ? values.map((row) => JSON.stringify(row) + "\n").join("") : null,
        replace: true,
      })),
      { file: stage + "-stopped.json", content: null, replace: true },
    ];
  });
}
