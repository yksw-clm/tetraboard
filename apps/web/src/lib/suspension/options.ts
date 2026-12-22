export const suspensionReasons = {
  harassment: "暴言・嫌がらせ",
  disruption: "対局の妨害（放置など）",
  inappropriate_profile: "不適切な名前・アイコン",
  personal_info: "個人情報の書き込み",
  spam: "宣伝・スパム",
  cheating: "不正な対局",
  terms: "利用規約に反する行い",
};

export const suspensionPeriods = {
  "1d": { days: 1, label: "1 日", submit: "1 日止める", change: "1 日に変える" },
  "7d": { days: 7, label: "7 日", submit: "7 日止める", change: "7 日に変える" },
  "30d": { days: 30, label: "30 日", submit: "30 日止める", change: "30 日に変える" },
  none: { days: null, label: "無期限", submit: "無期限で止める", change: "無期限に変える" },
} as const;

export type SuspensionReason = keyof typeof suspensionReasons;
export type SuspensionPeriod = keyof typeof suspensionPeriods;
export type Suspension = { reason: SuspensionReason; endsAt: number | null };
export const suspensionDayMs = 86_400_000;

export function suspensionEnd(period: SuspensionPeriod, now: number) {
  const { days } = suspensionPeriods[period];
  return days === null ? null : now + days * suspensionDayMs;
}
