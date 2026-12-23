import { getContext, setContext } from "svelte";
import type { AppearanceAccess, AppearanceFamily } from "./catalog";

export function createCurrentAppearance({ appearance, premium, canSave }: AppearanceAccess) {
  let current = $state({ ...appearance });
  const saved = { ...appearance };
  const pending = new Map<AppearanceFamily, Promise<boolean>>();

  async function choose(family: AppearanceFamily, id: string): Promise<boolean> {
    current[family] = id;
    // 同じ仲間への保存は選んだ順に送る。失敗したら最後に保存できた組に戻す。
    const request = (pending.get(family) ?? Promise.resolve()).then(async () => {
      try {
        const response = await fetch(`/api/account/appearance/${family}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ choice: id }),
        });
        if (!response.ok) return false;
        saved[family] = id;
        return true;
      } catch {
        return false;
      }
    });
    pending.set(family, request);
    const ok = await request;
    if (pending.get(family) === request) {
      pending.delete(family);
      if (!ok) current[family] = saved[family];
    }
    return ok;
  }

  return {
    get appearance() {
      return current;
    },
    premium,
    canSave,
    choose,
  };
}

export type CurrentAppearance = ReturnType<typeof createCurrentAppearance>;
const context = Symbol("current appearance");

export function provideCurrentAppearance(get: () => CurrentAppearance) {
  setContext(context, get);
}

export function useCurrentAppearance() {
  return getContext<(() => CurrentAppearance) | undefined>(context);
}
