import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import type { EngineChooseRequest, EngineService } from "../src/rated/engine-contract.ts";
import {
  ENGINE_BUDGET_MS,
  ENGINE_FIRST_WAIT_MS,
  ENGINE_MIN_BUDGET_MS,
  ENGINE_RETRY_DELAY_MS,
  ENGINE_RPC_MARGIN_MS,
  ENGINE_WARM_WAIT_MS,
  EngineFailure,
  engineRatedCpu,
  engineWarm,
  withEngineTiers,
} from "../src/rated/engine.ts";
import { fakeEngine } from "../src/rated/fake-engine.ts";

const request: EngineChooseRequest = {
  v: 1,
  game: "test-game",
  tier: "test_tier",
  position: { start: "start", moves: [] },
  legalMoves: ["first", "second", "third"],
  seat: 0,
  seed: 0,
  timeLimitMs: 3500,
};

function cpu(service?: () => EngineService | null) {
  return engineRatedCpu({
    gameId: request.game,
    encode: (_view: string) => ({ position: request.position, legalMoves: request.legalMoves }),
    decode: (move) => move,
    ...(service ? { service } : {}),
  });
}

const zero = () => 0;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test("偽のエンジンは同じ種から同じ手を返し、乱数は 1 回だけ引く", async () => {
  const choose = cpu();
  const random = vi.fn<() => number>(() => 1 / 2 ** 32);
  expect(await choose("view", 0, request.tier, random)).toBe("second");
  expect(random).toHaveBeenCalledTimes(1);
  expect(await choose("view", 0, request.tier, random)).toBe("second");
});

test("指定した段だけエンジンに回し、時間の引数を引き継ぐ", async () => {
  const fakeCpu = cpu(() => fakeEngine);
  const engine = vi.fn<typeof fakeCpu>(fakeCpu);
  const local = vi.fn<() => string>(() => "local");
  const base = { tiers: [{ id: "low", rating: 1000 }], choose: local };
  const ratedCpu = withEngineTiers(base, [request.tier], engine);
  const context = { timeLimitMs: 1000 };
  expect(ratedCpu.tiers).toBe(base.tiers);
  expect(ratedCpu.choose("view", 0, "low", zero, context)).toBe("local");
  expect(local).toHaveBeenCalledExactlyOnceWith("view", 0, "low", zero, context);
  expect(await ratedCpu.choose("view", 0, request.tier, zero, context)).toBe("first");
  expect(engine).toHaveBeenCalledExactlyOnceWith("view", 0, request.tier, zero, context);
});

test("起こす要求を 1 回だけ送り、指定したサービスを使う", async () => {
  const warm = vi.fn<EngineService["warm"]>(fakeEngine.warm);
  const wake = engineWarm({ gameId: request.game, service: () => ({ ...fakeEngine, warm }) });
  await expect(wake(request.tier)).resolves.toBeUndefined();
  expect(warm).toHaveBeenCalledExactlyOnceWith({ v: 1, game: request.game, tier: request.tier });
});

test.each([
  [
    "同期の例外",
    () => {
      throw new Error("RPC");
    },
  ],
  [
    "非同期の例外",
    async () => {
      throw new Error("RPC");
    },
  ],
  ["失敗の返り", async () => ({ ok: false, code: "unknown_tier" })],
] satisfies [string, EngineService["warm"]][])("起こす要求の %s を飲み込む", async (_, run) => {
  const warm = vi.fn<EngineService["warm"]>(run);
  const wake = engineWarm({ gameId: request.game, service: () => ({ ...fakeEngine, warm }) });
  await expect(wake(request.tier)).resolves.toBeUndefined();
  expect(warm).toHaveBeenCalledTimes(1);
});

test("起こす要求が時間切れなら、やり直さずに終わる", async () => {
  vi.useFakeTimers();
  const warm = vi.fn<EngineService["warm"]>(() => new Promise(() => {}));
  const wake = engineWarm({ gameId: request.game, service: () => ({ ...fakeEngine, warm }) });
  const pending = wake(request.tier);
  await Promise.all([
    expect(pending).resolves.toBeUndefined(),
    vi.advanceTimersByTimeAsync(ENGINE_WARM_WAIT_MS),
  ]);
  expect(warm).toHaveBeenCalledTimes(1);
});

