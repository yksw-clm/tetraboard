export interface EngineChooseRequest {
  v: 1;
  game: string;
  tier: string;
  position: { start: string; moves: string[] };
  legalMoves: string[];
  seat: number;
  seed: number;
  timeLimitMs: number;
}

export type EngineErrorCode =
  | "unsupported_version"
  | "invalid_request"
  | "unknown_game"
  | "unknown_tier"
  | "illegal_move"
  | "engine_failed";

export type EngineChooseResponse =
  | { ok: true; move: string }
  | { ok: false; code: EngineErrorCode };

export interface EngineService {
  choose(request: EngineChooseRequest): Promise<EngineChooseResponse>;
}
