import { getContext, setContext } from "svelte";

type Vars = Readonly<Record<string, string>>;
export type StoneLook = { id: string; vars: Vars };
export const standardStoneLook: StoneLook = { id: "standard", vars: {} };

/** 組の CSS 変数を style の文字にする。`only` を渡すと、その変数だけを出す。 */
export function stoneLookStyle(look: StoneLook, only?: RegExp): string {
  return Object.entries(look.vars)
    .filter(([name]) => !only || only.test(name))
    .map(([name, value]) => `${name}:${value};`)
    .join("");
}

/** 席の印には石の地の色だけを渡す。縁は札の上で見えるよう標準のままにする（ADR 0150）。 */
export function stoneBadgeStyle(look: StoneLook): string {
  return stoneLookStyle(look, /^--c-stone-(black|white|red|blue)$/);
}

const context = Symbol();

export function provideStoneLook(get: () => StoneLook): void {
  setContext(context, get);
}

export function useStoneLook(): () => StoneLook {
  return getContext<(() => StoneLook) | undefined>(context) ?? (() => standardStoneLook);
}
