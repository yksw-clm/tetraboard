export interface EngineWarmRequest {
  v: 1;
  game: string;
  tier: string;
}

export interface EngineChooseRequest extends EngineWarmRequest {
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

export type EngineWarmResponse =
  | { ok: true }
  | { ok: false; code: Exclude<EngineErrorCode, "illegal_move"> };

export interface EngineService {
  choose(request: EngineChooseRequest): Promise<EngineChooseResponse>;
  warm(request: EngineWarmRequest): Promise<EngineWarmResponse>;
}
