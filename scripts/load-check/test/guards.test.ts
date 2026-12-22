import { describe, expect, it } from "vitest";
import { endpoint, limits, options, originFor } from "../config.ts";
import { Metrics } from "../metrics.ts";

describe("送り先", () => {
  it("決まった原点だけを返す", () => {
    expect(originFor("staging")).toBe("https://next.tetraboard.net");
    expect(originFor("local")).toBe("http://localhost:5173");
  });

  it("許可した原点の中のパスだけを組み立てる", () => {
    expect(endpoint("https://next.tetraboard.net", "/api/rooms").href).toBe(
      "https://next.tetraboard.net/api/rooms",
    );
    expect(endpoint("https://next.tetraboard.net", "/ws/rooms/a", "t").href).toBe(
      "wss://next.tetraboard.net/ws/rooms/a?ticket=t",
    );
  });

  it.each([
    ["https://tetraboard.net", "/"],
    ["https://www.tetraboard.net", "/"],
    ["https://dev.tetraboard.net", "/"],
    ["http://next.tetraboard.net", "/"],
    ["https://next.tetraboard.net", "https://tetraboard.net/"],
    ["https://next.tetraboard.net", "//tetraboard.net/"],
    ["https://next.tetraboard.net", "https://user@next.tetraboard.net/"],
  ])("%s と %s は断る", (origin, path) => {
    expect(() => endpoint(origin, path)).toThrow("送り先が許可されていません");
  });
});

describe("引数", () => {
  it("送り先は local か staging だけ", () => {
    for (const target of ["production", "https://tetraboard.net", ""]) {
      expect(() => options(["--target", target])).toThrow(/--target は|引数が不正/);
    }
    expect(() => options([])).toThrow("--target は");
  });

  it("送り先に合わない段や、知らない引数を断る", () => {
    expect(() => options(["--target", "staging", "--stages", "L1"])).toThrow("--stages は");
    expect(() => options(["--target", "local", "--stages", "S1"])).toThrow("--stages は");
    expect(() => options(["--target", "staging", "--stages", "S2,S1"])).toThrow("--stages は");
    expect(() => options(["--target", "staging", "--origin", "https://tetraboard.net"])).toThrow(
      "引数が不正",
    );
  });

  it("時間は上限を超えられない", () => {
    expect(() => options(["--target", "local", "--minutes", String(limits.minutes + 1)])).toThrow(
      "--minutes は",
    );
    expect(options(["--target", "local"]).minutes).toBe(limits.minutes);
  });

  it("どの段も上限の中に収まる", () => {
    for (const target of ["local", "staging"]) {
      for (const stage of options(["--target", target]).stages) {
        expect(stage.rooms).toBeLessThanOrEqual(limits.rooms);
      }
    }
  });
});

const metrics = () => new Metrics("/nonexistent", "S1");
const now = () => performance.now();

describe("自分で止まる条件", () => {
  it("ふつうなら止まらない", () => {
    const m = metrics();
    for (let i = 0; i < 30; i++)
      m.record({ kind: "http", operation: "ticket", status: 201, ms: 100 });
    expect(m.stopReason(now())).toBeNull();
  });

  it("429 が 5 分に 3 回で止まる", () => {
    const m = metrics();
    for (let i = 0; i < 3; i++) m.record({ kind: "limited" });
    expect(m.stopReason(now())).toBe("429_5min");
  });

  it("5xx の割合が 1% を超えると止まる", () => {
    const m = metrics();
    for (let i = 0; i < 30; i++)
      m.record({ kind: "http", operation: "ticket", status: 201, ms: 100 });
    m.record({ kind: "http", operation: "ticket", status: 502, ms: 100 });
    expect(m.stopReason(now())).toBe("5xx_ratio");
  });

  it("接続の失敗が 5% を超えると止まる", () => {
    const m = metrics();
    for (let i = 0; i < 20; i++) m.record({ kind: "attempt" });
    for (let i = 0; i < 2; i++) m.record({ kind: "failed", reason: "handshake" });
    expect(m.stopReason(now())).toBe("connection_failure_ratio");
  });
});
