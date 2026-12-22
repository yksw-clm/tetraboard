import { getContext, setContext } from "svelte";

const key = Symbol("stone-shade");

export function setStoneShade(id: string) {
  setContext(key, id);
}

export function getStoneShade() {
  return getContext<string | undefined>(key);
}
