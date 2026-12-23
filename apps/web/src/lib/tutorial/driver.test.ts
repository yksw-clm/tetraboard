import { expect, test } from "vitest";
import type { FourShogiView } from "@tetraboard/four-shogi";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { PracticeGame } from "#lib/practice/match.ts";
import { rules as fourShogi } from "#lib/practice/rules/four-shogi.ts";
import { act, advanceCpu, exerciseOf, nextStep, start, tutorialSnapshot } from "./driver";
import { opening, script } from "./four-shogi";

const rules = fourShogi as unknown as PracticeGame;

test("台本の全手を規則で指し、王手の手番と脱落後の持ち駒を確かめる", () => {
  const first = start(rules, lobbyGame("four-shogi")!, script, opening);
  const snap = tutorialSnapshot(first);
  expect(snap.yourSeat).toBe(0);
  expect((snap.game as FourShogiView).sides).toEqual(["south", "west", "north", "east"]);

  const wrong = act(first, {
    type: "move",
    from: { x: 3, y: 7 },
    to: { x: 3, y: 6 },
    promote: false,
  });
  expect(wrong.wrong).toBe(true);
  expect(wrong.match).toBe(first.match);
  const pawn = act(wrong, exerciseOf(wrong).move);
  expect(pawn.phase).toBe("cpu");
  expect(pawn.wrong).toBe(false);
  expect(tutorialSnapshot(pawn).pendingSeats).toEqual([1]);
  const west = advanceCpu(pawn);
  expect(tutorialSnapshot(west).pendingSeats).toEqual([2]);
  const north = advanceCpu(west);
  expect(tutorialSnapshot(north).pendingSeats).toEqual([3]);
  const firstDone = advanceCpu(north);
  expect(firstDone.phase).toBe("done");

  const second = nextStep(firstDone);
  expect(second.step).toBe(1);
  const check = act(second, exerciseOf(second).move);
  expect(tutorialSnapshot(check).pendingSeats).toEqual([3]);
  const secondDone = advanceCpu(check);
  expect(secondDone.phase).toBe("done");
  expect(tutorialSnapshot(secondDone).pendingSeats).toEqual([0]);

  const third = nextStep(secondDone);
  const mate = act(third, exerciseOf(third).move);
  const afterMate = tutorialSnapshot(mate);
  expect((afterMate.game as FourShogiView).eliminations).toContainEqual(
    expect.objectContaining({ side: "east", reason: "checkmate", rank: 4 }),
  );
  expect(afterMate.pendingSeats).toEqual([1]);
  const capture = advanceCpu(advanceCpu(mate));
  expect(capture).toMatchObject({ step: 2, exercise: 1, phase: "play" });
  const before = (tutorialSnapshot(capture).game as FourShogiView).hands.south.pawn ?? 0;
  const last = act(capture, exerciseOf(capture).move);
  expect((tutorialSnapshot(last).game as FourShogiView).hands.south.pawn).toBe(before + 1);
  expect(tutorialSnapshot(last).status).toBe("playing");
  expect(last.phase).toBe("done");
  expect(nextStep(last)).toBe(last);
});
