// 判断の理由は docs/adr/0172-tournaments.md にある。
import type { ForfeitReason } from "@tetraboard/game-core";

// 旧版の legacy_tournament_results.points_units と同じく、12 単位で 1 点。
export const POINT_UNIT = 12;
export const PLACE_UNITS = [60, 36, 24, 12] as const;

export interface SeatResult {
  readonly seat: number;
  readonly rank: number;
  readonly forfeit: ForfeitReason | null;
}

export interface SeatPoints {
  readonly seat: number;
  readonly rank: number;
  readonly units: number;
}

export function matchPoints(results: readonly SeatResult[]): SeatPoints[] {
  if (results.length !== 4) throw new RangeError("1 局には 4 席の結果が必要です。");
  const seats = new Set<number>();
  for (const { seat } of results) {
    if (!Number.isInteger(seat) || seat < 0 || seat > 3 || seats.has(seat)) {
      throw new RangeError("席番号は重複のない 0〜3 の整数にしてください。");
    }
    seats.add(seat);
  }

  return results.map(({ seat, rank, forfeit }) => {
    const ahead = results.filter((row) => row.rank < rank).length;
    if (!Number.isInteger(rank) || rank !== ahead + 1) {
      throw new RangeError("順位は上位の人数に 1 を足した整数にしてください。");
    }
    const tied = results.filter((row) => row.rank === rank).length;
    const last = ahead + tied;
    const sum = PLACE_UNITS.slice(ahead, last).reduce((total, units) => total + units, 0);
    if (sum % tied !== 0) throw new RangeError("同着の人数で点を等分できません。");

    // 抜けた人も等分の人数に含め、その人の分だけを 0 にする。
    const units = last === 4 && forfeit !== null ? 0 : sum / tied;
    return { seat, rank, units };
  });
}
