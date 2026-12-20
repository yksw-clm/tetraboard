import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
import type { ReplayStep } from "./frames";

export interface MoveLabel {
  /** 手番の印。0 手目は空。 */
  mark: string;
  /** 印の読み上げ。印と同じなら省く。 */
  markLabel?: string;
  /** 着手や投了などの文字。 */
  text: string;
  /** 着手なら印と文字の間に空白を入れない。 */
  move: boolean;
  /** 自動パスや脱落などの添え書き。 */
  note?: string;
}

export type DescribeStep<Event = unknown, View = unknown> = (input: {
  events: readonly Event[];
  before: View;
}) => MoveLabel;

export function replayMoves<T extends GameTypes>(
  def: GameDefinition<T>,
  describeStep: DescribeStep<NoInfer<T["event"]>, NoInfer<T["view"]>>,
  steps: readonly ReplayStep[],
): MoveLabel[] | null {
  try {
    return steps.map((step, index) => {
      if (index === 0) return { mark: "", text: "開始", move: false };
      return describeStep({
        events: step.events as readonly T["event"][],
        before: def.view(steps[index - 1]!.state, { kind: "spectator" }),
      });
    });
  } catch (error) {
    // 再生できた棋譜で書き方だけが失敗するのは、規則と書き方のずれなので、調べられるように残す。
    console.error("手の一覧を作れませんでした", error);
    return null;
  }
}
