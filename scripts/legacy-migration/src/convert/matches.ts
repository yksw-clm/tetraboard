import type { Outcome } from "../../../../packages/game-core/src/index.ts";
import { newShortId } from "../../../../packages/short-id/src/index.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { violation } from "../errors.ts";
import {
  compare,
  integer,
  json,
  manifest,
  object,
  readRows,
  stringField,
  writeRows,
  type Row,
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
  | "initial"
  | "result"
  | "event";
export type MismatchDetail =
  | "initial_board"
  | "rejected"
  | "auto_events"
  | "auto_events_after_forfeit"
  | "not_finished"
  | "final_board"
  | "result"
  | "replay";
type Details = {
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
    ratingChanges: string | null;
  }
>([
  [
    "reversi",
    {
      read: readReversi,
      rated: ratedReversi,
      fallback: ({ aiFallback, rating }) =>
        aiFallback === true || (object(rating) && rating.usedFallback === true),
      ratingChanges: "elo_rating_changes.jsonl",
    },
  ],
  [
    "four-reversi",
    {
      read: readFourReversi,
      rated: ratedFourReversi,
      fallback: ({ fourReversiRating }) =>
        object(fourReversiRating) && fourReversiRating.usedFallback === true,
      ratingChanges: "skill_rating_changes.jsonl",
    },
  ],
  // 五目並べ 2 種は旧版にレート戦がない（ADR 0024、0025）。
  ["gomoku", { read: readGomoku, rated: () => false, fallback: () => false, ratingChanges: null }],
  [
    "four-gomoku",
    { read: readFourGomoku, rated: () => false, fallback: () => false, ratingChanges: null },
  ],
]);
const gameIds = new Set([
  "reversi",
  "four-reversi",
  "gomoku",
  "four-gomoku",
  "shogi",
  "four-shogi",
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
  const storedReplay =
    (game === "shogi" || game === "four-shogi") &&
    saved.replay.rulesVersion === 1 &&
    saved.replay.format === undefined
      ? { ...saved.replay, format: "events", version: 1 }
      : saved.replay;
  const events = chunkEvents(storedReplay, chunks);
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
): Promise<void> {
  const source = stagePath(work, "export");
  const converted = stagePath(work, "convert");
  const original = manifest(source, 2);
  const accounts = manifest(converted);
  if (accounts.exportedAt !== original.exportedAt || accounts.synthetic !== original.synthetic)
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
  const chunks = groupRows(
    readRows(source, "match_event_chunks.jsonl").map(({ row }) => row),
    "match_id",
  );
  const links = groupRows(
    readRows(source, "match_participant_accounts.jsonl").map(({ row }) => row),
    "match_id",
  );
  const ratingChanges = new Map(
    [...games].map(([game, adapter]) => [
      game,
      new Set(
        (adapter.ratingChanges === null ? [] : readRows(source, adapter.ratingChanges))
          .filter(({ row }) => row.game === game)
          .map((row) => stringField(row, "match_id")),
      ),
    ]),
  );
  const input = readRows(source, "matches.jsonl")
    .map((row) => ({
      line: row.line,
      id: stringField(row, "id"),
      game: stringField(row, "game"),
      started_at: integer(row.row.started_at_ms, row, "started_at_ms"),
      ended_at: integer(row.row.ended_at_ms, row, "ended_at_ms"),
      saved: row.row.record_json,
    }))
    .toSorted((a, b) => a.started_at - b.started_at || compare(a.id, b.id));
  const byGame = new Map<string, Counts>();
  const rows = {
    matches: [] as Row[],
    match_players: [] as Row[],
    match_events: [] as Row[],
    accounts: [] as Row[],
    legacy_record_accounts: [] as Row[],
    deleted_accounts: [] as Row[],
  };
  const records = new Map<string, { created_at: number; display_name: string }>();
  const deleted = new Map<string, number>();
  const played = new Map<string, number>();
  const publicIds = new Set<string>();
  let retiredSeats = 0;
  checkOutputFile(work, "reports", stage + ".json", force);
  for (const { id, game, started_at, ended_at, saved, line } of input) {
    const key = gameIds.has(game) ? game : "unknown";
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
      parseJson(saved),
      chunks.get(id) ?? [],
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
    counts.moved++;
    const { result: kifu, seats, rated, fallback } = result;
    const hasChanges = ratingChanges.get(game)?.has(id) === true;
    if (rated && !fallback) {
      if (!hasChanges) counts.ratingMismatch.ratedWithoutChanges++;
    } else if (hasChanges) {
      counts.ratingMismatch.changesWithoutRated++;
    }
    const public_id = await publicId(id);
    const stop = (reason: string, rule: string): never => {
      publishFile(work, "reports", stage + "-stopped.json", json({ id, public_id, reason }), true);
      return violation(stage, line, rule);
    };
    if (publicIds.has(public_id)) stop("duplicate_public_id", "公開 ID が重ならないこと");
    publicIds.add(public_id);
    rows.matches.push({
      id,
      public_id,
      room_id: null,
      game_id: kifu.gameId,
      rules_version: kifu.rulesVersion,
      seat_count: kifu.seatCount,
      settings: JSON.stringify(kifu.settings),
      started_at,
      ended_at,
      outcome_detail: JSON.stringify(kifu.outcome.detail),
      origin: "legacy",
      rated: Number(rated),
      rating_exclusion: rated && fallback ? "cpu_error" : null,
    });
    rows.match_events.push({ match_id: id, events: JSON.stringify(kifu.events) });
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
        ended_at,
      });
    }
    for (const person of people) played.set(person, (played.get(person) ?? 0) + 1);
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
  const tables = Object.fromEntries(
    Object.entries(rows).map(([table, values]) => [table, values.length]),
  );
  const metadata = { format: 1, ...original, tables };
  await publishStage(work, stage, force, (directory) => {
    for (const [table, values] of Object.entries(rows))
      writeRows(directory, table + ".jsonl", values);
    writeFileSync(join(directory, "manifest.json"), json(metadata), { mode: 0o600 });
  });
  publishFile(
    work,
    "reports",
    stage + ".json",
    json({
      ...metadata,
      byGame: Object.fromEntries([...byGame].toSorted(([a], [b]) => compare(a, b))),
      recordAccounts: records.size,
      retiredSeats,
      maxMatchesPerAccount: [...played.values()].reduce((max, count) => Math.max(max, count), 0),
      tool: toolVersion(),
    }),
    force,
  );
}
