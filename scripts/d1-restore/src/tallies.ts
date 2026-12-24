import { rebuildTallyStatements } from "@tetraboard/match-tallies";
import type { BatchD1 } from "../../legacy-migration/src/d1.ts";

export function restoreTallies(target: BatchD1, apply: boolean) {
  if (apply) target.atomic(rebuildTallyStatements());
  return target.query<{ matches: number; tallies: number }>(
    "SELECT (SELECT count(*) FROM matches) AS matches, (SELECT count(*) FROM match_tallies) AS tallies",
    [],
  )[0]!;
}