test("エンジンの段が複数あっても最初の段で 1 回だけ起こす", async () => {
  const warmEngine = vi.fn<(tierId: string) => void>();
  const warm = vi.fn<(tierIds: readonly string[]) => void>();
  const base = { tiers: [], choose: () => "local", warm };
  const ratedCpu = withEngineTiers(base, ["high", "higher"], cpu(), warmEngine);
  await ratedCpu.warm?.(["low", "higher", "high", "higher"]);
  expect(warmEngine).toHaveBeenCalledExactlyOnceWith("higher");
  expect(warm).not.toHaveBeenCalled();
  await ratedCpu.warm?.(["low"]);
  expect(warmEngine).toHaveBeenCalledTimes(1);
  expect(warm).toHaveBeenCalledExactlyOnceWith(["low"]);
});

test("時間切れの 200 ms 後に同じ種でもう一度呼び、遅れて届いた手は使わない", async () => {
  vi.useFakeTimers();
  const late = Promise.withResolvers<Awaited<ReturnType<EngineService["choose"]>>>();
  const choose = vi
    .fn<EngineService["choose"]>()
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce({ ok: true, move: "second" });
  const random = vi.fn<() => number>(zero);
  const pending = cpu(() => ({ ...fakeEngine, choose }))("view", 0, request.tier, random);
  await vi.advanceTimersByTimeAsync(ENGINE_FIRST_WAIT_MS + ENGINE_RETRY_DELAY_MS - 1);
  expect(choose).toHaveBeenCalledExactlyOnceWith(request);
  late.resolve({ ok: true, move: "third" });
  await vi.advanceTimersByTimeAsync(1);
  expect(await pending).toBe("second");
  expect(choose).toHaveBeenCalledTimes(2);
  expect(choose).toHaveBeenLastCalledWith({
    ...request,
    timeLimitMs:
      ENGINE_BUDGET_MS - ENGINE_FIRST_WAIT_MS - ENGINE_RETRY_DELAY_MS - ENGINE_RPC_MARGIN_MS,
  });
  expect(random).toHaveBeenCalledTimes(1);
});

test("やり直しも時間切れなら試行回数を返す", async () => {
  vi.useFakeTimers();
  const choose = vi.fn<EngineService["choose"]>(() => new Promise(() => {}));
  const pending = cpu(() => ({ ...fakeEngine, choose }))("view", 0, request.tier, () => 0);
  await Promise.all([
    expect(pending).rejects.toMatchObject(new EngineFailure("timeout", 2)),
    vi.advanceTimersByTimeAsync(ENGINE_BUDGET_MS),
  ]);
  expect(choose).toHaveBeenCalledTimes(2);
});

test("RPC の例外は 1 回だけやり直し、待ちは最大 3 秒", async () => {
  vi.useFakeTimers();
  const choose = vi.fn<EngineService["choose"]>().mockRejectedValue(new Error("RPC"));
  const pending = cpu(() => ({ ...fakeEngine, choose }))("view", 0, request.tier, () => 0);
  await Promise.all([
    expect(pending).rejects.toMatchObject(new EngineFailure("unavailable", 2)),
    vi.advanceTimersByTimeAsync(ENGINE_RETRY_DELAY_MS),
  ]);
  expect(choose.mock.calls.map(([input]) => input.timeLimitMs)).toEqual([3500, 2500]);
});

test.each([
  [{ ok: false, code: "unknown_tier" }, "unknown_tier"],
  [{ ok: true }, "bad_response"],
  [{ ok: true, move: "other" }, "bad_response"],
] as const)("返りが %j のときはやり直さない", async (response, code) => {
  // 型から外れた RPC の返りも検証する。
  const choose = vi
    .fn<() => Promise<unknown>>()
    .mockResolvedValue(response) as EngineService["choose"];
  await expect(
    cpu(() => ({ ...fakeEngine, choose }))("view", 0, request.tier, () => 0),
  ).rejects.toMatchObject(new EngineFailure(code, 1));
  expect(choose).toHaveBeenCalledTimes(1);
});

