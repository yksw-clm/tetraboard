import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import { gameEntry } from "#lib/games/index.ts";

// 規則の定義（CPU を含む）は画面の bundle に入れないため、サーバーだけで持つ。
const rules = new Map<string, (input: unknown) => unknown>([
  [fourShogi.id, (input) => fourShogi.parseSettings(input)],
  [fourReversi.id, (input) => fourReversi.parseSettings(input)],
]);

/**
 * 保存された設定を、今の規則で読み直す。ルームの画面がない（GameEntry がない）ゲームと、
 * 読めない設定は null（ADR 0030 の決定 5）。
 */
export function parseSavedSettings(gameId: string, input: unknown): unknown {
  if (gameEntry(gameId) === undefined) return null;
  return rules.get(gameId)?.(input) ?? null;
}
