/**
 * 石の盤（`CellBoard`・`GoBoard`）の最後の手の印の色（ADR 0082）。部品はゲームに依らないので、
 * 盤を置く側が `--last-move-mark` で渡す。ルームの画面と遊び方の図（ADR 0084）が同じ値を読む。
 */
export const lastMoveMark = {
  reversi: "var(--c-reversi-last)",
  "four-reversi": "var(--c-reversi-last)",
  gomoku: "var(--c-gomoku-last)",
  "four-gomoku": "var(--c-gomoku-last)",
} as const;

export type StoneGameId = keyof typeof lastMoveMark;
