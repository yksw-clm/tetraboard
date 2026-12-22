import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { UsageMessage } from "#lib/usage/send.ts";
import { loadPracticeRules } from "./cpu-rules";
import { writeOptions } from "./options";
import { practiceProgress } from "./progress";
import { clearPractice } from "./storage";

const lobby = lobbyGame("reversi")!;

// 投了は自分の手番のときだけできるので、手番を選ばない（ランダムの）既定では、後手になると投了できない。
beforeEach(() => {
  writeOptions(lobby.id, { level: lobby.practice.levels[0]!, side: "first", mode: "singles" });
});

afterEach(() => {
  clearPractice(lobby.id);
  localStorage.clear();
});

async function open(send: (message: UsageMessage) => void) {
  const rules = await loadPracticeRules(lobby.id);
  const progress = practiceProgress(
    rules!,
    lobby,
    () => {},
    () => {},
    send,
  );
  await progress.start();
  return progress;
}

test("練習対局の始まりと終わりを 1 回ずつ送る", async () => {
  const send = vi.fn<(message: UsageMessage) => void>();
  const progress = await open(send);
  try {
    expect(send.mock.calls.map(([message]) => message.type)).toEqual(["practice_started"]);
    expect(send.mock.calls[0]?.[0]).toMatchObject({ gameId: "reversi" });

    progress.resign();
    expect(send.mock.calls.at(-1)?.[0]).toMatchObject({
      type: "practice_ended",
      gameId: "reversi",
      result: "finished",
    });
    // 終局のあとに退室しても、途中でやめたとは数えない。
    progress.leave();
    expect(send).toHaveBeenCalledTimes(2);

    // 終局の前にもう一局を始めると、前の局を途中でやめたと数える。
    progress.rematch();
    progress.rematch();
    expect(send.mock.calls.slice(2).map(([message]) => message)).toMatchObject([
      { type: "practice_started" },
      { type: "practice_ended", result: "abandoned" },
      { type: "practice_started" },
    ]);
    progress.leave();
    progress.leave();
    expect(send.mock.calls.at(-1)?.[0]).toMatchObject({ result: "abandoned" });
    expect(send).toHaveBeenCalledTimes(6);
  } finally {
    progress.close();
  }
});

test("続きから開いた局は、始まりを送らず、終わりの長さを 0 にする", async () => {
  const first = await open(() => {});
  first.close();

  const send = vi.fn<(message: UsageMessage) => void>();
  const progress = await open(send);
  try {
    expect(send).not.toHaveBeenCalled();
    progress.leave();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "practice_ended", result: "abandoned", durationMs: 0 }),
    );
  } finally {
    progress.close();
  }
});
