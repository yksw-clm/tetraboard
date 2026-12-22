// 画面から利用状況の出来事を送る（docs/measurement.md）。失敗は無視し、画面の動きを変えない。
// 送る中身はパスと練習対局の値だけで、名前や ID は送らない。

export type UsageMessage =
  | { readonly type: "visit"; readonly path: string }
  | { readonly type: "practice_started"; readonly gameId: string; readonly level: unknown }
  | {
      readonly type: "practice_ended";
      readonly gameId: string;
      readonly level: unknown;
      readonly result: "finished" | "abandoned";
      readonly durationMs: number;
    };

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const sentAt: number[] = [];

/** 1 つの画面（JavaScript の実行単位）から 1 分に 20 件まで送る。 */
export function sendUsage(message: UsageMessage, now = Date.now()): void {
  while (sentAt.length > 0 && sentAt[0]! <= now - WINDOW_MS) sentAt.shift();
  if (sentAt.length >= MAX_PER_WINDOW) return;
  sentAt.push(now);
  try {
    void fetch("/api/usage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
      credentials: "same-origin",
      keepalive: true,
    }).catch(() => {});
  } catch {
    // 送れなくても画面は続ける。
  }
}
