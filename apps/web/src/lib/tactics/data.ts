import type { TacticId } from "@tetraboard/four-shogi/tactics-table";

export type TacticRecord = { id: TacticId; ranks: [number, number, number, number] };

export function total({ ranks }: TacticRecord): number {
  return ranks.reduce((sum, count) => sum + count, 0);
}
