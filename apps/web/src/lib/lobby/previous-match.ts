export type PreviousMatch = PreviousRoom | { kind: "rated"; gameId: string; endedAt: number };

export interface PreviousRoom {
  gameId: string;
  settings: unknown;
  seat: number;
  cpus: { seat: number; level: unknown }[];
  endedAt: number;
  kind: "cpu" | "friends";
}
