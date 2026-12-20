/** 四人のゲームのモード。作成のシートとルームの見出し・待合せで同じ言葉を使う。 */
export type Mode = "singles" | "doubles";

export const modeLabels: Record<Mode, string> = { singles: "シングルス", doubles: "ダブルス" };

/** モードの組み方の説明。 */
export const modeHints: Record<Mode, string> = {
  singles: "4 人がそれぞれ 1 人で戦います。",
  doubles: "2 人ずつのチームで戦います。",
};

/**
 * 待合せの説明。drawn は始めるときに抽選で決まるもの（「方角（南・西・北・東）」など）。
 * スマホの見出しにはモードを出さないので、ダブルスではここで組み方を伝える。
 */
export function waitingNote(mode: Mode, drawn: string): string {
  return mode === "doubles"
    ? `${modeLabels.doubles}: ${modeHints.doubles}${drawn}とチームは始めるときに抽選で決まります。`
    : `${drawn}は始めるときに抽選で決まります。`;
}
