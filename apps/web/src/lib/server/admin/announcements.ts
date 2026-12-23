import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  announcementLobbyDate,
  announcementLobbyUntil,
  announcementToday,
  defaultAnnouncementLobbyDate,
  maxAnnouncementLobbyDate,
  parseAnnouncementBody,
  parseAnnouncementDate,
  parseAnnouncementTitle,
} from "#lib/announcements/input.ts";
import { parseAnnouncementKind, type AnnouncementKind } from "#lib/announcements/kinds.ts";

interface AnnouncementSummary {
  id: string;
  title: string;
  kind: string;
  date: string;
  published: 0 | 1;
  lobby_until: number | null;
}

export interface AdminAnnouncement extends AnnouncementSummary {
  body: string;
  first_published_at: number | null;
  version: number;
  created_at: number;
  updated_at: number;
  updated_by: string;
}

export interface AnnouncementFormValues {
  title: string;
  body: string;
  kind: string;
  date: string;
  published: string;
  showInLobby: boolean;
  lobbyDate: string;
}

export type AnnouncementFormErrors = Partial<Record<keyof AnnouncementFormValues, string>>;

interface AnnouncementInput {
  title: string;
  body: string;
  kind: AnnouncementKind;
  date: string;
  published: 0 | 1;
  lobbyUntil: number | null;
}

const PAGE_SIZE = 50;

export async function listAnnouncements(db: D1Database, page: number) {
  const { results } = await db
    .prepare(
      `SELECT id, title, kind, date, published, lobby_until FROM announcements
    ORDER BY date DESC, created_at DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .bind(PAGE_SIZE + 1, (page - 1) * PAGE_SIZE)
    .all<AnnouncementSummary>();
  return { items: results.slice(0, PAGE_SIZE), hasNext: results.length > PAGE_SIZE };
}

export function adminAnnouncement(db: D1Database, id: string) {
  return db.prepare("SELECT * FROM announcements WHERE id = ?").bind(id).first<AdminAnnouncement>();
}

export function announcementFormValues(
  now: number,
  item?: AdminAnnouncement,
): AnnouncementFormValues {
  const until = item?.lobby_until ?? null;
  return {
    title: item?.title ?? "",
    body: item?.body ?? "",
    kind: item?.kind ?? "other",
    date: item?.date ?? announcementToday(now),
    published: item?.published === 1 ? "1" : "0",
    showInLobby: until !== null,
    lobbyDate: until === null ? "" : announcementLobbyDate(until),
  };
}

export function parseAnnouncementForm(
  form: FormData,
  now: number,
  storedUntil: number | null = null,
) {
  const read = (field: string) => {
    const value = form.get(field);
    return typeof value === "string" ? value : "";
  };
  const values: AnnouncementFormValues = {
    title: read("title"),
    body: read("body"),
    kind: read("kind"),
    date: read("date"),
    published: read("published"),
    showInLobby: form.get("showInLobby") === "on",
    lobbyDate: read("lobbyDate"),
  };

  const errors: AnnouncementFormErrors = {};
  const title = parseAnnouncementTitle(values.title);
  const body = parseAnnouncementBody(values.body);
  const kind = parseAnnouncementKind(values.kind);
  const date = parseAnnouncementDate(values.date);
  const published = values.published === "1" ? 1 : values.published === "0" ? 0 : undefined;
  if (!title)
    errors.title = `タイトルは改行や制御文字を使わず、1〜${ANNOUNCEMENT_TITLE_MAX}文字で入力してください。`;
  if (!body)
    errors.body = `本文は改行以外の制御文字を使わず、1〜${ANNOUNCEMENT_BODY_MAX}文字で入力してください。`;
  if (!kind) errors.kind = "種類を選んでください。";
  if (!date) errors.date = "実在する日付を入力してください。";
  if (published === undefined) errors.published = "公開または非公開を選んでください。";

  let lobbyUntil: number | null = null;
  if (values.showInLobby) {
    const lobbyDate = parseAnnouncementDate(values.lobbyDate || defaultAnnouncementLobbyDate(now));
    if (!lobbyDate) {
      errors.lobbyDate = "実在する期限の日付を入力してください。";
    } else {
      lobbyUntil = announcementLobbyUntil(lobbyDate);
      if (
        (lobbyDate < announcementToday(now) && lobbyUntil !== storedUntil) ||
        lobbyDate > maxAnnouncementLobbyDate(now)
      ) {
        errors.lobbyDate = "期限は保存する日から90日後までの日付を選んでください。";
      }
    }
  }

  const input: AnnouncementInput | null =
    title && body && kind && date && published !== undefined && !errors.lobbyDate
      ? { title, body, kind, date, published, lobbyUntil }
      : null;
  return { values, errors, input };
}

export async function createAnnouncement(
  db: D1Database,
  input: AnnouncementInput,
  admin: string,
  now: number,
) {
  const id = crypto.randomUUID();
  await db
    .prepare(`INSERT INTO announcements
    (id, title, body, kind, date, published, lobby_until, first_published_at, version, created_at, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
    .bind(
      id,
      input.title,
      input.body,
      input.kind,
      input.date,
      input.published,
      input.lobbyUntil,
      input.published ? now : null,
      now,
      now,
      admin,
    )
    .run();
  return id;
}

export async function updateAnnouncement(
  db: D1Database,
  id: string,
  version: number,
  input: AnnouncementInput,
  admin: string,
  now: number,
) {
  const updated = await db
    .prepare(`UPDATE announcements
    SET title = ?1, body = ?2, kind = ?3, date = ?4, published = ?5, lobby_until = ?6,
      version = version + 1, updated_at = ?7, updated_by = ?8,
      first_published_at = CASE WHEN ?5 = 1 THEN COALESCE(first_published_at, ?7) ELSE first_published_at END
    WHERE id = ?9 AND version = ?10`)
    .bind(
      input.title,
      input.body,
      input.kind,
      input.date,
      input.published,
      input.lobbyUntil,
      now,
      admin,
      id,
      version,
    )
    .run();
  if (updated.meta.changes > 0) return { status: "saved" } as const;
  const latest = await adminAnnouncement(db, id);
  return latest ? ({ status: "conflict", latest } as const) : ({ status: "not_found" } as const);
}
