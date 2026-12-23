import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import { gomoku } from "@tetraboard/gomoku";
import { reversi } from "@tetraboard/reversi";
import { shogi } from "@tetraboard/shogi";
import { describe, expect, it } from "vitest";
import { cpuOptions as fourGomokuCpuOptions } from "#lib/games/four-gomoku/presentation.ts";
import { cpuOptions as fourReversiCpuOptions } from "#lib/games/four-reversi/presentation.ts";
import { cpuOptions as fourShogiCpuOptions } from "#lib/games/four-shogi/presentation.ts";
import { cpuOptions as gomokuCpuOptions } from "#lib/games/gomoku/presentation.ts";
import { cpuOptions as reversiCpuOptions } from "#lib/games/reversi/presentation.ts";
import { cpuOptions as shogiCpuOptions } from "#lib/games/shogi/presentation.ts";
import { gameIds } from "#lib/games/index.ts";
import type { GameView } from "#lib/room/game-view.ts";
import { parseSavedSettings } from "#lib/server/lobby/rules.ts";
import { lobbyGame, lobbyGames, lobbySettings } from "./catalog";

// ルームの部品の表（lib/games）と同じく、ブラウザのテストの組で回す。
const definitions = [fourShogi, fourReversi, gomoku, shogi, reversi, fourGomoku];
const rules = new Map<string, (typeof definitions)[number]>(
  definitions.map((game) => [game.id, game] as const),
);
const roomGames: readonly string[] = gameIds();
const cpuOptionsByGame = new Map<string, GameView["cpuOptions"]>([
  ["four-gomoku", fourGomokuCpuOptions],
  ["four-reversi", fourReversiCpuOptions],
  ["four-shogi", fourShogiCpuOptions],
  ["gomoku", gomokuCpuOptions],
  ["reversi", reversiCpuOptions],
  ["shogi", shogiCpuOptions],
]);
const timeControl = { mainMs: 300_000, byoyomiMs: 30_000 };

describe("ロビーのゲームの一覧", () => {
  it("6 ゲームすべてで、作成のシートが作る設定がそのゲームの規則を通る", () => {
    expect(lobbyGames.map(({ id }) => id).toSorted()).toEqual([...rules.keys()].toSorted());
    const cases = lobbyGames.flatMap((game) =>
      game.modes.flatMap((mode) =>
        (game.id === "four-shogi" ? [true, false] : [undefined]).map((restriction) => ({
          game: game.id,
          mode,
          settings: lobbySettings(game, mode, timeControl, restriction),
        })),
      ),
    );
    expect(
      cases.map(({ game, mode, settings }) => ({
        game,
        mode,
        parsed: rules.get(game)?.parseSettings(settings),
      })),
    ).toEqual(cases.map(({ game, mode, settings }) => ({ game, mode, parsed: settings })));
  });

  it("対局画面があり、規則に CPU があるゲームだけ CPU 席を案内する", () => {
    for (const { id, canAddCpu } of lobbyGames) {
      expect(canAddCpu).toBe(roomGames.includes(id) && rules.get(id)?.cpu !== undefined);
    }
  });

  it("CPU の選択肢の順は、ルームで CPU を使えるゲームの規則と一致する", () => {
    expect([...cpuOptionsByGame.keys()].toSorted()).toEqual(gameIds().toSorted());
    for (const { id, canAddCpu } of lobbyGames) {
      const levels = cpuOptionsByGame.get(id)?.map(({ level }) => level) ?? [];
      expect(levels).toEqual(canAddCpu ? rules.get(id)?.cpu?.levels : []);
    }
  });

  it("レートの方式は、ゲームの規則の定義と同じ", () => {
    for (const { id, rating } of lobbyGames) expect(rating).toBe(rules.get(id)?.rating);
  });

  it("五目並べは禁手を有効にし、四人将棋は三人攻撃禁止を有効にする", () => {
    expect(lobbySettings(lobbyGame("gomoku")!, "singles", timeControl)).toMatchObject({
      forbiddenRules: true,
    });
    expect(lobbySettings(lobbyGame("four-shogi")!, "doubles", timeControl)).toMatchObject({
      mode: "doubles",
      threePlayerAttackProhibited: true,
    });
  });

  // ゲームのルームの画面を足すときに、ロビーの一覧と前回の続きの規則の表の足し忘れを見つける（ADR 0030 の決定 2）。
  it("ルームの画面があるゲームは、ロビーの一覧と前回の続きの規則の表にもある", () => {
    expect(gameIds().filter((id) => lobbyGame(id) === undefined)).toEqual([]);
    const cases = gameIds().flatMap((id) => {
      const game = lobbyGame(id)!;
      return game.modes.map((mode) => ({
        id,
        mode,
        settings: lobbySettings(game, mode, timeControl),
      }));
    });
    expect(
      cases.map(({ id, mode, settings }) => ({
        id,
        mode,
        parsed: parseSavedSettings(id, settings),
      })),
    ).toEqual(cases.map(({ id, mode, settings }) => ({ id, mode, parsed: settings })));
  });
});
