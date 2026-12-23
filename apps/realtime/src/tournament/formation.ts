import { exports } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import {
  claimPlayingSeatStatements,
  isUniqueConflict,
  playingSeatGraceMs,
  releasePlayingSeatsStatement,
  resolvePlayingSeats,
} from "@tetraboard/playing-seats";
import { createWithin } from "../queue/formation.ts";
import {
  askPlayingRoom,
  formationSeatsStatement,
  refreshFormationSeats,
} from "../room/playing-seats.ts";
import {
  saveProgress,
  type Failure,
  type FormationResult,
  type Progress,
} from "./queue-storage.ts";

async function rejectedAccounts(db: D1Database, ids: string[]): Promise<Record<string, Failure>> {
  if (!ids.length) return {};
  const { results } = await db
    .prepare(
      "SELECT account_id FROM deleted_accounts WHERE account_id IN (SELECT value FROM json_each(?))",
    )
    .bind(JSON.stringify(ids))
    .all<{ account_id: string }>();
  const deleted = new Set(results.map(({ account_id }) => account_id));
  return Object.fromEntries(
    ids.map((id) => [id, deleted.has(id) ? "account_deleted" : "account_suspended"]),
  );
}

const retryMs = 2000;

// ADR 0199 決定 7。
export async function formTournamentRoom(
  db: D1Database,
  sql: SqlStorage,
  progress: Progress,
  recover: boolean,
): Promise<FormationResult> {
  const { input, accountIds } = progress;
  const { roomId } = input;
  async function release(
    failures: Record<string, Failure>,
    retryAt?: number,
    uncertain = false,
    startPaused = false,
  ): Promise<FormationResult> {
    const result = {
      kind: "release" as const,
      failures,
      uncertain,
      ...(retryAt === undefined ? {} : { retryAt }),
      ...(startPaused ? { startPaused } : {}),
    };
    saveProgress(sql, { ...progress, step: "release", result });
    if (!uncertain) await releasePlayingSeatsStatement(db, { roomId, matchId: "" }).run();
    return result;
  }

  if (progress.step === "release") {
    if (!progress.result.uncertain)
      await releasePlayingSeatsStatement(db, { roomId, matchId: "" }).run();
    return progress.result;
  }

  if (recover) {
    const [room] = sql
      .exec<{ state: string }>("SELECT state FROM rooms WHERE room_id = ?", roomId)
      .toArray();
    if (room?.state === "started" || room?.state === "saved") return { kind: "matched" };
    if (room?.state === "aborted") return release({}, Date.now() + retryMs);
  }

  if (progress.step === "claim") {
    let missing = accountIds;
    if (recover) {
      const { results } = await formationSeatsStatement(db, roomId).all<{ account_id: string }>();
      missing = accountIds.filter((id) => !results.some(({ account_id }) => account_id === id));
    }
    if (missing.length) {
      try {
        const inserted = await db.batch(
          claimPlayingSeatStatements(db, {
            accountIds: missing,
            roomId,
            matchId: "",
            now: Date.now(),
            replaceRoom: false,
          }),
        );
        const rejected = missing.filter((_, index) => inserted[index]?.meta.changes === 0);
        if (rejected.length) return release(await rejectedAccounts(db, rejected));
      } catch (error) {
        if (!isUniqueConflict(error)) throw error;
        const seats = await resolvePlayingSeats(db, accountIds, {
          now: Date.now(),
          askRoom: askPlayingRoom,
        });
        const blocked = [...seats].filter(([, seat]) => seat.roomId !== roomId);
        return release(
          Object.fromEntries(blocked.map(([id]) => [id, "playing_elsewhere"])),
          blocked.length ? undefined : Date.now() + retryMs,
        );
      }
    }
    progress = { ...progress, step: "create", attempts: 0 };
    saveProgress(sql, progress);
  }

  if (progress.attempts < 3) {
    const refreshed = await refreshFormationSeats(db, roomId, accountIds);
    if (refreshed.kind === "blocked")
      return release(
        Object.fromEntries([...refreshed.blocked.keys()].map((id) => [id, "playing_elsewhere"])),
      );
    if (refreshed.kind === "release")
      return release(
        await rejectedAccounts(db, refreshed.deleted),
        refreshed.deleted.length ? undefined : Date.now() + retryMs,
      );
  }

  while (progress.attempts < 3) {
    progress.attempts++;
    saveProgress(sql, progress);
    try {
      const room: GameRoomRpc = exports.GameRoom.getByName(roomId);
      const result = await createWithin(() => room.createTournament(input), "createTournament");
      if (result.ok) {
        if (!result.value.tournament?.aborted) return { kind: "matched" };
        sql.exec(
          "INSERT OR IGNORE INTO rooms VALUES (?, ?, 'aborted', NULL)",
          roomId,
          progress.createdAt,
        );
        return release({}, Date.now() + retryMs);
      }
      if (result.error.code === "match_start_paused")
        return release({}, Date.now() + retryMs, false, true);
      if (result.error.code === "tournament_ended")
        return release(Object.fromEntries(accountIds.map((id) => [id, "closed"])));
      logError("unexpected_error", {
        entry: "TournamentQueue.createTournament",
        roomId,
        code: result.error.code,
      });
      return release(Object.fromEntries(accountIds.map((id) => [id, "create_failed"])));
    } catch (error) {
      if (progress.attempts === 3)
        logError("background_failed", { entry: "TournamentQueue.createTournament", roomId }, error);
    }
  }
  return release({}, Date.now() + playingSeatGraceMs, true);
}
