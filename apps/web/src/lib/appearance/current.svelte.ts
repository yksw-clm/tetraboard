import { getContext, setContext } from "svelte";
import { appearanceFamilies, type AppearanceAccess, type AppearanceFamily } from "./families";

/** 選んでから保存を送るまで待つ時間。矢印のキーで続けて動かしたときは、最後の組だけを送る。 */
export const appearanceSaveDelay = 400;

export type SendAppearance = (family: AppearanceFamily, id: string) => Promise<boolean>;

const sendAppearance: SendAppearance = async (family, id) => {
  try {
    const response = await fetch(`/api/account/appearance/${family}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ choice: id }),
      // ページを離れる直前に送った保存も、最後まで届ける。
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  }
};

/**
 * ページの今の組。選ぶとすぐ画面に効かせ、保存は少し待ってから最後に選んだ組だけを送る。
 * 同じ仲間の保存は 1 つずつ送るので、先に送った保存があとから届いて古い組に戻ることはない。
 */
export function createCurrentAppearance(
  access: AppearanceAccess,
  { send = sendAppearance, delay = appearanceSaveDelay } = {},
) {
  const current = $state({ ...access.appearance });
  let premium = $state(access.premium);
  let canSave = $state(access.canSave);
  /** 最後に保存できた組。保存に失敗したら、ここに戻す。 */
  const saved = { ...access.appearance };
  /** このページで選んだ仲間。サーバーから読み直した値では上書きしない。 */
  const touched = new Set<AppearanceFamily>();
  /** まだ保存が終わっていない、最後に選んだ組。 */
  const wanted = new Map<AppearanceFamily, string>();
  const timers = new Map<AppearanceFamily, ReturnType<typeof setTimeout>>();
  const sending = new Set<AppearanceFamily>();
  const waiters = new Map<AppearanceFamily, ((ok: boolean) => void)[]>();

  async function flushFamily(family: AppearanceFamily) {
    if (sending.has(family)) return;
    sending.add(family);
    let ok = true;
    for (let id = wanted.get(family); id !== undefined && !timers.has(family);) {
      ok = await send(family, id);
      if (ok) saved[family] = id;
      if (wanted.get(family) === id) wanted.delete(family);
      id = wanted.get(family);
    }
    sending.delete(family);
    // 送っている間に選び直していれば、その保存の待ちが終わってから結果を返す。
    if (timers.has(family) || wanted.has(family)) return;
    if (!ok) current[family] = saved[family];
    for (const resolve of waiters.get(family) ?? []) resolve(ok);
    waiters.delete(family);
  }

  function schedule(family: AppearanceFamily, wait: number) {
    clearTimeout(timers.get(family));
    timers.set(
      family,
      setTimeout(() => {
        timers.delete(family);
        void flushFamily(family);
      }, wait),
    );
  }

  return {
    get appearance() {
      return current;
    },
    get premium() {
      return premium;
    },
    get canSave() {
      return canSave;
    },
    /** 選んだ組をすぐ画面に効かせ、保存の結果（最後に選んだ組の結果）を返す。 */
    choose(family: AppearanceFamily, id: string): Promise<boolean> {
      current[family] = id;
      touched.add(family);
      wanted.set(family, id);
      schedule(family, delay);
      return new Promise((resolve) => {
        waiters.set(family, [...(waiters.get(family) ?? []), resolve]);
      });
    },
    /** 待っている保存をすぐ送る。選ぶ画面を閉じるときと、ページを離れるときに呼ぶ。 */
    flush() {
      // Map は、回している途中で今の項目を消しても残りをそのまま回せる。
      for (const [family, timer] of timers) {
        clearTimeout(timer);
        timers.delete(family);
        void flushFamily(family);
      }
    },
    /**
     * ページの data を読み直したときに呼ぶ。このページで選んだ仲間は、読み直した値で上書きしない
     * （保存の途中や直後に読み直しても、前の組に戻らないように）。
     */
    sync(next: AppearanceAccess) {
      premium = next.premium;
      canSave = next.canSave;
      for (const family of appearanceFamilies) {
        if (touched.has(family)) continue;
        current[family] = next.appearance[family];
        saved[family] = next.appearance[family];
      }
    },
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