test("時間が足りないときは呼ばず、下限ちょうどでは 100 ms を渡して再試行しない", async () => {
  vi.useFakeTimers();
  const choose = vi.fn<EngineService["choose"]>(() => new Promise(() => {}));
  const select = cpu(() => ({ ...fakeEngine, choose }));
  await expect(
    select("view", 0, request.tier, () => 0, { timeLimitMs: ENGINE_MIN_BUDGET_MS - 1 }),
  ).rejects.toMatchObject(new EngineFailure("no_time", 0));
  expect(choose).not.toHaveBeenCalled();

  const pending = select("view", 0, request.tier, () => 0, { timeLimitMs: ENGINE_MIN_BUDGET_MS });
  await Promise.all([
    expect(pending).rejects.toMatchObject(new EngineFailure("timeout", 1)),
    vi.advanceTimersByTimeAsync(ENGINE_MIN_BUDGET_MS),
  ]);
  expect(choose).toHaveBeenCalledExactlyOnceWith({ ...request, timeLimitMs: 100 });
});

test("サービスがなければ着手は unavailable になり、起こす要求は送らない", async () => {
  const bindings: { ENGINE_FAKE?: string } = env;
  const original = bindings.ENGINE_FAKE;
  delete bindings.ENGINE_FAKE;
  const warm = vi.spyOn(fakeEngine, "warm");
  try {
    await expect(cpu()("view", 0, request.tier, () => 0)).rejects.toMatchObject(
      new EngineFailure("unavailable", 0),
    );
    await expect(engineWarm({ gameId: request.game })(request.tier)).resolves.toBeUndefined();
    expect(warm).not.toHaveBeenCalled();
  } finally {
    warm.mockRestore();
    if (original !== undefined) bindings.ENGINE_FAKE = original;
  }
});

test("偽のエンジンは起こす要求の版と ID を確かめる", async () => {
  const input = { v: 1, game: request.game, tier: request.tier } as const;
  expect(await fakeEngine.warm(input)).toEqual({ ok: true });
  expect(await fakeEngine.warm({ ...input, tier: "" })).toEqual({
    ok: false,
    code: "invalid_request",
  });
  const invalidVersion = { ...input, v: 2 } as unknown as typeof input;
  expect(await fakeEngine.warm(invalidVersion)).toEqual({
    ok: false,
    code: "unsupported_version",
  });
});

const maxMove = "x".repeat(32);
const maxRequest: EngineChooseRequest = {
  ...request,
  game: "g".repeat(64),
  tier: "t".repeat(64),
  position: { start: "s".repeat(512), moves: Array<string>(1000).fill(maxMove) },
  legalMoves: Array.from({ length: 1000 }, (_, i) => String(i).padStart(32, "x")),
  seat: 7,
  seed: 2 ** 32 - 1,
  timeLimitMs: 10000,
};

test("偽のエンジンは契約の上限ちょうどの要求を受ける", async () => {
  expect(await fakeEngine.choose(maxRequest)).toEqual({
    ok: true,
    move: maxRequest.legalMoves[maxRequest.seed % maxRequest.legalMoves.length],
  });
});

test.each([
  { game: "g".repeat(65) },
  { tier: "t".repeat(65) },
  { game: "test/game" },
  { tier: "test tier" },
  { position: { ...maxRequest.position, start: "s".repeat(513) } },
  { position: { ...maxRequest.position, moves: [...maxRequest.position.moves, "x"] } },
  { position: { ...maxRequest.position, moves: [maxMove + "x"] } },
  { legalMoves: [] },
  { legalMoves: [...maxRequest.legalMoves, maxMove] },
  { legalMoves: [maxMove + "x"] },
  { legalMoves: [maxMove, maxMove] },
  { seat: 8 },
  { seat: 0.5 },
  { seed: 2 ** 32 },
  { seed: -1 },
  { timeLimitMs: 10001 },
  { timeLimitMs: 0 },
])("偽のエンジンは契約を外れる要求を断る (%#)", async (invalid) => {
  expect(await fakeEngine.choose({ ...maxRequest, ...invalid })).toEqual({
    ok: false,
    code: "invalid_request",
  });
});
