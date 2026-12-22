import { parseReportNote, reportNoteLength } from "#lib/report/reasons.ts";

export const feedbackKinds = [
  { value: "bug", label: "不具合", placeholder: "どの画面で、何をしたら、どうなりましたか" },
  { value: "request", label: "要望", placeholder: "あったらうれしい機能や、直してほしいところ" },
  { value: "other", label: "その他", placeholder: "感想やご意見など" },
] as const;

export const suspensionFeedback = {
  value: "suspension",
  label: "利用停止について",
  placeholder: "まちがいだと思う理由や、退会の希望などを書いてください",
} as const;

export type FeedbackKind =
  | (typeof feedbackKinds)[number]["value"]
  | typeof suspensionFeedback.value;
export const FEEDBACK_BODY_MAX = 1000;

export function parseFeedbackKind(value: unknown): FeedbackKind | undefined {
  if (value === suspensionFeedback.value) return value;
  return feedbackKinds.find((kind) => kind.value === value)?.value;
}

export function feedbackBodyLength(value: string): number {
  return reportNoteLength(value.replace(/\r\n?/g, "\n").trim());
}

export function parseFeedbackBody(value: unknown): string | null {
  return parseReportNote(value, FEEDBACK_BODY_MAX) ?? null;
}
