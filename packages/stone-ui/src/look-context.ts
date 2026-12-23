import { getContext, setContext } from "svelte";

type Vars = Readonly<Record<string, string>>;
export type StoneLook = { id: string; vars: Vars };
export const standardStoneLook: StoneLook = { id: "standard", vars: {} };

const colors = ["black", "white", "red", "blue"] as const;

export function stoneLookStyle(look: StoneLook): string {
  return Object.entries(look.vars)
    .map(([name, value]) => `${name}:${value};`)
    .join("");
}

export function stoneBadgeStyle(look: StoneLook): string {
  return colors
    .map((color) => {
      const name = `--c-stone-${color}`;
      const value = look.vars[name];
      return value === undefined ? "" : `${name}:${value};`;
    })
    .join("");
}

const context = Symbol("stone look");

export function provideStoneLook(get: () => StoneLook): void {
  setContext(context, get);
}

export function useStoneLook(): () => StoneLook {
  return getContext<(() => StoneLook) | undefined>(context) ?? (() => standardStoneLook);
}
