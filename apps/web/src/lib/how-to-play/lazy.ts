let howToPlay: ReturnType<typeof importHowToPlay> | undefined;
let preloadScheduled = false;

function importHowToPlay() {
  return import("./sheet-body.ts").then(({ default: Component }) => Component);
}

export function loadHowToPlay(load = importHowToPlay) {
  return (howToPlay ??= load().catch((error: unknown) => {
    howToPlay = undefined;
    throw error;
  }));
}

function preload() {
  void loadHowToPlay().catch(() => {});
}

function waitForIdle() {
  if (window.requestIdleCallback) window.requestIdleCallback(preload, { timeout: 3000 });
  else window.setTimeout(preload, 3000);
}

export function preloadHowToPlay() {
  if (preloadScheduled) return;
  preloadScheduled = true;

  if (document.readyState === "complete") waitForIdle();
  else window.addEventListener("load", waitForIdle, { once: true });
}
