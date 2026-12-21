import { expect } from "vitest";
import type {
  ApplyActionResult,
  EliminateSideResult,
  TransitionSuccess,
} from "../src/engine/types.ts";
export * from "./fixture.ts";

export function succeeded(result: ApplyActionResult | EliminateSideResult): TransitionSuccess {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Expected a legal action, received ${result.reason}`);
  return result;
}
