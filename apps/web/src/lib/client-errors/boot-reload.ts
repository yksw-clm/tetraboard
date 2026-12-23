// 開いた直後の読み込み（SvelteKit の最初の JS と CSS、最初の表示に要る部品）に失敗したら、
// 間をあけて開き直す（ADR 0213）。反映が広がる間は、新しい HTML が指す素材がまだ古い版の拠点に当たり、
// 数秒から数十秒 404 になる。

const key = "tb:reload";
/** n 回目の開き直しまで待つ時間。最後の待ちが終わっても 2 分の窓に収まる。 */
const delays = [3000, 10000, 30000];
const span = 120000;
/** hydrate のあと、最初の表示に要る部品の失敗を拾う間。 */
const firstView = 15000;

export interface BootReload {
  /**
   * 読み込みの失敗。import は部品の import そのものの失敗（画面が動かない）。
   * そうでなければ `<script>`・`<link>` の失敗で、あとで読み直せて hydrate すれば開き直さない。
   */
  failed(isImport: boolean, giveUp: () => void): void;
  /** ルートのレイアウトが hydrate した。 */
  ready(): void;
}

type State = { t: number; n: number; r?: 1 };

export function bootReload(win: Window, allowed: boolean): BootReload {
  let hydratedAt = 0;
  let decided = false;
  let fatal = false;
  let timer = 0;
  let typed = false;
  let touched = false;
  const on = (type: string, mark: () => void) => win.addEventListener(type, mark, true);
  // 入力中・操作中の人の画面は開き直さない。hydrate の前は、動かないボタンを押すことがあるので、文字の入力だけを見る。
  on("input", () => (typed = touched = true));
  on("keydown", () => (touched = true));
  on("pointerdown", () => (touched = true));

  function ready() {
    if (hydratedAt) return;
    hydratedAt = Date.now();
    // 部品の import が失敗していなければ、読み直せて動いているので、決めた開き直しをやめる。
    // そのあとの最初の表示の間に部品の import が失敗したら、もう一度決める（回数は数えたまま）。
    if (timer && !fatal) {
      win.clearTimeout(timer);
      timer = 0;
      decided = false;
    } else if (!decided) {
      try {
        win.sessionStorage.removeItem(key);
      } catch {}
    }
  }

  function blocked() {
    return typed || (hydratedAt > 0 && touched);
  }

  function failed(isImport: boolean, giveUp: () => void) {
    // hydrate のあとは、最初の表示の間に、操作する前に部品の import が失敗したときだけ開き直す。
    if (!allowed || blocked() || (hydratedAt && (!isImport || Date.now() - hydratedAt > firstView)))
      return;
    fatal = fatal || isImport;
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
      storage.setItem(key, JSON.stringify(state));
    } catch {
      // sessionStorage を使えない・書けないとき（setItem が投げる）は開き直さない（くり返しを止められないため）。
      return;
    }
    timer = win.setTimeout(() => {
      timer = 0;
      if ((!hydratedAt || fatal) && !blocked()) win.location.reload();
    }, delays[attempt]);
  }

  return { failed, ready };
}
