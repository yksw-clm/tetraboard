import { avatarKind, coverKind, type ImageKind } from "#lib/images/kinds.ts";

export type ReportTargetKind = "room_name" | "account" | "chat_message" | "board_post";

export type ReportReason =
  | "harassment"
  | "disruption"
  | "inappropriate_name"
  | "inappropriate_message"
  | ImageKind["reportReason"]
  | "personal_info"
  | "spam"
  | "other";

export const reportReasonLabels: Record<ReportReason, string> = {
  harassment: "暴言・嫌がらせ",
  disruption: "迷惑行為（放置・妨害）",
  inappropriate_message: "不適切なひとこと",
  inappropriate_name: "不適切な名前",
  [avatarKind.reportReason]: "不適切なアイコン",
  [coverKind.reportReason]: "不適切なカバー画像",
  personal_info: "個人情報",
  spam: "宣伝・スパム",
  other: "その他",
};

/** 対象の種類ごとに選べる理由（画面に出す順）。 */
export const reportReasons: Record<ReportTargetKind, readonly ReportReason[]> = {
  board_post: ["harassment", "personal_info", "spam", "other"],
  chat_message: ["harassment", "personal_info", "spam", "other"],
  account: [
    "harassment",
    "disruption",
    "inappropriate_name",
    avatarKind.reportReason,
    coverKind.reportReason,
    "inappropriate_message",
    "other",
  ],
  room_name: ["inappropriate_name", "personal_info", "spam", "other"],
};

export const pageReportReasons: readonly ReportReason[] = [
  "inappropriate_name",
  avatarKind.reportReason,
  coverKind.reportReason,
  "inappropriate_message",
  "other",
];

export const REPORT_NOTE_MAX = 200;
const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

export function reportNoteLength(note: string): number {
  let length = 0;
  for (const _ of segmenter.segment(note)) length++;
  return length;
}

/** 改行を LF にそろえ、前後の空白を除く。空なら null、不正なら undefined。 */
export function parseReportNote(
  input: unknown,
  maxLength = REPORT_NOTE_MAX,
): string | null | undefined {
  if (input === undefined) return null;
  if (typeof input !== "string") return undefined;
  const normalized = input.replace(/\r\n?/g, "\n");
  if (/\p{Cc}/u.test(normalized.replaceAll("\n", ""))) return undefined;
  const note = normalized.trim();
  if (reportNoteLength(note) > maxLength) return undefined;
  return note || null;
}
