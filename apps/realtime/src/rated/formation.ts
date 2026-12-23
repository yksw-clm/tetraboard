import {
  claimPlayingSeatStatements,
  isUniqueConflict,
  resolvePlayingSeats,
} from "@tetraboard/playing-seats";
import {
  askPlayingRoom,
  formationSeatsStatement,
  refreshFormationSeats,
  releaseRatedRoom,
} from "../room/playing-seats.ts";
import { exports } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import { eloPolicy, skillPolicy } from "@tetraboard/rating";
import {
  blockingRatedEntry,
  ratedEntryStatements,
  resolveRatedEntries,
  type LiveRatedEntry,
} from "@tetraboard/rating-store";
import type { CreateRatedRoomInput, GameRoomRpc, RatedRecord } from "@tetraboard/realtime-api";
import { findGame } from "../games.ts";
import { START_SWITCH_NAME } from "../start-switch.ts";
import { saveProgress, type Progress } from "./storage.ts";

export async function matchStartPaused() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("StartSwitch timeout")), 2000);
    });
    const { pausedUntil } = await Promise.race([
      exports.StartSwitch.getByName(START_SWITCH_NAME).read(),
      timeout,
    ]);
    return pausedUntil !== null && pausedUntil > Date.now();
  } catch {
    logError("start_switch_unavailable", { entry: "MatchQueue.alarm" });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function shuffle<T>(ids: T[]) {
  const remaining = [...ids];
  return ids.flatMap(() => remaining.splice(Math.floor(Math.random() * remaining.length), 1));
}

type Entries = Extract<Progress, { step: "entries" }>;

async function snapshots(
  db: D1Database,
  roomId: string,
  { gameId, settings, accountIds, order, tierId }: Entries,
): Promise<CreateRatedRoomInput> {
  // 方式はゲームの定義で選ぶ。席の数からは決めない（ADR 0122 決定 1）。
  const initial =
    findGame(gameId)?.rating === "elo"
      ? { rating: eloPolicy.initialRating, sigma: null, games: 0 }
      : { rating: skillPolicy.mu, sigma: skillPolicy.sigma, games: 0 };
  async function human(playerId: string) {
    const row = await db
      .prepare(`
        SELECT r.rating, r.sigma, r.games, COALESCE(t.matches, 0) AS matches,
          COALESCE(t.wins, 0) AS wins, COALESCE(t.knockouts, 0) AS knockouts
        FROM (SELECT ?1 AS account_id, ?2 AS game_id) seat
        LEFT JOIN ratings r USING (account_id, game_id)
        LEFT JOIN match_tallies t ON t.account_id = seat.account_id
          AND t.game_id = seat.game_id AND t.period = 'all'
      `)
      .bind(playerId, gameId)
      .first<
        Required<RatedRecord> & {
          rating: number | null;
          sigma: number | null;
          games: number | null;
        }
      >();
    const { rating, sigma, games, matches, wins, knockouts } = row!;
    return {
      kind: "human" as const,
      playerId,
      ...(rating === null || games === null ? initial : { rating, sigma, games }),
      // 撃破は、契約の入口 knockouts を持つゲームだけで出す（ゲームの名前で分けない。ADR 0002）。
      record: { matches, wins, ...(findGame(gameId)?.knockouts ? { knockouts } : {}) },
    };
  }

  const seats = await Promise.all(
    order
      ? order.map((id) => (id === null ? { kind: "cpu" as const, tierId } : human(id)))
      : accountIds.map(human),
  );
  return { roomId, gameId, settings, seats };
}

const createTimeoutMs = 5000;

/** 1 回の呼び出しを 5 秒で見切る。呼び直しは同じ入力で行える（ADR 0125 決定 6）。 */
async function createWithin(room: GameRoomRpc, input: CreateRatedRoomInput) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("createRated timeout")), createTimeoutMs);
    });
    return await Promise.race([room.createRated(input), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function blockingEntry(db: D1Database, gameId: string, accountId: string) {
  const entries = await resolveRatedEntries(db, accountId, {
    now: Date.now(),
    askRoom: (room, id) => exports.GameRoom.getByName(room).ratedEntryStatus({ accountId: id }),
  });
  return blockingRatedEntry(entries, gameId);
}

type Outcome =
  | { kind: "matched" }
  | { kind: "blocked"; blocked: Map<string, LiveRatedEntry> }
  | { kind: "release"; discard: boolean; deleted: string[]; keepEntries: boolean };

// ADR 0125 決定 6。止まっても次の Alarm で同じ入力から続きを行えるようにする。
export async function formRoom(
  db: D1Database,
  sql: SqlStorage,
  roomId: string,
  progress: Progress,
  recover: boolean,
): Promise<Outcome> {
  if (progress.step === "entries") {
    const { accountIds, gameId } = progress;
    let written = false;
    if (recover) {
      const [{ results: entries }, { results: seats }] = await Promise.all([
        db
          .prepare("SELECT account_id FROM rated_entries WHERE room_id = ? AND game_id = ?")
          .bind(roomId, gameId)
          .all<{ account_id: string }>(),
        formationSeatsStatement(db, roomId).all<{ account_id: string }>(),
      ]);
      written = accountIds.every(
        (id) =>
          entries.some((row) => row.account_id === id) &&
          seats.some((row) => row.account_id === id),
      );
      if (!written) await releaseRatedRoom(db, roomId);
    }
    if (!written) {
      try {
        const now = Date.now();
        const results = await db.batch([
          ...ratedEntryStatements(db, { roomId, gameId, accountIds, now }),
          ...claimPlayingSeatStatements(db, {
            roomId,
            matchId: "",
            accountIds,
            now,
            replaceRoom: false,
          }),
        ]);
        // 書けなかったのは、退会した人か利用を止めている人。どちらも同じに外す。
        const deleted = accountIds.filter((_, i) => results[i]?.meta.changes === 0);
        if (deleted.length) progress = { step: "release", discard: false, deleted };
      } catch (error) {
        if (!isUniqueConflict(error)) throw error;
        const playing = await resolvePlayingSeats(db, accountIds, {
          now: Date.now(),
          askRoom: askPlayingRoom,
        });
        const blocked = new Map<string, LiveRatedEntry>();
        for (const id of accountIds) {
          const seat = playing.get(id);
          const entry =
            seat && seat.roomId !== roomId
              ? { ...seat, gameId, status: "playing" as const }
              : await blockingEntry(db, gameId, id);
          if (entry) blocked.set(id, entry);
        }
        return { kind: "blocked", blocked };
      }
    }
    if (progress.step === "entries") {
      progress = { step: "create", input: await snapshots(db, roomId, progress), attempts: 0 };
    }
    saveProgress(sql, roomId, progress);
  }

  if (progress.step === "create" && progress.attempts < 3) {
    const { gameId, seats } = progress.input;
    const accountIds = seats.flatMap((seat) => (seat.kind === "human" ? [seat.playerId] : []));
    const refreshed = await refreshFormationSeats(db, roomId, accountIds);
    if (refreshed.kind === "blocked") {
      await releaseRatedRoom(db, roomId);
      const blocked = new Map<string, LiveRatedEntry>();
      for (const [id, seat] of refreshed.blocked) {
        blocked.set(id, { ...seat, gameId, status: "playing" });
      }
      return { kind: "blocked", blocked };
    }
    if (refreshed.kind === "release") {
      progress = { step: "release", discard: false, deleted: refreshed.deleted };
      saveProgress(sql, roomId, progress);
    }
  }

  if (progress.step === "create") {
    const { input } = progress;
    let discard = false;
    let known = false;
    while (progress.attempts < 3) {
      progress.attempts++;
      saveProgress(sql, roomId, progress);
      try {
        const room: GameRoomRpc = exports.GameRoom.getByName(roomId);
        const result = await createWithin(room, input);
        known = true;
        if (result.ok) {
          if (!result.value.rated?.aborted) return { kind: "matched" };
        } else if (result.error.code !== "match_start_paused") {
          discard = true;
          logError("unexpected_error", {
            entry: "MatchQueue.createRated",
            roomId,
            code: result.error.code,
          });
        }
        break;
      } catch (error) {
        if (progress.attempts === 3)
          logError("background_failed", { entry: "MatchQueue.createRated", roomId }, error);
      }
    }
    // 結果が分からないまま終わったら、印はルームに尋ねてから消す片付けに任せる（ADR 0125 決定 6）。
    progress = { step: "release", discard, deleted: [], keepEntries: !known };
    saveProgress(sql, roomId, progress);
  }
  const keepEntries = progress.keepEntries === true;
  if (!keepEntries) await releaseRatedRoom(db, roomId);
  return { kind: "release", discard: progress.discard, deleted: progress.deleted, keepEntries };
}
