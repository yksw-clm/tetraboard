import { readFileSync } from "node:fs";
import { tallyStatements } from "@tetraboard/match-tallies";
import { expect, test } from "vitest";

test("migration 0052 の集計と未集計の局を足す SQL が一致する", () => {
  const migration = readFileSync(
    new URL("../../../migrations/0052_match_tallies.sql", import.meta.url),
    "utf8",
  );
  const [insert, mark] = tallyStatements("all");
  expect(migration.slice(migration.indexOf("WITH own_seats")).trim()).toBe(`${insert}\n\n${mark}`);
});
