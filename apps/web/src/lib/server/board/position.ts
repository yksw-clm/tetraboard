import { boardPosition } from "#lib/board/position.ts";
import { boardGame } from "#lib/board/topic.ts";
import type { BoardMatch } from "#lib/board/types.ts";
import { gameRules } from "#lib/games/rules.ts";
import { initialStep, replaySteps } from "#lib/replay/frames.ts";
import { readMatch } from "#lib/server/replay/match.ts";

export async function readBoardPosition(db: D1Database, match: BoardMatch) {
  try {
    const record = await readMatch(db, match.publicId, null);
    if (!record) return null;
    const game = boardGame(record.gameId);
    const rules = game && gameRules(game);
    if (!game || !rules) return null;
    const definition = await rules.load();
    const steps = replaySteps(definition, rules.isAutomaticEvent, record);
    if (!steps?.length) return null;
    const step = initialStep(String(match.step), steps.length - 1);
    const view = definition.view(steps[step]!.state, { kind: "spectator" });
    return { step, board: boardPosition(game, view) };
  } catch {
    return null;
  }
}
