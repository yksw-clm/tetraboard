import { getContext, setContext } from "svelte";
import clearPieces from "../assets/pieces-clear.avif?no-inline";
import darkPieces from "../assets/pieces-dark.avif?no-inline";
import futamojiPieces from "../assets/pieces-futamoji.avif?no-inline";
import { pieces, wood } from "./assets";

export type ShogiLook = {
  id: string;
  pieces: string;
  board: string | null;
  vars: Readonly<Record<string, string>>;
};

export const standardLook: ShogiLook = { id: "standard", pieces, board: wood, vars: {} };
const looks = new Map<string, ShogiLook>([
  [standardLook.id, standardLook],
  [
    "clear",
    {
      id: "clear",
      pieces: clearPieces,
      board: null,
      vars: {
        "--c-wood": "#daa244",
        "--c-wood-dark": "#c38c31",
        "--c-wood-line": "#000000",
        "--c-wood-border": "#9a6f1e",
        "--shogi-grid-width": "0.035",
        "--shogi-rim-width": "0.05",
        "--c-shogi-mark": "#b13a0b",
        "--c-shogi-mark-soft": "rgb(177 58 11 / 45%)",
        "--c-danger": "#a51f17",
      },
    },
  ],
  [
    "dark",
    {
      id: "dark",
      pieces: darkPieces,
      board: null,
      vars: {
        "--c-wood": "#444444",
        "--c-wood-dark": "#333333",
        "--c-wood-line": "#ffffff",
        "--c-wood-border": "#666666",
        "--c-shogi-mark": "#f97316",
        "--c-shogi-mark-soft": "rgb(249 115 22 / 45%)",
        "--c-danger": "#f87171",
        "--shogi-count-bg": "#f2f2f2",
        "--shogi-count-text": "#1c1f1b",
        "--shadow-board": "0 3px 12px rgb(0 0 0 / 30%)",
        "--shadow-stand": "inset 0 0 0 1px rgb(255 255 255 / 12%)",
      },
    },
  ],
  [
    "futamoji",
    {
      id: "futamoji",
      pieces: futamojiPieces,
      board: null,
      vars: {
        "--c-wood": "#d69b00",
        "--c-wood-dark": "#be8900",
        "--c-wood-line": "#000000",
        "--c-wood-border": "#a87700",
        "--c-shogi-mark": "#b13a0b",
        "--c-shogi-mark-soft": "rgb(177 58 11 / 45%)",
        "--c-danger": "#a51f17",
      },
    },
  ],
]);
const context = Symbol("shogi look");

export function shogiLook(id: string | undefined): ShogiLook {
  return looks.get(id ?? standardLook.id) ?? standardLook;
}

export function provideShogiLook(get: () => ShogiLook): void {
  setContext(context, get);
}

export function useShogiLook(): () => ShogiLook {
  return getContext<(() => ShogiLook) | undefined>(context) ?? (() => standardLook);
}

export function shogiLookStyle(look: ShogiLook): string {
  return Object.entries(look.vars)
    .map(([name, value]) => `${name}:${value};`)
    .join("");
}
