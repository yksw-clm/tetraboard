/** 境目の時刻から読み直すまでの遅れ。サーバーの時刻より早く読んで、古い状態が返らないようにする。 */
export const REFRESH_DELAY_MS = 1_000;
/** 開いている人が同じ瞬間に読みに来ないよう、遅れに足す散らしの幅。 */
export const REFRESH_SPREAD_MS = 2_000;
/** 読み直しに失敗したときに、やり直すまでの間隔と回数。 */
export const REFRESH_RETRY_MS = 3_000;
export const REFRESH_RETRIES = 3;
/** setTimeout に渡す最長の待ち。遠い境目は、この間隔で合わせ直す。 */
export const REFRESH_MAX_WAIT_MS = 3_600_000;

/** サーバーの今より後で、いちばん早い境目。 */
export function nextBoundaryAfter(boundaries: readonly number[], serverNow: number): number | null {
  let next: number | null = null;
  for (const time of boundaries) {
    if (time > serverNow && (next === null || time < next)) next = time;
  }
  return next;
}

/**
 * 開いたままの大会のページを、開始・受付の締め切り・終わりの時刻に読み直す。
 * 時刻は読み込んだときのサーバーの時刻との差で数え、端末の時計のずれに左右されない。
 * 境目の {@link REFRESH_DELAY_MS} あとに、0〜{@link REFRESH_SPREAD_MS} 散らして読む。
 * 読み直したページのサーバーの時刻がまだ境目の前なら、`serverNow` が変わってもう一度合わせ直す。
 * 読み直しに失敗したら {@link REFRESH_RETRY_MS} おきに {@link REFRESH_RETRIES} 回までやり直す。
 * 眠っていたタブが戻ったとき（画面を消していた iPhone など）も、境目を過ぎていれば読む。
 * 返す関数で止める。
 */
export function startBoundaryRefresh({
  boundaries,
  serverNow,
  refresh,
  random = Math.random,
}: {
  boundaries: readonly number[];
  serverNow: number;
  refresh: () => Promise<unknown>;
  random?: () => number;
}): () => void {
  const target = nextBoundaryAfter(boundaries, serverNow);
  if (target === null) return () => {};
  const offset = serverNow - Date.now();
  const now = () => Date.now() + offset;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  let failures = 0;

  const run = async () => {
    clearTimeout(timer);
    if (stopped || running) return;
    running = true;
    try {
      await refresh();
    } catch {
      failures += 1;
      if (!stopped && failures <= REFRESH_RETRIES) timer = setTimeout(run, REFRESH_RETRY_MS);
    } finally {
      running = false;
    }
  };
  const schedule = () => {
    const wait = target - now() + REFRESH_DELAY_MS + random() * REFRESH_SPREAD_MS;
    timer = setTimeout(
      () => (now() >= target ? void run() : schedule()),
      Math.min(Math.max(0, wait), REFRESH_MAX_WAIT_MS),
    );
  };
  const wake = () => {
    if (document.visibilityState !== "visible" || now() < target + REFRESH_DELAY_MS) return;
    clearTimeout(timer);
    timer = setTimeout(run, random() * REFRESH_SPREAD_MS);
  };

  schedule();
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("pageshow", wake);
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("pageshow", wake);
  };
}
