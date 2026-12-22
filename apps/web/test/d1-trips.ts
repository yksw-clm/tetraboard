import { env } from "cloudflare:workers";
import { vi } from "vitest";

/**
 * D1 への往復（batch と、1 文の all・first・run・raw）を数え始める。
 * 返す関数は、それまでの回数を返す。テストの終わりに vi.restoreAllMocks で外す。
 */
export function countD1Trips() {
  const statement = Object.getPrototypeOf(env.DB.prepare("SELECT 1")) as D1PreparedStatement;
  const spies = [
    vi.spyOn(Object.getPrototypeOf(env.DB) as D1Database, "batch"),
    vi.spyOn(statement, "all"),
    vi.spyOn(statement, "first"),
    vi.spyOn(statement, "run"),
    vi.spyOn(statement, "raw"),
  ];
  return () => spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
}
