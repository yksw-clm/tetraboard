import type { EngineService } from "./engine-contract.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: unknown): boolean {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/u.test(value);
}

function isInt(value: unknown, min: number, max: number): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isMoveList(value: unknown, min: number): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= min &&
    value.length <= 1000 &&
    Array.from(value).every(
      (move: unknown) => typeof move === "string" && move.length >= 1 && move.length <= 32,
    )
  );
}

export const fakeEngine: EngineService = {
  async warm(input) {
    const request: unknown = input;
    if (!isRecord(request)) return { ok: false, code: "invalid_request" };
    if (request.v !== 1) return { ok: false, code: "unsupported_version" };
    if (!isId(request.game) || !isId(request.tier)) return { ok: false, code: "invalid_request" };
    return { ok: true };
  },
  async choose(input) {
    const request: unknown = input;
    if (!isRecord(request)) return { ok: false, code: "invalid_request" };
    if (request.v !== 1) return { ok: false, code: "unsupported_version" };
    const { game, tier, position, legalMoves, seat, seed, timeLimitMs } = request;
    if (
      !isId(game) ||
      !isId(tier) ||
      !isRecord(position) ||
      typeof position.start !== "string" ||
      position.start.length < 1 ||
      position.start.length > 512 ||
      !isMoveList(position.moves, 0) ||
      !isMoveList(legalMoves, 1) ||
      new Set(legalMoves).size !== legalMoves.length ||
      !isInt(seat, 0, 7) ||
      typeof seed !== "number" ||
      !isInt(seed, 0, 2 ** 32 - 1) ||
      !isInt(timeLimitMs, 1, 10000)
    ) {
      return { ok: false, code: "invalid_request" };
    }
    return { ok: true, move: legalMoves[seed % legalMoves.length]! };
  },
};
