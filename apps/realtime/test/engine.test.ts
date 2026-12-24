import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import type { EngineChooseRequest, EngineService } from "../src/rated/engine-contract.ts";
import {
  ENGINE_BUDGET_MS,
  ENGINE_FIRST_WAIT_MS,
  ENGINE_MIN_BUDGET_MS,
  ENGINE_RETRY_DELAY_MS,
  ENGINE_RPC_MARGIN_MS,
  EngineFailure,
  engineRatedCpu,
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

test("時間切れの 200 ms 後に同じ種でもう一度呼び、遅れて届いた手は使わない", async () => {
  vi.useFakeTimers();
  const late = Promise.withResolvers<Awaited<ReturnType<EngineService["choose"]>>>();
  const choose = vi
    .fn<EngineService["choose"]>()
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce({ ok: true, move: "second" });
  const random = vi.fn<() => number>(zero);
  const pending = cpu(() => ({ choose }))("view", 0, request.tier, random);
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
  const pending = cpu(() => ({ choose }))("view", 0, request.tier, () => 0);
  await Promise.all([
    expect(pending).rejects.toMatchObject(new EngineFailure("timeout", 2)),
    vi.advanceTimersByTimeAsync(ENGINE_BUDGET_MS),
  ]);
  expect(choose).toHaveBeenCalledTimes(2);
});

test("RPC の例外は 1 回だけやり直し、待ちは最大 3 秒", async () => {
  vi.useFakeTimers();
  const choose = vi.fn<EngineService["choose"]>().mockRejectedValue(new Error("RPC"));
  const pending = cpu(() => ({ choose }))("view", 0, request.tier, () => 0);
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
  await expect(cpu(() => ({ choose }))("view", 0, request.tier, () => 0)).rejects.toMatchObject(
    new EngineFailure(code, 1),
  );
  expect(choose).toHaveBeenCalledTimes(1);
});

test("時間が足りないときは呼ばず、下限ちょうどでは 100 ms を渡して再試行しない", async () => {
  vi.useFakeTimers();
  const choose = vi.fn<EngineService["choose"]>(() => new Promise(() => {}));
  const select = cpu(() => ({ choose }));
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

test("binding も偽のエンジンもなければ unavailable", async () => {
  const bindings: { ENGINE_FAKE?: string } = env;
  const original = bindings.ENGINE_FAKE;
  delete bindings.ENGINE_FAKE;
  try {
    await expect(cpu()("view", 0, request.tier, () => 0)).rejects.toMatchObject(
      new EngineFailure("unavailable", 0),
    );
  } finally {
    if (original !== undefined) bindings.ENGINE_FAKE = original;
  }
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
