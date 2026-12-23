export interface Statement<S> {
  bind(...values: unknown[]): S;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface Database<S extends Statement<S>> {
  prepare(query: string): S;
}

/** matches.rating_exclusion の値（ADR 0043 の決定 9、10）。 */
export type RatingExclusion = "rating_conflict" | "cpu_error" | "rules_error" | "rating_error";

/** 成立したときに読んだ、人間 1 人のそのゲームのレート（控え）。行がなかった人は games = 0。 */
export interface RatingSnapshot {
  accountId: string;
  rating: number;
  sigma: number | null;
  games: number;
}

/** 終局で計算した、この局のあとの値。games は控え + 1。 */
export interface RatingChange {
  snapshot: RatingSnapshot;
  rating: number;
  sigma: number | null;
  games: number;
}

export interface RatingConflict {
  accountId: string;
  expectedGames: number;
  actualGames: number;
}

/**
 * 控えの局数と ratings の局数を比べ、違う人を返す。行がない人は 0 局として比べる。
 * 次の人は比べない（ADR 0052）。
 * - 対局中に退会した人。ratings も連鎖で消えているので、比べるとずれに見える。
 * - この対局の rating_changes の行がもうある人。保存の batch が確定したあとの再試行（ADR 0011 の決定 3）で、
 *   自分の書き込みをずれと見ないため。そのとき返す文は、どれも何も書き換えない。
 *
 * ほかの対局の rating_changes に、控え + 1 局以上の行がある人もずれとする（退会した人も含む）。ratings だけが
 * 戻っていると、ratings の局数は控えと合うのに、履歴の一意 (account_id, game_id, games) で batch が失敗し続け、
 * 対局の保存も印の削除も止まるため（ADR 0121 の決定 8）。
 */
export async function findRatingConflicts<S extends Statement<S>>(
  db: Database<S>,
  { matchId, gameId }: { matchId: string; gameId: string },
  snapshots: readonly RatingSnapshot[],
): Promise<RatingConflict[]> {
  if (snapshots.length === 0) return [];

  const placeholders = snapshots.map(() => "?").join(", ");
  // accounts にない人（退会した人）は結果に出ない。
  const { results } = await db
    .prepare(
      `SELECT id AS account_id,
        (SELECT games FROM ratings WHERE account_id = accounts.id AND game_id = ?) AS games,
        EXISTS (SELECT 1 FROM rating_changes WHERE match_id = ? AND account_id = accounts.id) AS written
        FROM accounts WHERE id IN (${placeholders})`,
    )
    .bind(gameId, matchId, ...snapshots.map(({ accountId }) => accountId))
    .all<{ account_id: string; games: number | null; written: number }>();
  const gamesByAccount = new Map(
    results
      .filter(({ written }) => written === 0)
      .map(({ account_id, games }) => [account_id, games ?? 0]),
  );
  const { results: history } = await db
    .prepare(
      `SELECT account_id, MAX(games) AS games FROM rating_changes
        WHERE game_id = ? AND match_id <> ? AND account_id IN (${placeholders})
        GROUP BY account_id`,
    )
    .bind(gameId, matchId, ...snapshots.map(({ accountId }) => accountId))
    .all<{ account_id: string; games: number }>();
  const historyByAccount = new Map(history.map(({ account_id, games }) => [account_id, games]));
  const conflicts: RatingConflict[] = [];
  for (const { accountId, games: expectedGames } of snapshots) {
    const actualGames = gamesByAccount.get(accountId);
    const historyGames = historyByAccount.get(accountId);
    if (actualGames !== undefined && actualGames !== expectedGames) {
      conflicts.push({ accountId, expectedGames, actualGames });
    } else if (historyGames !== undefined && historyGames > expectedGames) {
      conflicts.push({ accountId, expectedGames, actualGames: historyGames });
    }
  }
  return conflicts;
}

interface RatingWrite {
  matchId: string;
  gameId: string;
  changes: readonly RatingChange[];
  now: number;
}

export function ratingChangeStatements<S extends Statement<S>>(
  db: Database<S>,
  { matchId, gameId, changes, now }: RatingWrite,
): S[] {
  return changes.flatMap(({ snapshot, rating, sigma, games }) => {
    const { accountId } = snapshot;
    if (games !== snapshot.games + 1) {
      throw new Error("局数は控えの局数に 1 を足した値でなければなりません");
    }
    return [
      db
        .prepare(
          `INSERT INTO rating_changes
            (match_id, account_id, game_id, games, rating_before, rating_after, sigma_before, sigma_after, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (match_id, account_id) DO NOTHING`,
        )
        .bind(
          matchId,
          accountId,
          gameId,
          games,
          snapshot.rating,
          rating,
          snapshot.sigma,
          sigma,
          now,
        ),
      // 対局中に退会していたら現在のレートの書き込みを省き、外部キー違反で保存が繰り返し失敗するのを防ぐ。
      db
        .prepare(
          `INSERT INTO ratings (account_id, game_id, rating, sigma, games, updated_at)
            SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM accounts WHERE id = ?)
            ON CONFLICT (account_id, game_id) DO UPDATE SET
              rating = excluded.rating, sigma = excluded.sigma,
              games = excluded.games, updated_at = excluded.updated_at
            WHERE ratings.games = ?`,
        )
        .bind(accountId, gameId, rating, sigma, games, now, accountId, snapshot.games),
    ];
  });
}

export function releaseRoomEntriesStatement<S extends Statement<S>>(
  db: Database<S>,
  roomId: string,
): S {
  return db.prepare("DELETE FROM rated_entries WHERE room_id = ?").bind(roomId);
}

/**
 * 返した文を archiveMatch の batch に足す。ADR 0011 の保存の再試行ごとに呼び直し、控えを確かめ直す。
 * ずれの記録と matches への除外理由の書き込みは、呼び出し側で行う。
 */
export async function prepareRatedArchive<S extends Statement<S>>(
  db: Database<S>,
  { roomId, ...write }: RatingWrite & { roomId: string },
): Promise<{ exclusion: "rating_conflict" | null; conflicts: RatingConflict[]; statements: S[] }> {
  const conflicts = await findRatingConflicts(
    db,
    write,
    write.changes.map(({ snapshot }) => snapshot),
  );
  if (conflicts.length > 0) {
    return {
      exclusion: "rating_conflict",
      conflicts,
      statements: [releaseRoomEntriesStatement(db, roomId)],
    };
  }
  return {
    exclusion: null,
    conflicts,
    statements: [...ratingChangeStatements(db, write), releaseRoomEntriesStatement(db, roomId)],
  };
}

export function ratedEntryStatements<S extends Statement<S>>(
  db: Database<S>,
  {
    gameId,
    roomId,
    accountIds,
    now,
  }: { gameId: string; roomId: string; accountIds: readonly string[]; now: number },
): S[] {
  return accountIds.map((accountId) =>
    db
      .prepare(
        // 利用を止めている人も、退会した人と同じに書かない。止めているかの比べ方は
        // @tetraboard/realtime-api の activeSuspensionSql と同じ（ADR 0130 決定 4）。
        `INSERT INTO rated_entries (account_id, game_id, room_id, created_at)
         SELECT ?1, ?2, ?3, ?4
         WHERE NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1)
           AND NOT EXISTS (
             SELECT 1 FROM account_suspensions
             WHERE account_id = ?1 AND (ends_at IS NULL OR ends_at > ?4)
           )`,
      )
      .bind(accountId, gameId, roomId, now),
  );
}

/** ルームが ratedEntryStatus(accountId) で答える値と、ルームがないとき。 */
export type RoomEntryStatus = "playing" | "finished" | "none" | "room_not_found";
export type AskRoomEntryStatus = (roomId: string, accountId: string) => Promise<RoomEntryStatus>;
export interface LiveRatedEntry {
  gameId: string;
  roomId: string;
  createdAt: number;
  status: "playing" | "finished";
}
export const ratedEntryGraceMs = 60_000;

/**
 * 券の確かめ（web）と待ち行列（realtime）から使う。
 * 実運用の askRoom にはルームの RPC ratedEntryStatus を呼ぶ関数を渡す（タスク 2b、3）。
 */
export async function resolveRatedEntries<S extends Statement<S>>(
  db: Database<S>,
  accountId: string,
  { now, askRoom }: { now: number; askRoom: AskRoomEntryStatus },
): Promise<LiveRatedEntry[]> {
  const { results } = await db
    .prepare("SELECT game_id, room_id, created_at FROM rated_entries WHERE account_id = ?")
    .bind(accountId)
    .all<{ game_id: string; room_id: string; created_at: number }>();
  const entries = await Promise.all(
    results.map(async ({ game_id: gameId, room_id: roomId, created_at: createdAt }) => {
      const status =
        now - createdAt < ratedEntryGraceMs ? "playing" : await askRoom(roomId, accountId);
      return { gameId, roomId, createdAt, status };
    }),
  );
  const live: LiveRatedEntry[] = [];
  for (const { gameId, roomId, createdAt, status } of entries) {
    if (status === "playing" || status === "finished") {
      live.push({ gameId, roomId, createdAt, status });
    } else {
      // RPC を待つ間に別のルームで印が書き直されていたら、その印を残す。
      await db
        .prepare("DELETE FROM rated_entries WHERE account_id = ? AND game_id = ? AND room_id = ?")
        .bind(accountId, gameId, roomId)
        .run();
    }
  }
  return live;
}

export function blockingRatedEntry(
  entries: readonly LiveRatedEntry[],
  gameId: string,
): LiveRatedEntry | null {
  return (
    entries.find(({ status }) => status === "playing") ??
    entries.find((entry) => entry.status === "finished" && entry.gameId === gameId) ??
    null
  );
}
