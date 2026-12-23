import type { TacticId } from "@tetraboard/four-shogi/tactics-table";

/** draws は全員が同じ順位の局（引き分け。ADR 0212）。どの順位にも入れず、使った局には入れる。 */
export type TacticRecord = {
  id: TacticId;
  ranks: [number, number, number, number];
  draws: number;
};

export function total({ ranks, draws }: TacticRecord): number {
  return ranks.reduce((sum, count) => sum + count, draws);
}
