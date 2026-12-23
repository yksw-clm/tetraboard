import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { rebuildTallyStatements } from "@tetraboard/match-tallies";
import { expect, test } from "vitest";
import { repository } from "../src/paths.ts";
import { emptyDatabase } from "./work.ts";

test("migration 0052 の集計と種類の列を使って作り直した集計が一致する", () => {
  const directory = join(repository, "apps/web/migrations");
  const files = readdirSync(directory)
    .filter((file) => file.endsWith(".sql"))
    .toSorted();
  const migrate = (file: string) => readFileSync(join(directory, file), "utf8");
  const db = emptyDatabase();
  const initialTally = files.indexOf("0052_match_tallies.sql");
  for (const file of files.slice(0, initialTally)) db.exec(migrate(file));

  db.exec(`
      INSERT INTO accounts (id, created_at) VALUES ('owner', 0), ('opponent', 0);
      INSERT INTO matches (
        id, public_id, game_id, rules_version, settings, seat_count, started_at,
        ended_at, outcome_detail, rated, tournament_id
      ) VALUES
        ('human', 'human', 'shogi', 1, '{}', 2, 0, 1, '{}', 0, NULL),
        ('rated', 'rated', 'shogi', 1, '{}', 2, 0, 2, '{}', 1, NULL),
        ('tournament', 'tournament', 'shogi', 1, '{}', 2, 0, 3, '{}', 0, 'cup'),
        ('cpu', 'cpu', 'shogi', 1, '{}', 2, 0, 4, '{}', 0, NULL);
      INSERT INTO match_players (match_id, seat, kind, account_id, rank, ended_at)
        SELECT id, 0, 'human', 'owner', 1, ended_at FROM matches;
      INSERT INTO match_players (match_id, seat, kind, account_id, rank, ended_at)
        VALUES ('human', 1, 'human', 'opponent', 2, 1);
      INSERT INTO match_players (match_id, seat, kind, cpu_level, rank, ended_at)
        SELECT id, 1, 'cpu', '2', 2, ended_at FROM matches WHERE id <> 'human';
    `);
  db.exec(migrate(files[initialTally]!));
  const rows = () => db.prepare("SELECT * FROM match_tallies ORDER BY account_id, period").all();
  const initial = rows();
  expect(initial).toContainEqual(
    expect.objectContaining({
      account_id: "owner",
      period: "all",
      matches: 3,
      wins: 3,
    }),
  );

  for (const file of files.slice(initialTally + 1)) db.exec(migrate(file));
  db.exec(rebuildTallyStatements().join("\n"));
  expect(rows()).toEqual(initial);
});
