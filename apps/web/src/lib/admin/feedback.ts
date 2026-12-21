import type { FeedbackKind } from "#lib/feedback/kinds.ts";

export const feedbackStatuses = ["new", "checked"] as const;
export type FeedbackStatus = (typeof feedbackStatuses)[number];
export const feedbackStatusLabels: Record<FeedbackStatus, string> = {
  new: "未確認",
  checked: "確認済み",
};

export function feedbackHref(status: FeedbackStatus, kind?: FeedbackKind, id?: string): string {
  const params = new URLSearchParams({ status });
  if (kind) params.set("kind", kind);
  if (id) params.set("id", id);
  return `/admin/feedback?${params}`;
}
