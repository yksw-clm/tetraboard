import type { BadgeGameId, BadgeKind, BadgeTier } from "./catalog.ts";

// 絵は static/badges/v1/ の透過 256px の WebP（ADR 0189）。中身を変えるときは v2 にする。
export const badgeArtVersion = "v1";

export function badgeArtSrc(gameId: BadgeGameId, kind: BadgeKind, tier: BadgeTier): string {
  // 未獲得は★1 の絵を灰色にして薄く出す。
  return `/badges/${badgeArtVersion}/${gameId}/${kind}-star-${Math.max(tier, 1)}.webp`;
}

export interface BadgePlate {
  /** 絵の正方形に対する、プレートの中心と幅（%）。 */
  x: number;
  y: number;
  width: number;
}

// ★3 の絵の空いたプレートに累計の数を重ねる。座標は旧版と同じ考え方で、絵ごとに測った。
const plates: Partial<Record<`${BadgeGameId}/${BadgeKind}`, BadgePlate>> = {
  "four-shogi/wins": { x: 50, y: 69, width: 52 },
  "four-reversi/games": { x: 50, y: 70, width: 51 },
  "four-reversi/wins": { x: 50, y: 70, width: 51 },
};
const defaultPlate: BadgePlate = { x: 50, y: 70, width: 52 };

export function badgePlate(gameId: BadgeGameId, kind: BadgeKind): BadgePlate {
  return plates[`${gameId}/${kind}`] ?? defaultPlate;
}

/** プレートに収まる字の大きさ（絵の幅に対する割合）。桁が増えると小さくする。 */
export function badgePlateFontScale(plate: BadgePlate, digits: number): number {
  return Math.min(0.15, plate.width / 100 / (digits * 0.65));
}
