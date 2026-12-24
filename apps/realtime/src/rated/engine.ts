import { env } from "cloudflare:workers";
import type { GameDefinition, GameTypes, RatedCpuContext, Seat } from "@tetraboard/game-core";
import type { EngineChooseRequest, EngineErrorCode, EngineService } from "./engine-contract.ts";
import { fakeEngine } from "./fake-engine.ts";

export const ENGINE_BUDGET_MS = 7000;
export const ENGINE_FIRST_WAIT_MS = 4000;
export const ENGINE_RETRY_WAIT_MS = 3000;
export const ENGINE_RPC_MARGIN_MS = 500;
export const ENGINE_RETRY_DELAY_MS = 200;
export const ENGINE_MIN_BUDGET_MS = 600;
export const ENGINE_MIN_RETRY_BUDGET_MS = 1000;

type FailureCode =
  | EngineErrorCode
  | "unavailable"
  | "timeout"
  | "no_time"
  | "encode"
  | "decode"
  | "bad_response";

export class EngineFailure extends Error {
  constructor(
    readonly code: FailureCode,
    readonly attempts: number,
  ) {
    super(code);
    this.name = "EngineFailure";
  }
}

function defaultService(): EngineService | null {
  const bindings = env as unknown as { ENGINE?: EngineService; ENGINE_FAKE?: string };
  return bindings.ENGINE ?? (bindings.ENGINE_FAKE === "on" ? fakeEngine : null);
}

function isEngineError(code: unknown): code is EngineErrorCode {
  return (
    code === "unsupported_version" ||
    code === "invalid_request" ||
    code === "unknown_game" ||
    code === "unknown_tier" ||
    code === "illegal_move" ||
    code === "engine_failed"
  );
}

async function choose(
  service: EngineService,
  request: EngineChooseRequest,
  waitMs: number,
  attempts: number,
): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let response: unknown;
  try {
    const rpc = Promise.resolve()
      .then(() =>
        service.choose({ ...request, timeLimitMs: Math.max(100, waitMs - ENGINE_RPC_MARGIN_MS) }),
      )
      .catch(() => {
        throw new EngineFailure("unavailable", attempts);
      });
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new EngineFailure("timeout", attempts)), waitMs);
    });
    response = await Promise.race([rpc, timeout]);
  } finally {
    clearTimeout(timer);
  }

  if (response !== null && typeof response === "object" && "ok" in response) {
    if (response.ok === false && "code" in response && isEngineError(response.code)) {
      throw new EngineFailure(response.code, attempts);
    }
    if (
      response.ok === true &&
      "move" in response &&
      typeof response.move === "string" &&
      request.legalMoves.includes(response.move)
    ) {
      return response.move;
    }
  }
  throw new EngineFailure("bad_response", attempts);
}

export function engineRatedCpu<View, Action>(options: {
  gameId: string;
  encode(
    view: View,
    seat: Seat,
  ): { position: { start: string; moves: string[] }; legalMoves: string[] } | null;
  decode(move: string, view: View, seat: Seat): Action | null;
  service?: () => EngineService | null;
}) {
  return async (
    view: View,
    seat: Seat,
    tierId: string,
    random: () => number,
    context?: RatedCpuContext,
  ): Promise<Action> => {
    const startedAt = Date.now();
    const budget = context?.timeLimitMs ?? ENGINE_BUDGET_MS;
    if (budget < ENGINE_MIN_BUDGET_MS) throw new EngineFailure("no_time", 0);
    const service = (options.service ?? defaultService)();
    if (service === null) throw new EngineFailure("unavailable", 0);

    let encoded;
    try {
      encoded = options.encode(view, seat);
    } catch {
      throw new EngineFailure("encode", 0);
    }
    if (encoded === null) throw new EngineFailure("encode", 0);
    const request: EngineChooseRequest = {
      v: 1,
      game: options.gameId,
      tier: tierId,
      ...encoded,
      seat,
      seed: Math.floor(random() * 2 ** 32),
      timeLimitMs: budget,
    };

    let attempts = 1;
    let move: string;
    try {
      move = await choose(service, request, Math.min(ENGINE_FIRST_WAIT_MS, budget), attempts);
    } catch (error) {
      if (
        !(error instanceof EngineFailure) ||
        (error.code !== "timeout" && error.code !== "unavailable")
      ) {
        throw error;
      }
      const remaining = () => budget - (Date.now() - startedAt);
      if (remaining() < ENGINE_MIN_RETRY_BUDGET_MS + ENGINE_RETRY_DELAY_MS) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, ENGINE_RETRY_DELAY_MS));
      const retryBudget = remaining();
      if (retryBudget < ENGINE_MIN_RETRY_BUDGET_MS) throw error;
      attempts++;
      move = await choose(service, request, Math.min(ENGINE_RETRY_WAIT_MS, retryBudget), attempts);
    }

    try {
      const action = options.decode(move, view, seat);
      if (action !== null) return action;
    } catch {
      throw new EngineFailure("decode", attempts);
    }
    throw new EngineFailure("decode", attempts);
  };
}

type RatedCpu<View, Action> = NonNullable<
  GameDefinition<GameTypes & { view: View; action: Action }>["ratedCpu"]
>;

type EngineChoice<View, Action> = (
  ...args: Parameters<ReturnType<typeof engineRatedCpu<View, Action>>>
) => Promise<Action | null>;

export function withEngineTiers<T extends GameTypes>(
  ratedCpu: RatedCpu<T["view"], T["action"]>,
  tierIds: readonly string[],
  engine: EngineChoice<T["view"], T["action"]>,
): RatedCpu<T["view"], T["action"]>;
export function withEngineTiers<View, Action>(
  ratedCpu: RatedCpu<View, Action>,
  tierIds: readonly string[],
  engine: EngineChoice<View, Action>,
): RatedCpu<View, Action>;
export function withEngineTiers<View, Action>(
  ratedCpu: RatedCpu<View, Action>,
  tierIds: readonly string[],
  engine: EngineChoice<View, Action>,
): RatedCpu<View, Action> {
  return {
    ...ratedCpu,
    choose: (view, seat, tierId, random, context) =>
      tierIds.includes(tierId)
        ? engine(view, seat, tierId, random, context)
        : ratedCpu.choose(view, seat, tierId, random, context),
  };
}
