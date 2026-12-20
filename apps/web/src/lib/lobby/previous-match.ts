export interface PreviousMatch {
  gameId: string;
  settings: unknown;
  seat: number;
  cpus: { seat: number; level: unknown }[];
  endedAt: number;
  kind: "cpu" | "friends";
}
