import * as fourShogi from "@tetraboard/four-shogi/settings";
import * as fourReversi from "@tetraboard/four-reversi/settings";
import * as fourGomoku from "@tetraboard/four-gomoku/settings";
import * as shogi from "@tetraboard/shogi/settings";
import * as reversi from "@tetraboard/reversi/settings";
import * as gomoku from "@tetraboard/gomoku/settings";
import type { TimeControl } from "@tetraboard/game-core";
import { modeLabels, type Mode } from "./mode";
import { timeControlLabels, type WaitingSettingKey } from "./presentation";

const rules = {
  "four-shogi": fourShogi,
  "four-reversi": fourReversi,
  "four-gomoku": fourGomoku,
  shogi,
  reversi,
  gomoku,
};

type Settings = {
  readonly mode?: Mode;
  readonly threePlayerAttackProhibited?: boolean;
  readonly timeControl: TimeControl;
};

export function roomSettings(gameId: string, settings: unknown): Settings | undefined {
  if (!Object.hasOwn(rules, gameId)) return undefined;
  const game = rules[gameId as keyof typeof rules];
  return game.parseSettings(settings) ?? game.defaultSettings;
}

export interface SettingsChange {
  readonly text: string;
  readonly changedKeys: readonly WaitingSettingKey[];
}

export function settingsChange(
  gameId: string,
  before: unknown,
  after: unknown,
): SettingsChange | undefined {
  const previous = roomSettings(gameId, before);
  const next = roomSettings(gameId, after);
  if (!previous || !next || JSON.stringify(previous) === JSON.stringify(next)) return undefined;

  const { mode, timeControl, threePlayerAttackProhibited } = next;
  const modeChanged = previous.mode !== mode;
  const timeChanged =
    previous.timeControl.mainMs !== timeControl.mainMs ||
    previous.timeControl.byoyomiMs !== timeControl.byoyomiMs;
  const threePlayerAttackChanged =
    previous.threePlayerAttackProhibited !== threePlayerAttackProhibited;
  const {
    mode: _previousMode,
    timeControl: _previousTime,
    threePlayerAttackProhibited: _previousAttack,
    ...previousRules
  } = previous;
  const {
    mode: _mode,
    timeControl: _time,
    threePlayerAttackProhibited: _attack,
    ...nextRules
  } = next;
  const rulesChanged = JSON.stringify(previousRules) !== JSON.stringify(nextRules);

  const changedKeys: WaitingSettingKey[] = [];
  if (modeChanged) changedKeys.push("mode");
  if (timeChanged) changedKeys.push("time");
  if (threePlayerAttackChanged) changedKeys.push("threePlayerAttack");
  const fields = [
    ...(modeChanged ? ["モード"] : []),
    ...(timeChanged ? ["持ち時間"] : []),
    ...(threePlayerAttackChanged ? ["三人攻撃禁止"] : []),
    ...(rulesChanged ? ["ルール"] : []),
  ];
  let text = `${fields.join("と")}が変わりました。`;
  if (fields.length === 1 && modeChanged && mode)
    text = `モードが${modeLabels[mode]}に変わりました。`;
  if (fields.length === 1 && timeChanged)
    text = `持ち時間が ${timeControlLabels(null, timeControl).waitingSubtitle} に変わりました。`;
  if (fields.length === 1 && threePlayerAttackChanged)
    text = `三人攻撃禁止が${threePlayerAttackProhibited ? "あり" : "なし"}に変わりました。`;
  return { text, changedKeys };
}
