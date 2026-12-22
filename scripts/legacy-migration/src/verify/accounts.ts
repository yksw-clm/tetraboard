import type { D1 } from "../d1.ts";
import { verify } from "./index.ts";

export function verifyAccounts(work: string, force: boolean, d1: D1): boolean {
  return verify(work, force, d1, "accounts");
}
