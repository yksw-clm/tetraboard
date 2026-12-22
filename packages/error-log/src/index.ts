export type ErrorEvent =
  | "unexpected_error"
  | "test_error"
  | "match_archive_failed"
  | "open_room_index_failed"
  | "deadline_left_over"
  | "cpu_move_save_failed";

const fieldNames = [
  "route",
  "method",
  "status",
  "roomId",
  "gameId",
  "matchId",
  "game",
  "seat",
  "version",
  "attempts",
  "deadline",
  "code",
] as const;

export type ErrorFields = Partial<
  Record<(typeof fieldNames)[number], string | number | boolean | null>
>;

export function errorRecord(event: ErrorEvent, fields?: ErrorFields, error?: unknown) {
  const allowed: ErrorFields = {};
  if (fields) {
    for (const key of fieldNames) {
      if (!Object.hasOwn(fields, key)) continue;
      const value = fields[key];
      if (typeof value === "string") {
        allowed[key] = value.slice(0, 200);
      } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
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
  return {
    ...record,
    error: {
      name: error.name,
      ...(error instanceof SyntaxError ? {} : { message: error.message.slice(0, 300) }),
      ...(stack ? { stack } : {}),
    },
  };
}

export function logError(event: ErrorEvent, fields?: ErrorFields, error?: unknown): void {
  console.error(errorRecord(event, fields, error));
}
