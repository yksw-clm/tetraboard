import { compare, object, type Row } from "../jsonl.ts";

export function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

export function groupRows(rows: Row[], key: string) {
  const groups = new Map<unknown, Row[]>();
  for (const row of rows) {
    const group = groups.get(row[key]) ?? [];
    group.push(row);
    groups.set(row[key], group);
  }
  return groups;
}

export type Participant = {
  id: string;
  name: string;
  seat: number;
  color: unknown;
} & (
  | { kind: "human"; accountId: string | null; retired: boolean }
  | { kind: "cpu"; level: string | number }
);

export function participants(value: unknown): Participant[] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const players: Participant[] = [];
  for (const player of value) {
    if (!object(player)) return null;
    const { id, name, seat, color, kind, accountId, retired, level } = player;
    if (
      typeof id !== "string" ||
      !id ||
      typeof name !== "string" ||
      typeof seat !== "number" ||
      !Number.isSafeInteger(seat)
    )
      return null;
    const common = { id, name, seat, color };
    if (
      kind === "human" &&
      (accountId == null || typeof accountId === "string") &&
      (retired === undefined || retired === true)
    )
      players.push({ ...common, kind, accountId: accountId || null, retired: retired === true });
    else if (kind === "cpu" && (typeof level === "string" || typeof level === "number"))
      players.push({ ...common, kind, level });
    else return null;
  }
  const sorted = players.toSorted((a, b) => a.seat - b.seat || compare(a.id, b.id));
  return sorted.every((player, seat) => player.seat === seat) &&
    new Set(players.map(({ id }) => id)).size === players.length
    ? sorted
    : null;
}

export function chunkEvents(replay: Row, chunks: Row[]): Row[] | null {
  const { eventCount } = replay;
  if (
    replay.format !== "events" ||
    replay.version !== 1 ||
    typeof eventCount !== "number" ||
    !Number.isSafeInteger(eventCount) ||
    eventCount < 0
  )
    return null;
  const events: Row[] = [];
  const sorted = chunks.toSorted((a, b) => Number(a.chunk_index) - Number(b.chunk_index));
  for (const [index, chunk] of sorted.entries()) {
    const part = parseJson(chunk.events_json);
    if (
      chunk.chunk_index !== index ||
      chunk.start_index !== events.length ||
      !Array.isArray(part) ||
      part.length === 0 ||
      part.length !== chunk.event_count ||
      !part.every((event) => object(event) && typeof event.type === "string")
    )
      return null;
    for (const event of part) events.push(event);
  }
  return events.length === eventCount ? events : null;
}
