export type Lazy<T> = { load(): Promise<T>; preload(): void };

/** 開くまで使わない部品を後から読む（ADR 0154・0150）。失敗したら次の load で読み直す。 */
export function lazy<T>(importer: () => Promise<T>): Lazy<T> {
  let pending: Promise<T> | undefined;
  let preloadScheduled = false;

  function load() {
    return (pending ??= importer().catch((error: unknown) => {
      pending = undefined;
      throw error;
    }));
  }

  function read() {
    void load().catch(() => {});
  }

  function waitForIdle() {
    if (window.requestIdleCallback) window.requestIdleCallback(read, { timeout: 3000 });
    else window.setTimeout(read, 3000);
  }

  function preload() {
    if (preloadScheduled) return;
    preloadScheduled = true;
    if (document.readyState === "complete") waitForIdle();
    else window.addEventListener("load", waitForIdle, { once: true });
  }

  return { load, preload };
}
