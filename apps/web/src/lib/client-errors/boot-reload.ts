// 起動の読み込み（SvelteKit の最初の JS と CSS）に失敗したら、間をあけて開き直す（ADR 0213）。
// 反映が広がる間は、新しい HTML が指す素材がまだ古い版の拠点に当たり、数秒から数十秒 404 になる。

const key = "tb:boot-reload";
/** n 回目の開き直しまで待つ時間。最後の待ちが終わっても 2 分の窓に収まる。 */
const delays = [3000, 10000, 30000];
const span = 120000;

export interface BootReload {
  /** 起動の読み込みの失敗。fatal は JS の失敗（画面が動かない）、そうでなければ CSS の失敗。 */
  failed(fatal: boolean, giveUp: () => void): void;
  /** ルートのレイアウトが hydrate した。 */
  ready(): void;
}

type State = { t: number; n: number; r?: 1 };

export function bootReload(win: Window, allowed: boolean): BootReload {
  let hydrated = false;
  let decided = false;
  let fatal = false;
  let timer = 0;

  function ready() {
    if (hydrated) return;
    hydrated = true;
    // 起動の JS が読めずに出たエラーの画面は、hydrate しても動かないので、決めた開き直しを続ける。
    if (timer && !fatal) {
      win.clearTimeout(timer);
      timer = 0;
    }
    if (!decided) {
      try {
        win.sessionStorage.removeItem(key);
      } catch {}
    }
  }

  function failed(isFatal: boolean, giveUp: () => void) {
    // hydrate のあとは、どんな失敗でも開き直さない。1 回の読み込みで決めるのは 1 回だけ。
    if (hydrated || !allowed) return;
    fatal = fatal || isFatal;
    if (decided) return;
    decided = true;
    let attempt: number;
    try {
      const storage = win.sessionStorage;
      const now = Date.now();
      const saved = JSON.parse(storage.getItem(key) || "null") as State | null;
      // 壊れた値（t が数でないなど）は比べると false になり、数え直す。
      const state: State = saved && now - saved.t < span ? saved : { t: now, n: 0 };
      if (state.n >= delays.length) {
        if (!state.r) {
          state.r = 1;
          storage.setItem(key, JSON.stringify(state));
          giveUp();
        }
        return;
      }
      attempt = state.n++;
      const value = JSON.stringify(state);
      storage.setItem(key, value);
      // 書けたことを確かめられないときは開き直さない（くり返しを止められないため）。
      if (storage.getItem(key) !== value) return;
    } catch {
      return;
    }
    timer = win.setTimeout(() => {
      timer = 0;
      if (!hydrated || fatal) win.location.reload();
    }, delays[attempt]);
  }

  return { failed, ready };
}
