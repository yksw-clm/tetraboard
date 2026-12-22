export interface Advantage {
  score: number;
  exact: boolean;
}

export interface AdvantageRequest {
  gameId: string;
  states: readonly unknown[];
  from: number;
  previousExact: boolean;
}

export type AdvantageResponse =
  | { index: number; advantage: Advantage | null }
  | { done: true }
  | { error: true };
