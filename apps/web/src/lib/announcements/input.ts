export const ANNOUNCEMENT_TITLE_MAX = 80;
export const ANNOUNCEMENT_BODY_MAX = 2000;

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function announcementLength(text: string): number {
  let length = 0;
  for (const _ of segmenter.segment(text.trim())) length++;
  return length;
}

export function parseAnnouncementTitle(input: unknown): string | undefined {
  if (typeof input !== "string" || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(input)) return;
  const title = input.trim();
  if (title && announcementLength(title) <= ANNOUNCEMENT_TITLE_MAX) return title;
}

export function parseAnnouncementBody(input: unknown): string | undefined {
  if (typeof input !== "string") return;
  const normalized = input.replace(/\r\n?/g, "\n");
  if (/[\p{Cc}\p{Cs}]/u.test(normalized.replaceAll("\n", ""))) return;
  const body = normalized.trim();
  if (body && announcementLength(body) <= ANNOUNCEMENT_BODY_MAX) return body;
}

export function parseAnnouncementDate(input: unknown): string | undefined {
  if (typeof input !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(input)) return;
  const time = Date.parse(input);
  if (Number.isFinite(time) && isoDate(time) === input) return input;
}

function isoDate(time: number): string {
  return new Date(time).toISOString().split("T")[0]!;
}

export function announcementToday(now: number = Date.now()): string {
  return isoDate(now + JST_OFFSET_MS);
}

export function announcementLobbyUntil(date: string): number {
  return Date.parse(date) + DAY_MS - JST_OFFSET_MS;
}

export function announcementLobbyDate(until: number): string {
  return announcementToday(until - 1);
}

export function defaultAnnouncementLobbyDate(now: number): string {
  return announcementToday(now + 7 * DAY_MS);
}

export function maxAnnouncementLobbyDate(now: number): string {
  return announcementToday(now + 90 * DAY_MS);
}
