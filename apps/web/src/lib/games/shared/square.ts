/** 盤のマスの名前（列は左から A〜、行は上から 1〜）。盤の読み上げと棋譜の座標で同じ数え方にする（ADR 0053）。 */
export function squareName({ x, y }: { x: number; y: number }) {
  return `${String.fromCharCode(65 + x)}${y + 1}`;
}
