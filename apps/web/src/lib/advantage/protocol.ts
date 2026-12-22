import type { Advantage } from "@tetraboard/reversi/advantage";

export interface AdvantageRequest {
  gameId: string;
  states: readonly unknown[];
  from: number;
}

export type AdvantageResponse =
  | { index: number; advantage: Advantage | null }
  | { done: true }
  | { error: true };
