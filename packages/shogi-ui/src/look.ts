import { getContext, setContext } from "svelte";
import { pieces, wood } from "./assets";

export type ShogiLook = {
  id: string;
  pieces: string;
  board: string | null;
  vars: Readonly<Record<string, string>>;
};

export const standardLook: ShogiLook = { id: "standard", pieces, board: wood, vars: {} };
const looks = new Map([[standardLook.id, standardLook]]);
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
