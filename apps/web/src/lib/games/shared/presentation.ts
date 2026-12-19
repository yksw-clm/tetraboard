import type { ForfeitReason, TimeControl } from "@tetraboard/game-core";

const cpuNames = { 1: "やさしい", 2: "ふつう", 3: "つよい" };

export function cpuOptions(levels: readonly (keyof typeof cpuNames)[]) {
  return levels.map((level) => ({ level, label: cpuNames[level] }));
}

export const forfeitCopy = {
  resigned: { label: "投了", message: "投了しました" },
  left: { label: "退出", message: "退出しました" },
  timeout: { label: "時間切れ", message: "時間切れになりました" },
  disconnected: { label: "切断", message: "接続が切れました" },
} satisfies Record<ForfeitReason, { label: string; message: string }>;

export function timeControlLabels(mode: "singles" | "doubles", timeControl: TimeControl) {
  const modeLabel = mode === "doubles" ? "ダブルス" : "シングルス";
  const mainMinutes = timeControl.mainMs / 60000;
  const byoyomiSeconds = timeControl.byoyomiMs / 1000;
  const waitingSubtitle = `${mainMinutes}分＋${byoyomiSeconds}秒`;
  return {
    subtitle: `${modeLabel}・${waitingSubtitle}`,
    chips: [modeLabel, `${mainMinutes}分＋秒読み${byoyomiSeconds}秒`],
    waitingSubtitle,
  };
}
