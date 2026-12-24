/**
 * 確定した大会のページから X と端末の共有で送る文（ADR 0215 決定 4）。
 * 自分の順位と大会の名前だけにし、ほかの人の名前は入れない。URL は共有のシートが付ける。
 */
export function tournamentShareText(title: string, rank: number | null): string {
  if (rank === null) return `${title}の結果です。`;
  return rank === 1 ? `${title}で優勝しました！🏆` : `${title}で${rank}位でした。`;
}
