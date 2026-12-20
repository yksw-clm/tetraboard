import type { ForfeitReason } from "@tetraboard/game-core";
import type { MoveLabel } from "#lib/replay/moves.ts";
import { forfeitCopy } from "./presentation";

type StoneMove =
  | { type: "placed"; seat: number; x: number; y: number }
  | { type: "forfeited"; seat: number; reason: ForfeitReason };

export function forfeitLabel(reason: ForfeitReason) {
  return reason === "left" ? "退室" : forfeitCopy[reason].label;
}

export function stoneMoveLabel(
  event: StoneMove,
  mark: string,
  notes: readonly string[],
): MoveLabel {
  const note = notes.length ? notes.join("・") : undefined;
  return event.type === "placed"
    ? { mark, text: `${String.fromCharCode(65 + event.x)}${event.y + 1}`, move: true, note }
    : { mark, text: forfeitLabel(event.reason), move: false, note };
}
