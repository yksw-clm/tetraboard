export type ErrorEvent =
  | "unexpected_error"
  | "test_error"
  | "match_archive_failed"
  | "rated_release_failed"
  | "playing_seats_claim_failed"
  | "playing_seats_claim_retry"
  | "playing_seat_check_failed"
  | "waiting_seat_release_failed"
  | "rated_queue_notice_failed"
  | "tournament_queue_notice_failed"
  | "rating_error"
  | "tournament_points_error"
  | "rating_conflict"
  | "open_room_index_failed"
  | "deadline_left_over"
  | "cpu_move_save_failed"
  | "rated_cpu_substituted"
  | "ws_message_limited"
  | "start_switch_unavailable"
  | "room_suspensions_unavailable"
  | "room_suspend_failed"
  | "logout_end_session_failed"
  | "logout_playing_check_failed"
  | "guest_cleanup_failed"
  | "session_cleanup_failed"
  | "notification_cleanup_failed"
  | "tournament_push_failed"
  | "push_cleanup_failed"
  | "weekly_tournaments_failed"
  | "tournament_finalize_check_failed"
  | "rollback_window_invalid"
  | "uncaught_error"
  | "background_failed"
  | "usage_event_failed"
  | "usage_read_failed"
  | "premium_config_invalid"
  | "premium_checkout_failed"
  | "premium_portal_failed"
  | "premium_price_mismatch"
  | "premium_stripe_failed"
  | "premium_webhook_failed"
  | "premium_duplicate_cancelled"
  | "premium_orphan_cancelled"
  | "premium_owner_missing"
  | "premium_deletion_refused"
  | "premium_deletion_checkout_failed";

const fieldNames = [
  "route",
  "method",
  "status",
  "roomId",
  "gameId",
  "matchId",
  "subscription",
  "game",
  "plan",
  "seat",
  "version",
  "attempts",
  "count",
  "conflicts",
  "deadline",
  "code",
  "entry",
] as const;

export type ErrorFields = Partial<
  Record<
    Exclude<(typeof fieldNames)[number], "entry" | "subscription">,
    string | number | boolean | null
  >
> & { entry?: string; subscription?: string };

function errorMessage(error: Error): string | undefined {
  if (!(error instanceof SyntaxError) && typeof error.message === "string") {
    return error.message.slice(0, 300);
  }
}

export function errorRecord(event: ErrorEvent, fields?: ErrorFields, error?: unknown) {
  const allowed: ErrorFields = {};
  if (fields) {
    for (const key of fieldNames) {
      if (!Object.hasOwn(fields, key)) continue;
      const value = fields[key];
      if (typeof value === "string") {
        allowed[key] = value.slice(0, 200);
      } else if (
        key !== "entry" &&
        key !== "subscription" &&
        (typeof value === "number" || typeof value === "boolean" || value === null)
      ) {
        allowed[key] = value;
      }
    }
  }

  const record = { event, ...allowed };
  if (error === undefined) return record;
  if (!(error instanceof Error)) return { ...record, error: { name: typeof error } };

  const stackText = typeof error.stack === "string" ? error.stack : "";
  // メッセージが複数行でも、スタックの見出しに含まれる全文を外す。
  const header = `${error.name}: ${error.message}\n`;
  const frameLines = stackText.startsWith(header)
    ? stackText.slice(header.length).split("\n")
    : stackText.split("\n").slice(1);
  const stack = frameLines
    .filter((line) => /^\s+at /.test(line))
    .slice(0, 20)
    .join("\n");
  const message = errorMessage(error);
  return {
    ...record,
    error: {
      name: error.name,
      ...(message === undefined ? {} : { message }),
      ...(stack ? { stack } : {}),
    },
  };
}

export function logError(event: ErrorEvent, fields?: ErrorFields, error?: unknown): void {
  console.error(errorRecord(event, fields, error));
}

export function sanitizedError(error: unknown): Error {
  const original = error instanceof Error ? error : undefined;
  const sanitized = new Error((original && errorMessage(original)) || "An error occurred");
  if (original) {
    sanitized.name = original.name;
    for (const key of ["retryable", "overloaded", "remote"] as const) {
      const value = (original as Error & Partial<Record<typeof key, unknown>>)[key];
      if (typeof value === "boolean") Object.assign(sanitized, { [key]: value });
    }
  }
  return sanitized;
}

export async function guard<T>(entry: string, run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    logError("uncaught_error", { entry }, error);
    throw sanitizedError(error);
  }
}
