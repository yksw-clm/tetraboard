import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import { parseSettings as parseGomokuSettings } from "@tetraboard/gomoku/settings";
import { parseSettings as parseReversiSettings } from "@tetraboard/reversi/settings";
import { parseSettings as parseShogiSettings } from "@tetraboard/shogi/settings";

// 規則の定義（CPU を含む）は画面の bundle に入れないため、サーバーだけで持つ。
type SavedSettings =
  | ReturnType<typeof fourGomoku.parseSettings>
  | ReturnType<typeof fourShogi.parseSettings>
  | ReturnType<typeof fourReversi.parseSettings>
  | ReturnType<typeof parseGomokuSettings>
  | ReturnType<typeof parseReversiSettings>
  | ReturnType<typeof parseShogiSettings>;
const rules = new Map<string, (input: unknown) => SavedSettings>([
  ["gomoku", parseGomokuSettings],
  ["reversi", parseReversiSettings],
  ["shogi", parseShogiSettings],
  [fourGomoku.id, (input) => fourGomoku.parseSettings(input)],
  [fourShogi.id, (input) => fourShogi.parseSettings(input)],
  [fourReversi.id, (input) => fourReversi.parseSettings(input)],
]);

/** 保存された設定を、今の規則で読み直す。 */
export function parseSavedSettings(gameId: string, input: unknown): SavedSettings {
  return rules.get(gameId)?.(input) ?? null;
}
